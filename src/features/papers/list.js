/**
 * 논문 목록. (docs/앱-청사진.md 3.2절)
 *
 * 한 줄이 참고문헌이다. 논문을 다시 찾을 때 필요한 것이 그것이고, 원고의 참고문헌에
 * 그대로 옮겨 적는 것도 그것이다. 제목·저자 칸을 따로 두지 않는다.
 *
 * 연도 내림차순이 기본. 연도를 모르는 것은 어느 정렬이든 뒤로 간다.
 * 위에는 찾기 칸과 정렬만 두고, 거르는 조건 넷은 "거르기"를 눌러야 나온다(조건이 걸려 있으면 열려 있다).
 * 한 줄의 꼬리표는 상태, 주제 번호, 맡는 일, 채운 칸 넷으로 줄였다. 국내·국외는 참고문헌에서 읽힌다.
 *
 * 거르는 조건은 모듈 안에 두고, 주소의 ?topic=과 ?role=만 처음 값으로 받는다.
 * 글자를 칠 때마다 주소를 바꾸면 화면이 통째로 다시 그려져 입력 초점을 잃는다.
 */

import { buildCitation, citationSortKey } from '../../lib/apa.js';
import { ORIGINS, PAPER_ROLES, PAPER_STATUSES, countFilled, RECORD_FIELDS } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { currentQuery } from '../../app/router.js';
import { delegate, esc, render } from '../../ui/dom.js';

const filter = { topic: '', status: '', origin: '', role: '', q: '', sort: 'year-desc' };

const SORTS = [
  { value: 'year-desc', label: '최근 연도부터' },
  { value: 'year-asc', label: '오래된 연도부터' },
  { value: 'author', label: '저자 가나다·알파벳순' },
  { value: 'updated', label: '최근 고친 순' },
];

/** 조건에 맞는 논문을 골라 정렬한다. 순수 함수. */
export function selectPapers(papers, f) {
  const q = f.q.trim().toLowerCase();
  let list = papers.filter((p) => {
    if (f.topic && !(p.topicCodes ?? []).includes(f.topic)) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.origin && p.origin !== f.origin) return false;
    if (f.role && p.role !== f.role) return false;
    if (q) {
      const hay = [p.title, p.journal, p.memo, p.overview, p.keyFindings, ...(p.authors ?? []).map((a) => `${a.family} ${a.given ?? ''}`)]
        .join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const yearOf = (p) => (Number.isInteger(p.year) ? p.year : null);
  if (f.sort === 'year-desc' || f.sort === 'year-asc') {
    const dir = f.sort === 'year-desc' ? -1 : 1;
    list.sort((a, b) => {
      const ya = yearOf(a); const yb = yearOf(b);
      if (ya === null && yb === null) return citationSortKey(a).localeCompare(citationSortKey(b));
      if (ya === null) return 1; // 연도 모르는 것은 늘 뒤
      if (yb === null) return -1;
      return (ya - yb) * dir || citationSortKey(a).localeCompare(citationSortKey(b));
    });
  } else if (f.sort === 'author') {
    list.sort((a, b) => citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
  } else {
    list.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }
  return list;
}

export function papersListView(_params, outlet) {
  const query = currentQuery();
  if (query.has('topic')) filter.topic = query.get('topic');
  if (query.has('role')) filter.role = query.get('role');

  const topics = store.all('topics').sort((a, b) => a.position - b.position);
  const activeFilters = () => ['topic', 'status', 'origin', 'role'].filter((k) => filter[k]).length;

  render(outlet, `
    <div class="page">
      <div class="page-head">
        <h1>논문</h1>
        <div class="actions"><a class="btn primary" href="#/papers/new">+ 새 논문</a></div>
      </div>
      <form id="paper-filters" autocomplete="off">
        <div class="search-bar">
          <input type="search" name="q" placeholder="제목, 저자, 학술지, 메모에서 찾기" value="${esc(filter.q)}" />
          <select name="sort" style="width: auto; min-height: 42px; font-size: var(--text-s)">
            ${SORTS.map((s) => `<option value="${s.value}" ${filter.sort === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}
          </select>
        </div>
        <details class="filters-more" ${activeFilters() ? 'open' : ''}>
          <summary>거르기 <span id="filter-count" class="tag">${activeFilters() || ''}</span></summary>
          <div class="filters">
            <select name="topic">
              <option value="">모든 주제</option>
              ${topics.map((t) => `<option value="${esc(t.code)}" ${filter.topic === t.code ? 'selected' : ''}>${esc(t.code)} ${esc(t.title)}</option>`).join('')}
            </select>
            <select name="status">
              <option value="">모든 상태</option>
              ${PAPER_STATUSES.map((s) => `<option value="${s.value}" ${filter.status === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}
            </select>
            <select name="origin">
              <option value="">국내·국외</option>
              ${ORIGINS.map((o) => `<option value="${o.value}" ${filter.origin === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}
            </select>
            <select name="role">
              <option value="">모든 맡는 일</option>
              ${PAPER_ROLES.map((r) => `<option value="${esc(r)}" ${filter.role === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
              <option value="__none" ${filter.role === '__none' ? 'selected' : ''}>맡는 일 비어 있음</option>
            </select>
          </div>
        </details>
      </form>
      <div class="card list-card" id="paper-rows"></div>
    </div>
  `);

  const rows = outlet.querySelector('#paper-rows');
  const form = outlet.querySelector('#paper-filters');
  const filterCount = outlet.querySelector('#filter-count');

  const draw = () => {
    const f = { ...filter };
    let papers = store.all('papers');
    if (f.role === '__none') {
      papers = papers.filter((p) => !p.role);
      f.role = '';
    }
    const list = selectPapers(papers, f);
    const n = activeFilters();
    filterCount.textContent = n ? String(n) : '';
    filterCount.hidden = !n;
    render(rows, `
      <div class="list-count">${list.length}편${papers.length !== list.length ? ` <span class="muted">/ 전체 ${store.all('papers').length}편</span>` : ''}</div>
      ${list.length === 0 ? `<p class="empty">조건에 맞는 논문이 없습니다.</p>` : `
        <ul class="paper-list">${list.map(paperRow).join('')}</ul>`}
    `);
  };

  const onFilter = () => {
    const data = new FormData(form);
    for (const key of Object.keys(filter)) filter[key] = String(data.get(key) ?? '');
    draw();
  };
  form.addEventListener('input', onFilter);
  form.addEventListener('change', onFilter);
  form.addEventListener('submit', (e) => e.preventDefault());

  const stopClick = delegate(rows, 'click', 'li.paper-item', (event, item) => {
    if (event.target.closest('a')) return; // DOI 링크 등은 그대로 둔다
    location.hash = `#/papers/${item.dataset.id}`;
  });

  draw();
  const unsubscribe = store.subscribe(draw);
  return () => { unsubscribe(); stopClick(); };
}

/** 채운 칸 수를 작은 막대 여덟 개로. 숫자보다 빨리 읽힌다. */
function fillBar(filled) {
  return `<span class="fill-bar" title="기록 ${filled}/${RECORD_FIELDS.length} 채움">${RECORD_FIELDS.map((_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`).join('')}</span>`;
}

function paperRow(p) {
  const citation = buildCitation(p);
  const filled = countFilled(p);
  const status = PAPER_STATUSES.find((s) => s.value === p.status);
  const statusClass = p.status === 'fulltext' ? 'ok' : p.status === 'abstract' ? '' : 'warn';
  const codes = (p.topicCodes ?? []).join(' ');
  return `
    <li class="paper-item" data-id="${esc(p.id)}">
      <div class="paper-cite">${citation.html || '<span class="muted">(제목 없음)</span>'}</div>
      <div class="paper-meta">
        <span class="tag ${statusClass}">${esc(status?.label ?? p.status)}</span>
        ${p.isPreprint ? `<span class="tag">심사 전</span>` : ''}
        ${codes ? `<span class="codes">${esc(codes)}</span>` : `<span class="tag warn">주제 없음</span>`}
        ${p.role ? `<span class="dot">${esc(p.role)}</span>` : `<span class="tag warn">맡는 일 없음</span>`}
        <span class="dot muted">기록 ${filled}/${RECORD_FIELDS.length}${fillBar(filled)}</span>
        ${store.byId('prereads', p.id) ? `<span class="dot ai-mark" title="AI 미리 읽기 결과가 있습니다. 논문 화면과 읽기 작업대의 기록 칸에서 'AI 의견'으로 봅니다">✦ AI 의견 있음</span>` : ''}
      </div>
    </li>`;
}
