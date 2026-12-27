/**
 * 논문 한 편: 보고 고치는 화면. (docs/앱-청사진.md 3.2절)
 *
 * 읽기 화면과 고치기 화면을 나누지 않았다. 사용자가 한 명이고, 논문 기록은
 * 며칠에 걸쳐 조금씩 채우는 일이라 늘 고칠 수 있는 편이 손이 덜 간다.
 *
 * 화면은 위에서 아래로:
 *   1. 참고문헌(크게) + 기록 항목 체크리스트. 어느 칸이 비었는지 여기서 한눈에 보고, 누르면 그 칸으로 간다.
 *   2. PDF — 폼 밖에 둔다(파일 입력이 폼의 값에 섞이지 않게). 빨리 열어 읽는 것이 이 앱의 중심이라 위에 있다.
 *      그 아래 AI 미리 읽기(ai-preread.js). 폼 밖에 있지만 getField/setField로 폼의 칸을 읽고 채운다.
 *   3. 서지 — 제목이 있으면 접혀 있고 요약 한 줄만 보인다.
 *   4. 기록 — 늘 펼쳐져 있다. 맨 위에 "AI가 읽기 전에 본 것"(읽기 전에·특히 볼 곳·주의), 칸마다 이름표 옆에 "AI 의견"
 *      단추가 있어 누르면 그 칸 아래에 AI 미리 읽기가 그 칸에 대해 쓴 글이 펼쳐진다(ai-opinion.js, 2026-12-28). 긴 목록(주제 번호, 이어지는 곳)은 고른 것만 칩으로 보이고 누르면 펼친다.
 *      주제 번호 아래에는 고른 주제마다 "이 주제에서 이 논문이 하는 일" 한 줄(topicNotes)이 있다. 후보에서 넣으면
 *      거기 적힌 "왜 이 주제에"가 들어오고, 읽기 작업대의 "이 논문에서 볼 것"에 그대로 보인다(2026-12-19).
 *   5. 참고문헌을 손으로 고쳐 쓰기(접힘)
 *
 * 참고문헌 입력란(사람이 고쳐 쓴 것)은 맨 아래다. 위의 조각을 적으면 저절로 만들어지는 것이
 * 기본이고, 맨 위에 두면 "여기에 참고문헌을 적는 화면"으로 읽혀 조각을 안 적게 된다.
 *
 * 저장은 단추 또는 Ctrl/⌘+Enter. 저장해도 화면이 넘어가지 않는다(새 논문만 제 주소로 옮긴다).
 */

import { buildCitation } from '../../lib/apa.js';
import { formatAuthorsInput } from '../../lib/authors.js';
import {
  LANGUAGES, ORIGINS, PAPER_ROLES, PAPER_STATUSES, RECORD_FIELDS, RELATIONS,
  countFilled, emptyPaper, readPaperForm,
} from '../../data/papers.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import { ANCHOR_KINDS } from '../../data/seed/anchors.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { bindPickers, pickerHtml, revealField } from '../../ui/picker.js';
import { bindOpinions, opinionBoxHtml, opinionButtonHtml, opinionExtrasHtml } from './ai-opinion.js';
import { aiPrereadPanel } from './ai-preread.js';
import { bindDoiFill, doiFillHtml } from './doi-fill.js';
import { filesPanel } from './files-panel.js';

/** 체크리스트의 항목이 가리키는 칸. */
const FIELD_TARGET = {
  title: 'f-title',
  topicCodes: 'picker-topicCodes',
  role: 'f-role',
  overview: 'f-overview',
  keyFindings: 'f-keyFindings',
  relation: 'f-relation',
  anchorIds: 'picker-anchorIds',
  limitations: 'f-limitations',
};

function biblioSummary(p) {
  const parts = [p.journal, p.year, p.doi ? `DOI ${p.doi}` : p.url ? '주소 있음' : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : '학술지, 연도, DOI를 적어 두면 참고문헌이 완성됩니다.';
}

function checklistHtml(p) {
  return RECORD_FIELDS.map((f) => {
    const done = f.filled(p);
    return `<li><button type="button" class="check-chip ${done ? 'done' : ''}" data-jump="${FIELD_TARGET[f.key]}"><span class="mark">${done ? '✓' : '○'}</span>${esc(f.label)}</button></li>`;
  }).join('');
}

export function paperEditorView(params, outlet) {
  const isNew = !params.id;
  const existing = isNew ? null : store.byId('papers', params.id);

  if (!isNew && !existing) {
    render(outlet, `<p class="empty">그런 논문이 없습니다. <a href="#/papers">목록으로</a></p>`);
    return;
  }

  const paper = existing ?? emptyPaper();
  const topics = store.all('topics').sort((a, b) => a.position - b.position);
  const anchors = store.all('anchors').sort((a, b) => a.position - b.position);

  const topicGroups = TOPIC_GROUPS.map((g) => ({
    title: `${g.code}. ${g.title}`,
    items: topics.filter((t) => t.group === g.code).map((t) => ({ value: t.code, code: t.code, label: t.title })),
  }));
  const anchorGroups = ANCHOR_KINDS.map((k) => ({
    title: k.title,
    items: anchors.filter((x) => x.kind === k.kind).map((x) => ({
      value: x.id, label: x.title, indent: !!x.parent, hint: x.text && x.kind !== 'stage' ? x.text : '',
    })),
  }));

  const currentStatus = PAPER_STATUSES.find((s) => s.value === paper.status) ?? PAPER_STATUSES[1];

  render(outlet, `
    <div class="page narrow">
      <div class="page-head">
        <a href="#/papers" class="muted small">← 논문 목록</a>
      </div>

      <div class="card cite-card">
        <div class="cite-text" id="cite-preview">${buildCitation(paper).html || '<span class="muted">조각을 적으면 참고문헌이 여기 만들어집니다.</span>'}</div>
        <div class="small muted cite-note" id="cite-note"></div>
        <ul class="checklist" id="checklist">
          <li class="checklist-label">기록 항목 <span id="filled-count">${countFilled(paper)}/${RECORD_FIELDS.length}</span> 채움 · 누르면 그 칸으로 갑니다</li>
          ${checklistHtml(paper)}
        </ul>
      </div>

      ${isNew ? '' : '<div id="files-host"></div><div id="ai-host"></div>'}

      <form id="paper-form" class="paper-form" autocomplete="off">
        <details class="card section-card" id="sec-biblio" ${isNew || !paper.title ? 'open' : ''}>
          <summary>
            <h2>서지</h2>
            <span class="section-summary" id="biblio-summary">${esc(biblioSummary(paper))}</span>
            <span class="open-hint">고치기</span>
          </summary>
          <div class="section-body">
            <div class="field">
              <label for="f-title">제목</label>
              <input id="f-title" name="title" value="${esc(paper.title)}" required placeholder="원문 제목 그대로" />
            </div>
            <div class="field">
              <label for="f-authors">저자 <span class="muted">한 줄에 한 사람. 영문은 "성, 이름". 한글과 기관은 그대로</span></label>
              <textarea id="f-authors" name="authors" rows="3" placeholder="Kim, Daesoo&#10;이경화&#10;한국교육과정평가원">${esc(formatAuthorsInput(paper.authors))}</textarea>
            </div>
            <div class="grid-4">
              <div class="field"><label for="f-year">연도</label><input id="f-year" name="year" inputmode="numeric" value="${esc(paper.year ?? '')}" placeholder="모르면 비움" /></div>
              <div class="field"><label for="f-language">원문 언어</label>
                <select id="f-language" name="language">${LANGUAGES.map((l) => `<option value="${l.value}" ${paper.language === l.value ? 'selected' : ''}>${l.label}</option>`).join('')}</select></div>
              <div class="field"><label for="f-origin">국내·국외</label>
                <select id="f-origin" name="origin">${ORIGINS.map((o) => `<option value="${o.value}" ${paper.origin === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}</select></div>
              <div class="field check"><label><input type="checkbox" name="isPreprint" ${paper.isPreprint ? 'checked' : ''} /> 심사 전 원고</label></div>
            </div>
            <div class="field"><label for="f-journal">학술지 · 학회 · 발행처</label><input id="f-journal" name="journal" value="${esc(paper.journal)}" /></div>
            <div class="grid-3">
              <div class="field"><label for="f-volume">권</label><input id="f-volume" name="volume" value="${esc(paper.volume)}" /></div>
              <div class="field"><label for="f-issue">호</label><input id="f-issue" name="issue" value="${esc(paper.issue)}" /></div>
              <div class="field"><label for="f-pages">쪽</label><input id="f-pages" name="pages" value="${esc(paper.pages)}" placeholder="1531-1551" /></div>
            </div>
            <div class="grid-2">
              <div class="field"><label for="f-doi">DOI <span class="muted">적으면 서지를 저절로 가져옵니다</span></label><input id="f-doi" name="doi" value="${esc(paper.doi ?? '')}" placeholder="10.1007/…" />${doiFillHtml()}</div>
              <div class="field"><label for="f-url">주소 <span class="muted">DOI가 없을 때</span></label><input id="f-url" name="url" value="${esc(paper.url)}" /></div>
            </div>
            <details class="plain">
              <summary class="muted small">초록, 키워드</summary>
              <div class="field" style="margin-top: var(--space-3)"><label for="f-abstract">초록</label><textarea id="f-abstract" name="abstract" rows="5">${esc(paper.abstract)}</textarea></div>
              <div class="field"><label for="f-keywords">키워드${opinionButtonHtml('keywords')}</label><input id="f-keywords" name="keywords" value="${esc(paper.keywords)}" />${opinionBoxHtml('keywords')}</div>
            </details>
          </div>
        </details>

        <section class="card section-card" id="sec-record">
          <div class="section-head">
            <h2>기록</h2>
            <span class="section-summary">읽으며 채우는 아홉 항목</span>
          </div>
          <div class="section-body">
            ${opinionExtrasHtml()}

            <div class="field">
              <span class="label">확인 상태 <span class="muted">앞으로만 간다</span></span>
              <div class="segmented" role="radiogroup">
                ${PAPER_STATUSES.map((s) => `<label class="seg"><input type="radio" name="status" value="${s.value}" ${paper.status === s.value ? 'checked' : ''} /><span>${s.label}</span></label>`).join('')}
              </div>
              <p class="hint" id="status-hint">${esc(currentStatus.hint)}</p>
            </div>

            <div class="field">
              <span class="label">주제 번호 <span class="muted">여러 개 가능</span>${opinionButtonHtml('topicCodes')}</span>
              ${pickerHtml({ name: 'topicCodes', groups: topicGroups, selected: paper.topicCodes, addLabel: '주제 고르기', emptyText: '아직 주제가 없습니다' })}
              ${opinionBoxHtml('topicCodes')}
              <div class="topic-notes" id="topic-notes"></div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="f-role">맡는 일 <span class="muted">이 문헌이 내 논문에서 하는 일 하나</span>${opinionButtonHtml('role')}</label>
                <select id="f-role" name="role">
                  <option value="">아직 정하지 않음</option>
                  ${PAPER_ROLES.map((r) => `<option value="${esc(r)}" ${paper.role === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
                </select>
                ${opinionBoxHtml('role')}
              </div>
              <div class="field">
                <label for="f-relation">내 연구와의 관계${opinionButtonHtml('relation')}</label>
                <select id="f-relation" name="relation">
                  <option value="">아직 정하지 않음</option>
                  ${RELATIONS.map((r) => `<option value="${r.value}" ${paper.relation === r.value ? 'selected' : ''}>${r.label}</option>`).join('')}
                </select>
                ${opinionBoxHtml('relation')}
              </div>
            </div>
            <div class="field">
              <label for="f-relationNote">관계 한 줄</label>
              <input id="f-relationNote" name="relationNote" value="${esc(paper.relationNote)}" placeholder="예: 상반 — 순서 조건 사이에 학습 차이가 없었다" />
            </div>

            <hr class="form-divider" />

            <div class="field"><label for="f-overview">연구 개요 <span class="muted">대상(학교급, 인원), 과제, 설계, 측정</span>${opinionButtonHtml('overview')}</label><textarea id="f-overview" name="overview" rows="3">${esc(paper.overview)}</textarea>${opinionBoxHtml('overview')}</div>
            <div class="field"><label for="f-keyFindings">핵심 결과 <span class="muted">한두 문장과 쪽 번호. 직접 인용은 읽기 작업대에서 기록으로</span>${opinionButtonHtml('keyFindings')}</label><textarea id="f-keyFindings" name="keyFindings" rows="4">${esc(paper.keyFindings)}</textarea>${opinionBoxHtml('keyFindings')}</div>
            <div class="field"><label for="f-limitations">한계 <span class="muted">내 연구가 메울 수 있는 빈 곳</span>${opinionButtonHtml('limitations')}</label><textarea id="f-limitations" name="limitations" rows="3">${esc(paper.limitations)}</textarea>${opinionBoxHtml('limitations')}</div>

            <hr class="form-divider" />

            <div class="field">
              <span class="label">이어지는 곳 <span class="muted">수업 단계, 설계 원리, 연구 문제</span>${opinionButtonHtml('anchorIds')}</span>
              ${pickerHtml({ name: 'anchorIds', groups: anchorGroups, selected: paper.anchorIds, addLabel: '이어지는 곳 고르기', emptyText: '아직 이어진 곳이 없습니다' })}
              ${opinionBoxHtml('anchorIds')}
            </div>

            <div class="field"><label for="f-memo">메모 <span class="muted">출발점으로 삼은 까닭, 확인할 것</span></label><textarea id="f-memo" name="memo" rows="3">${esc(paper.memo)}</textarea></div>
          </div>
        </section>

        <details class="card section-card" ${paper.citationOverride ? 'open' : ''}>
          <summary>
            <h2>참고문헌을 손으로 고쳐 쓰기</h2>
            <span class="section-summary">비워 두면 서지 조각으로 만든다</span>
          </summary>
          <div class="section-body">
            <div class="field"><textarea name="citationOverride" rows="3">${esc(paper.citationOverride)}</textarea></div>
          </div>
        </details>

        <div class="form-actions">
          <button type="submit" class="primary">${isNew ? '논문 넣기' : '저장'} <span class="muted small">Ctrl+Enter</span></button>
          <span id="form-message" class="small"></span>
          ${isNew ? '' : `<button type="button" class="danger-soft small" data-action="delete">지우기</button>`}
        </div>
      </form>
    </div>
  `);

  const form = outlet.querySelector('#paper-form');
  const preview = outlet.querySelector('#cite-preview');
  const citeNote = outlet.querySelector('#cite-note');
  const filledCount = outlet.querySelector('#filled-count');
  const checklist = outlet.querySelector('#checklist');
  const biblioSummaryEl = outlet.querySelector('#biblio-summary');
  const statusHint = outlet.querySelector('#status-hint');
  const message = outlet.querySelector('#form-message');

  const refresh = () => {
    const { paper: draft } = readPaperForm(new FormData(form));
    const merged = { ...paper, ...draft };
    const citation = buildCitation(merged);
    preview.innerHTML = citation.html || '<span class="muted">조각을 적으면 참고문헌이 여기 만들어집니다.</span>';
    citeNote.textContent = citation.overridden ? '손으로 고쳐 쓴 참고문헌입니다. 조각을 고쳐도 바뀌지 않습니다.' : '';
    filledCount.textContent = `${countFilled(draft)}/${RECORD_FIELDS.length}`;
    checklist.querySelectorAll('li:not(.checklist-label)').forEach((li) => li.remove());
    checklist.insertAdjacentHTML('beforeend', checklistHtml(draft));
    biblioSummaryEl.textContent = biblioSummary(merged);
    statusHint.textContent = PAPER_STATUSES.find((s) => s.value === draft.status)?.hint ?? '';
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  refresh();

  // 고른 주제마다 "이 주제에서 이 논문이 하는 일" 한 줄. 체크박스가 바뀌면 줄을 다시 만들되 적던 글은 지킨다.
  const topicNotesHost = outlet.querySelector('#topic-notes');
  const topicTitle = new Map(topics.map((t) => [t.code, t.title]));
  const drawTopicNotes = () => {
    const current = {};
    for (const input of topicNotesHost.querySelectorAll('input[data-code]')) current[input.dataset.code] = input.value;
    const saved = paper.topicNotes ?? {};
    const codes = [...form.querySelectorAll('input[name="topicCodes"]:checked')].map((i) => i.value);
    topicNotesHost.innerHTML = codes.length === 0 ? '' : `
      <div class="topic-notes-label small muted">주제마다 이 논문이 하는 일 한 줄. 읽기 작업대의 "이 논문에서 볼 것"에 보입니다.</div>
      ${codes.map((code) => `
        <label class="topic-note-row">
          <span class="topic-note-code"><span class="mono">${esc(code)}</span> <span class="small muted">${esc(topicTitle.get(code) ?? '')}</span></span>
          <input name="topicNote:${esc(code)}" data-code="${esc(code)}" value="${esc(current[code] ?? saved[code] ?? '')}" placeholder="예: 먼저 시도한 조건이 고차 과제에서 유리했다는 직접 근거" />
        </label>`).join('')}`;
  };
  drawTopicNotes();
  form.addEventListener('change', (e) => { if (e.target.name === 'topicCodes') { drawTopicNotes(); refresh(); } });

  const stopPickers = bindPickers(form);
  const stopJump = delegate(outlet, 'click', '[data-jump]', (_e, b) => revealField(outlet.querySelector(`#${b.dataset.jump}`)));

  let deleteArmed = false;

  const submit = async () => {
    const { paper: draft, errors } = readPaperForm(new FormData(form));
    if (errors.length) {
      message.textContent = errors.join(' ');
      message.className = 'small tag bad';
      if (!draft.title) revealField(outlet.querySelector('#f-title'));
      return;
    }
    message.textContent = '저장하는 중…';
    message.className = 'small muted';
    try {
      const saved = await store.save('papers', { ...paper, ...draft, id: paper.id });
      message.textContent = '저장했습니다.';
      message.className = 'small tag ok';
      if (isNew) location.hash = `#/papers/${saved.id}`;
    } catch (error) {
      message.textContent = `저장하지 못했습니다: ${error.message}`;
      message.className = 'small tag bad';
    }
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });

  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); }
  };
  form.addEventListener('keydown', onKey);

  const deleteButton = form.querySelector('[data-action="delete"]');
  if (deleteButton) {
    deleteButton.addEventListener('click', async () => {
      // 두 번 눌러야 지운다. 대화 상자 대신 단추의 말이 바뀐다.
      if (!deleteArmed) {
        deleteArmed = true;
        deleteButton.textContent = '정말 지우기 (기록도 함께 사라집니다)';
        deleteButton.classList.add('danger');
        setTimeout(() => { deleteArmed = false; deleteButton.textContent = '지우기'; deleteButton.classList.remove('danger'); }, 4000);
        return;
      }
      const notes = store.where('notes', (n) => n.paperId === paper.id);
      const evidence = store.where('evidence', (e) => e.paperId === paper.id);
      await Promise.all([
        ...notes.map((n) => store.remove('notes', n.id)),
        ...evidence.map((e) => store.remove('evidence', e.id)),
        ...(store.byId('prereads', paper.id) ? [store.remove('prereads', paper.id)] : []),
        store.remove('papers', paper.id),
      ]);
      location.hash = '#/papers';
    });
  }

  // AI 미리 읽기가 폼을 읽고 채우는 손. 값은 폼에만 들어가고, 저장은 사용자가 누른다.
  const getField = (key) => readPaperForm(new FormData(form)).paper[key];
  const setField = (key, value) => {
    let el = null;
    if (key === 'topicCodes' || key === 'anchorIds') {
      const wanted = new Set(value ?? []);
      for (const box of form.querySelectorAll(`input[name="${key}"]`)) {
        const next = wanted.has(box.value);
        if (box.checked !== next) { box.checked = next; box.dispatchEvent(new Event('change', { bubbles: true })); }
      }
      el = outlet.querySelector(`#picker-${key}`);
    } else if (key === 'status') {
      const radio = form.querySelector(`input[name="status"][value="${value}"]`);
      if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); el = radio; }
    } else {
      el = form.elements[key];
      if (!el) return;
      if (el.type === 'checkbox') el.checked = Boolean(value); // isPreprint
      else el.value = key === 'authors' ? formatAuthorsInput(value ?? []) : (value ?? '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    revealField(el);
  };

  const filesHost = outlet.querySelector('#files-host');
  const stopFiles = filesHost ? filesPanel(filesHost, paper) : null;
  const aiHost = outlet.querySelector('#ai-host');
  const stopAi = aiHost ? aiPrereadPanel(aiHost, paper, { getField, setField }) : null;
  const stopDoi = bindDoiFill(form, { getField, setField }); // DOI로 서지 채우기(Crossref·DataCite). 새 논문에서도 된다
  // 기록 칸마다 "AI 의견". "이 칸에 넣기"는 미리 읽기 패널의 넣기와 같은 길로 폼에만 넣는다(저장은 사람이).
  const applyOpinion = (key) => {
    const r = store.byId('prereads', paper.id)?.data;
    if (!r) return;
    const map = {
      topicCodes: () => setField('topicCodes', [...new Set([...(getField('topicCodes') ?? []), ...(r.topicSuggestions ?? []).map((t) => t.code)])]),
      anchorIds: () => setField('anchorIds', [...new Set([...(getField('anchorIds') ?? []), ...(r.anchorSuggestions ?? []).map((a) => a.code)])]),
      role: () => setField('role', r.roleSuggestion ?? ''),
      relation: () => { setField('relation', r.relationSuggestion?.value ?? ''); if (r.relationSuggestion?.note && !getField('relationNote')) setField('relationNote', r.relationSuggestion.note); },
    };
    if (map[key]) map[key]();
    else setField(key, r[key] ?? '');
  };
  const stopOpinions = bindOpinions(form, paper.id, { onApply: applyOpinion, prereadHref: '#ai-host' });
  return () => { stopFiles?.(); stopAi?.(); stopDoi(); stopPickers(); stopJump(); stopOpinions(); };
}
