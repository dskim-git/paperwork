/**
 * 읽기 작업대. (docs/앱-청사진.md 3.3절)
 *
 * 왼쪽 PDF, 오른쪽 탭 셋(메모 · 기록 · 논문). 가운데를 끌어 너비를 바꾸고 브라우저에 기억한다.
 * 좁은 화면(아이패드 세로)에서는 나누지 않고 PDF/메모 탭으로 바꾼다.
 *
 * 문장을 드래그하면 `메모` 탭으로 저절로 넘어간다. 드래그는 "이 문장으로 무언가 하겠다"는 뜻이다.
 *
 * 오른쪽 맨 위에는 "이 논문에서 볼 것"(2026-12-19)이 있다. 이 논문에 붙은 주제 번호마다 그 주제의 질문과,
 * 후보에서 넣을 때 적힌 "왜 이 논문"(topicNotes)을 보인다. 읽는 동안 어느 주제의 눈으로 읽어야 하는지 잊지 않게.
 * 접으면 번호만 한 줄로 남고, 접힌 상태는 브라우저에 기억한다.
 *
 * 고른 문장은 기본적으로 고칠 수 없다. 인용은 원문 그대로여야 한다. 다만 드래그가 잘못 집은
 * 띄어쓰기와 마침표를 다듬는 길은 열어 둔다(눌러야 열린다). 다듬어도 집은 그대로는
 * locator.selectedText에 남는다. 그것이 안전망이다.
 */

import { currentQuery } from '../../app/router.js';
import { downloadFile, fileMeta, NeedsConnect, requestToken } from '../../data/drive.js';
import { getCachedFile, putCachedFile } from '../../data/file-cache.js';
import { NOTE_TYPES, noteTypeLabel, validateNote } from '../../data/notes.js';
import { PAPER_STATUSES } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { inTextAuthors } from '../../lib/apa.js';
import {
  PDF_PAGE_KIND, PDF_SELECTION_KIND, describeLocatorPages, joinSelectedText, isSelectionLocator,
} from '../../lib/pdf-locator.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { evidenceFormHtml, readEvidenceForm, saveEvidence } from '../claims/evidence.js';
import { bindOpinions, opinionBoxHtml, opinionButtonHtml, opinionExtrasHtml } from '../papers/ai-opinion.js';
import { createReferenceFinder } from './ai-reference.js';
import { extractReferenceSection } from './pdf-text.js';
import { createPdfViewer, MAX_SCALE, MIN_SCALE } from './pdf-viewer.js';
import { readSelection } from './selection.js';

const SPLIT_KEY = 'paperwork.readerSplit';
const FOCUS_KEY = 'paperwork.readerFocusOpen';
const QUESTION_LABEL = { I: '확보할 근거', A: '확인할 질문', B: '가져올 핵심', M: '문헌에서 확보할 것' };
const NARROW = 820;

export function readerView(params, outlet) {
  const paper = store.byId('papers', params.id);
  if (!paper) {
    render(outlet, `<p class="empty">그런 논문이 없습니다. <a href="#/papers">목록으로</a></p>`);
    return;
  }

  const files = store.where('paperFiles', (f) => f.paperId === paper.id).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const query = currentQuery();
  const file = files.find((f) => f.id === query.get('file')) ?? files[0] ?? null;

  if (!file) {
    render(outlet, `
      <h1>읽기</h1>
      <p class="empty">이 논문에 PDF가 없습니다. <a href="#/papers/${esc(paper.id)}">논문 화면</a>에서 올리거나 드라이브에서 고르세요.</p>`);
    return;
  }

  outlet.classList.add('fill');
  let disposed = false; // 화면을 떠난 뒤 늦게 끝난 비동기 작업이 DOM과 저장소를 건드리지 않게
  const cleanups = [() => { disposed = true; outlet.classList.remove('fill'); }];

  render(outlet, `
    <div class="reader">
      <div class="reader-toolbar">
        <a href="#/papers/${esc(paper.id)}" class="reader-back" title="논문으로">←</a>
        <span class="reader-title" title="${esc(paper.title)}">${esc(inTextAuthors(paper))}${paper.year ? ` (${paper.year})` : ''}</span>
        ${files.length > 1 ? `<select id="file-select" class="small">${files.map((f) => `<option value="${esc(f.id)}" ${f.id === file.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>` : ''}
        <span class="reader-pages"><input id="page-input" type="number" min="1" value="1" inputmode="numeric" /> / <span id="page-count">?</span></span>
        <span class="reader-zoom">
          <button type="button" data-zoom="out" title="작게">−</button>
          <span id="zoom-label">100%</span>
          <button type="button" data-zoom="in" title="크게">+</button>
          <button type="button" data-zoom="fit" title="너비 맞춤">맞춤</button>
        </span>
        <span class="reader-mobile-tabs">
          <button type="button" data-side="left" class="active">PDF</button>
          <button type="button" data-side="right">메모</button>
        </span>
      </div>
      <div class="reader-body">
        <div class="reader-left"><div class="pdf-scroll" id="pdf-scroll"><div class="pdf-status" id="pdf-status">PDF를 여는 중…</div></div></div>
        <div class="reader-divider" id="divider" title="끌어서 너비 바꾸기"></div>
        <div class="reader-right">
          <div id="reader-focus"></div>
          <div class="panel-tabs">
            <button type="button" data-tab="note" class="active">메모</button>
            <button type="button" data-tab="notes">기록 <span id="notes-count" class="muted"></span></button>
            <button type="button" data-tab="paper">논문</button>
          </div>
          <div class="panel-body" id="panel-note"></div>
          <div class="panel-body" id="panel-notes" hidden></div>
          <div class="panel-body" id="panel-paper" hidden></div>
        </div>
      </div>
    </div>
  `);

  const root = outlet.querySelector('.reader');
  const body = root.querySelector('.reader-body');
  const scrollEl = root.querySelector('#pdf-scroll');
  const status = root.querySelector('#pdf-status');
  const pageInput = root.querySelector('#page-input');
  const pageCount = root.querySelector('#page-count');
  const zoomLabel = root.querySelector('#zoom-label');
  const panels = { note: root.querySelector('#panel-note'), notes: root.querySelector('#panel-notes'), paper: root.querySelector('#panel-paper') };
  const notesCount = root.querySelector('#notes-count');

  // ── 분할 너비 ────────────────────────────────────────────────────────────
  const savedSplit = Number(localStorage.getItem(SPLIT_KEY));
  if (savedSplit >= 25 && savedSplit <= 80) body.style.setProperty('--left', `${savedSplit}%`);
  const divider = root.querySelector('#divider');
  divider.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    const rect = body.getBoundingClientRect();
    const move = (ev) => {
      const pct = Math.min(80, Math.max(25, ((ev.clientX - rect.left) / rect.width) * 100));
      body.style.setProperty('--left', `${pct}%`);
    };
    const up = () => {
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', up);
      const pct = parseFloat(body.style.getPropertyValue('--left'));
      if (pct) localStorage.setItem(SPLIT_KEY, String(Math.round(pct)));
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
  });

  // ── 좁은 화면 탭 ─────────────────────────────────────────────────────────
  const showSide = (side) => {
    body.dataset.side = side;
    root.querySelectorAll('.reader-mobile-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.side === side));
  };
  showSide('left');
  cleanups.push(delegate(root, 'click', '.reader-mobile-tabs button', (_e, b) => showSide(b.dataset.side)));

  // ── 오른쪽 탭 ────────────────────────────────────────────────────────────
  const showTab = (tab) => {
    for (const [name, el] of Object.entries(panels)) el.hidden = name !== tab;
    root.querySelectorAll('.panel-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  };
  cleanups.push(delegate(root, 'click', '.panel-tabs button', (_e, b) => showTab(b.dataset.tab)));

  // ── 뷰어 ─────────────────────────────────────────────────────────────────
  let saveTimer = null;
  const rememberPosition = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (disposed || viewer.pageCount === 0) return;
      store.save('paperFiles', { id: file.id, lastPage: viewer.currentPage, lastScale: viewer.scale }).catch(() => {});
    }, 1500);
  };

  const viewer = createPdfViewer(scrollEl, {
    onPageChange: (page) => { pageInput.value = String(page); rememberPosition(); drawPageMemoHeader(); },
    onScaleChange: (scale) => { zoomLabel.textContent = `${Math.round(scale * 100)}%`; rememberPosition(); },
  });
  cleanups.push(() => { clearTimeout(saveTimer); viewer.destroy(); });

  pageInput.addEventListener('change', () => {
    const n = Number(pageInput.value);
    if (n >= 1 && n <= viewer.pageCount) viewer.goTo(n);
  });
  cleanups.push(delegate(root, 'click', '[data-zoom]', (_e, b) => {
    const kind = b.dataset.zoom;
    if (kind === 'fit') viewer.setScale('fit');
    else viewer.setScale(viewer.scale * (kind === 'in' ? 1.2 : 1 / 1.2));
  }));
  const onKey = (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { viewer.goTo(Math.min(viewer.pageCount, viewer.currentPage + 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { viewer.goTo(Math.max(1, viewer.currentPage - 1)); e.preventDefault(); }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  const fileSelect = root.querySelector('#file-select');
  fileSelect?.addEventListener('change', () => { location.hash = `#/read/${paper.id}?file=${fileSelect.value}`; });

  let pdfBytes = null; // 참고문헌 따라가기가 뒤쪽 쪽을 다시 읽을 때 쓴다
  async function openPdf({ interactive = false } = {}) {
    try {
      let cached = await getCachedFile(file.driveId);
      let bytes = cached?.bytes ?? null;

      if (!bytes || (file.checksum && cached.checksum && cached.checksum !== file.checksum)) {
        status.textContent = '드라이브에서 내려받는 중…';
        if (interactive) await requestToken({ interactive: true });
        const meta = await fileMeta(file.driveId);
        bytes = await downloadFile(file.driveId);
        await putCachedFile(file.driveId, bytes, meta.checksum);
        if (meta.checksum && file.checksum && meta.checksum !== file.checksum) {
          flash(`드라이브의 파일이 바뀌었습니다. 예전 기록의 위치가 달라졌을 수 있습니다.`);
        }
        if (meta.checksum !== file.checksum || meta.size !== file.size) {
          store.save('paperFiles', { id: file.id, checksum: meta.checksum, size: meta.size, name: meta.name }).catch(() => {});
        }
      }

      if (disposed) return;
      pdfBytes = bytes;
      status.textContent = 'PDF를 그리는 중…';
      await viewer.load(bytes.slice(0), { page: file.lastPage ?? 1, scale: file.lastScale ?? null });
      if (disposed) return;
      status.remove();
      pageCount.textContent = String(viewer.pageCount);
      pageInput.max = String(viewer.pageCount);
      pageInput.value = String(viewer.currentPage);
      drawPageMemoHeader();
    } catch (error) {
      if (disposed) return;
      if (error instanceof NeedsConnect) {
        status.innerHTML = `<p>이 PDF는 아직 이 기기에 없습니다. 드라이브에서 가져오려면 연결이 필요합니다.</p><button type="button" class="primary" id="connect-drive">드라이브 연결</button>`;
        status.querySelector('#connect-drive').addEventListener('click', () => openPdf({ interactive: true }));
        return;
      }
      status.innerHTML = `<p class="tag bad">PDF를 열지 못했습니다: ${esc(error.message)}</p>`;
    }
  }

  // ── 참고문헌 따라가기(AI) ─────────────────────────────────────────────────
  let referencePromise = null; // 참고문헌 구간은 파일마다 한 번만 뽑는다
  const refFinder = createReferenceFinder({
    paper, file,
    getReferenceText: () => {
      if (!pdfBytes) return Promise.resolve(null);
      referencePromise ??= extractReferenceSection(pdfBytes.slice(0))
        .then((r) => ({ text: r.text, range: `${r.fromPage}~${r.toPage}쪽${r.found ? '' : '(제목 못 찾아 마지막 쪽들)'}` }))
        .catch((error) => { referencePromise = null; throw error; }); // 실패는 기억하지 않는다. 다음에 다시 해 본다
      return referencePromise;
    },
  });
  cleanups.push(() => refFinder.dispose());

  // ── 메모 탭: 고른 문장 / 쪽 메모 ─────────────────────────────────────────
  let selection = null; // readSelection()의 결과
  let pendingHead = null; // 쪽을 넘어 이어 붙일 앞 조각
  let editingOriginal = false;

  function flash(text, extraHtml = '') {
    const el = root.querySelector('#note-flash');
    if (el) { el.innerHTML = `${esc(text)} ${extraHtml}`; el.hidden = false; setTimeout(() => { el.hidden = true; }, extraHtml ? 8000 : 4000); }
  }

  function drawPageMemoHeader() {
    const el = panels.note.querySelector('[data-page-label]');
    if (el) el.textContent = `${viewer.currentPage}쪽`;
  }

  function noteTypeOptions(selected, { needOriginal }) {
    return NOTE_TYPES
      .filter((t) => (needOriginal ? true : !t.needsOriginal))
      .map((t) => `<option value="${t.value}" ${t.value === selected ? 'selected' : ''}>${t.label}</option>`).join('');
  }

  function drawNotePanel() {
    if (selection) {
      const merged = pendingHead
        ? { ...pendingHead, selectedText: joinSelectedText(pendingHead.selectedText, selection.selectedText), endPage: selection.page, contextAfter: selection.contextAfter }
        : selection;
      render(panels.note, `
        <form id="note-form" class="note-form">
          <div class="note-head">
            <strong>고른 문장</strong> <span class="muted small">${esc(describeLocatorPages(merged))}${pendingHead ? ' · 앞 조각과 이어 붙임' : ''}</span>
            <button type="button" class="link small" data-action="tidy">${editingOriginal ? '다듬기 닫기' : '다듬기'}</button>
          </div>
          <textarea name="originalText" class="note-original" rows="5" ${editingOriginal ? '' : 'readonly'}>${esc(merged.selectedText)}</textarea>
          ${editingOriginal ? `<p class="small muted">드래그가 잘못 집은 띄어쓰기와 마침표만 고칩니다. 집은 그대로는 따로 남습니다.</p>` : ''}
          <div class="field-row">
            <div class="field"><label>유형</label><select name="type">${noteTypeOptions('quote', { needOriginal: true })}</select></div>
            <div class="field grow"><label>옮긴 글 <span class="muted">(선택)</span></label><textarea name="translation" rows="2" placeholder="한국어로 옮긴 글"></textarea></div>
          </div>
          <div class="field"><label>내 메모 <span class="muted">(선택)</span></label><textarea name="content" rows="3" placeholder="이 문장으로 할 말"></textarea></div>
          <div class="form-actions compact">
            <button type="submit" class="primary">저장 <span class="muted small">Ctrl+Enter</span></button>
            ${pendingHead ? `<button type="button" data-action="unjoin">잇기 취소</button>` : `<button type="button" data-action="join" title="쪽 끝에서 끊긴 문장을 다음 쪽 조각과 이을 때">다음 조각과 잇기</button>`}
            <button type="button" data-action="clear">선택 해제</button>
            <span id="note-flash" class="small tag ok" hidden></span>
          </div>
        </form>
        <div id="ref-host" class="ref-host"></div>
      `);
      refFinder.mount(panels.note.querySelector('#ref-host'), merged);
      return;
    }
    refFinder.unmount();

    render(panels.note, `
      <form id="note-form" class="note-form">
        <div class="note-head"><strong><span data-page-label>${viewer.currentPage}쪽</span>에 메모</strong>
          <span class="muted small">문장을 드래그하면 인용으로 남길 수 있습니다.</span></div>
        ${pendingHead ? `<p class="small tag warn">앞 조각(${esc(describeLocatorPages(pendingHead))})을 들고 있습니다. 다음 쪽에서 이어질 문장을 드래그하세요. <button type="button" class="link" data-action="unjoin">취소</button></p>` : ''}
        <div class="field"><label>유형</label><select name="type">${noteTypeOptions('interpretation', { needOriginal: false })}</select></div>
        <div class="field"><label>내 메모</label><textarea name="content" rows="5" placeholder="이 쪽을 읽고 든 생각, 질문, 할 일"></textarea></div>
        <div class="form-actions compact">
          <button type="submit" class="primary">저장 <span class="muted small">Ctrl+Enter</span></button>
          <span id="note-flash" class="small tag ok" hidden></span>
        </div>
      </form>
    `);
  }

  async function saveNote(form) {
    const data = new FormData(form);
    const base = {
      paperId: paper.id,
      type: String(data.get('type') ?? ''),
      originalText: String(data.get('originalText') ?? ''),
      translation: String(data.get('translation') ?? ''),
      content: String(data.get('content') ?? ''),
    };

    let locator;
    if (selection) {
      const merged = pendingHead
        ? { ...pendingHead, endPage: selection.page, contextAfter: selection.contextAfter, selectedText: joinSelectedText(pendingHead.selectedText, selection.selectedText) }
        : selection;
      locator = {
        kind: PDF_SELECTION_KIND,
        fileId: file.id,
        page: merged.page,
        ...(merged.endPage ? { endPage: merged.endPage } : {}),
        selectedText: merged.selectedText, // 집은 그대로. 다듬은 것은 originalText에 간다.
        contextBefore: merged.contextBefore,
        contextAfter: merged.contextAfter,
        rects: merged.rects,
        fileChecksum: file.checksum ?? null,
      };
    } else {
      locator = { kind: PDF_PAGE_KIND, fileId: file.id, page: viewer.currentPage, fileChecksum: file.checksum ?? null };
      base.originalText = '';
      base.translation = '';
    }

    const { note, errors } = validateNote({ ...base, locator });
    if (errors.length) { flash(errors.join(' ')); return; }
    const saved = await store.save('notes', note);
    lastSavedNoteId = saved.id;
    selection = null;
    pendingHead = null;
    editingOriginal = false;
    window.getSelection()?.removeAllRanges();
    drawNotePanel();
    // 저장한 기록을 바로 주장에 이을 수 있게 한다(3.4절 "근거 연결(기록에서 바로)").
    flash('저장했습니다.', `<button type="button" class="link small" data-action="link-last">주장에 잇기 →</button>`);
  }
  let lastSavedNoteId = null;

  cleanups.push(delegate(panels.note, 'submit', '#note-form', (e, form) => { e.preventDefault(); saveNote(form); }));
  cleanups.push(delegate(panels.note, 'keydown', '#note-form', (e, form) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveNote(form); }
  }));
  cleanups.push(delegate(panels.note, 'click', '[data-action]', (_e, b) => {
    const action = b.dataset.action;
    if (action === 'tidy') { editingOriginal = !editingOriginal; drawNotePanel(); }
    if (action === 'clear') { selection = null; editingOriginal = false; window.getSelection()?.removeAllRanges(); drawNotePanel(); }
    if (action === 'join') { pendingHead = selection; selection = null; window.getSelection()?.removeAllRanges(); drawNotePanel(); }
    if (action === 'unjoin') { pendingHead = null; drawNotePanel(); }
    if (action === 'link-last' && lastSavedNoteId) { linking = lastSavedNoteId; drawNotesPanel(); showTab('notes'); }
  }));

  // 선택이 바뀌면 읽는다. 끌어 선택하는 동안 수없이 오므로 잠시 기다렸다가 한 번만.
  let selectionTimer = null;
  const onSelectionChange = () => {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const next = readSelection(scrollEl);
      if (!next) return; // 비었으면 그대로 둔다. 패널 안을 누를 때 선택이 풀려도 고른 문장이 남아야 한다.
      selection = next;
      editingOriginal = false;
      drawNotePanel();
      showTab('note');
      if (window.innerWidth <= NARROW) {
        // 좁은 화면에서는 PDF 위에 뜨는 작은 단추로 넘어가게 한다.
        showJumpButton();
      }
    }, 250);
  };
  document.addEventListener('selectionchange', onSelectionChange);
  cleanups.push(() => { clearTimeout(selectionTimer); document.removeEventListener('selectionchange', onSelectionChange); });

  function showJumpButton() {
    let b = root.querySelector('#jump-to-note');
    if (!b) {
      b = document.createElement('button');
      b.id = 'jump-to-note';
      b.type = 'button';
      b.className = 'primary jump-note';
      b.textContent = '고른 문장 기록하기 →';
      b.addEventListener('click', () => { showSide('right'); b.remove(); });
      root.querySelector('.reader-left').appendChild(b);
    }
  }

  // ── 기록 탭 ──────────────────────────────────────────────────────────────
  let armedDelete = null;
  let linking = null; // 주장에 잇는 중인 기록 id. 폼이 열려 있는 동안은 다시 그리지 않는다
  function drawNotesPanel() {
    const notes = store.where('notes', (n) => n.paperId === paper.id)
      .sort((a, b) => (a.locator?.page ?? 0) - (b.locator?.page ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    notesCount.textContent = notes.length ? String(notes.length) : '';
    if (notes.length === 0) {
      render(panels.notes, `<p class="empty">아직 기록이 없습니다. 문장을 드래그하거나 메모 탭에서 적으세요.</p>`);
      return;
    }
    const claimChips = (n) => {
      const claims = (n.claimIds ?? []).map((id) => store.byId('claims', id)).filter(Boolean);
      if (!claims.length) return '';
      return `<div class="note-claims"><span class="muted small">이 기록이 받치는 ${claims.some((c) => c.kind === 'question') ? '질문·주장' : '주장'}:</span> ${claims.map((c) => `<a class="chip" href="#/claims" title="주장과 근거 화면으로">${c.kind === 'question' ? '? ' : ''}${esc(c.text)}</a>`).join('')}</div>`;
    };
    render(panels.notes, `<ul class="note-list">${notes.map((n) => `
      <li class="note-item" data-id="${esc(n.id)}">
        <div class="note-meta">
          <span class="tag">${esc(noteTypeLabel(n.type))}</span>
          ${n.locator?.page ? `<button type="button" class="link small" data-goto="${esc(n.id)}">${esc(describeLocatorPages(n.locator))}${n.locator.fileId !== file.id ? ' (다른 파일)' : ''}</button>` : ''}
          <button type="button" class="link small" data-link="${esc(n.id)}">주장에 잇기</button>
          <button type="button" class="link small muted" data-delete="${esc(n.id)}">${armedDelete === n.id ? '정말 지우기' : '지우기'}</button>
        </div>
        ${n.originalText ? `<blockquote class="note-original-q">${esc(n.originalText)}</blockquote>` : ''}
        ${n.translation ? `<p class="note-translation"><span class="muted small">옮긴 글</span> ${esc(n.translation)}</p>` : ''}
        ${n.content ? `<p class="note-content">${esc(n.content)}</p>` : ''}
        ${claimChips(n)}
        ${linking === n.id ? (store.all('claims').length
          ? evidenceFormHtml({ draft: { paperId: paper.id, noteId: n.id }, fixed: { paper: true, note: true }, formId: 'ev-form-note' })
          : `<p class="small tag warn">아직 주장이 없습니다. <a href="#/claims">주장과 근거</a>에서 먼저 적으세요. <button type="button" class="link small" data-evidence-cancel>닫기</button></p>`) : ''}
      </li>`).join('')}</ul>`);
    if (linking) panels.notes.querySelector('.evidence-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  cleanups.push(delegate(panels.notes, 'click', '[data-link]', (_e, b) => { linking = linking === b.dataset.link ? null : b.dataset.link; drawNotesPanel(); }));
  cleanups.push(delegate(panels.notes, 'click', '[data-evidence-cancel]', () => { linking = null; drawNotesPanel(); }));
  async function submitEvidence(form) {
    const noteId = form.closest('.note-item')?.dataset.id;
    const { evidence, errors } = readEvidenceForm(form, { paperId: paper.id, noteId });
    const msg = form.querySelector('[data-evidence-message]');
    if (errors.length) { msg.textContent = errors.join(' '); msg.className = 'small tag bad'; return; }
    msg.textContent = '넣는 중…'; msg.className = 'small muted';
    try {
      await saveEvidence(evidence);
      linking = null;
      drawNotesPanel();
    } catch (error) {
      msg.textContent = `넣지 못했습니다: ${error.message}`; msg.className = 'small tag bad';
    }
  }
  cleanups.push(delegate(panels.notes, 'submit', '.evidence-form', (e, form) => { e.preventDefault(); submitEvidence(form); }));
  cleanups.push(delegate(panels.notes, 'keydown', '.evidence-form', (e, form) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submitEvidence(form); }
  }));
  cleanups.push(delegate(panels.notes, 'click', '[data-goto]', (_e, b) => {
    const note = store.byId('notes', b.dataset.goto);
    if (!note?.locator) return;
    if (note.locator.fileId !== file.id) { location.hash = `#/read/${paper.id}?file=${note.locator.fileId}`; return; }
    if (isSelectionLocator(note.locator)) viewer.highlight(note.locator);
    else { viewer.clearHighlight(); viewer.goTo(note.locator.page); }
    if (window.innerWidth <= NARROW) showSide('left');
  }));
  cleanups.push(delegate(panels.notes, 'click', '[data-delete]', async (_e, b) => {
    const id = b.dataset.delete;
    if (armedDelete !== id) { armedDelete = id; drawNotesPanel(); setTimeout(() => { if (armedDelete === id) { armedDelete = null; drawNotesPanel(); } }, 4000); return; }
    armedDelete = null;
    await store.remove('notes', id);
  }));

  // ── 이 논문에서 볼 것: 주제 번호마다 질문과 "왜 이 논문" ──────────────────────
  const focusHost = root.querySelector('#reader-focus');
  function drawFocus() {
    const p = store.byId('papers', paper.id) ?? paper;
    const codes = p.topicCodes ?? [];
    const open = localStorage.getItem(FOCUS_KEY) !== '0';
    const topics = codes.map((code) => store.byId('topics', code) ?? { code, title: '', group: 'A' });
    const notes = p.topicNotes ?? {};
    render(focusHost, `
      <details class="reader-focus" ${open ? 'open' : ''}>
        <summary>
          <span class="focus-label">이 논문에서 볼 것</span>
          <span class="focus-chips">${codes.length ? codes.map((c) => `<span class="tag mono">${esc(c)}</span>`).join('') : '<span class="small muted">주제 번호 없음</span>'}</span>
          <span class="focus-toggle small muted">${open ? '접기' : '펴기'}</span>
        </summary>
        ${codes.length === 0
          ? `<p class="small muted focus-empty">이 논문에 주제 번호가 없습니다. <a href="#/papers/${esc(paper.id)}">논문 화면</a>에서 고르면 그 주제의 질문이 여기 보입니다.</p>`
          : `<ul class="focus-list">${topics.map((t) => `
            <li>
              <div class="focus-head"><span class="tag mono">${esc(t.code)}</span> <strong>${esc(t.title)}</strong> <a href="#/claims?topic=${encodeURIComponent(t.code)}" class="small focus-link">주장 →</a></div>
              ${t.question ? `<div class="focus-q"><span class="muted">${esc(QUESTION_LABEL[t.group] ?? '확인할 질문')}</span> ${esc(t.question)}</div>` : ''}
              ${notes[t.code] ? `<div class="focus-fit"><span class="muted">왜 이 논문</span> ${esc(notes[t.code])}</div>` : ''}
            </li>`).join('')}</ul>`}
      </details>`);
    focusHost.querySelector('details')?.addEventListener('toggle', (e) => localStorage.setItem(FOCUS_KEY, e.target.open ? '1' : '0'));
  }

  // ── 논문 탭: 읽으며 채우는 항목 ──────────────────────────────────────────
  function drawPaperPanel() {
    const p = store.byId('papers', paper.id) ?? paper;
    render(panels.paper, `
      <form id="paper-quick" class="note-form">
        ${opinionExtrasHtml({ compact: true })}
        <div class="field"><label>확인 상태</label>
          <select name="status">${PAPER_STATUSES.map((s) => `<option value="${s.value}" ${p.status === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}</select></div>
        <div class="field"><label>연구 개요${opinionButtonHtml('overview')}</label><textarea name="overview" rows="3">${esc(p.overview)}</textarea>${opinionBoxHtml('overview')}</div>
        <div class="field"><label>핵심 결과${opinionButtonHtml('keyFindings')}</label><textarea name="keyFindings" rows="4">${esc(p.keyFindings)}</textarea>${opinionBoxHtml('keyFindings')}</div>
        <div class="field"><label>한계${opinionButtonHtml('limitations')}</label><textarea name="limitations" rows="3">${esc(p.limitations)}</textarea>${opinionBoxHtml('limitations')}</div>
        <div class="field"><label>메모</label><textarea name="memo" rows="3">${esc(p.memo)}</textarea></div>
        <div class="form-actions compact">
          <button type="submit" class="primary">저장</button>
          <a href="#/papers/${esc(p.id)}" class="small">모든 항목 고치기 →</a>
          <span id="paper-flash" class="small tag ok" hidden></span>
        </div>
      </form>`);
  }
  cleanups.push(delegate(panels.paper, 'submit', '#paper-quick', async (e, form) => {
    e.preventDefault();
    const data = new FormData(form);
    await store.save('papers', {
      id: paper.id,
      status: String(data.get('status')),
      overview: String(data.get('overview')).trim(),
      keyFindings: String(data.get('keyFindings')).trim(),
      limitations: String(data.get('limitations')).trim(),
      memo: String(data.get('memo')).trim(),
    });
    const f = form.querySelector('#paper-flash');
    f.textContent = '저장했습니다.'; f.hidden = false; setTimeout(() => { f.hidden = true; }, 3000);
  }));

  drawNotePanel();
  drawNotesPanel();
  drawPaperPanel();
  // 논문 탭의 "AI 의견": 미리 읽기가 그 칸에 쓴 글을 칸 아래에 펼친다. "이 칸에 넣기"는 칸에만 넣고 저장은 사람이 누른다.
  cleanups.push(bindOpinions(panels.paper, paper.id, {
    prereadHref: `#/papers/${paper.id}`,
    onApply: (key, text) => {
      const el = panels.paper.querySelector(`#paper-quick [name="${key}"]`);
      if (!el) return;
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
    },
  }));
  drawFocus();
  cleanups.push(store.subscribe(() => { if (!linking) drawNotesPanel(); drawFocus(); })); // 잇는 폼이 열려 있으면 적던 것이 사라지지 않게 미룬다

  openPdf();

  return () => {
    // 하나가 실패해도 나머지는 정리한다. 특히 outlet의 fill 클래스는 꼭 벗겨야 다음 화면이 제대로 보인다.
    for (const fn of cleanups.reverse()) {
      try { fn(); } catch (error) { console.error('읽기 화면 정리 중 오류', error); }
    }
  };
}
