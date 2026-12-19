/**
 * 근거 더하기 폼과 저장. 지도(claims.js)와 읽기 작업대(reader.js 기록 탭)가 같이 쓴다.
 *
 * 두 자리에서 고정되는 것이 다르다.
 *   지도:        주장이 정해져 있고 논문(과 그 논문의 기록)을 고른다
 *   읽기 작업대: 논문과 기록이 정해져 있고 주장을 고른다
 * 그래서 폼은 fixed에 든 것은 글로만 보이고 나머지만 고르게 그린다.
 *
 * 근거를 저장하면 기록의 claimIds에도 주장을 적는다(2.4절: 기록은 받치는 주장을 안다).
 * 지울 때는 같은 기록이 같은 주장에 다른 근거로 이어져 있지 않을 때만 뺀다.
 */

import { claimIdsAfterRemoval, sectionLabel, sortClaims, STANCES, validateEvidence } from '../../data/claims.js';
import { PAPER_STATUSES, labelOf } from '../../data/papers.js';
import { noteTypeLabel } from '../../data/notes.js';
import * as store from '../../data/store.js';
import { inTextAuthors, citationSortKey } from '../../lib/apa.js';
import { describeLocatorPages } from '../../lib/pdf-locator.js';
import { esc } from '../../ui/dom.js';

/** "Yoon 외 (2024)" 꼴. 목록과 지도가 같은 꼴을 쓴다. */
export function shortCite(paper) {
  if (!paper) return '(지워진 논문)';
  return `${inTextAuthors(paper)}${paper.year ? ` (${paper.year})` : ''}`;
}

/** 기록을 줄이지 않고 다 보인다. 원문, 옮긴 글, 내 메모를 각각 다른 모양으로. 지도의 근거 칸이 쓴다. */
export function noteFullHtml(note) {
  if (!note) return '';
  return [
    note.originalText ? `<blockquote class="ev-quote">${esc(note.originalText)}</blockquote>` : '',
    note.translation ? `<p class="ev-translation"><span class="muted small">옮긴 글</span> ${esc(note.translation)}</p>` : '',
    note.content ? `<p class="ev-memo"><span class="muted small">내 메모</span> ${esc(note.content)}</p>` : '',
  ].join('');
}

/** 기록 한 줄: 원문이 있으면 원문, 없으면 메모. 길면 자른다. 고르기 목록(option)처럼 한 줄만 들어가는 곳에 쓴다. */
export function noteLine(note, max = 140) {
  if (!note) return '';
  const text = (note.originalText || note.translation || note.content || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function paperOptions(papers, selected) {
  const sorted = [...papers].sort((a, b) => citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
  return sorted.map((p) =>
    `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(shortCite(p))} · ${esc(labelOf(PAPER_STATUSES, p.status))}${p.title ? ` · ${esc(p.title.slice(0, 50))}` : ''}</option>`).join('');
}

function noteOptions(notes, selected) {
  const sorted = [...notes].sort((a, b) => (a.locator?.page ?? 0) - (b.locator?.page ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  return sorted.map((n) => {
    const where = n.locator?.page ? `${describeLocatorPages(n.locator)} ` : '';
    return `<option value="${esc(n.id)}" ${n.id === selected ? 'selected' : ''}>${esc(where)}${esc(noteTypeLabel(n.type))} · ${esc(noteLine(n, 70))}</option>`;
  }).join('');
}

function claimOptions(claims, sections, selected) {
  const ordered = sortClaims(claims, sections);
  const groups = new Map();
  for (const c of ordered) {
    if (!groups.has(c.section)) groups.set(c.section, []);
    groups.get(c.section).push(c);
  }
  return [...groups.entries()].map(([code, list]) => {
    const section = sections.find((s) => s.code === code);
    return `<optgroup label="${esc(sectionLabel(section, sections))}">${list.map((c) =>
      `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${c.kind === 'question' ? '? ' : ''}${esc(c.text.length > 80 ? `${c.text.slice(0, 79)}…` : c.text)}</option>`).join('')}</optgroup>`;
  }).join('');
}

/**
 * 근거 폼 HTML. 기본값이 든 draft와 어느 칸이 고정인지(fixed)를 받는다.
 * @param {object} o
 * @param {{claimId?: string, paperId?: string, noteId?: string|null, stance?: string, note?: string}} o.draft
 * @param {{claim?: boolean, paper?: boolean, note?: boolean}} o.fixed
 */
export function evidenceFormHtml({ draft, fixed = {}, formId = 'evidence-form' }) {
  const claims = store.all('claims');
  const sections = store.all('sections');
  const papers = store.all('papers');
  const claim = draft.claimId ? store.byId('claims', draft.claimId) : null;
  const paper = draft.paperId ? store.byId('papers', draft.paperId) : null;
  const notesOfPaper = draft.paperId ? store.where('notes', (n) => n.paperId === draft.paperId) : [];
  const note = draft.noteId ? store.byId('notes', draft.noteId) : null;
  const stance = draft.stance ?? 'supports';

  const claimField = fixed.claim
    ? ''
    : `<div class="field"><label>어느 주장(또는 확인할 질문)을 받치는 기록인가 <span class="muted">물음표(?)가 붙은 것은 아직 질문이다</span></label>
        <select name="claimId" required>
          <option value="">주장을 고르세요</option>
          ${claimOptions(claims, sections, draft.claimId)}
        </select></div>`;

  const paperField = fixed.paper
    ? `<div class="field"><span class="label">이 기록을 근거로 잇습니다</span><div class="small">${esc(shortCite(paper))}${note ? ` · <span class="muted">${esc(describeLocatorPages(note.locator ?? {}))} ${esc(noteLine(note, 120))}</span>` : ''}</div></div>`
    : `<div class="field"><label>어느 논문인가 <span class="muted">목록에 없으면 먼저 "논문" 메뉴에서 넣는다</span></label>
        <select name="paperId" required data-evidence-paper>
          <option value="">논문을 고르세요</option>
          ${paperOptions(papers, draft.paperId)}
        </select></div>
       <div class="field"><label>그 논문의 어느 대목인가 <span class="muted">읽기 작업대에서 남긴 기록 가운데 고른다. 고르지 않으면 논문 전체를 근거로 삼는다</span></label>
        <select name="noteId" data-evidence-note ${draft.paperId ? '' : 'disabled'}>
          <option value="">논문 전체</option>
          ${noteOptions(notesOfPaper, draft.noteId)}
        </select></div>`;

  return `
    <form id="${esc(formId)}" class="evidence-form note-form" autocomplete="off">
      <p class="form-intro small">근거는 "어느 논문의 어느 대목이 이 문장을 뒷받침하는가"를 적어 두는 것입니다. 논문 전체를 이어도 되고, 읽기 작업대에서 남긴 기록(인용 문장)을 이으면 나중에 쪽 번호까지 바로 찾을 수 있습니다.</p>
      ${claimField}
      ${paperField}
      <div class="field">
        <span class="label">이 논문의 결과는 주장과 어떤 관계인가</span>
        <div class="stance-list" role="radiogroup">
          ${STANCES.map((s) => `
            <label class="stance-item ${s.side}">
              <input type="radio" name="stance" value="${s.value}" ${s.value === stance ? 'checked' : ''} />
              <span><strong>${s.label}</strong> <span class="muted">${esc(s.description)}</span></span>
            </label>`).join('')}
        </div>
      </div>
      <div class="field"><label>이 근거에 대해 적어 둘 한 줄 <span class="muted">(선택) 나중에 논문에 쓸 때 조심할 점</span></label>
        <input name="note" value="${esc(draft.note ?? '')}" placeholder="예: 대학생을 대상으로 한 연구라 고등학생에게 그대로 옮기기는 어렵다" /></div>
      <div class="form-actions compact">
        <button type="submit" class="primary">근거로 잇기 <span class="muted small">Ctrl+Enter</span></button>
        <button type="button" data-evidence-cancel>취소</button>
        <span class="small" data-evidence-message></span>
      </div>
    </form>`;
}

/** 논문을 바꾸면 기록 목록을 그 논문의 것으로 다시 채운다. 폼 전체를 다시 그리지 않는다. */
export function refreshNoteSelect(form) {
  const paperSelect = form.querySelector('[data-evidence-paper]');
  const noteSelect = form.querySelector('[data-evidence-note]');
  if (!paperSelect || !noteSelect) return;
  const paperId = paperSelect.value;
  const notes = paperId ? store.where('notes', (n) => n.paperId === paperId) : [];
  noteSelect.disabled = !paperId;
  noteSelect.innerHTML = `<option value="">논문 전체</option>${noteOptions(notes, null)}`;
}

/** 폼을 읽어 근거 모양으로. fixed 값은 base에 담아 넘긴다. */
export function readEvidenceForm(form, base = {}) {
  const data = new FormData(form);
  const get = (k) => (data.has(k) ? String(data.get(k) ?? '') : undefined);
  return validateEvidence({
    ...base,
    claimId: get('claimId') ?? base.claimId,
    paperId: get('paperId') ?? base.paperId,
    noteId: get('noteId') !== undefined ? (get('noteId') || null) : (base.noteId ?? null),
    stance: get('stance'),
    note: get('note'),
  });
}

/** 근거를 저장하고 기록의 claimIds에 주장을 적는다. */
export async function saveEvidence(evidence) {
  const saved = await store.save('evidence', evidence);
  if (saved.noteId) {
    const note = store.byId('notes', saved.noteId);
    if (note && !(note.claimIds ?? []).includes(saved.claimId)) {
      await store.save('notes', { id: note.id, claimIds: [...(note.claimIds ?? []), saved.claimId] });
    }
  }
  return saved;
}

/** 근거를 지우고, 더는 이어지지 않는 기록에서 주장을 뺀다. */
export async function removeEvidence(evidence) {
  await store.remove('evidence', evidence.id);
  if (evidence.noteId) {
    const note = store.byId('notes', evidence.noteId);
    if (note) {
      const remaining = store.where('evidence', (e) => e.id !== evidence.id);
      const claimIds = claimIdsAfterRemoval(note, evidence, remaining);
      if (claimIds.length !== (note.claimIds ?? []).length) await store.save('notes', { id: note.id, claimIds });
    }
  }
}
