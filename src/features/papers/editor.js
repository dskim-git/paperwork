/**
 * 논문 한 편: 보고 고치는 화면. (docs/앱-청사진.md 3.2절)
 *
 * 읽기 화면과 고치기 화면을 나누지 않았다. 사용자가 한 명이고, 논문 기록은
 * 며칠에 걸쳐 조금씩 채우는 일이라 늘 고칠 수 있는 편이 손이 덜 간다.
 * 대신 참고문헌은 맨 위에 크게, 적는 즉시 다시 만들어 보여 준다.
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
import { esc, render } from '../../ui/dom.js';
import { filesPanel } from './files-panel.js';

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

  render(outlet, `
    <div class="page-head">
      <a href="#/papers" class="muted small">← 논문 목록</a>
    </div>
    <div class="cite-box">
      <div class="cite-text" id="cite-preview">${buildCitation(paper).html || '<span class="muted">조각을 적으면 참고문헌이 여기 만들어집니다.</span>'}</div>
      <div class="small muted" id="cite-note"></div>
    </div>

    ${isNew ? '' : '<div id="files-host"></div>'}

    <form id="paper-form" class="paper-form" autocomplete="off">
      <section class="form-section">
        <h2>서지 <span class="muted small">참고문헌을 만드는 조각</span></h2>
        <div class="field">
          <label for="f-title">제목</label>
          <input id="f-title" name="title" value="${esc(paper.title)}" required />
        </div>
        <div class="field">
          <label for="f-authors">저자 <span class="muted small">한 줄에 한 사람. 영문은 "성, 이름"으로 갈라 적는다. 한글과 기관은 그대로.</span></label>
          <textarea id="f-authors" name="authors" rows="3" placeholder="Kim, Daesoo&#10;이경화&#10;한국교육과정평가원">${esc(formatAuthorsInput(paper.authors))}</textarea>
        </div>
        <div class="field-row">
          <div class="field"><label for="f-year">연도</label><input id="f-year" name="year" inputmode="numeric" value="${esc(paper.year ?? '')}" placeholder="모르면 비움" /></div>
          <div class="field"><label for="f-language">원문 언어</label>
            <select id="f-language" name="language">${LANGUAGES.map((l) => `<option value="${l.value}" ${paper.language === l.value ? 'selected' : ''}>${l.label}</option>`).join('')}</select></div>
          <div class="field"><label for="f-origin">국내·국외</label>
            <select id="f-origin" name="origin">${ORIGINS.map((o) => `<option value="${o.value}" ${paper.origin === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}</select></div>
          <div class="field check"><label><input type="checkbox" name="isPreprint" ${paper.isPreprint ? 'checked' : ''} /> 심사 전 원고</label></div>
        </div>
        <div class="field"><label for="f-journal">학술지·학회·발행처</label><input id="f-journal" name="journal" value="${esc(paper.journal)}" /></div>
        <div class="field-row">
          <div class="field"><label for="f-volume">권</label><input id="f-volume" name="volume" value="${esc(paper.volume)}" /></div>
          <div class="field"><label for="f-issue">호</label><input id="f-issue" name="issue" value="${esc(paper.issue)}" /></div>
          <div class="field"><label for="f-pages">쪽</label><input id="f-pages" name="pages" value="${esc(paper.pages)}" placeholder="1531-1551" /></div>
        </div>
        <div class="field-row">
          <div class="field grow"><label for="f-doi">DOI</label><input id="f-doi" name="doi" value="${esc(paper.doi ?? '')}" placeholder="10.1007/…" /></div>
          <div class="field grow"><label for="f-url">주소 <span class="muted small">DOI가 없을 때</span></label><input id="f-url" name="url" value="${esc(paper.url)}" /></div>
        </div>
        <details>
          <summary class="muted small">초록, 키워드</summary>
          <div class="field"><label for="f-abstract">초록</label><textarea id="f-abstract" name="abstract" rows="5">${esc(paper.abstract)}</textarea></div>
          <div class="field"><label for="f-keywords">키워드</label><input id="f-keywords" name="keywords" value="${esc(paper.keywords)}" /></div>
        </details>
      </section>

      <section class="form-section">
        <h2>기록 <span class="muted small" id="filled-count">${countFilled(paper)}/${RECORD_FIELDS.length} 채움</span></h2>

        <div class="field">
          <label>확인 상태 <span class="muted small">앞으로만 간다. 전문을 읽기 전에는 논문에 인용하지 않는다.</span></label>
          <div class="radio-row">
            ${PAPER_STATUSES.map((s) => `<label class="radio"><input type="radio" name="status" value="${s.value}" ${paper.status === s.value ? 'checked' : ''} /> ${s.label}<span class="muted small"> · ${s.hint}</span></label>`).join('')}
          </div>
        </div>

        <div class="field">
          <label>주제 번호 <span class="muted small">여러 개 가능</span></label>
          <div class="check-groups">
            ${TOPIC_GROUPS.map((g) => `
              <details class="check-group" ${topics.some((t) => t.group === g.code && (paper.topicCodes ?? []).includes(t.code)) ? 'open' : ''}>
                <summary>${esc(g.code)}. ${esc(g.title)}</summary>
                ${topics.filter((t) => t.group === g.code).map((t) => `
                  <label class="check-item"><input type="checkbox" name="topicCodes" value="${esc(t.code)}" ${(paper.topicCodes ?? []).includes(t.code) ? 'checked' : ''} /> <span class="mono">${esc(t.code)}</span> ${esc(t.title)}</label>`).join('')}
              </details>`).join('')}
          </div>
        </div>

        <div class="field-row">
          <div class="field grow">
            <label for="f-role">맡는 일 <span class="muted small">논문에서 이 문헌이 하는 일 하나</span></label>
            <select id="f-role" name="role">
              <option value="">아직 정하지 않음</option>
              ${PAPER_ROLES.map((r) => `<option value="${esc(r)}" ${paper.role === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="f-relation">내 연구와의 관계</label>
            <select id="f-relation" name="relation">
              <option value="">아직 정하지 않음</option>
              ${RELATIONS.map((r) => `<option value="${r.value}" ${paper.relation === r.value ? 'selected' : ''}>${r.label}</option>`).join('')}
            </select>
          </div>
          <div class="field grow">
            <label for="f-relationNote">관계 한 줄</label>
            <input id="f-relationNote" name="relationNote" value="${esc(paper.relationNote)}" placeholder="상반: 순서 조건 사이에 학습 차이가 없었다" />
          </div>
        </div>

        <div class="field"><label for="f-overview">연구 개요 <span class="muted small">대상(학교급, 인원), 과제, 설계, 측정</span></label><textarea id="f-overview" name="overview" rows="3">${esc(paper.overview)}</textarea></div>
        <div class="field"><label for="f-keyFindings">핵심 결과 <span class="muted small">한두 문장과 쪽 번호. 직접 인용할 문장은 읽기 작업대에서 기록으로 남긴다.</span></label><textarea id="f-keyFindings" name="keyFindings" rows="4">${esc(paper.keyFindings)}</textarea></div>

        <div class="field">
          <label>이어지는 곳 <span class="muted small">수업 단계, 설계 원리, 연구 문제</span></label>
          <div class="check-groups">
            ${ANCHOR_KINDS.map((k) => `
              <details class="check-group" ${anchors.some((x) => x.kind === k.kind && (paper.anchorIds ?? []).includes(x.id)) ? 'open' : ''}>
                <summary>${esc(k.title)}</summary>
                ${anchors.filter((x) => x.kind === k.kind).map((x) => `
                  <label class="check-item ${x.parent ? 'indent' : ''}"><input type="checkbox" name="anchorIds" value="${esc(x.id)}" ${(paper.anchorIds ?? []).includes(x.id) ? 'checked' : ''} /> ${esc(x.title)}${x.text && x.kind !== 'stage' ? ` <span class="muted small">${esc(x.text)}</span>` : ''}</label>`).join('')}
              </details>`).join('')}
          </div>
        </div>

        <div class="field"><label for="f-limitations">한계 <span class="muted small">내 연구가 메울 수 있는 빈 곳</span></label><textarea id="f-limitations" name="limitations" rows="3">${esc(paper.limitations)}</textarea></div>
        <div class="field"><label for="f-memo">메모 <span class="muted small">출발점으로 삼은 까닭, 확인할 것 등</span></label><textarea id="f-memo" name="memo" rows="3">${esc(paper.memo)}</textarea></div>
      </section>

      <section class="form-section">
        <details ${paper.citationOverride ? 'open' : ''}>
          <summary class="muted small">참고문헌을 손으로 고쳐 쓰기 <span class="muted">(비워 두면 위 조각으로 만든다)</span></summary>
          <div class="field"><textarea name="citationOverride" rows="3">${esc(paper.citationOverride)}</textarea></div>
        </details>
      </section>

      <div class="form-actions">
        <button type="submit" class="primary">${isNew ? '논문 넣기' : '저장'} <span class="muted small">Ctrl+Enter</span></button>
        <span id="form-message" class="small"></span>
        ${isNew ? '' : `<button type="button" class="danger-soft" data-action="delete">지우기</button>`}
      </div>
    </form>
  `);

  const form = outlet.querySelector('#paper-form');
  const preview = outlet.querySelector('#cite-preview');
  const citeNote = outlet.querySelector('#cite-note');
  const filledCount = outlet.querySelector('#filled-count');
  const message = outlet.querySelector('#form-message');

  const refresh = () => {
    const { paper: draft } = readPaperForm(new FormData(form));
    const citation = buildCitation({ ...paper, ...draft });
    preview.innerHTML = citation.html || '<span class="muted">조각을 적으면 참고문헌이 여기 만들어집니다.</span>';
    citeNote.textContent = citation.overridden ? '손으로 고쳐 쓴 참고문헌입니다. 조각을 고쳐도 바뀌지 않습니다.' : '';
    filledCount.textContent = `${countFilled(draft)}/${RECORD_FIELDS.length} 채움`;
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  refresh();

  let deleteArmed = false;

  const submit = async () => {
    const { paper: draft, errors } = readPaperForm(new FormData(form));
    if (errors.length) {
      message.textContent = errors.join(' ');
      message.className = 'small tag bad';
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
        store.remove('papers', paper.id),
      ]);
      location.hash = '#/papers';
    });
  }

  const filesHost = outlet.querySelector('#files-host');
  const stopFiles = filesHost ? filesPanel(filesHost, paper) : null;
  return () => { stopFiles?.(); };
}
