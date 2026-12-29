/**
 * 논문 후보. (docs/앱-청사진.md 3.8절, 2.7절)
 *
 * 검색이 가져온 논문을 바로 논문 목록에 넣지 않고 여기 쌓아 두고, 연구자가 주제별로 살펴본 뒤
 * "논문에 넣기"를 눌러야 논문이 된다. 논문 목록은 "읽기로 한 것"만 담는다.
 *
 * 틀은 주장과 근거 화면과 같은 list-detail이다.
 *   - 위 한 줄: 셈 타일(검토 전 · 넣음 · 제외 · 여러 주제). 누르면 그 상태로 거른다.
 *   - 왼쪽: 주제 목록(I/A/B/M 묶음). 주제마다 검토 전 수. 맨 위 "모든 주제".
 *   - 오른쪽: 고른 주제의 설명(확인할 질문)과 후보 카드들. 카드마다 서지, 요약, 주제마다 "왜 이 주제에" 한 줄,
 *     그리고 단추(논문에 넣기 / 제외). 여러 주제에 걸친 후보는 왼쪽 띠와 꼬리표로 눈에 띄게 한다.
 *
 * 논문에 넣을 때 카드의 주제 체크박스로 "어느 주제에 넣을지"를 고른다(기본은 전부). 고른 주제와 그 한 줄이
 * 논문의 topicCodes와 topicNotes가 되어 읽기 작업대의 "이 논문에서 볼 것"에 나온다.
 * 같은 논문이 이미 목록에 있으면(DOI나 제목이 같음) 새로 만들지 않고 그 논문에 주제를 보탠다.
 *
 * 화면 상태(고른 주제, 거르기, 접힌 카드)는 모듈 안에 산다. 주소의 ?topic=만 처음 값으로 받는다.
 */

import { currentQuery } from '../../app/router.js';
import {
  candidateLinks, CANDIDATE_KINDS, CANDIDATE_SORTS, CANDIDATE_STATUSES, CONFIDENCE, effectiveStatus, findSame, isMultiTopic, mergeIntoPaper,
  paperFromCandidate, readCandidateForm, selectCandidates, tallyCandidates,
} from '../../data/candidates.js';
import { DoiLookupError, lookupAbstract, lookupDoi, lookupOpenCopies } from '../../data/doi-lookup.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import * as store from '../../data/store.js';
import { parseAuthorsInput } from '../../lib/authors.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { bindPickers, pickerHtml } from '../../ui/picker.js';

const GUIDE_KEY = 'paperwork.candGuideOpen';
const QUESTION_LABEL = { I: '확보할 근거', A: '확인할 질문', B: '가져올 핵심', M: '문헌에서 확보할 것' };

const filter = { topic: '', status: 'pending', origin: '', multi: false, q: '', sort: 'relevance' };

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function authorsText(list, korean) {
  const names = (list ?? []).filter((a) => a?.family).map((a) => (a.given && !korean ? `${a.family}, ${a.given}` : a.given ? `${a.family}${a.given}` : a.family));
  if (names.length === 0) return '저자 미확인';
  if (names.length > 6) return `${names.slice(0, 6).join('; ')} 외 ${names.length - 6}명`;
  return names.join('; ');
}

export function candidatesView(_params, outlet) {
  const query = currentQuery();
  if (query.has('topic')) filter.topic = query.get('topic');
  if (query.has('status')) filter.status = query.get('status');

  let mobileView = filter.topic ? 'detail' : 'list';
  let guideOpen = localStorage.getItem(GUIDE_KEY) !== '0';
  // 주제 머리와 안내는 화면에 들어올 때마다 접힌 채로 시작한다. 이 화면 안에서 주제를 옮기는 동안만 펼친 상태를 기억한다.
  let introOpen = false;
  let adding = false;
  // 펼쳐 둔 메모(후보 id). 저장하면 다시 그려지므로 여기에 둬야 펼친 채로 남는다.
  const openNotes = new Set();
  const openAbstracts = new Set(); // 펼친 초록의 후보 id. 다시 그려도 펼친 채로.
  const abstractState = new Map(); // 후보 id → { loading } | { error }. "초록 불러오기·공개본 찾기"의 진행과 실패
  // 카드는 한 번에 PAGE편씩만 그린다. 735편을 한꺼번에 그리면 탭을 열 때 한참 멈춘다.
  // 아래 끝(더 보기)이 보이면 다음 묶음을 이어 붙인다. 고르는 조건이 바뀌면 처음 묶음으로 돌아간다.
  const PAGE = 30;
  let shown = PAGE;
  let moreObserver = null;
  let drawFrame = 0;
  let stopPickers = null;
  let doiController = null;

  outlet.classList.add('fill');

  function ctx() {
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const topicsByCode = new Map(topics.map((t) => [t.code, t]));
    const papers = store.all('papers');
    const papersById = new Map(papers.map((p) => [p.id, p]));
    const candidates = store.all('candidates');
    return { topics, topicsByCode, papers, papersById, candidates };
  }

  // ── 그리기 ──────────────────────────────────────────────────────────────
  function draw() {
    const { topics, topicsByCode, papersById, candidates } = ctx();
    const topic = filter.topic ? topicsByCode.get(filter.topic) ?? null : null;
    if (filter.topic && !topic) filter.topic = '';

    const scopeTally = tallyCandidates(candidates, filter.topic, papersById);
    const listScroll = outlet.querySelector('.claims-list')?.scrollTop ?? 0;
    const detailScroll = outlet.querySelector('.claims-detail')?.scrollTop ?? 0;

    const tiles = [
      { key: 'pending', label: '검토 전', count: scopeTally.pending, cls: 'cand-pending', hint: '살펴보고 넣을지 정한다' },
      { key: 'accepted', label: '넣음', count: scopeTally.accepted, cls: 'cand-accepted', hint: '논문 목록에 들어갔다' },
      { key: 'rejected', label: '제외', count: scopeTally.rejected, cls: 'cand-rejected', hint: '맞지 않아 뺐다. 되돌릴 수 있다' },
    ];

    const list = selectCandidates(candidates, filter, papersById);

    render(outlet, `
      <div class="claims-shell cand-shell" data-view="${mobileView}">
        <div class="claims-top">
          <div class="claims-title">
            <h1>후보</h1>
            <span class="small muted">검색으로 모은 논문 ${scopeTally.total}편${filter.topic ? ` (${esc(filter.topic)})` : ''}. 살펴보고 읽을 것만 논문에 넣습니다.</span>
            <span class="spacer" style="flex:1"></span>
            <a href="#/search${filter.topic ? `?topic=${encodeURIComponent(filter.topic)}` : ''}" class="small">AI로 더 찾기 →</a>
          </div>
          <div class="stage-row cand-tiles">
            ${tiles.map((t) => `<button type="button" class="stage-tile ${t.cls} ${filter.status === t.key ? 'active' : ''}" data-status="${t.key}"><span class="stage-count">${t.count}</span><span class="stage-label">${t.label}</span><span class="stage-hint">${t.hint}</span></button>`).join('')}
            <button type="button" class="stage-tile cand-multi ${filter.multi ? 'active' : ''}" data-multi><span class="stage-count">${scopeTally.multi}</span><span class="stage-label">여러 주제에 걸침</span><span class="stage-hint">모든 주제에서 검토할 것</span></button>
            <button type="button" class="stage-tile ${filter.status === '' && !filter.multi ? 'active' : ''}" data-status=""><span class="stage-count">${scopeTally.total}</span><span class="stage-label">모두</span><span class="stage-hint">국내 ${scopeTally.domestic} · 국외 ${scopeTally.foreign}</span></button>
          </div>
        </div>
        <div class="claims-panes">
          <div class="claims-list">${topicListHtml(topics, candidates, papersById)}</div>
          <div class="claims-detail">
            <button type="button" class="small detail-back" data-action="back">← 주제 목록</button>
            ${introHtml(topic, scopeTally)}
            ${filtersHtml(list.length)}
            <div class="cand-results">${resultsHtml(list, topicsByCode, papersById)}</div>
            ${addFormHtml(topics)}
          </div>
        </div>
      </div>
    `);

    const listEl = outlet.querySelector('.claims-list');
    const detailEl = outlet.querySelector('.claims-detail');
    if (listEl) listEl.scrollTop = listScroll;
    if (detailEl) detailEl.scrollTop = detailScroll;
    stopPickers?.();
    const addForm = outlet.querySelector('#cand-add-form');
    stopPickers = addForm ? bindPickers(addForm) : null;
    // details의 toggle은 위로 올라오지 않아 위임으로 못 듣는다. 그릴 때마다 직접 단다.
    outlet.querySelector('[data-guide]')?.addEventListener('toggle', (e) => { guideOpen = e.target.open; localStorage.setItem(GUIDE_KEY, guideOpen ? '1' : '0'); });
    outlet.querySelector('[data-intro]')?.addEventListener('toggle', (e) => {
      introOpen = e.target.open;
      const hint = e.target.querySelector('.cand-intro-hint');
      if (hint) hint.textContent = introOpen ? '접기' : '펼치기';
    });
    fitNotes(outlet);
    watchMore();
  }

  function moreHtml(total) {
    if (total <= shown) return '';
    return `<div class="cand-more"><button type="button" class="small" data-action="more">더 보기 · ${shown} / ${total}편</button></div>`;
  }

  function resultsHtml(list, topicsByCode, papersById) {
    if (list.length === 0) return `<p class="empty">${emptyText()}</p>`;
    return `<ul class="cand-cards">${list.slice(0, shown).map((c) => cardHtml(c, topicsByCode, papersById)).join('')}</ul>${moreHtml(list.length)}`;
  }

  // 카드 목록만 다시 그린다(찾는 글자를 칠 때). 입력 초점을 잃지 않게.
  function drawResults() {
    const { topicsByCode, papersById, candidates } = ctx();
    const list = selectCandidates(candidates, filter, papersById);
    const box = outlet.querySelector('.cand-results');
    const n = outlet.querySelector('.cand-n');
    if (n) n.textContent = `${list.length}편`;
    if (!box) { draw(); return; }
    box.innerHTML = resultsHtml(list, topicsByCode, papersById);
    fitNotes(box);
    watchMore();
  }

  // 다음 묶음을 목록 끝에 이어 붙인다. 이미 그린 카드는 건드리지 않는다(적던 메모, 펼친 것 그대로).
  function showMore() {
    const { topicsByCode, papersById, candidates } = ctx();
    const list = selectCandidates(candidates, filter, papersById);
    const ul = outlet.querySelector('.cand-cards');
    if (!ul || shown >= list.length) return;
    const next = list.slice(shown, shown + PAGE);
    shown += next.length;
    ul.insertAdjacentHTML('beforeend', next.map((c) => cardHtml(c, topicsByCode, papersById)).join(''));
    outlet.querySelector('.cand-more')?.remove();
    ul.insertAdjacentHTML('afterend', moreHtml(list.length));
    watchMore();
  }

  function watchMore() {
    moreObserver?.disconnect();
    const more = outlet.querySelector('.cand-more');
    if (!more || typeof IntersectionObserver === 'undefined') return;
    moreObserver = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) showMore();
    }, { rootMargin: '600px 0px' });
    moreObserver.observe(more);
  }

  // 자료가 바뀔 때(처음 불러올 때는 컬렉션마다 한 번씩) 여러 번 오는 알림을 한 번 그리기로 모은다.
  function scheduleDraw() {
    if (drawFrame) return;
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      if (adding) return;
      if (outlet.querySelector('.cand-note:focus, #cand-filters input:focus')) return;
      draw();
    });
  }

  // 메모 칸은 적은 만큼 늘어나 글이 다 보이게 한다(field-sizing을 못 쓰는 브라우저용).
  function fitNote(el) {
    if (!el.offsetParent) return; // 숨은 칸은 높이를 잴 수 없다
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }
  // 메모는 길어질 수 있어(상담 기록 등) 접어 둔다. 접으면 첫 줄과 길이만, 펼치면 전체를 읽고 고친다. 처음에는 모두 접어 둔다.
  function noteHtml(c) {
    const note = c.note ?? '';
    const open = openNotes.has(c.id);
    const first = note.split('\n').find((line) => line.trim()) ?? '';
    const lines = note ? note.split('\n').length : 0;
    return `
      <details class="cand-note-box" data-note-box ${open ? 'open' : ''}>
        <summary class="small">
          <span class="cand-note-label">메모</span>
          ${note
            ? `<span class="cand-note-preview">${esc(first)}</span><span class="muted cand-note-size">${lines}줄 · ${note.length}자</span>`
            : '<span class="muted">비어 있음</span>'}
        </summary>
        <textarea class="cand-note" data-note rows="1" placeholder="메모: 왜 넣는지, 왜 빼는지, 확인할 것, 상담한 내용">${esc(note)}</textarea>
      </details>`;
  }

  function fitNotes(root) {
    root.querySelectorAll('.cand-note').forEach(fitNote);
  }

  function emptyText() {
    if (filter.q) return '찾는 글자에 맞는 후보가 없습니다.';
    if (filter.status === 'pending') return filter.topic ? '이 주제에 검토할 후보가 더 없습니다. "AI로 더 찾기"로 후보를 보태거나 아래에서 직접 적을 수 있습니다.' : '검토할 후보가 없습니다.';
    if (filter.status === 'accepted') return '아직 논문에 넣은 후보가 없습니다.';
    if (filter.status === 'rejected') return '제외한 후보가 없습니다.';
    return '후보가 없습니다.';
  }

  function topicListHtml(topics, candidates, papersById) {
    const all = tallyCandidates(candidates, '', papersById);
    return `
      <button type="button" class="claim-item cand-topic ${filter.topic === '' ? 'active' : ''}" data-topic="">
        <span class="claim-item-body"><span class="claim-item-text"><strong>모든 주제</strong></span><span class="claim-item-meta">검토 전 ${all.pending} · 넣음 ${all.accepted}</span></span>
        ${all.pending ? `<span class="badge cand-count">${all.pending}</span>` : ''}
      </button>
      ${TOPIC_GROUPS.map((g) => {
        const rows = topics.filter((t) => t.group === g.code);
        return `<div class="list-group">
          <div class="list-head"><span class="list-head-title">${esc(g.code)}. ${esc(g.title)}</span></div>
          ${rows.map((t) => {
            const tally = tallyCandidates(candidates, t.code, papersById);
            return `<button type="button" class="claim-item cand-topic ${filter.topic === t.code ? 'active' : ''} ${tally.total === 0 ? 'is-empty' : ''}" data-topic="${esc(t.code)}">
              <span class="mono small cand-code">${esc(t.code)}</span>
              <span class="claim-item-body"><span class="claim-item-text">${esc(t.title)}</span><span class="claim-item-meta">${tally.total ? `검토 전 ${tally.pending} · 넣음 ${tally.accepted} · 제외 ${tally.rejected}` : '후보 없음'}</span></span>
              ${tally.pending ? `<span class="badge cand-count">${tally.pending}</span>` : ''}
            </button>`;
          }).join('')}
        </div>`;
      }).join('')}`;
  }

  // 주제 머리(질문·맡는 일·연결·링크)와 "이 화면에서 하는 일"을 한 덩어리로 접고 편다. 접으면 제목 줄만 남는다.
  function introHtml(topic, tally) {
    const title = topic
      ? `<span class="tag mono">${esc(topic.code)}</span><strong>${esc(topic.title)}</strong>
          <span class="small muted">검토 전 ${tally.pending} · 넣음 ${tally.accepted} · 제외 ${tally.rejected}</span>`
      : '<strong>모든 주제의 후보</strong><span class="small muted">왼쪽에서 주제를 고르면 그 주제의 질문과 함께 봅니다.</span>';
    return `
      <details class="cand-intro" ${introOpen ? 'open' : ''} data-intro>
        <summary class="detail-kind" title="눌러서 접거나 펼칩니다">${title}<span class="small muted cand-intro-hint">${introOpen ? '접기' : '펼치기'}</span></summary>
        ${topic ? topicHeadHtml(topic) : ''}
        ${guideHtml()}
      </details>`;
  }

  function topicHeadHtml(topic) {
    const qLabel = QUESTION_LABEL[topic.group] ?? '확인할 질문';
    return `
      <div class="cand-topic-head">
        <dl class="topic-dl">
          ${topic.question ? `<dt>${esc(qLabel)}</dt><dd>${esc(topic.question)}</dd>` : ''}
          ${topic.role ? `<dt>${esc(topic.group === 'M' ? '쓰는 곳' : '맡는 일')}</dt><dd>${esc(topic.role)}</dd>` : ''}
          ${topic.connection ? `<dt>${esc(topic.group === 'B' ? '대응하는 수업 단계' : '본 연구와의 연결')}</dt><dd>${esc(topic.connection)}</dd>` : ''}
        </dl>
        <p class="small topic-links"><a href="#/papers?topic=${encodeURIComponent(topic.code)}">이 주제의 논문 보기 →</a> · <a href="#/claims?topic=${encodeURIComponent(topic.code)}">이 주제의 주장 →</a> · <a href="#/search?topic=${encodeURIComponent(topic.code)}">이 주제로 AI 찾기 →</a></p>
      </div>`;
  }

  function guideHtml() {
    return `
      <details class="plain cand-guide" ${guideOpen ? 'open' : ''} data-guide>
        <summary class="small">이 화면에서 하는 일</summary>
        <div class="guide small">
          <p>후보는 주제의 검색어로 웹과 Crossref를 뒤져 모은 논문입니다. 서지는 확인했지만 <strong>이 연구에 맞는지는 아직 아무도 판단하지 않았습니다.</strong> 그 판단이 이 화면의 일입니다.</p>
          <ol class="guide-steps">
            <li>카드의 제목, 요약, "왜 이 주제에"를 읽습니다. 모자라면 <strong>초록</strong>을 펼칩니다(없으면 "초록·공개본 찾기"). 더 보려면 DOI나 원문 쪽을 엽니다. 출판사 사이트가 열리지 않는 날(503 같은 오류)에는 "공개본"의 다른 사본, Scholar의 "모든 버전", Semantic Scholar에서 같은 논문을 찾으세요.</li>
            <li>읽어 볼 만하면 <strong>논문에 넣기</strong>. 여러 주제에 걸친 후보는 넣을 주제를 체크박스로 고릅니다. 논문은 "존재 확인" 상태로 들어가고, 읽기 작업대에서 그 주제의 질문이 <em>이 논문에서 볼 것</em>으로 보입니다.</li>
            <li>맞지 않으면 <strong>제외</strong>. 까닭을 메모에 남겨 두면 나중에 같은 논문을 다시 찾았을 때 헤매지 않습니다. 되돌릴 수 있습니다.</li>
          </ol>
          <p class="muted">여러 주제에 걸친 후보(파란 띠)는 어느 한 주제에서 넣거나 빼면 다른 주제에서도 같은 상태가 됩니다. 그래서 그런 후보는 모든 주제의 질문을 함께 떠올리며 봅니다.</p>
        </div>
      </details>`;
  }

  function filtersHtml(n) {
    return `
      <form class="cand-filters" id="cand-filters" autocomplete="off">
        <input type="search" name="q" placeholder="제목, 저자, 요약에서 찾기" value="${esc(filter.q)}" />
        <select name="origin"><option value="">국내 + 국외</option><option value="domestic" ${filter.origin === 'domestic' ? 'selected' : ''}>국내만</option><option value="foreign" ${filter.origin === 'foreign' ? 'selected' : ''}>국외만</option></select>
        <select name="sort">${CANDIDATE_SORTS.map((s) => `<option value="${s.value}" ${filter.sort === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
        <span class="small muted cand-n">${n}편</span>
      </form>`;
  }

  function cardHtml(c, topicsByCode, papersById) {
    const status = effectiveStatus(c, papersById);
    const multi = isMultiTopic(c);
    const conf = CONFIDENCE[c.confidence] ?? CONFIDENCE.medium;
    const korean = c.language === 'ko';
    const bits = [c.journal, c.year, c.volume && `${c.volume}${c.issue ? `(${c.issue})` : ''}`, c.pages].filter(Boolean).join(', ');
    const kind = c.kind && c.kind !== 'journal' ? CANDIDATE_KINDS[c.kind] : '';
    const paper = c.paperId ? papersById.get(c.paperId) : null;
    const otherCodes = (c.topics ?? []).map((t) => t.code).filter((code) => code !== filter.topic);
    const fetching = abstractState.get(c.id);
    const wantAbstract = !c.abstract && !c.abstractMissing; // 색인에 없다고 확인된 초록은 다시 찾지 않는다
    return `
      <li class="cand-card ${multi ? 'multi' : ''} is-${status}" data-id="${esc(c.id)}">
        <div class="cand-head">
          <span class="tag">${korean ? '국내' : '국외'}</span>
          <span class="tag ${conf.cls}">${conf.label}</span>
          ${c.isPreprint ? '<span class="tag warn">심사 전</span>' : ''}
          ${kind ? `<span class="tag">${esc(kind)}</span>` : ''}
          <span class="small muted">${esc(bits)}</span>
          <span class="spacer" style="flex:1"></span>
          ${multi ? `<span class="multi-badge" title="이 후보는 여러 주제에 걸칩니다. 모든 주제의 질문을 떠올리며 보세요">여러 주제${otherCodes.length ? `: ${otherCodes.map(esc).join(' · ')}` : ''}</span>` : ''}
        </div>
        <p class="cand-title">${esc(c.title)}</p>
        ${c.titleAlt ? `<p class="small muted cand-alt">${esc(c.titleAlt)}</p>` : ''}
        <p class="small cand-authors">${esc(authorsText(c.authors, korean))}</p>
        ${c.summary ? `<p class="small cand-summary">${esc(c.summary)}</p>` : ''}
        ${c.abstract ? `<details class="plain small cand-abstract" data-abstract-box ${openAbstracts.has(c.id) ? 'open' : ''}><summary class="muted">초록${c.abstractSource ? ` · ${esc(c.abstractSource)}에서 불러옴` : ''}</summary><p class="cand-summary">${esc(c.abstract)}</p></details>` : ''}
        <div class="cand-fits">
          ${(c.topics ?? []).map((t) => {
            const topic = topicsByCode.get(t.code);
            const current = t.code === filter.topic;
            return `<label class="fit-row ${current ? 'current' : ''}">
              ${status === 'pending' ? `<input type="checkbox" name="topic" value="${esc(t.code)}" checked />` : '<span class="fit-dot"></span>'}
              <span class="fit-body"><span class="mono">${esc(t.code)}</span> <span class="fit-topic">${esc(topic?.title ?? '')}</span>${t.fit ? `<span class="fit-text">${esc(t.fit)}</span>` : ''}</span>
            </label>`;
          }).join('')}
        </div>
        <div class="cand-actions">
          ${status === 'pending'
            ? `<button type="button" class="primary small" data-accept>논문에 넣기</button><button type="button" class="small" data-reject>제외</button>`
            : status === 'accepted'
              ? `<span class="tag ok">넣음${c.decidedAt ? ` · ${new Date(c.decidedAt).toLocaleDateString('ko-KR')}` : ''}</span>${paper ? `<a href="#/papers/${esc(paper.id)}" class="small">논문 열기 →</a>` : ''}`
              : `<span class="tag">제외</span><button type="button" class="link small" data-restore>되돌리기</button>`}
          ${c.doi && (wantAbstract || !Array.isArray(c.copies)) ? `<button type="button" class="link small" data-abstract ${fetching?.loading ? 'disabled' : ''} title="출판사 사이트를 열지 않고 공개 색인(Crossref, OpenAlex 등)에서 초록과 누구나 열 수 있는 사본을 찾아 이 카드에 둡니다">${fetching?.loading ? '찾는 중…' : wantAbstract ? '초록·공개본 찾기' : '공개본 찾기'}</button>` : ''}
          ${candidateLinks(c).map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener" class="small" title="${esc(l.title)}">${esc(l.label)}</a>`).join('')}
          ${Array.isArray(c.copies) ? (c.copies.length
            ? `<span class="small cand-copies"><span class="muted">공개본</span> ${c.copies.map((k) => `<a href="${esc(k.href)}" target="_blank" rel="noopener" title="누구나 열 수 있는 사본">${esc(k.label)}${k.pdf ? ' PDF' : ''}</a>`).join(' · ')}</span>`
            : '<span class="small muted" title="OpenAlex에 누구나 열 수 있는 사본이 없습니다. Scholar의 모든 버전도 보세요">공개본 없음</span>') : ''}
          ${!c.abstract && c.abstractMissing ? '<span class="small muted" title="Crossref, OpenAlex, Semantic Scholar에 초록이 없습니다. Scholar나 원문 쪽에서 보세요">색인에 초록 없음</span>' : ''}
          ${fetching?.error ? `<span class="small cand-abstract-msg">${esc(fetching.error)}</span>` : ''}
          <span class="small muted">${esc(c.source ?? '')}</span>
        </div>
        ${noteHtml(c)}
      </li>`;
  }

  function addFormHtml(topics) {
    if (!adding) return `<p class="cand-add-toggle"><button type="button" class="small" data-action="add">+ 후보 직접 적기 <span class="muted">RISS나 학술지에서 직접 찾은 논문</span></button></p>`;
    const groups = TOPIC_GROUPS.map((g) => ({
      title: `${g.code}. ${g.title}`,
      items: topics.filter((t) => t.group === g.code).map((t) => ({ value: t.code, code: t.code, label: t.title })),
    }));
    return `
      <form class="claim-form cand-add" id="cand-add-form" autocomplete="off">
        <p class="form-intro small">후보로만 들어갑니다. 넣을지는 위에서 다른 후보와 같이 정합니다. DOI가 있으면 적고 "DOI로 채우기"를 누르면 서지가 들어옵니다.</p>
        <div class="grid-2">
          <div class="field"><label>DOI <span class="muted">있으면</span></label><div class="doi-fill"><input name="doi" placeholder="10.…" /><button type="button" class="small" data-action="doi">DOI로 채우기</button></div><span class="small doi-message" data-doi-message></span></div>
          <div class="field"><label>주소 <span class="muted">RISS, KCI, DBpia 쪽</span></label><input name="url" /></div>
        </div>
        <div class="field"><label>제목</label><input name="title" required /></div>
        <div class="field"><label>저자 <span class="muted">한 줄에 한 사람. 영문은 "성, 이름"</span></label><textarea name="authors" rows="2"></textarea></div>
        <div class="grid-3">
          <div class="field"><label>연도</label><input name="year" inputmode="numeric" /></div>
          <div class="field"><label>학술지 · 학위논문 · 발행처</label><input name="journal" /></div>
          <div class="field"><label>언어</label><select name="language"><option value="ko">한국어(국내)</option><option value="en">영어(국외)</option></select></div>
        </div>
        <div class="field"><span class="label">주제 <span class="muted">여러 개 가능</span></span>${pickerHtml({ name: 'topicCodes', groups, selected: filter.topic ? [filter.topic] : [], addLabel: '주제 고르기', emptyText: '아직 주제가 없습니다' })}</div>
        <div class="field"><label>왜 이 주제에 <span class="muted">한 줄. 논문에 넣으면 읽기 작업대의 초점이 됩니다</span></label><input name="fit" /></div>
        <div class="field"><label>요약 <span class="muted">초록에서 읽은 것 1~2문장(선택)</span></label><textarea name="summary" rows="2"></textarea></div>
        <div class="field"><label>어디서 찾았나</label><input name="source" placeholder="RISS, KCI, Google Scholar, …" /></div>
        <div class="form-actions compact">
          <button type="submit" class="primary">후보에 넣기</button>
          <button type="button" data-action="add-cancel">닫기</button>
          <span class="small" data-add-message></span>
        </div>
      </form>`;
  }

  // ── 일 ──────────────────────────────────────────────────────────────────
  async function accept(id, codes) {
    const c = store.byId('candidates', id);
    if (!c) return;
    const chosen = codes.length ? codes : (c.topics ?? []).map((t) => t.code);
    const existing = findSame(store.all('papers'), c);
    let paperId;
    if (existing) {
      await store.save('papers', mergeIntoPaper(existing, c, { codes: chosen }));
      paperId = existing.id;
    } else {
      const saved = await store.save('papers', paperFromCandidate(c, { codes: chosen, today: today() }));
      paperId = saved.id;
    }
    await store.save('candidates', { id, status: 'accepted', paperId, decidedAt: Date.now(), acceptedCodes: chosen });
    // 검색 기록의 "고른 수"를 하나 올린다(연구 방법 장의 자료 수집에 쓰인다)
    if (c.logId) {
      const log = store.byId('searchLogs', c.logId);
      if (log) await store.save('searchLogs', { id: c.logId, picked: (log.picked ?? 0) + 1 });
    }
  }

  // 초록과 누구나 열 수 있는 사본을 공개 색인에서 찾아 후보에 남긴다. 출판사 사이트가 내려가도 판단할 수 있게.
  // 한 가지를 못 찾아도 찾은 것은 남긴다. 색인에 닿지 못한 것은 남기지 않아 다시 해 볼 수 있다.
  async function fetchAbstract(id) {
    const c = store.byId('candidates', id);
    if (!c?.doi || abstractState.get(id)?.loading) return;
    abstractState.set(id, { loading: true });
    drawResults();
    const [abstract, copies] = await Promise.allSettled([
      c.abstract || c.abstractMissing ? Promise.resolve(null) : lookupAbstract(c.doi),
      Array.isArray(c.copies) ? Promise.resolve(null) : lookupOpenCopies(c.doi),
    ]);
    const patch = {};
    if (abstract.status === 'fulfilled' && abstract.value) Object.assign(patch, { abstract: abstract.value.abstract, abstractSource: abstract.value.source });
    if (abstract.status === 'rejected' && abstract.reason?.notFound) patch.abstractMissing = true;
    if (copies.status === 'fulfilled' && copies.value) patch.copies = copies.value;
    const errors = [abstract, copies].filter((r) => r.status === 'rejected' && !r.reason?.notFound).map((r) => (r.reason instanceof DoiLookupError ? r.reason.message : `찾지 못했습니다: ${r.reason?.message ?? r.reason}`));
    if (errors.length) abstractState.set(id, { error: errors.join(' ') });
    else abstractState.delete(id);
    if (patch.abstract) openAbstracts.add(id);
    if (Object.keys(patch).length) await store.save('candidates', { id, ...patch }).catch((error) => abstractState.set(id, { error: `저장하지 못했습니다: ${error.message}` }));
    drawResults();
  }

  async function reject(id) {
    await store.save('candidates', { id, status: 'rejected', decidedAt: Date.now() });
  }

  async function restore(id) {
    await store.save('candidates', { id, status: 'pending', paperId: null, decidedAt: null });
  }

  async function fillFromDoi(form) {
    const msg = form.querySelector('[data-doi-message]');
    const raw = form.elements.doi.value;
    doiController?.abort();
    doiController = new AbortController();
    msg.textContent = '서지를 가져오는 중…'; msg.className = 'small doi-message muted';
    try {
      const f = await lookupDoi(raw, { signal: doiController.signal });
      const set = (name, value) => { if (form.elements[name] && !String(form.elements[name].value).trim() && value) form.elements[name].value = value; };
      set('title', f.title);
      set('authors', (f.authors ?? []).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join('\n'));
      set('year', f.year ? String(f.year) : '');
      set('journal', f.journal);
      set('url', f.url);
      set('summary', '');
      if (f.language) form.elements.language.value = f.language;
      form.elements.doi.value = f.doi ?? raw;
      msg.textContent = `${f.source}에서 빈 칸을 채웠습니다.`; msg.className = 'small doi-message ok';
    } catch (error) {
      if (error?.name === 'AbortError') return;
      msg.textContent = error.message ?? String(error); msg.className = 'small doi-message bad';
    }
  }

  async function submitAdd(form) {
    const msg = form.querySelector('[data-add-message]');
    const { candidate, errors } = readCandidateForm(new FormData(form), { parseAuthors: parseAuthorsInput });
    if (errors.length) { msg.textContent = errors.join(' '); msg.className = 'small tag bad'; return; }
    const dupCand = findSame(store.all('candidates'), candidate);
    if (dupCand) { msg.textContent = '같은 제목이나 DOI의 후보가 이미 있습니다.'; msg.className = 'small tag warn'; return; }
    const dupPaper = findSame(store.all('papers'), candidate);
    if (dupPaper) { msg.innerHTML = `이미 논문 목록에 있습니다. <a href="#/papers/${esc(dupPaper.id)}">열기 →</a>`; msg.className = 'small tag warn'; return; }
    msg.textContent = '넣는 중…'; msg.className = 'small muted';
    try {
      await store.save('candidates', { ...candidate, foundAt: today() });
      adding = false;
      draw();
    } catch (error) {
      msg.textContent = `넣지 못했습니다: ${error.message}`; msg.className = 'small tag bad';
    }
  }

  // ── 귀 ──────────────────────────────────────────────────────────────────
  const cleanups = [];
  cleanups.push(delegate(outlet, 'click', '[data-topic]', (_e, b) => { filter.topic = b.dataset.topic; shown = PAGE; mobileView = 'detail'; draw(); outlet.querySelector('.claims-detail')?.scrollTo(0, 0); }));
  cleanups.push(delegate(outlet, 'click', '[data-action="more"]', () => showMore()));
  cleanups.push(delegate(outlet, 'click', '[data-action="back"]', () => { mobileView = 'list'; draw(); }));
  cleanups.push(delegate(outlet, 'click', '.cand-tiles [data-status]', (_e, b) => { filter.status = b.dataset.status; filter.multi = false; shown = PAGE; draw(); }));
  cleanups.push(delegate(outlet, 'click', '.cand-tiles [data-multi]', () => { filter.multi = !filter.multi; if (filter.multi) filter.status = ''; shown = PAGE; draw(); }));
  cleanups.push(delegate(outlet, 'input', '#cand-filters', (_e, form) => {
    const data = new FormData(form);
    filter.q = String(data.get('q') ?? '');
    filter.origin = String(data.get('origin') ?? '');
    filter.sort = String(data.get('sort') ?? 'relevance');
    shown = PAGE;
    drawResults();
  }));
  cleanups.push(delegate(outlet, 'submit', '#cand-filters', (e) => e.preventDefault()));
  cleanups.push(delegate(outlet, 'click', '[data-accept]', (_e, b) => {
    const card = b.closest('.cand-card');
    const codes = [...card.querySelectorAll('input[name="topic"]:checked')].map((i) => i.value);
    if (codes.length === 0) { b.textContent = '주제를 하나 이상 고르세요'; setTimeout(() => { b.textContent = '논문에 넣기'; }, 2500); return; }
    b.disabled = true;
    accept(card.dataset.id, codes).catch((error) => { b.disabled = false; b.textContent = `넣지 못했습니다: ${error.message}`; });
  }));
  cleanups.push(delegate(outlet, 'click', '[data-reject]', (_e, b) => reject(b.closest('.cand-card').dataset.id)));
  cleanups.push(delegate(outlet, 'click', '[data-abstract]', (_e, b) => fetchAbstract(b.closest('.cand-card').dataset.id)));
  cleanups.push(delegate(outlet, 'click', '[data-restore]', (_e, b) => restore(b.closest('.cand-card').dataset.id)));
  cleanups.push(delegate(outlet, 'input', '[data-note]', (_e, el) => {
    fitNote(el);
    openNotes.add(el.closest('.cand-card').dataset.id); // 적는 중인 메모는 저장 뒤에도 펼친 채로
  }));
  // toggle은 위로 올라오지 않지만 잡기 단계(capture)에서는 바깥에서 들을 수 있다.
  const onNoteToggle = (e) => {
    const box = e.target;
    if (!(box instanceof HTMLElement)) return;
    const id = box.closest('.cand-card')?.dataset.id;
    if (!id) return;
    if (box.matches('[data-abstract-box]')) { if (box.open) openAbstracts.add(id); else openAbstracts.delete(id); return; }
    if (!box.matches('[data-note-box]')) return;
    if (box.open) {
      openNotes.add(id);
      const area = box.querySelector('.cand-note');
      if (area) fitNote(area);
    } else {
      openNotes.delete(id);
    }
  };
  outlet.addEventListener('toggle', onNoteToggle, true);
  cleanups.push(() => outlet.removeEventListener('toggle', onNoteToggle, true));
  // 창 폭이 바뀌면(아이패드 회전 등) 줄바꿈이 달라지므로 다시 잰다.
  const onResize = () => fitNotes(outlet);
  window.addEventListener('resize', onResize);
  cleanups.push(() => window.removeEventListener('resize', onResize));
  cleanups.push(delegate(outlet, 'change', '[data-note]', (_e, input) => {
    store.save('candidates', { id: input.closest('.cand-card').dataset.id, note: input.value.trim() });
  }));
  cleanups.push(delegate(outlet, 'click', '[data-action="add"]', () => { adding = true; draw(); outlet.querySelector('#cand-add-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  cleanups.push(delegate(outlet, 'click', '[data-action="add-cancel"]', () => { adding = false; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-action="doi"]', (_e, b) => fillFromDoi(b.closest('form'))));
  cleanups.push(delegate(outlet, 'submit', '#cand-add-form', (e, form) => { e.preventDefault(); submitAdd(form); }));
  // 직접 적기 폼이 열려 있거나 메모 칸에 초점이 있으면 미룬다(scheduleDraw 안). 적던 것이 사라지지 않게.
  cleanups.push(store.subscribe(scheduleDraw));

  draw();
  return () => {
    outlet.classList.remove('fill');
    moreObserver?.disconnect();
    if (drawFrame) cancelAnimationFrame(drawFrame);
    doiController?.abort();
    stopPickers?.();
    for (const fn of cleanups) fn();
  };
}
