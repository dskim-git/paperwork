/**
 * 주장과 근거의 지도. (docs/앱-청사진.md 3.4절, 9절 3단계)
 *
 * 학과 목차의 절 순서로 주장을 나열한다. 주장 한 줄 아래 왼쪽 **받침**, 오른쪽 **반대·조건** 두 칸.
 * 근거 없는 주장은 테두리로, 아직 "확인할 질문"인 것은 물음표로 드러낸다.
 *
 * 주장의 문장을 누르면 그 자리에서 고친다(문장, 절, 질문→주장, 주제 번호, 절 안 순서, 지우기).
 * "근거 더하기"를 누르면 논문(과 그 논문의 기록)을 골라 잇는다. 읽기 작업대의 기록 탭에서도
 * 같은 폼(evidence.js)으로 잇는다. 그쪽이 "기록에서 바로"다.
 *
 * 화면 상태(고치는 중인 주장, 접은 절, 거르기)는 이 함수 안에 산다. 자료가 바뀌면 다시 그리되,
 * 폼이 열려 있는 동안은 미룬다. 적던 글이 사라지면 안 된다.
 *
 * 순서는 ▲▼로 바꾼다. 끌기는 아이패드에서 불안하고, 절 안의 주장은 열 개 안팎이라 단추로 충분하다.
 */

import { currentQuery } from '../../app/router.js';
import {
  CLAIM_KINDS, claimFlags, moveClaim, nextPosition, sectionLabel, sortClaims, splitEvidence, stanceOf, validateClaim,
} from '../../data/claims.js';
import { PAPER_STATUSES, labelOf } from '../../data/papers.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { bindPickers, pickerHtml } from '../../ui/picker.js';
import {
  evidenceFormHtml, noteLine, readEvidenceForm, refreshNoteSelect, removeEvidence, saveEvidence, shortCite,
} from './evidence.js';

/** 사슬 점검에서 나란히 놓는 두 절. 1장 1절의 문제 제기와 2장 4절의 남은 질문은 같은 말이어야 한다. */
const CHAIN_PAIR = ['1-1', '2-4'];

export function claimsView(_params, outlet) {
  const query = currentQuery();
  const filter = { topic: query.get('topic') ?? '', gaps: query.get('gaps') === '1' };
  let editingId = null; // 고치는 주장 id. 새 주장은 'new:<절 번호>'
  let addingTo = null; // 근거를 더하는 주장 id
  let armed = null; // 두 번 눌러 지우기. 'claim:<id>' | 'evidence:<id>'
  let armTimer = null;
  let stopPickers = null;
  const closed = new Set(); // 사용자가 접은 절. 다시 그려도 유지된다
  const opened = new Set(); // 사용자가 편 절(기본이 접힘인 빈 절)

  const sectionOpen = (section, count) => {
    if (closed.has(section.code)) return false;
    if (opened.has(section.code)) return true;
    return count > 0;
  };

  function draw() {
    const sections = store.all('sections').sort((a, b) => a.position - b.position);
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const papersById = new Map(store.all('papers').map((p) => [p.id, p]));
    const notesById = new Map(store.all('notes').map((n) => [n.id, n]));
    const allClaims = sortClaims(store.all('claims'), sections);
    const evidenceByClaim = new Map();
    for (const e of store.all('evidence')) {
      if (!evidenceByClaim.has(e.claimId)) evidenceByClaim.set(e.claimId, []);
      evidenceByClaim.get(e.claimId).push(e);
    }
    const flagsOf = (c) => claimFlags(c, evidenceByClaim.get(c.id) ?? [], papersById);

    const filtering = !!filter.topic || filter.gaps;
    const claims = allClaims.filter((c) => {
      if (filter.topic && !(c.topicCodes ?? []).includes(filter.topic)) return false;
      if (filter.gaps) { const f = flagsOf(c); if (!f.unsupported && !f.isQuestion) return false; }
      return true;
    });

    const total = allClaims.length;
    const questions = allClaims.filter((c) => c.kind === 'question').length;
    const unsupported = allClaims.filter((c) => flagsOf(c).unsupported).length;
    const oneSided = allClaims.filter((c) => flagsOf(c).oneSided).length;

    const topicGroups = TOPIC_GROUPS.map((g) => ({
      title: `${g.code}. ${g.title}`,
      items: topics.filter((t) => t.group === g.code).map((t) => ({ value: t.code, code: t.code, label: t.title })),
    }));

    const sectionsHtml = sections.map((section) => {
      const mine = claims.filter((c) => c.section === section.code);
      if (filtering && mine.length === 0 && editingId !== `new:${section.code}`) return '';
      const gaps = mine.filter((c) => flagsOf(c).unsupported).length;
      const qs = mine.filter((c) => c.kind === 'question').length;
      const summary = mine.length
        ? `주장 ${mine.length}${qs ? ` · 질문 ${qs}` : ''}${gaps ? ` · 근거 없음 ${gaps}` : ''}`
        : (section.note || '아직 주장이 없다');
      return `
        <details class="card section-card claim-section" data-section="${esc(section.code)}" ${sectionOpen(section, mine.length) ? 'open' : ''}>
          <summary>
            <h2>${esc(sectionLabel(section, sections))}</h2>
            <span class="section-summary">${esc(summary)}</span>
            ${gaps ? `<span class="tag warn">근거 없음 ${gaps}</span>` : ''}
          </summary>
          <div class="section-body">
            ${section.note ? `<p class="small muted section-note">${esc(section.note)}</p>` : ''}
            ${mine.length ? `<ul class="claim-list">${mine.map((c) => claimRowHtml(c, { sections, topicGroups, papersById, notesById, evidence: evidenceByClaim.get(c.id) ?? [], flags: flagsOf(c) })).join('')}</ul>` : ''}
            ${editingId === `new:${section.code}`
              ? claimFormHtml({ id: '', section: section.code, kind: 'claim', text: '', topicCodes: filter.topic ? [filter.topic] : [] }, { sections, topicGroups, isNew: true })
              : `<button type="button" class="small add-claim" data-add-claim="${esc(section.code)}">+ 주장 더하기</button>`}
          </div>
        </details>`;
    }).join('');

    const [left, right] = CHAIN_PAIR.map((code) => ({
      section: sections.find((s) => s.code === code),
      claims: allClaims.filter((c) => c.section === code),
    }));

    render(outlet, `
      <div class="page claims-page">
        <div class="page-head">
          <h1>주장과 근거</h1>
          <div class="actions">
            <label class="small muted filter-inline">주제
              <select id="claims-topic" class="small">
                <option value="">전부</option>
                ${topics.map((t) => `<option value="${esc(t.code)}" ${t.code === filter.topic ? 'selected' : ''}>${esc(t.code)} ${esc(t.title)}</option>`).join('')}
              </select>
            </label>
            <label class="small muted filter-inline"><input type="checkbox" id="claims-gaps" ${filter.gaps ? 'checked' : ''} /> 빈 곳만</label>
          </div>
        </div>

        <div class="dash-alerts claims-stats">
          <span class="dash-alert ok">주장 ${total}개</span>
          ${questions ? `<span class="dash-alert">아직 "확인할 질문" ${questions}개</span>` : ''}
          ${unsupported ? `<span class="dash-alert">근거 없음 ${unsupported}개</span>` : '<span class="dash-alert ok">근거 없는 주장 없음</span>'}
          ${oneSided ? `<span class="dash-alert muted-alert" title="받침만 있고 반대·조건이 없다. 상반된 결과를 찾아봤는가">반대·조건 없음 ${oneSided}개</span>` : ''}
        </div>
        <p class="small muted claims-legend">문장을 누르면 고친다. 왼쪽이 받치는 논문, 오른쪽이 반대하거나 조건을 다는 논문. 흐린 것은 아직 전문을 읽지 않아 인용하면 안 되는 논문.</p>

        ${sectionsHtml || '<p class="empty">거른 조건에 맞는 주장이 없습니다.</p>'}

        <details class="card section-card chain-card" ${closed.has('chain') ? '' : 'open'} data-section="chain">
          <summary>
            <h2>사슬 점검</h2>
            <span class="section-summary">1장 1절의 문제 제기와 2장 4절의 남은 질문이 같은 말인가</span>
          </summary>
          <div class="section-body">
            <div class="chain-cols">
              ${[left, right].map(({ section, claims: list }) => `
                <div class="chain-col">
                  <h3>${esc(sectionLabel(section, sections))}</h3>
                  ${list.length ? `<ol class="chain-list">${list.map((c) => `<li class="${c.kind === 'question' ? 'is-question' : ''}">${c.kind === 'question' ? '<span class="qmark">?</span> ' : ''}${esc(c.text)}</li>`).join('')}</ol>` : '<p class="muted small">주장이 없다</p>'}
                </div>`).join('')}
            </div>
          </div>
        </details>
      </div>
    `);

    stopPickers?.();
    stopPickers = outlet.querySelector('.picker') ? bindPickers(outlet) : null;

    const openForm = outlet.querySelector('.claim-form, .evidence-form');
    if (openForm) {
      openForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      openForm.querySelector('textarea, select, input:not([type="radio"])')?.focus({ preventScroll: true });
    }
  }

  function claimRowHtml(claim, { sections, topicGroups, papersById, notesById, evidence, flags }) {
    const { supporting, against } = splitEvidence(evidence);
    const editing = editingId === claim.id;
    const classes = ['claim-row', flags.unsupported ? 'is-empty' : '', flags.isQuestion ? 'is-question' : '', editing ? 'is-editing' : ''].filter(Boolean).join(' ');
    const codes = (claim.topicCodes ?? []).join(' ');

    const evidenceItem = (e) => {
      const paper = papersById.get(e.paperId);
      const note = e.noteId ? notesById.get(e.noteId) : null;
      const status = paper ? labelOf(PAPER_STATUSES, paper.status) : '';
      const dim = !paper || paper.status !== 'fulltext';
      const stance = stanceOf(e.stance);
      const readHref = note?.locator?.fileId ? `#/read/${esc(e.paperId)}?file=${esc(note.locator.fileId)}` : '';
      return `
        <li class="ev-item ${dim ? 'dim' : ''}" data-evidence="${esc(e.id)}" ${dim ? `title="${esc(status)}: 전문을 읽은 뒤에 인용한다"` : ''}>
          <div class="ev-head">
            ${paper ? `<a href="#/papers/${esc(paper.id)}" class="ev-cite">${esc(shortCite(paper))}</a>` : '<span class="ev-cite muted">(지워진 논문)</span>'}
            ${stance.side === 'against' ? `<span class="tag ${stance.value === 'contradicts' ? 'bad' : 'warn'}">${esc(stance.short)}</span>` : ''}
            ${dim && paper ? `<span class="tag">${esc(status)}</span>` : ''}
            <button type="button" class="link small muted ev-delete" data-evidence-delete="${esc(e.id)}">${armed === `evidence:${e.id}` ? '정말 지우기' : '지우기'}</button>
          </div>
          ${note ? `<blockquote class="ev-quote">${esc(noteLine(note))}${readHref ? ` <a href="${readHref}" class="small">읽기 →</a>` : ''}</blockquote>` : ''}
          ${e.note ? `<p class="ev-note">${esc(e.note)}</p>` : ''}
        </li>`;
    };

    return `
      <li class="${classes}" data-claim="${esc(claim.id)}">
        <div class="claim-head">
          ${flags.isQuestion ? '<span class="qmark" title="아직 확인할 질문이다. 읽은 뒤 주장으로 바꾼다">?</span>' : ''}
          <button type="button" class="claim-text" data-edit="${esc(claim.id)}" title="누르면 고친다">${esc(claim.text)}</button>
        </div>
        <div class="claim-meta small">
          ${codes ? `<span class="mono muted">${esc(codes)}</span>` : ''}
          ${flags.unsupported ? '<span class="tag warn">근거 없음</span>' : ''}
          ${flags.oneSided ? '<span class="tag" title="받침만 있다. 상반된 결과도 찾아 넣는다">반대·조건 없음</span>' : ''}
          ${!flags.unsupported && !flags.citable ? '<span class="tag" title="받치는 논문 가운데 전문을 읽은 것이 없다">아직 인용 불가</span>' : ''}
          <button type="button" class="link small" data-add-evidence="${esc(claim.id)}">+ 근거 더하기</button>
        </div>
        ${editing ? claimFormHtml(claim, { sections, topicGroups, isNew: false }) : ''}
        ${addingTo === claim.id ? evidenceFormHtml({ draft: { claimId: claim.id }, fixed: { claim: true }, formId: `ev-form-${claim.id}` }) : ''}
        ${evidence.length ? `
          <div class="ev-cols">
            <div class="ev-col for">
              <h4>받침 <span class="muted">${supporting.length}</span></h4>
              ${supporting.length ? `<ul class="ev-list">${supporting.map(evidenceItem).join('')}</ul>` : '<p class="muted small ev-none">없음</p>'}
            </div>
            <div class="ev-col against">
              <h4>반대·조건 <span class="muted">${against.length}</span></h4>
              ${against.length ? `<ul class="ev-list">${against.map(evidenceItem).join('')}</ul>` : '<p class="muted small ev-none">없음. 상반된 결과를 찾아봤는가</p>'}
            </div>
          </div>` : ''}
      </li>`;
  }

  function claimFormHtml(claim, { sections, topicGroups, isNew }) {
    return `
      <form class="claim-form note-form" data-claim-id="${esc(claim.id ?? '')}" data-section="${esc(claim.section)}" autocomplete="off">
        <div class="field"><label>문장 <span class="muted">${isNew ? '논문에 들어갈 문장 하나' : '질문이면 읽은 뒤 주장의 문장으로 고쳐 쓴다'}</span></label>
          <textarea name="text" rows="3" required>${esc(claim.text)}</textarea></div>
        <div class="field-row">
          <div class="field">
            <span class="label">이것은</span>
            <div class="segmented" role="radiogroup">
              ${CLAIM_KINDS.map((k) => `<label class="seg" title="${esc(k.hint)}"><input type="radio" name="kind" value="${k.value}" ${k.value === claim.kind ? 'checked' : ''} /><span>${k.label}</span></label>`).join('')}
            </div>
          </div>
          <div class="field grow"><label>절</label>
            <select name="section">${sections.map((s) => `<option value="${esc(s.code)}" ${s.code === claim.section ? 'selected' : ''}>${esc(sectionLabel(s, sections))}</option>`).join('')}</select></div>
        </div>
        <div class="field"><span class="label">주제 번호 <span class="muted">여러 개 가능</span></span>
          ${pickerHtml({ name: 'topicCodes', groups: topicGroups, selected: claim.topicCodes ?? [], addLabel: '주제 고르기', emptyText: '주제 없음' })}</div>
        <div class="form-actions compact">
          <button type="submit" class="primary">${isNew ? '주장 넣기' : '저장'} <span class="muted small">Ctrl+Enter</span></button>
          <button type="button" data-claim-cancel>취소</button>
          ${isNew ? '' : `
            <span class="move-buttons">
              <button type="button" class="small" data-move="up" title="절 안에서 위로">▲</button>
              <button type="button" class="small" data-move="down" title="절 안에서 아래로">▼</button>
            </span>
            <button type="button" class="danger-soft small" data-claim-delete="${esc(claim.id)}">${armed === `claim:${claim.id}` ? '정말 지우기 (근거도 함께)' : '지우기'}</button>`}
          <span class="small" data-claim-message></span>
        </div>
      </form>`;
  }

  // ── 두 번 눌러 지우기. 단추의 말만 바꾼다. 다시 그리면 열린 폼의 글이 사라진다 ──
  function paintArmed() {
    for (const b of outlet.querySelectorAll('[data-claim-delete]')) {
      const on = armed === `claim:${b.dataset.claimDelete}`;
      b.textContent = on ? '정말 지우기 (근거도 함께)' : '지우기';
      b.classList.toggle('danger', on);
    }
    for (const b of outlet.querySelectorAll('[data-evidence-delete]')) {
      b.textContent = armed === `evidence:${b.dataset.evidenceDelete}` ? '정말 지우기' : '지우기';
    }
  }
  function arm(key) {
    clearTimeout(armTimer);
    armed = key;
    paintArmed();
    armTimer = setTimeout(() => { if (armed === key) { armed = null; paintArmed(); } }, 4000);
  }

  function message(form, selector, text, cls) {
    const el = form.querySelector(selector);
    if (el) { el.textContent = text; el.className = `small ${cls}`; }
  }

  const cleanups = [];

  // ── 주장 고치기 / 더하기 ─────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'click', '[data-edit]', (_e, b) => { editingId = b.dataset.edit; addingTo = null; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-add-claim]', (_e, b) => { editingId = `new:${b.dataset.addClaim}`; addingTo = null; opened.add(b.dataset.addClaim); draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-claim-cancel]', () => { editingId = null; draw(); }));

  async function submitClaim(form) {
    const data = new FormData(form);
    const id = form.dataset.claimId || null;
    const existing = id ? store.byId('claims', id) : null;
    const section = String(data.get('section') ?? '');
    const { claim, errors } = validateClaim({
      ...(existing ?? {}),
      ...(id ? { id } : {}),
      text: data.get('text'),
      section,
      kind: data.get('kind'),
      topicCodes: data.getAll('topicCodes'),
    });
    if (errors.length) { message(form, '[data-claim-message]', errors.join(' '), 'tag bad'); return; }
    // 절이 바뀌었거나 새 주장이면 그 절의 맨 뒤에 놓는다.
    if (!existing || existing.section !== claim.section) claim.position = nextPosition(store.all('claims'), claim.section);
    message(form, '[data-claim-message]', '저장하는 중…', 'muted');
    try {
      await store.save('claims', claim);
      editingId = null;
      draw();
    } catch (error) {
      message(form, '[data-claim-message]', `저장하지 못했습니다: ${error.message}`, 'tag bad');
    }
  }
  cleanups.push(delegate(outlet, 'submit', '.claim-form', (e, form) => { e.preventDefault(); submitClaim(form); }));

  cleanups.push(delegate(outlet, 'click', '[data-claim-delete]', async (_e, b) => {
    const id = b.dataset.claimDelete;
    if (armed !== `claim:${id}`) { arm(`claim:${id}`); return; }
    armed = null;
    const evidence = store.where('evidence', (x) => x.claimId === id);
    for (const e of evidence) await removeEvidence(e);
    // 근거 없이 claimIds만 남은 기록도 정리한다.
    for (const n of store.where('notes', (x) => (x.claimIds ?? []).includes(id))) {
      await store.save('notes', { id: n.id, claimIds: n.claimIds.filter((c) => c !== id) });
    }
    await store.remove('claims', id);
    editingId = null;
    draw();
  }));

  cleanups.push(delegate(outlet, 'click', '[data-move]', async (_e, b) => {
    const form = b.closest('.claim-form');
    const id = form?.dataset.claimId;
    const claim = id ? store.byId('claims', id) : null;
    if (!claim) return;
    const updates = moveClaim(store.where('claims', (c) => c.section === claim.section), id, b.dataset.move);
    if (!updates.length) return;
    await Promise.all(updates.map((u) => store.save('claims', u)));
    draw();
  }));

  // ── 근거 더하기 / 지우기 ─────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'click', '[data-add-evidence]', (_e, b) => { addingTo = b.dataset.addEvidence; editingId = null; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-evidence-cancel]', () => { addingTo = null; draw(); }));
  cleanups.push(delegate(outlet, 'change', '[data-evidence-paper]', (_e, select) => refreshNoteSelect(select.closest('form'))));

  async function submitEvidence(form) {
    const claimId = form.closest('.claim-row')?.dataset.claim;
    const { evidence, errors } = readEvidenceForm(form, { claimId });
    if (errors.length) { message(form, '[data-evidence-message]', errors.join(' '), 'tag bad'); return; }
    message(form, '[data-evidence-message]', '넣는 중…', 'muted');
    try {
      await saveEvidence(evidence);
      addingTo = null;
      draw();
    } catch (error) {
      message(form, '[data-evidence-message]', `넣지 못했습니다: ${error.message}`, 'tag bad');
    }
  }
  cleanups.push(delegate(outlet, 'submit', '.evidence-form', (e, form) => { e.preventDefault(); submitEvidence(form); }));

  cleanups.push(delegate(outlet, 'click', '[data-evidence-delete]', async (_e, b) => {
    const id = b.dataset.evidenceDelete;
    if (armed !== `evidence:${id}`) { arm(`evidence:${id}`); return; }
    armed = null;
    const evidence = store.byId('evidence', id);
    if (evidence) await removeEvidence(evidence);
    draw();
  }));

  cleanups.push(delegate(outlet, 'keydown', 'form', (e, form) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (form.classList.contains('claim-form')) submitClaim(form);
      else if (form.classList.contains('evidence-form')) submitEvidence(form);
    }
  }));

  // ── 거르기와 접기 ────────────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'change', '#claims-topic', (_e, select) => { filter.topic = select.value; draw(); }));
  cleanups.push(delegate(outlet, 'change', '#claims-gaps', (_e, box) => { filter.gaps = box.checked; draw(); }));

  // details의 toggle은 떠오르지 않는다. 붙잡기 단계에서 듣는다.
  const onToggle = (e) => {
    const details = e.target;
    if (!(details instanceof HTMLDetailsElement) || !details.dataset.section) return;
    const code = details.dataset.section;
    if (details.open) { closed.delete(code); opened.add(code); } else { opened.delete(code); closed.add(code); }
  };
  outlet.addEventListener('toggle', onToggle, true);
  cleanups.push(() => outlet.removeEventListener('toggle', onToggle, true));

  // ── 자료가 바뀌면 다시 그린다. 폼이 열려 있으면 미룬다. 폼을 닫는 모든 길이 draw()를 부른다 ──
  cleanups.push(store.subscribe(() => {
    if (editingId || addingTo) return;
    draw();
  }));

  draw();

  return () => {
    clearTimeout(armTimer);
    stopPickers?.();
    for (const fn of cleanups) {
      try { fn(); } catch (error) { console.error('주장 화면 정리 중 오류', error); }
    }
  };
}
