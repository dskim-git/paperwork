/**
 * AI 미리 읽기: PDF의 글자를 뽑아 Claude에게 보내고, 읽기 전 안내와 기록 칸 초안을 받는다. (docs/앱-청사진.md 11절 2번)
 *
 * 원칙은 서지와 같다. **채우기만 하고 저장은 사람이 누른다.** 여기서 "넣기"를 눌러도 폼의 칸에
 * 들어갈 뿐이고, 저장 단추를 눌러야 Firestore에 간다. 제안 옆에 지금 값을 보여 주어 덮어쓸지 고르게 한다.
 *
 * 미리 읽기 결과는 Firestore `prereads`에 논문마다 하나(id = paperId) 남는다(2026-12-28. 전에는 탭 세션에만 두어
 * 새로 고치면 사라졌다). 읽기 전 초벌이라 바로 넣기보다, 논문을 읽으면서 기록 칸의 "AI 의견"으로 견주어 보는
 * 쓰임이 본래다(ai-opinion.js). 서지만 채우기 결과는 전처럼 탭 세션에만 둔다(몇 센트짜리 추출이라 다시 돌리면 된다).
 *
 * 서지만 채우기는 따로 있다. 첫 3쪽만 보내 빠르고 싸다(몇 센트). PDF를 올리거나 고른 직후,
 * 제목이 비어 있거나 "(제목 확인 필요)"이면 저절로 돈다(files-panel.js가 보내는 paperwork:file-added).
 */

import { AiError, estimateCost, streamAi } from '../../data/ai.js';
import { NeedsConnect } from '../../data/drive.js';
import { loadFileBytes } from '../../data/file-bytes.js';
import { formatAuthorsInput } from '../../lib/authors.js';
import { labelOf, PAPER_STATUSES, RELATIONS } from '../../data/papers.js';
import { prereadCaption, prereadDoc } from '../../data/prereads.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { extractPdfText } from '../reader/pdf-text.js';

const KEY = (paperId, which = 'preread') => `paperwork.${which}.${paperId}`;

function loadSaved(paperId, which) {
  try { return JSON.parse(sessionStorage.getItem(KEY(paperId, which))); } catch { return null; }
}
function saveResult(paperId, value, which) {
  try { if (value) sessionStorage.setItem(KEY(paperId, which), JSON.stringify(value)); else sessionStorage.removeItem(KEY(paperId, which)); } catch { /* 저장소가 막혀 있으면 메모리에만 */ }
}

const BIBLIO_KEYS = ['title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'language'];

/** 서지 제안에서 칸 하나의 값. */
function biblioValue(b, key) {
  if (key === 'authors') return (b.authors ?? []).filter((a) => a.family);
  if (key === 'year') return b.year || '';
  return b[key] ?? '';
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
  const state = {
    phase: 'idle', status: '', fileId: null, error: '', needsConnect: false,
    biblio: loadSaved(paper.id, 'biblio'),
    biblioPhase: 'idle', biblioError: '',
  };
  let controller = null;
  let timer = null;
  let startedAt = 0;

  const files = () => store.where('paperFiles', (f) => f.paperId === paper.id).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  // 결과는 store(Firestore `prereads`)가 원본이다. 그리기마다 거기서 읽는다.
  const saved = () => store.byId('prereads', paper.id);

  // 예전 방식(탭 세션)으로 남아 있던 결과가 있으면 한 번 Firestore로 옮기고 지운다.
  const legacy = loadSaved(paper.id, 'preread');
  if (legacy?.data && !saved()) {
    const fileName = store.byId('paperFiles', legacy.fileId)?.name ?? '';
    store.save('prereads', prereadDoc(paper.id, legacy, { fileId: legacy.fileId ?? null, fileName, at: legacy.at ?? Date.now() }))
      .then(() => saveResult(paper.id, null)).catch(() => {});
  } else if (legacy) {
    saveResult(paper.id, null);
  }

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

  const biblioRows = (b, attr) => BIBLIO_KEYS.map((key) => {
    const value = biblioValue(b, key);
    const label = { title: '제목', authors: '저자', year: '연도', journal: '학술지', volume: '권', issue: '호', pages: '쪽', doi: 'DOI', language: '원문 언어' }[key];
    const display = key === 'authors' ? esc(value.map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join(' · '))
      : key === 'language' ? esc(value === 'ko' ? '한국어' : value === 'en' ? '영어' : value) : undefined;
    return row(key, label, value, display).replace('data-apply=', `${attr}=`);
  }).join('');

  const draw = () => {
    const list = files();
    const pre = saved();
    const r = pre?.data;
    const u = pre?.usage;
    const bb = state.biblio?.data;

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
          <button type="button" class="small" data-action="biblio" ${state.biblioPhase === 'busy' ? 'disabled' : ''}>${state.biblioPhase === 'busy' ? '서지를 읽는 중…' : '서지만 채우기'}</button>
          ${state.needsConnect ? `<button type="button" class="small" data-action="connect">드라이브 연결</button>` : ''}
          ${state.error ? `<span class="tag bad">${esc(state.error)}</span>` : ''}
          ${state.biblioError ? `<span class="tag bad">${esc(state.biblioError)}</span>` : ''}
          ${!r && !state.error && !state.biblioError ? `<span class="muted small">미리 읽기는 PDF 전체(한 편에 10~30센트), 서지만은 첫 3쪽(몇 센트).</span>` : ''}
          ${r && !state.error ? `<span class="muted small">저장됨 · ${esc(prereadCaption(pre))}. 기록 칸의 <strong>AI 의견</strong>으로 언제든 다시 봅니다.</span>` : ''}
        </div>`;
    }

    let resultHtml = '';
    if (r) {
      const b = r.bibliography ?? {};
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
            <div class="preread-grid" style="margin-top: var(--space-2)">${biblioRows(b, 'data-apply')}</div>
          </details>

          <p class="small muted" style="margin: var(--space-3) 0 0">넣은 뒤에는 아래 <strong>저장</strong>을 눌러야 남습니다. 이 결과 자체는 이미 저장되어 있어 새로 고쳐도 남고, 기록 칸의 "AI 의견"에서도 보입니다.${u ? ` · 이번 요청 입력 ${(u.input ?? 0) + (u.cache_read ?? 0)} · 출력 ${u.output} 토큰 · 약 $${estimateCost(u, pre.model).toFixed(2)}` : ''}
            <button type="button" class="link small muted" data-action="discard">결과 지우기</button></p>
        </div>`;
    }

    const biblioHtml = bb ? `
      <div class="preread-result">
        <div class="preread-head">
          <h3>서지 제안 <span class="muted" style="font-weight:400">첫 ${state.biblio.usedPages ?? 3}쪽에서${bb.isTranslation ? ' · 번역본으로 보고 원문 서지를 적음' : ''}</span></h3>
          <button type="button" class="small" data-action="biblio-fill-empty">빈 서지 칸 모두 넣기</button>
        </div>
        ${bb.cautions ? `<p class="small tag warn" style="white-space:normal;line-height:1.5;padding:6px 10px">${esc(bb.cautions)}</p>` : ''}
        <div class="preread-grid">${biblioRows(bb.bibliography ?? {}, 'data-apply-biblio') || '<p class="muted small">확인된 서지가 없습니다.</p>'}</div>
        <p class="small muted" style="margin: var(--space-3) 0 0">서지는 틀려도 그럴듯해 보이는 것이 가장 위험합니다. 넣은 뒤 원문과 한 번 맞춰 보고 저장하세요.${state.biblio.usage ? ` · 약 $${estimateCost(state.biblio.usage, state.biblio.model).toFixed(3)}` : ''}
          <button type="button" class="link small muted" data-action="biblio-discard">지우기</button></p>
      </div>` : '';

    render(host, `
      <section class="card preread">
        <h2>AI 미리 읽기 <span class="muted">읽기 전 안내와 기록 초안. 채우기만 하고 저장은 직접</span></h2>
        ${body}
        ${biblioHtml}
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
      await store.save('prereads', prereadDoc(paper.id, result, { fileId: file.id, fileName: file.name }));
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

  /** 서지 제안 b의 칸 하나를 폼에 넣는다. 미리 읽기 결과와 서지만 채우기가 같이 쓴다. */
  const applyBiblio = (b, key) => {
    if (!BIBLIO_KEYS.includes(key)) return;
    formApi.setField(key, biblioValue(b, key));
  };

  async function runBiblio({ interactive = false, fileId = null } = {}) {
    const list = files();
    const select = host.querySelector('#preread-file');
    const file = list.find((f) => f.id === (fileId ?? select?.value ?? state.fileId)) ?? list[list.length - 1];
    if (!file || state.biblioPhase === 'busy') return;
    state.biblioPhase = 'busy';
    state.biblioError = '';
    state.needsConnect = false;
    draw();
    try {
      const { bytes } = await loadFileBytes(file, { interactive });
      const extracted = await extractPdfText(bytes.slice(0), { maxPages: 3 });
      const result = await streamAi(
        { kind: 'bibliography', text: extracted.text, pages: extracted.pages, usedPages: extracted.usedPages, fileName: file.name },
        () => {},
      );
      if (!result.data) throw new AiError('결과가 비어 있습니다.');
      state.biblio = { data: result.data, usage: result.usage, model: result.model, at: Date.now(), fileId: file.id, usedPages: extracted.usedPages };
      saveResult(paper.id, state.biblio, 'biblio');
    } catch (error) {
      if (error instanceof NeedsConnect) { state.needsConnect = true; state.biblioError = '이 PDF는 아직 이 기기에 없습니다. 드라이브 연결 뒤 다시 누르세요.'; }
      else state.biblioError = error instanceof AiError ? error.message : `서지 읽기 실패: ${error?.message ?? error}`;
    } finally {
      state.biblioPhase = 'idle';
      draw();
    }
  }

  const applyKey = (key) => {
    const r = saved()?.data;
    if (!r) return;
    const b = r.bibliography ?? {};
    if (BIBLIO_KEYS.includes(key)) { applyBiblio(b, key); return; }
    const map = {
      topicCodes: () => formApi.setField('topicCodes', [...new Set([...(formApi.getField('topicCodes') ?? []), ...(r.topicSuggestions ?? []).map((t) => t.code)])]),
      anchorIds: () => formApi.setField('anchorIds', [...new Set([...(formApi.getField('anchorIds') ?? []), ...(r.anchorSuggestions ?? []).map((a) => a.code)])]),
      role: () => formApi.setField('role', r.roleSuggestion),
      relation: () => { formApi.setField('relation', r.relationSuggestion?.value ?? ''); if (r.relationSuggestion?.note && !formApi.getField('relationNote')) formApi.setField('relationNote', r.relationSuggestion.note); },
      overview: () => formApi.setField('overview', r.overview),
      keyFindings: () => formApi.setField('keyFindings', r.keyFindings),
      limitations: () => formApi.setField('limitations', r.limitations),
      keywords: () => formApi.setField('keywords', r.keywords),
    };
    map[key]?.();
  };

  const stops = [
    delegate(host, 'click', '[data-action="start"]', () => start()),
    delegate(host, 'click', '[data-action="connect"]', () => start({ interactive: true })),
    delegate(host, 'click', '[data-action="cancel"]', () => controller?.abort()),
    delegate(host, 'click', '[data-action="discard"]', () => { store.remove('prereads', paper.id).catch((e) => { state.error = `지우지 못했습니다: ${e.message}`; draw(); }); }),
    delegate(host, 'click', '[data-apply]', (_e, b) => { applyKey(b.dataset.apply); draw(); }),
    delegate(host, 'click', '[data-apply-biblio]', (_e, b) => { applyBiblio(state.biblio?.data?.bibliography ?? {}, b.dataset.applyBiblio); draw(); }),
    delegate(host, 'click', '[data-action="biblio"]', () => runBiblio({ interactive: state.needsConnect })),
    delegate(host, 'click', '[data-action="biblio-discard"]', () => { state.biblio = null; saveResult(paper.id, null, 'biblio'); draw(); }),
    delegate(host, 'click', '[data-action="biblio-fill-empty"]', () => {
      const b = state.biblio?.data?.bibliography ?? {};
      for (const key of BIBLIO_KEYS) {
        if (key === 'language') continue; // 언어는 기본값이 있어 "비었다"고 볼 수 없다. 손으로 고른다
        const v = formApi.getField(key);
        const empty = Array.isArray(v) ? v.length === 0 : !v;
        const suggested = biblioValue(b, key);
        if (empty && (Array.isArray(suggested) ? suggested.length : suggested)) applyBiblio(b, key);
      }
      draw();
    }),
    delegate(host, 'click', '[data-action="fill-empty"]', () => {
      const r = saved()?.data;
      if (!r) return;
      const empty = (key) => { const v = formApi.getField(key); return Array.isArray(v) ? v.length === 0 : !v; };
      for (const key of ['topicCodes', 'role', 'relation', 'overview', 'keyFindings', 'limitations', 'anchorIds', 'keywords', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi']) {
        if (empty(key)) applyKey(key);
      }
      draw();
    }),
  ];

  // PDF를 올리거나 고른 직후: 제목이 없거나 "(제목 확인 필요)"면 서지를 저절로 읽는다.
  const onFileAdded = (e) => {
    if (e.detail?.paperId !== paper.id) return;
    const title = String(formApi.getField('title') ?? '');
    if (!title || title.startsWith('(제목')) runBiblio({ fileId: e.detail.fileId });
  };
  document.addEventListener('paperwork:file-added', onFileAdded);

  draw();
  const unsubscribe = store.subscribe(() => { if (state.phase === 'idle' || state.phase === 'done') draw(); });
  return () => { controller?.abort(); stopTimer(); unsubscribe(); for (const s of stops) s(); document.removeEventListener('paperwork:file-added', onFileAdded); };
}
