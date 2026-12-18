/**
 * AI 미리 읽기: PDF의 글자를 뽑아 Claude에게 보내고, 읽기 전 안내와 기록 칸 초안을 받는다. (docs/앱-청사진.md 11절 2번)
 *
 * 원칙은 서지와 같다. **채우기만 하고 저장은 사람이 누른다.** 여기서 "넣기"를 눌러도 폼의 칸에
 * 들어갈 뿐이고, 저장 단추를 눌러야 Firestore에 간다. 제안 옆에 지금 값을 보여 주어 덮어쓸지 고르게 한다.
 *
 * 결과는 탭 세션에 논문별로 남겨 둔다(sessionStorage). 화면을 옮겼다 와도 다시 돌리지 않게.
 */

import { AiError, estimateCost, streamAi } from '../../data/ai.js';
import { NeedsConnect } from '../../data/drive.js';
import { loadFileBytes } from '../../data/file-bytes.js';
import { formatAuthorsInput } from '../../lib/authors.js';
import { labelOf, PAPER_STATUSES, RELATIONS } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { extractPdfText } from '../reader/pdf-text.js';

const KEY = (paperId) => `paperwork.preread.${paperId}`;

function loadSaved(paperId) {
  try { return JSON.parse(sessionStorage.getItem(KEY(paperId))); } catch { return null; }
}
function saveResult(paperId, value) {
  try { if (value) sessionStorage.setItem(KEY(paperId), JSON.stringify(value)); else sessionStorage.removeItem(KEY(paperId)); } catch { /* 저장소가 막혀 있으면 메모리에만 */ }
}

function skeleton() {
  return {
    topics: store.all('topics').sort((a, b) => a.position - b.position)
      .map((t) => ({ code: t.code, title: t.title, role: t.role ?? '', question: t.question ?? '' })),
    anchors: store.all('anchors').sort((a, b) => a.position - b.position)
      .map((a) => ({ kind: a.kind, code: a.code ?? a.id, title: a.title, text: a.text ?? a.activity ?? '' })),
  };
}

/**
 * @param {HTMLElement} host
 * @param {object} paper
 * @param {{ getField: (key: string) => any, setField: (key: string, value: any) => void }} formApi  편집 폼과 잇는 손
 */
export function aiPrereadPanel(host, paper, formApi) {
  const state = { phase: 'idle', status: '', fileId: null, result: loadSaved(paper.id), error: '', needsConnect: false };
  let controller = null;
  let timer = null;
  let startedAt = 0;

  const files = () => store.where('paperFiles', (f) => f.paperId === paper.id).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));

  const currentText = (key) => {
    const v = formApi.getField(key);
    if (Array.isArray(v)) return key === 'authors' ? formatAuthorsInput(v).replace(/\n/g, ', ') : v.join(', ');
    if (key === 'relation') return labelOf(RELATIONS, v);
    if (key === 'status') return labelOf(PAPER_STATUSES, v);
    return v == null ? '' : String(v);
  };

  /** 제안 한 줄. 제안값이 비면 그리지 않는다. */
  const row = (key, label, value, display, extra = '') => {
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) return '';
    const now = currentText(key);
    return `
      <div class="preread-row">
        <div class="preread-label">${esc(label)}</div>
        <div class="preread-value">
          <div>${display ?? esc(String(value))}</div>
          ${extra}
          ${now ? `<div class="preread-current">지금: ${esc(now.length > 160 ? `${now.slice(0, 160)}…` : now)}</div>` : ''}
        </div>
        <div><button type="button" class="small" data-apply="${esc(key)}">${now ? '바꾸기' : '넣기'}</button></div>
      </div>`;
  };

  const draw = () => {
    const list = files();
    const r = state.result?.data;
    const u = state.result?.usage;

    let body = '';
    if (list.length === 0) {
      body = `<p class="muted small">PDF를 먼저 올리거나 드라이브에서 고르세요. 그 글자를 읽습니다.</p>`;
    } else if (state.phase === 'extracting' || state.phase === 'asking') {
      body = `
        <div class="preread-progress">
          <span class="spinner"></span>
          <span>${esc(state.status)}</span>
          <button type="button" class="link small muted" data-action="cancel">취소</button>
        </div>`;
    } else {
      body = `
        <div class="preread-start">
          ${list.length > 1 ? `<select id="preread-file" style="width:auto">${list.map((f) => `<option value="${esc(f.id)}" ${f.id === (state.fileId ?? list[0].id) ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>` : ''}
          <button type="button" class="primary small" data-action="start">${r ? '다시 읽기' : 'PDF로 미리 읽기'}</button>
          ${state.needsConnect ? `<button type="button" class="small" data-action="connect">드라이브 연결</button>` : ''}
          ${state.error ? `<span class="tag bad">${esc(state.error)}</span>` : ''}
          ${!r && !state.error ? `<span class="muted small">PDF 글자를 Claude에 보냅니다. 한 편에 대략 10~30센트.</span>` : ''}
        </div>`;
    }

    let resultHtml = '';
    if (r) {
      const b = r.bibliography ?? {};
      const authorsValue = (b.authors ?? []).filter((a) => a.family);
      const topicCodes = (r.topicSuggestions ?? []).map((t) => t.code);
      const anchorCodes = (r.anchorSuggestions ?? []).map((a) => a.code);
      const anchorTitle = (code) => store.byId('anchors', code)?.title ?? code;
      const topicTitle = (code) => store.byId('topics', code)?.title ?? '';
      resultHtml = `
        <div class="preread-result">
          <h3>읽기 전에</h3>
          <p class="preread-summary">${esc(r.summary)}</p>
          ${r.readingGuide ? `<p class="small"><strong>특히 볼 곳</strong> ${esc(r.readingGuide)}</p>` : ''}
          ${r.cautions ? `<p class="small tag warn" style="white-space:normal;line-height:1.5;padding:6px 10px">${esc(r.cautions)}</p>` : ''}

          <div class="preread-head">
            <h3>기록 칸 초안</h3>
            <button type="button" class="small" data-action="fill-empty">빈 칸만 모두 넣기</button>
          </div>
          <div class="preread-grid">
            ${row('topicCodes', '주제 번호', topicCodes, (r.topicSuggestions ?? []).map((t) => `<div><span class="tag mono">${esc(t.code)}</span> ${esc(topicTitle(t.code))} <span class="muted small">— ${esc(t.reason)}</span></div>`).join(''))}
            ${row('role', '맡는 일', r.roleSuggestion)}
            ${row('relation', '내 연구와의 관계', r.relationSuggestion?.value, `${esc(labelOf(RELATIONS, r.relationSuggestion?.value))}${r.relationSuggestion?.note ? ` <span class="muted small">— ${esc(r.relationSuggestion.note)}</span>` : ''}`)}
            ${row('overview', '연구 개요', r.overview)}
            ${row('keyFindings', '핵심 결과', r.keyFindings)}
            ${row('limitations', '한계', r.limitations)}
            ${row('anchorIds', '이어지는 곳', anchorCodes, (r.anchorSuggestions ?? []).map((a) => `<div>${esc(anchorTitle(a.code))} <span class="muted small">— ${esc(a.reason)}</span></div>`).join(''))}
            ${row('keywords', '키워드', r.keywords)}
          </div>

          <details class="plain" style="margin-top: var(--space-4)">
            <summary class="small muted">서지 제안 ${b.title ? `· ${esc(b.title.slice(0, 60))}` : '(PDF에서 확인된 것만)'}</summary>
            <div class="preread-grid" style="margin-top: var(--space-2)">
              ${row('title', '제목', b.title)}
              ${row('authors', '저자', authorsValue, esc(authorsValue.map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join(' · ')))}
              ${row('year', '연도', b.year || '')}
              ${row('journal', '학술지', b.journal)}
              ${row('volume', '권', b.volume)}
              ${row('issue', '호', b.issue)}
              ${row('pages', '쪽', b.pages)}
              ${row('doi', 'DOI', b.doi)}
              ${row('language', '원문 언어', b.language, esc(b.language === 'ko' ? '한국어' : b.language === 'en' ? '영어' : b.language))}
            </div>
          </details>

          <p class="small muted" style="margin: var(--space-3) 0 0">넣은 뒤에는 아래 <strong>저장</strong>을 눌러야 남습니다.${u ? ` · 이번 요청 입력 ${u.input + u.cache_read} · 출력 ${u.output} 토큰 · 약 $${estimateCost(u).toFixed(2)}` : ''}
            <button type="button" class="link small muted" data-action="discard">결과 지우기</button></p>
        </div>`;
    }

    render(host, `
      <section class="card preread">
        <h2>AI 미리 읽기 <span class="muted">읽기 전 안내와 기록 초안. 채우기만 하고 저장은 직접</span></h2>
        ${body}
        ${resultHtml}
      </section>`);
  };

  const setStatus = (phase, status) => { state.phase = phase; state.status = status; draw(); };

  const stopTimer = () => { clearInterval(timer); timer = null; };

  async function start({ interactive = false } = {}) {
    const list = files();
    const select = host.querySelector('#preread-file');
    const file = list.find((f) => f.id === (select?.value ?? state.fileId)) ?? list[0];
    if (!file) return;
    state.fileId = file.id;
    state.error = '';
    state.needsConnect = false;
    controller = new AbortController();

    try {
      setStatus('extracting', '사본을 찾는 중…');
      const { bytes } = await loadFileBytes(file, { interactive, onStatus: (s) => setStatus('extracting', s) });
      if (controller.signal.aborted) return;

      const extracted = await extractPdfText(bytes.slice(0), {
        onPage: (done, total) => { if (done % 5 === 0 || done === total) setStatus('extracting', `글자를 뽑는 중… ${done}/${total}쪽`); },
      });
      if (controller.signal.aborted) return;
      if (extracted.text.trim().length < 200) {
        throw new AiError('이 PDF에는 글자 층이 거의 없습니다(스캔본). 글자가 있는 PDF라야 읽을 수 있습니다.');
      }

      startedAt = Date.now();
      let received = 0;
      const tick = () => setStatus('asking', `Claude가 읽는 중… ${Math.round((Date.now() - startedAt) / 1000)}초${received ? ` · ${received}자 받음` : ''}`);
      tick();
      timer = setInterval(tick, 1000);

      const paperNow = {
        title: formApi.getField('title'), authors: formatAuthorsInput(formApi.getField('authors')).replace(/\n/g, '; '),
        year: formApi.getField('year'), journal: formApi.getField('journal'), doi: formApi.getField('doi'),
        abstract: formApi.getField('abstract'), memo: formApi.getField('memo'),
      };
      const result = await streamAi(
        { kind: 'summarize', paper: paperNow, text: extracted.text, pages: extracted.pages, truncated: extracted.truncated, ...skeleton() },
        () => { received += 1500; },
        controller.signal,
      );
      stopTimer();
      if (!result.data) throw new AiError('결과가 비어 있습니다.');
      state.result = { data: result.data, usage: result.usage, at: Date.now(), fileId: file.id };
      saveResult(paper.id, state.result);
      setStatus('done', '');
    } catch (error) {
      stopTimer();
      if (error?.name === 'AbortError' || controller?.signal.aborted) { setStatus('idle', ''); return; }
      if (error instanceof NeedsConnect) { state.needsConnect = true; state.error = '이 PDF는 아직 이 기기에 없습니다. 드라이브 연결이 필요합니다.'; }
      else state.error = error instanceof AiError ? error.message : `실패: ${error?.message ?? error}`;
      setStatus('idle', '');
    } finally {
      controller = null;
    }
  }

  const applyKey = (key) => {
    const r = state.result?.data;
    if (!r) return;
    const b = r.bibliography ?? {};
    const map = {
      topicCodes: () => formApi.setField('topicCodes', [...new Set([...(formApi.getField('topicCodes') ?? []), ...(r.topicSuggestions ?? []).map((t) => t.code)])]),
      anchorIds: () => formApi.setField('anchorIds', [...new Set([...(formApi.getField('anchorIds') ?? []), ...(r.anchorSuggestions ?? []).map((a) => a.code)])]),
      role: () => formApi.setField('role', r.roleSuggestion),
      relation: () => { formApi.setField('relation', r.relationSuggestion?.value ?? ''); if (r.relationSuggestion?.note && !formApi.getField('relationNote')) formApi.setField('relationNote', r.relationSuggestion.note); },
      overview: () => formApi.setField('overview', r.overview),
      keyFindings: () => formApi.setField('keyFindings', r.keyFindings),
      limitations: () => formApi.setField('limitations', r.limitations),
      keywords: () => formApi.setField('keywords', r.keywords),
      title: () => formApi.setField('title', b.title),
      authors: () => formApi.setField('authors', (b.authors ?? []).filter((a) => a.family)),
      year: () => formApi.setField('year', b.year || ''),
      journal: () => formApi.setField('journal', b.journal),
      volume: () => formApi.setField('volume', b.volume),
      issue: () => formApi.setField('issue', b.issue),
      pages: () => formApi.setField('pages', b.pages),
      doi: () => formApi.setField('doi', b.doi),
      language: () => formApi.setField('language', b.language),
    };
    map[key]?.();
  };

  const stops = [
    delegate(host, 'click', '[data-action="start"]', () => start()),
    delegate(host, 'click', '[data-action="connect"]', () => start({ interactive: true })),
    delegate(host, 'click', '[data-action="cancel"]', () => controller?.abort()),
    delegate(host, 'click', '[data-action="discard"]', () => { state.result = null; saveResult(paper.id, null); draw(); }),
    delegate(host, 'click', '[data-apply]', (_e, b) => { applyKey(b.dataset.apply); draw(); }),
    delegate(host, 'click', '[data-action="fill-empty"]', () => {
      const r = state.result?.data;
      if (!r) return;
      const empty = (key) => { const v = formApi.getField(key); return Array.isArray(v) ? v.length === 0 : !v; };
      for (const key of ['topicCodes', 'role', 'relation', 'overview', 'keyFindings', 'limitations', 'anchorIds', 'keywords', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi']) {
        if (empty(key)) applyKey(key);
      }
      draw();
    }),
  ];

  draw();
  const unsubscribe = store.subscribe(() => { if (state.phase === 'idle' || state.phase === 'done') draw(); });
  return () => { controller?.abort(); stopTimer(); unsubscribe(); for (const s of stops) s(); };
}
