/**
 * 참고문헌 따라가기. 읽다가 고른 인용 문장이 가리키는 논문을 AI가 웹에서 찾아 준다. (docs/앱-청사진.md 11절 3번)
 *
 * 고른 문장, 앞뒤 문맥, 읽고 있는 논문의 서지, 그리고 PDF 뒤쪽의 참고문헌 목록을 서버에 보낸다.
 * 서버는 웹 검색 도구로 서지를 확인해 돌려준다. 결과에서 할 수 있는 일은 둘이다.
 *  - 논문 목록에 넣기: 새 논문을 "존재 확인"(확신이 낮으면 "기억 후보") 상태로 만든다. 같은 DOI나 제목이 있으면 넣지 않고 그쪽을 연다.
 *  - 할 일로 남기기: 지금 논문의 기록에 "할 일" 메모를 남긴다. 나중에 따라갈 것만 적어 두고 넘어갈 때.
 *
 * 결과는 고른 문장에 붙어 있다. 다른 문장을 고르면 비운다.
 */

import { AiError, estimateCost, streamAi } from '../../data/ai.js';
import { validateNote } from '../../data/notes.js';
import { emptyPaper } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { inTextAuthors } from '../../lib/apa.js';
import { PDF_SELECTION_KIND } from '../../lib/pdf-locator.js';
import { delegate, esc, render } from '../../ui/dom.js';

const FOUND_LABEL = { yes: ['확인함', 'ok'], partial: ['일부만 확인', 'warn'], no: ['못 찾음', 'bad'] };

function normTitle(s) {
  return String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** 이미 목록에 있는 같은 논문. DOI가 같거나 제목이 같으면 같은 것으로 본다. */
function findExisting(b) {
  const doi = (b.doi ?? '').toLowerCase();
  const title = normTitle(b.title);
  return store.all('papers').find((p) => (doi && (p.doi ?? '').toLowerCase() === doi) || (title && normTitle(p.title) === title)) ?? null;
}

function authorsText(list) {
  return (list ?? []).filter((a) => a.family).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join('; ');
}

/** 원문을 찾아볼 곳. 모델이 준 주소 말고도, 제목으로 여는 검색 주소를 덧붙인다. */
function searchLinks(b) {
  const q = encodeURIComponent(b.title ?? '');
  if (!q) return [];
  const links = [{ label: 'Google Scholar', url: `https://scholar.google.com/scholar?q=${q}` }];
  if (b.language === 'ko') {
    links.push({ label: 'RISS', url: `https://www.riss.kr/search/Search.do?query=${q}` });
    links.push({ label: 'DBpia', url: `https://www.dbpia.co.kr/search/topSearch?query=${q}` });
  } else {
    links.push({ label: 'ERIC', url: `https://eric.ed.gov/?q=${q}` });
  }
  return links;
}

/**
 * @param {{ paper: object, file: object, getReferenceText: () => Promise<{text: string, range: string}|null> }} deps
 */
export function createReferenceFinder({ paper, file, getReferenceText }) {
  const state = { forText: '', phase: 'idle', note: '', result: null, error: '', added: null, todoSaved: false };
  let host = null;
  let selection = null;
  let controller = null;
  let off = null;

  function reset() {
    controller?.abort();
    Object.assign(state, { forText: '', phase: 'idle', note: '', result: null, error: '', added: null, todoSaved: false });
  }

  function draw() {
    if (!host) return;
    if (state.phase === 'idle') {
      render(host, `<div class="ref-start"><button type="button" class="small" data-ref="start">참고문헌 찾기 <span class="muted">AI</span></button>
        <span class="muted small">이 문장이 인용한 논문의 서지와 원문 구할 곳을 찾습니다.</span></div>`);
      return;
    }
    if (state.phase === 'running') {
      render(host, `<div class="preread-progress"><span class="spinner"></span><span>${esc(state.note || '참고문헌 목록을 읽는 중…')}</span>
        <button type="button" class="small" data-ref="cancel">취소</button></div>`);
      return;
    }
    if (state.phase === 'error') {
      render(host, `<p class="small tag bad">${esc(state.error)}</p><button type="button" class="small" data-ref="start">다시 찾기</button>`);
      return;
    }
    const r = state.result;
    const b = r.data.bibliography ?? {};
    const [foundText, foundClass] = FOUND_LABEL[r.data.found] ?? FOUND_LABEL.no;
    const existing = findExisting(b);
    const u = r.usage;
    const bits = [
      b.journal, [b.volume && `${b.volume}권`, b.issue && `${b.issue}호`].filter(Boolean).join(' '), b.pages && `${b.pages}쪽`,
    ].filter(Boolean).join(', ');
    render(host, `
      <div class="ref-card">
        <div class="ref-head"><strong>찾은 논문</strong> <span class="tag ${foundClass}">${foundText}</span>
          <button type="button" class="link small" data-ref="start">다시 찾기</button></div>
        ${b.title ? `<p class="ref-title">${esc(b.title)}</p>` : '<p class="muted small">서지를 찾지 못했습니다.</p>'}
        ${authorsText(b.authors) ? `<p class="small">${esc(authorsText(b.authors))}${b.year ? ` (${b.year})` : ''}</p>` : ''}
        ${bits ? `<p class="small muted">${esc(bits)}</p>` : ''}
        ${b.doi ? `<p class="small"><a href="https://doi.org/${esc(b.doi)}" target="_blank" rel="noopener">doi.org/${esc(b.doi)}</a></p>` : ''}
        ${r.data.note ? `<p class="ref-note small">${esc(r.data.note)}</p>` : ''}
        ${(r.data.sources?.length || b.title) ? `<p class="small"><span class="muted">원문 찾을 곳</span> ${[...(r.data.sources ?? []), ...searchLinks(b)]
          .map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join(' · ')}</p>` : ''}
        ${b.title ? `
        <div class="form-actions compact">
          ${state.added ? `<span class="small tag ok">목록에 넣었습니다.</span> <a href="#/papers/${esc(state.added)}" class="small">열기 →</a>`
            : existing ? `<span class="small tag warn">이미 목록에 있습니다.</span> <a href="#/papers/${esc(existing.id)}" class="small">열기 →</a>`
            : `<button type="button" class="primary small" data-ref="add">논문 목록에 넣기</button>`}
          ${state.todoSaved ? `<span class="small tag ok">할 일을 남겼습니다.</span>` : `<button type="button" class="small" data-ref="todo">할 일로 남기기</button>`}
        </div>` : ''}
        ${u ? `<p class="small muted ref-cost">입력 ${u.input} · 출력 ${u.output} 토큰 · 검색 ${u.searches ?? 0}회 · 약 $${estimateCost(u, r.model).toFixed(3)}</p>` : ''}
      </div>`);
  }

  async function start() {
    if (!selection) return;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    Object.assign(state, { phase: 'running', note: '', result: null, error: '', added: null, todoSaved: false });
    draw();
    try {
      const refs = await getReferenceText().catch(() => null);
      if (signal.aborted) return;
      state.note = '찾는 중…'; draw();
      const result = await streamAi({
        kind: 'reference',
        citing: { title: paper.title, authors: authorsText(paper.authors), year: paper.year, journal: paper.journal },
        selectedText: selection.selectedText,
        contextBefore: selection.contextBefore ?? '',
        contextAfter: selection.contextAfter ?? '',
        page: selection.page,
        referenceText: refs?.text ?? '',
        referencePages: refs?.range ?? '',
      }, (_text, event) => { if (event?.note) { state.note = event.note; draw(); } }, signal);
      if (signal.aborted) return;
      if (!result.data) throw new AiError('답을 받지 못했습니다.');
      state.result = { data: result.data, usage: result.usage, model: result.model };
      state.phase = 'done';
    } catch (error) {
      if (signal.aborted) return;
      state.phase = 'error';
      state.error = error instanceof AiError ? error.message : `찾지 못했습니다: ${error.message}`;
    }
    draw();
  }

  async function addPaper() {
    const b = state.result?.data?.bibliography;
    if (!b?.title) return;
    const quote = selection.selectedText.length > 140 ? `${selection.selectedText.slice(0, 140)}…` : selection.selectedText;
    const saved = await store.save('papers', {
      ...emptyPaper(),
      title: b.title,
      authors: (b.authors ?? []).filter((a) => a.family).map((a) => ({ family: a.family, given: a.given ?? '' })),
      year: Number.isInteger(b.year) ? b.year : null,
      journal: b.journal ?? '', volume: b.volume ?? '', issue: b.issue ?? '', pages: b.pages ?? '',
      doi: b.doi || null,
      url: state.result.data.sources?.[0]?.url ?? '',
      language: b.language === 'ko' ? 'ko' : 'en',
      origin: b.language === 'ko' ? 'domestic' : 'foreign',
      status: state.result.data.found === 'yes' ? 'found' : 'remembered',
      memo: `${inTextAuthors(paper)}${paper.year ? ` (${paper.year})` : ''} ${selection.page}쪽에서 인용됨: "${quote}"`,
    });
    state.added = saved.id;
    draw();
  }

  async function saveTodo() {
    const b = state.result?.data?.bibliography;
    if (!b?.title) return;
    const who = authorsText(b.authors).split(';')[0] || b.title;
    const { note, errors } = validateNote({
      paperId: paper.id,
      type: 'todo',
      originalText: selection.selectedText,
      translation: '',
      content: `참고문헌 따라가기: ${who}${b.year ? ` (${b.year})` : ''}. ${b.title}${b.doi ? ` · doi:${b.doi}` : ''}`,
      locator: {
        kind: PDF_SELECTION_KIND, fileId: file.id, page: selection.page,
        ...(selection.endPage ? { endPage: selection.endPage } : {}),
        selectedText: selection.selectedText, contextBefore: selection.contextBefore, contextAfter: selection.contextAfter,
        rects: selection.rects, fileChecksum: file.checksum ?? null,
      },
    });
    if (errors.length) { state.error = errors.join(' '); return; }
    await store.save('notes', note);
    state.todoSaved = true;
    draw();
  }

  return {
    /** 고른 문장의 폼이 그려진 뒤 부른다. 다른 문장이면 상태를 비운다. */
    mount(el, sel) {
      if (sel.selectedText !== state.forText) { reset(); state.forText = sel.selectedText; }
      selection = sel;
      host = el;
      off?.();
      off = delegate(host, 'click', '[data-ref]', (_e, b) => {
        const action = b.dataset.ref;
        if (action === 'start') start();
        if (action === 'cancel') { controller?.abort(); state.phase = 'idle'; draw(); }
        if (action === 'add') addPaper();
        if (action === 'todo') saveTodo();
      });
      draw();
    },
    unmount() { off?.(); off = null; host = null; },
    dispose() { reset(); off?.(); off = null; host = null; },
  };
}
