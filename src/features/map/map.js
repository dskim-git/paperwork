/**
 * 연결 지도. (docs/앱-청사진.md 3.5절, 9절 4단계)
 *
 * "수업 단계, 설계 원리, 연구 문제마다 묶인 논문. 이론이 없는 활동과 활동이 없는 이론을 찾는다."
 *
 * 2026-12-19 두 번째 모양: 표 셋 대신 **사슬 보드**. 논리 모형(theory of change) 도구처럼 왼쪽에서 오른쪽으로
 * 네 열(이론 주제 B → 설계 원리 DP → 수업 단계 → 연구 문제 RQ)에 카드를 놓고, 추적성 도구처럼 카드마다
 * 묶인 논문 수와 "이어진 것 없음"을 앞에 세운다.
 *   - 위 한 줄: 지표 타일(끊긴 곳, 축에 이어진 논문, 빈 설계 원리 …). 누르면 오른쪽에 그 목록.
 *   - 가운데: 보드. 카드를 누르면 그 카드를 지나는 사슬이 선으로 그려지고 나머지는 흐려진다.
 *   - 오른쪽: 고른 카드의 모든 것(설명, 이어진 것, 논문 목록, 다음에 할 일). 아무것도 고르지 않았으면
 *     "이 화면에서 하는 일"과 끊긴 곳 목록.
 *
 * 선은 SVG로 보드 위에 덧그린다. 좌표는 카드의 화면 위치에서 그때그때 재므로 창 크기가 바뀌면 다시 그린다.
 * 보드 전체가 한 스크롤 상자라 스크롤해도 선이 어긋나지 않는다.
 *
 * 논문이 축에 묶이는 길은 둘이다(lib/map.js 머리말). 카드는 "직접 이어진 논문"과 "이론 주제의 논문"을 나눠 보인다.
 *
 * 2026-12-28 점검: 첫 열을 "이론적 배경"으로 넓혀 선행연구(A)와 이론(B) 두 묶음을 놓는다. A는 열을 건너
 * 원리·단계·연구 문제로 바로 이어지고(점선), 그 논문은 "이론"이 아니라 "선행"으로 따로 센다. B-9를 DP1에,
 * 설계 원리를 RQ1-1에, 원리가 구현된 단계를 RQ1-2에 이었다. 연결과 사슬의 셈은 lib/map.js(mapEdges, chainOf).
 */

import { PAPER_STATUSES, labelOf } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { citationSortKey } from '../../lib/apa.js';
import { DESIGN_RQ, chainOf, findGaps, mapEdges, papersOfAnchor, papersOfTopics, tally, theoryCodesOf, topicsInto } from '../../lib/map.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { shortCite } from '../claims/evidence.js';

const COLUMNS = [
  { kinds: ['a', 'b'], title: '이론적 배경', sub: '선행연구(A)와 이론(B). 어디에서 출발하는가' },
  { kinds: ['dp'], title: '설계 원리', sub: 'DP. 이론을 수업의 원칙으로 바꾼 것' },
  { kinds: ['stage'], title: '수업 단계', sub: '원리가 구현된 활동. 자료가 나온다' },
  { kinds: ['rq'], title: '연구 문제', sub: 'RQ. 단계의 자료가 답하는 것' },
];
/** 첫 열 안의 두 묶음. */
const GROUP_HEADS = {
  a: { title: '선행연구 (A)', sub: '설계의 까닭, 결과를 읽는 기준. 점선으로 이어진다' },
  b: { title: '이론 (B)', sub: '설계 원리를 받치는 이론' },
};
const KIND_TITLE = { a: '선행연구 주제', b: '이론 주제', dp: '설계 원리', stage: '수업 단계', rq: '연구 문제' };
/** 오른쪽 칸 "이어지는 것"의 제목. 적힌 순서대로 보인다. */
const IN_LABELS = { stage: '이어지는 수업 단계 (왼쪽)', dp: '이어지는 설계 원리 (왼쪽)', b: '받치는 이론 주제 (왼쪽)', a: '이어지는 선행연구 주제 (왼쪽)' };
const OUT_LABELS = { dp: '이어지는 설계 원리 (오른쪽)', stage: '이어지는 수업 단계 (오른쪽)', rq: '이어지는 연구 문제 (오른쪽)' };
const isTopic = (n) => n.kind === 'a' || n.kind === 'b';
const hasCode = (n) => isTopic(n) || n.kind === 'dp';

export function mapView(_params, outlet) {
  let selected = null; // 'a:A-1' | 'b:B-1' | 'dp:DP1' | 'stage:stage-1' | 'rq:RQ2' | 'gaps' | 'linked' | null
  let mobileView = 'board';
  outlet.classList.add('fill');

  // ── 자료를 그래프로 ─────────────────────────────────────────────────────
  function buildGraph() {
    const anchors = store.all('anchors').sort((a, b) => a.position - b.position);
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const papers = store.all('papers');
    const stages = anchors.filter((a) => a.kind === 'stage');
    const dps = anchors.filter((a) => a.kind === 'dp');
    const rqs = anchors.filter((a) => a.kind === 'rq');
    const mapTopics = topics.filter((t) => t.group === 'A' || t.group === 'B');

    const nodes = new Map(); // key → node
    const add = (kind, code, data) => nodes.set(`${kind}:${code}`, { key: `${kind}:${code}`, kind, code, ...data });

    for (const t of mapTopics) {
      const list = papersOfTopics(papers, [t.code]);
      add(t.group.toLowerCase(), t.code, { title: t.title, topic: t, papers: list, count: tally(list), gap: list.length === 0 ? 'empty' : null });
    }
    // 축에 걸린 주제의 논문. 이론(B)과 선행연구(A)를 따로 센다. 선행연구가 걸리지 않은 축에는 prior를 두지 않는다.
    const viaTopics = (kind, anchor) => {
      const priorCodes = topicsInto(`${kind}:${anchor.code}`, 'A');
      const prior = papersOfTopics(papers, priorCodes);
      return priorCodes.length ? { priorCodes, prior, priorCount: tally(prior) } : { priorCodes, prior: null, priorCount: null };
    };
    for (const dp of dps) {
      const direct = papersOfAnchor(papers, dp.id);
      const theoryCodes = theoryCodesOf(dp);
      const theory = papersOfTopics(papers, theoryCodes);
      add('dp', dp.code, {
        title: dp.title, anchor: dp, papers: direct, theoryCodes, theory, count: tally(direct), theoryCount: tally(theory), ...viaTopics('dp', dp),
        gap: direct.length === 0 && theory.length === 0 ? 'empty' : direct.length === 0 ? 'indirect' : null,
      });
    }
    for (const s of stages) {
      const direct = papersOfAnchor(papers, s.id);
      const theoryCodes = theoryCodesOf(s);
      const theory = papersOfTopics(papers, theoryCodes);
      // 이론 주제가 걸리지 않은 단계(마무리: 설문, 면담)는 이론 논문이 없어도 끊긴 것이 아니다.
      add('stage', s.code, {
        title: s.title, anchor: s, papers: direct, theoryCodes, theory: theoryCodes.length ? theory : null, count: tally(direct), theoryCount: theoryCodes.length ? tally(theory) : null, ...viaTopics('stage', s),
        gap: theory.length > 0 && direct.length === 0 ? 'theory-only' : theoryCodes.length > 0 && direct.length === 0 ? 'empty' : null,
      });
    }
    for (const rq of rqs) {
      const direct = papersOfAnchor(papers, rq.id);
      add('rq', rq.code, { title: rq.title, anchor: rq, papers: direct, theory: null, count: tally(direct), ...viaTopics('rq', rq), gap: null, parent: rq.parent ?? null });
    }

    // 연결. 방향은 왼쪽 → 오른쪽. 선행연구(A)는 열을 건너 이어진다(lib/map.js mapEdges).
    const edges = mapEdges({ anchors, topics });
    const forward = new Map();
    const backward = new Map();
    for (const [a, b] of edges) {
      if (!forward.has(a)) forward.set(a, new Set());
      if (!backward.has(b)) backward.set(b, new Set());
      forward.get(a).add(b);
      backward.get(b).add(a);
    }
    // 윗 문제의 "하위 문제" 목록에 쓴다. 사슬에서 식구가 켜지는 규칙은 lib/map.js chainOf.
    const rqFamily = new Map();
    for (const rq of rqs) {
      const root = rq.parent ?? rq.code;
      if (!rqFamily.has(root)) rqFamily.set(root, new Set());
      rqFamily.get(root).add(`rq:${rq.code}`);
    }

    return { anchors, topics, papers, nodes, edges, forward, backward, rqFamily, gaps: findGaps({ anchors, topics, papers }) };
  }

  // ── 그리기 ──────────────────────────────────────────────────────────────
  function draw() {
    const graph = buildGraph();
    const { nodes, papers, gaps } = graph;
    const chain = selected && nodes.has(selected) ? chainOf(graph, selected) : null;
    const lit = chain?.lit ?? null;
    const linked = papers.filter((p) => (p.anchorIds ?? []).length > 0);
    const emptyDps = [...nodes.values()].filter((n) => n.kind === 'dp' && n.gap === 'empty').length;
    const theoryOnly = [...nodes.values()].filter((n) => n.kind === 'stage' && n.gap === 'theory-only').length;

    const boardScroll = outlet.querySelector('.board')?.scrollTop ?? 0;
    const detailScroll = outlet.querySelector('.map-detail-pane')?.scrollTop ?? 0;

    const card = (n) => {
      const isSel = selected === n.key;
      const dim = lit && !lit.has(n.key);
      const cls = ['node', `node-${n.kind}`, isSel ? 'selected' : '', dim ? 'dim' : '', lit && !dim && !isSel ? 'lit' : '', n.gap ? `gap-${n.gap}` : '', n.parent ? 'child' : ''].filter(Boolean).join(' ');
      const badge = isTopic(n)
        ? `<span class="badge ${n.count.total ? '' : 'zero'}" title="이 주제가 붙은 논문">논문 ${n.count.total}${n.count.fulltext ? ` · 전문 ${n.count.fulltext}` : ''}</span>`
        : `<span class="badge ${n.count.total ? '' : 'zero'}" title="논문 화면의 '이어지는 곳'에서 이 축을 고른 논문">직접 ${n.count.total}</span>${n.theoryCount ? `<span class="badge soft ${n.theoryCount.total ? '' : 'zero'}" title="이 축이 기대는 이론 주제(B)의 논문">이론 ${n.theoryCount.total}</span>` : ''}${n.priorCount ? `<span class="badge soft ${n.priorCount.total ? '' : 'zero'}" title="이 축으로 이어지는 선행연구 주제(A)의 논문">선행 ${n.priorCount.total}</span>` : ''}`;
      // 선행연구 카드는 "본 연구와의 연결"을 보인다. 선이 어디로 왜 가는지가 거기 적혀 있다.
      const sub = n.kind === 'dp' ? n.anchor.text : n.kind === 'stage' ? n.anchor.activity : n.kind === 'rq' ? n.anchor.text : n.kind === 'a' ? (n.topic.connection || n.topic.role) : n.topic.role;
      return `
        <button type="button" class="${cls}" data-node="${esc(n.key)}">
          <span class="node-head">
            ${hasCode(n) ? `<span class="mono">${esc(n.code)}</span>` : ''}
            <span class="node-title">${esc(n.title)}</span>
            ${n.kind === 'dp' && n.anchor.provisional ? '<span class="tag warn" title="공동연구 모형을 받으면 다시 쓴다">임시</span>' : ''}
            ${n.gap === 'empty' ? '<span class="gap-mark" title="논문이 하나도 없다">!</span>' : n.gap === 'theory-only' ? '<span class="gap-mark soft" title="이론 논문은 있는데 이 단계에 직접 이어진 논문이 없다">!</span>' : ''}
          </span>
          ${sub ? `<span class="node-sub">${esc(sub)}</span>` : ''}
          <span class="node-badges">${badge}</span>
        </button>`;
    };

    const columnsHtml = COLUMNS.map((col, i) => `
      <div class="board-col" data-kind="${col.kinds.join(' ')}">
        <div class="col-head"><strong>${esc(col.title)}</strong><span class="small muted">${esc(col.sub)}</span></div>
        ${col.kinds.map((kind) => `
          ${col.kinds.length > 1 ? `<div class="col-group"><strong>${esc(GROUP_HEADS[kind].title)}</strong><span class="muted">${esc(GROUP_HEADS[kind].sub)}</span></div>` : ''}
          ${[...nodes.values()].filter((n) => n.kind === kind).map(card).join('')}`).join('')}
      </div>
      ${i < COLUMNS.length - 1 ? '<div class="board-arrow" aria-hidden="true">→</div>' : ''}`).join('');

    render(outlet, `
      <div class="map-shell" data-view="${mobileView}">
        <div class="map-top">
          <div class="claims-title">
            <h1>연결 지도</h1>
            <span class="small muted">이론적 배경 → 설계 원리 → 수업 단계 → 연구 문제. 카드를 누르면 그 사슬이 그려집니다.</span>
            <button type="button" class="link small" data-select="">이 화면에서 하는 일</button>
          </div>
          <div class="kpi-row">
            <button type="button" class="kpi ${gaps.length ? 'warn' : 'ok'} ${selected === 'gaps' ? 'active' : ''}" data-select="gaps"><span class="kpi-value">${gaps.length}</span><span class="kpi-label">끊긴 곳</span><span class="kpi-hint">${gaps.length ? '누르면 무엇을 하면 되는지 보입니다' : '지금 자료로는 끊긴 곳이 없습니다'}</span></button>
            <button type="button" class="kpi ${emptyDps ? 'warn' : 'ok'} ${selected === 'empty-dp' ? 'active' : ''}" data-select="empty-dp"><span class="kpi-value">${emptyDps}<span class="muted">/${[...nodes.values()].filter((n) => n.kind === 'dp').length}</span></span><span class="kpi-label">논문이 없는 설계 원리</span><span class="kpi-hint">받치는 이론 논문도 직접 이어진 논문도 없다</span></button>
            <button type="button" class="kpi ${theoryOnly ? 'warn' : 'ok'} ${selected === 'theory-only' ? 'active' : ''}" data-select="theory-only"><span class="kpi-value">${theoryOnly}</span><span class="kpi-label">활동이 없는 이론</span><span class="kpi-hint">이론 논문은 있는데 단계에 이어진 논문이 없다</span></button>
            <button type="button" class="kpi ${selected === 'linked' ? 'active' : ''}" data-select="linked"><span class="kpi-value">${linked.length}<span class="muted">/${papers.length}</span></span><span class="kpi-label">축에 이어진 논문</span><span class="kpi-hint">논문 화면의 "이어지는 곳"을 고른 논문</span></button>
          </div>
        </div>
        <div class="map-panes">
          <div class="board">
            <div class="board-cols">${columnsHtml}</div>
            <svg class="board-lines" aria-hidden="true"></svg>
          </div>
          <div class="map-detail-pane">${detailHtml(graph, lit)}</div>
        </div>
      </div>
    `);

    outlet.querySelector('.board').scrollTop = boardScroll;
    outlet.querySelector('.map-detail-pane').scrollTop = detailScroll;
    drawLines(graph, chain);
  }

  /** 사슬이 걸어간 연결을 선으로. 좌표는 보드 안 위치. 선행연구(A)에서 나온 선은 점선(열을 건너뛴다). */
  function drawLines(graph, chain) {
    const board = outlet.querySelector('.board');
    const svg = outlet.querySelector('.board-lines');
    if (!board || !svg) return;
    svg.setAttribute('width', board.scrollWidth);
    svg.setAttribute('height', board.scrollHeight);
    if (!chain) { svg.innerHTML = ''; return; }
    const br = board.getBoundingClientRect();
    const at = (key) => {
      const el = board.querySelector(`[data-node="${CSS.escape(key)}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left - br.left + board.scrollLeft, right: r.right - br.left + board.scrollLeft, y: r.top - br.top + board.scrollTop + r.height / 2 };
    };
    const paths = [];
    for (const [a, b] of graph.edges) {
      if (!chain.used.has(`${a}>${b}`)) continue;
      const pa = at(a);
      const pb = at(b);
      if (!pa || !pb) continue;
      const dx = Math.max(24, (pb.left - pa.right) / 2);
      const strong = a === selected || b === selected;
      paths.push(`<path d="M ${pa.right} ${pa.y} C ${pa.right + dx} ${pa.y}, ${pb.left - dx} ${pb.y}, ${pb.left} ${pb.y}" class="${[strong ? 'strong' : '', a.startsWith('a:') ? 'prior' : ''].filter(Boolean).join(' ')}" />`);
    }
    svg.innerHTML = paths.join('');
  }

  // ── 오른쪽 칸 ───────────────────────────────────────────────────────────
  function paperList(list, emptyText) {
    if (!list.length) return `<p class="small muted">${esc(emptyText)}</p>`;
    const sorted = [...list].sort((a, b) => citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
    return `<ul class="map-paper-list">${sorted.map((p) => `<li><a href="#/papers/${esc(p.id)}">${esc(shortCite(p))}</a> <span class="muted">${esc(p.title ?? '')}</span> <span class="tag ${p.status === 'fulltext' ? 'ok' : ''}">${esc(labelOf(PAPER_STATUSES, p.status))}</span>${p.role ? ` <span class="muted small">· ${esc(p.role)}</span>` : ''}</li>`).join('')}</ul>`;
  }

  function nodeLinks(graph, keys, label) {
    const list = [...keys].map((k) => graph.nodes.get(k)).filter(Boolean);
    if (!list.length) return '';
    return `<div class="detail-block"><h3>${esc(label)}</h3><div class="link-chips">${list.map((n) => `<button type="button" class="link-chip ${n.gap === 'empty' ? 'gap' : ''}" data-node="${esc(n.key)}">${hasCode(n) ? `<span class="mono">${esc(n.code)}</span> ` : ''}${esc(n.title)} <span class="muted">${n.count.total}</span></button>`).join('')}</div></div>`;
  }

  /** 이어진 카드를 종류별로 나눠 보인다. 선행연구는 열을 건너 이어지므로 "옆 열"로 묶을 수 없다. */
  function linkBlocks(graph, keys, labels) {
    return Object.entries(labels).map(([kind, label]) => nodeLinks(graph, [...keys].filter((k) => k.startsWith(`${kind}:`)), label)).join('');
  }

  function nextStepOf(n) {
    const first = isTopic(n) ? n.code : (n.theoryCodes ?? [])[0];
    const searchHref = first ? `#/search?topic=${encodeURIComponent(first)}` : '#/search';
    const papersHref = first ? `#/papers?topic=${encodeURIComponent(first)}` : '#/papers';
    if (n.kind === 'a') {
      if (n.count.total === 0) return { text: '이 선행연구 주제에 모은 논문이 없습니다. 후보 화면에서 이 주제의 후보를 검토해 논문으로 옮기거나, 이 주제의 검색어로 찾아 넣으세요.', href: searchHref, label: '이 주제로 논문 찾기 →' };
      if (n.count.fulltext === 0) return { text: `논문 ${n.count.total}편이 있지만 전문을 읽은 것이 없습니다. 한 편을 읽고 "주장과 근거"에서 이 주제의 질문을 문장으로 바꾸세요.`, href: papersHref, label: '이 주제의 논문 보기 →' };
      return { text: `논문 ${n.count.total}편, 전문 ${n.count.fulltext}편. 선행연구는 설계 원리를 받치는 이론이 아니라 "왜 이렇게 설계했는가"와 "결과를 무엇에 비추어 읽는가"의 근거입니다. 이 주제가 어디로 이어지는지는 아래 "이어지는 …"에 있습니다. 읽은 논문이 그 원리나 연구 문제에 바로 쓰이면 논문 화면의 "이어지는 곳"에서 골라 두세요.`, ok: true };
    }
    if (n.kind === 'b') {
      if (n.count.total === 0) return { text: '이 이론 주제에 모은 논문이 없습니다. 이 주제의 검색어로 논문을 찾아 넣으세요. 주제가 붙은 논문은 저절로 이 칸에 셈해집니다.', href: searchHref, label: '이 주제로 논문 찾기 →' };
      if (n.count.fulltext === 0) return { text: `논문 ${n.count.total}편이 있지만 전문을 읽은 것이 없습니다. 한 편을 읽고 "주장과 근거"에서 이 주제의 질문을 문장으로 바꾸세요.`, href: papersHref, label: '이 주제의 논문 보기 →' };
      return { text: `논문 ${n.count.total}편, 전문 ${n.count.fulltext}편. 이 이론이 어느 설계 원리를 받치는지는 오른쪽 "이어지는 설계 원리"에 있습니다. 읽은 논문 가운데 그 원리를 직접 뒷받침하는 것은 논문 화면의 "이어지는 곳"에서 그 원리를 골라 두면 사슬이 더 단단해집니다.`, ok: true };
    }
    if (n.kind === 'dp') {
      if (n.gap === 'empty') return { text: `이 원리에는 논문이 하나도 없습니다. 받치는 이론 주제(${n.theoryCodes.join(', ') || '없음'})의 논문을 먼저 찾아 읽으세요. 읽은 논문이 이 원리를 뒷받침하면 논문 화면의 "이어지는 곳"에서 ${n.code}를 고르세요.`, href: searchHref, label: '이론 주제로 논문 찾기 →' };
      if (n.gap === 'indirect') return { text: `이론 주제에 논문 ${n.theoryCount.total}편이 있지만 이 원리에 직접 이어진 것은 없습니다. 그 가운데 이 원리를 뒷받침하는 논문을 골라 논문 화면의 "이어지는 곳"에서 ${n.code}를 고르면 "직접"이 셈해집니다. 2장에서 "이 원리는 ~에 근거한다(저자, 연도)"로 쓸 논문입니다.`, href: papersHref, label: '이론 주제의 논문 보기 →' };
      return { text: `직접 이어진 논문 ${n.count.total}편. 이 원리의 근거는 갖추어지고 있습니다.`, ok: true };
    }
    if (n.kind === 'stage') {
      if (n.gap === 'theory-only') return { text: `이 단계의 이론 주제에는 논문 ${n.theoryCount.total}편이 있는데 이 활동에 직접 이어진 논문은 없습니다. "이 활동은 무슨 근거로 넣었나"에 답할 논문을 골라 논문 화면의 "이어지는 곳"에서 이 단계를 고르세요.`, href: papersHref, label: '이론 주제의 논문 보기 →' };
      if (n.gap === 'empty') return { text: '이 단계에는 이론 논문도 직접 이어진 논문도 없습니다. 설계 원리와 이론 주제를 먼저 채우세요.', href: searchHref, label: '논문 찾기 →' };
      if (!n.theoryCodes.length && n.count.total === 0) return { text: '이 단계에는 걸린 이론 주제가 없습니다(설문, 면담). 근거는 연구 방법(M) 주제에서 다루므로 비어 있어도 끊긴 것이 아닙니다.', ok: true };
      return { text: `직접 이어진 논문 ${n.count.total}편. 이 활동의 근거는 갖추어지고 있습니다.`, ok: true };
    }
    if (n.code === DESIGN_RQ.principles) return { text: '이 문제의 답은 설계 원리 표 자체입니다. 왼쪽으로 이어지는 설계 원리와, 그것을 받치는 이론(B)·선행연구(A)가 답의 재료입니다.', ok: true };
    if (n.code === DESIGN_RQ.realization) return { text: '이 문제의 답은 원리가 구현된 수업 단계입니다(차시, 활동지, AI 환경). 왼쪽으로 이어지는 단계마다 어느 원리를 구현했는지가 답의 재료입니다.', ok: true };
    return { text: n.count.total ? `직접 이어진 논문 ${n.count.total}편.` : '연구 문제에 직접 잇는 논문은 보통 같은 문제를 다룬 선행연구나 분석 방법의 선례입니다. 꼭 있어야 하는 것은 아닙니다. 이 문제에 답하는 자료는 아래 단계에서 나옵니다.', ok: true };
  }

  function detailHtml(graph, lit) {
    const back = '<button type="button" class="link small detail-back" data-back>← 보드로</button>';
    const { nodes, gaps, papers } = graph;

    if (selected === 'gaps' || selected === 'empty-dp' || selected === 'theory-only') {
      const list = selected === 'gaps' ? gaps : gaps.filter((g) => (selected === 'empty-dp' ? g.kind === 'dp-empty' : g.kind === 'stage-empty'));
      const title = selected === 'gaps' ? '끊긴 곳' : selected === 'empty-dp' ? '논문이 없는 설계 원리' : '활동이 없는 이론';
      return `${back}<div class="guide"><h2>${title} <span class="muted">${list.length}곳</span></h2>
        <p class="small muted">문장마다 무엇을 하면 풀리는지 적혀 있습니다. 누르면 그 카드로 갑니다.</p>
        ${list.length ? `<ul class="gap-list">${list.map((g) => {
          const key = g.kind === 'dp-empty' ? `dp:${g.code}` : g.kind === 'stage-empty' ? `stage:${g.code}` : null;
          return `<li><span class="tag warn">${g.kind === 'dp-empty' ? '빈 설계 원리' : g.kind === 'stage-empty' ? '활동이 없는 이론' : '이론이 없는 도구'}</span> ${esc(g.text)}${key ? ` <button type="button" class="link small" data-node="${esc(key)}">카드로 →</button>` : ''}</li>`;
        }).join('')}</ul>` : '<p class="muted">없습니다.</p>'}</div>`;
    }
    if (selected === 'linked') {
      const linked = papers.filter((p) => (p.anchorIds ?? []).length > 0);
      const not = papers.filter((p) => !(p.anchorIds ?? []).length);
      return `${back}<div class="guide"><h2>축에 이어진 논문 <span class="muted">${linked.length}/${papers.length}편</span></h2>
        <p class="small muted">논문 화면의 "이어지는 곳"에서 수업 단계, 설계 원리, 연구 문제를 고른 논문입니다. 주제 번호만 붙은 논문은 이론 주제 칸에만 셈해집니다.</p>
        ${paperList(linked, '아직 없습니다.')}
        <h3>아직 축에 잇지 않은 논문 <span class="muted">${not.length}편</span></h3>
        <p class="small muted">전문을 읽은 것부터 "이어지는 곳"을 골라 주세요. 초록만 본 논문은 서두르지 않아도 됩니다.</p>
        ${paperList(not.filter((p) => p.status === 'fulltext'), '전문을 읽은 논문은 모두 이어져 있습니다.')}</div>`;
    }

    const n = selected ? nodes.get(selected) : null;
    if (!n) return `${back}${guideHtml(graph)}`;

    const step = nextStepOf(n);
    const prev = graph.backward.get(n.key) ?? new Set();
    const next = graph.forward.get(n.key) ?? new Set();
    const a = n.anchor;
    const t = n.topic;

    return `${back}
      <div class="detail">
        <div class="detail-kind small"><span class="tag">${esc(KIND_TITLE[n.kind])}</span>${n.kind === 'dp' && a.provisional ? ' <span class="tag warn">임시: 공동연구 모형을 받으면 다시 쓴다</span>' : ''}</div>
        <h2 class="detail-text">${hasCode(n) ? `<span class="mono">${esc(n.code)}</span> ` : ''}${esc(n.title)}</h2>
        <p class="claim-next ${step.ok ? 'ok' : ''}"><strong>다음에 할 일</strong> ${esc(step.text)}${step.href ? ` <a href="${step.href}">${esc(step.label)}</a>` : ''}</p>

        <dl class="topic-dl">
          ${n.kind === 'a' ? `
            ${t.question ? `<dt>확인할 질문</dt><dd>${esc(t.question)}</dd>` : ''}
            ${t.role ? `<dt>논문에서 맡는 일</dt><dd>${esc(t.role)}</dd>` : ''}
            ${t.connection ? `<dt>본 연구와의 연결</dt><dd>${esc(t.connection)}</dd>` : ''}
            ${t.keywordsKo || t.keywordsEn ? `<dt>검색어</dt><dd>${esc(t.keywordsKo ?? '')}${t.keywordsKo && t.keywordsEn ? '<br />' : ''}${esc(t.keywordsEn ?? '')}</dd>` : ''}` : ''}
          ${n.kind === 'b' ? `
            ${t.question ? `<dt>가져올 핵심</dt><dd>${esc(t.question)}</dd>` : ''}
            ${t.role ? `<dt>논문에서 맡는 일</dt><dd>${esc(t.role)}</dd>` : ''}
            ${t.connection ? `<dt>대응하는 수업 단계와 기록</dt><dd>${esc(t.connection)}</dd>` : ''}
            ${t.keywordsKo || t.keywordsEn ? `<dt>검색어</dt><dd>${esc(t.keywordsKo ?? '')}${t.keywordsKo && t.keywordsEn ? '<br />' : ''}${esc(t.keywordsEn ?? '')}</dd>` : ''}` : ''}
          ${n.kind === 'dp' ? `<dt>원리</dt><dd>${esc(a.text ?? '')}</dd>` : ''}
          ${n.kind === 'stage' ? `
            ${a.activity ? `<dt>활동</dt><dd>${esc(a.activity)}</dd>` : ''}
            ${a.data ? `<dt>나오는 자료</dt><dd>${esc(a.data)}</dd>` : ''}
            ${a.analysis ? `<dt>분석</dt><dd>${esc(a.analysis)}</dd>` : ''}
            ${(a.topicCodes ?? []).length ? `<dt>이론 주제</dt><dd>${(a.topicCodes ?? []).map((c) => `<button type="button" class="link" data-node="b:${esc(c)}">${esc(c)} ${esc(graph.nodes.get(`b:${c}`)?.title ?? '')}</button>`).join('<br />')}</dd>` : ''}` : ''}
          ${n.kind === 'rq' ? `
            <dt>문제</dt><dd>${esc(a.text ?? '')}</dd>
            ${a.data ? `<dt>답하는 자료</dt><dd>${esc(a.data)}</dd>` : ''}
            ${n.parent ? `<dt>윗 문제</dt><dd><button type="button" class="link" data-node="rq:${esc(n.parent)}">${esc(graph.nodes.get(`rq:${n.parent}`)?.title ?? n.parent)}</button></dd>` : ''}` : ''}
        </dl>

        ${linkBlocks(graph, prev, IN_LABELS)}
        ${linkBlocks(graph, next, OUT_LABELS)}
        ${n.kind === 'rq' && !n.parent ? nodeLinks(graph, [...(graph.rqFamily.get(n.code) ?? [])].filter((k) => k !== n.key), '하위 문제') : ''}

        <div class="detail-block">
          <h3>${isTopic(n) ? '이 주제가 붙은 논문' : '이 축에 직접 이어진 논문'} <span class="muted">${n.count.total}편 · 전문 ${n.count.fulltext}편</span></h3>
          ${paperList(n.papers, isTopic(n) ? '아직 없습니다.' : '아직 없습니다. 논문 화면의 "이어지는 곳"에서 이 축을 고르면 여기 셈해집니다.')}
        </div>
        ${n.theory ? `
          <div class="detail-block">
            <h3>이론 주제의 논문 <span class="muted">${n.theoryCount.total}편 · 전문 ${n.theoryCount.fulltext}편</span></h3>
            <p class="small muted">이 축이 기대는 이론 주제(${esc(n.theoryCodes.join(', ') || '없음')})가 붙은 논문입니다. 이 가운데 이 축을 직접 뒷받침하는 것은 "이어지는 곳"에서 골라 두세요.</p>
            ${paperList(n.theory, '아직 없습니다.')}
          </div>` : ''}
        ${n.prior ? `
          <div class="detail-block">
            <h3>선행연구 주제의 논문 <span class="muted">${n.priorCount.total}편 · 전문 ${n.priorCount.fulltext}편</span></h3>
            <p class="small muted">이 축으로 이어지는 선행연구 주제(${esc(n.priorCodes.join(', '))})가 붙은 논문입니다. 이론의 근거가 아니라 설계의 까닭이나 결과를 읽는 기준으로 쓰는 논문이라 "이론" 수와 따로 셉니다.</p>
            ${paperList(n.prior, '아직 없습니다.')}
          </div>` : ''}
        ${isTopic(n) ? `<p class="small"><a href="#/claims?topic=${encodeURIComponent(n.code)}">이 주제의 주장과 근거 보기 →</a></p>` : ''}
      </div>`;
  }

  function guideHtml({ gaps }) {
    return `
      <div class="guide">
        <h2>이 화면에서 하는 일</h2>
        <p>이 연구의 수업은 <strong>이론 → 설계 원리 → 수업 단계 → 연구 문제</strong>의 사슬로 짜여 있습니다. 어떤 이론(B 주제)이 있어서 설계 원리(DP)를 세웠고, 그 원리가 수업의 단계(활동)로 구현되며, 각 단계에서 모은 자료가 연구 문제(RQ)에 답합니다. 심사자가 가장 먼저 보는 것이 이 사슬이 끊기지 않았는가입니다. "이 활동은 무슨 이론에서 나왔나", "이 이론은 수업 어디에 쓰였나"에 답할 수 있어야 합니다.</p>
        <p><strong>선행연구(A 주제)</strong>도 첫 열 위쪽에 있습니다. 선행연구는 설계 원리를 받치는 이론이 아니라 "왜 이렇게 설계했는가"(A-1, A-2 → 설계 원리)와 "결과를 무엇에 비추어 읽는가"(A-3~A-7 → 수업 단계, 연구 문제)의 근거입니다. 그래서 옆 열이 아니라 해당하는 원리·단계·연구 문제로 바로 이어지며, 선은 점선으로 그립니다. 그 논문은 카드에 <strong>선행</strong>으로 따로 셉니다.</p>
        <p>왼쪽 보드가 그 사슬입니다. 네 열의 카드를 누르면 그 카드를 지나는 사슬이 선으로 그려지고 나머지는 흐려집니다. 카드의 수는 묶인 논문입니다. <strong>직접</strong>은 논문 화면의 "이어지는 곳"에서 그 축을 고른 논문, <strong>이론</strong>은 그 축이 기대는 이론 주제(B)가 붙은 논문입니다. 둘을 나누는 까닭은 뜻이 다르기 때문입니다. 이론 논문은 많은데 "직접"이 0이면, 그 논문 가운데 이 원리나 활동을 받치는 것을 골라 이어 주면 됩니다.</p>
        <h3>하는 순서</h3>
        <ol class="guide-steps">
          <li><strong>위의 "끊긴 곳"을 누릅니다.</strong> 논문이 하나도 없는 설계 원리, 이론 논문은 있는데 단계에 이어진 논문이 없는 곳, 연구 도구는 있는데 그 도구가 재는 개념의 이론이 없는 곳을 문장으로 알려 줍니다. 문장마다 무엇을 하면 풀리는지 적혀 있습니다.</li>
          <li><strong>연구 문제 카드를 눌러 거슬러 봅니다.</strong> 윗 문제(RQ1, RQ2, RQ3)를 누르면 하위 문제 모두에 답하는 단계, 원리, 이론, 선행연구가 한꺼번에 켜집니다. 하위 문제를 누르면 그 문제의 사슬만 켜집니다. RQ1-1에는 설계 원리가, RQ1-2에는 원리가 구현된 단계가 이어집니다.</li>
          <li><strong>느낌표(!)가 붙은 카드를 누릅니다.</strong> 빨간 느낌표는 논문이 하나도 없는 것, 노란 느낌표는 이론 논문은 있는데 직접 이어진 것이 없는 것입니다. 오른쪽에 "다음에 할 일"과 논문 목록이 나옵니다.</li>
          <li><strong>논문을 축에 잇습니다.</strong> 논문 화면의 "이어지는 곳"에서 수업 단계, 설계 원리, 연구 문제를 고르면 이 보드의 "직접" 수가 올라갑니다. 주제 번호를 고르면 B는 "이론", A는 "선행" 수가 올라갑니다.</li>
        </ol>
        <p class="small muted">아직 논문을 많이 넣기 전이라면 대부분 비어 있는 것이 당연합니다. 논문을 읽고 이어 갈수록 칸이 채워집니다. 지금 끊긴 곳은 ${gaps.length}곳입니다. 설계 원리에 붙은 "임시"는 공동연구 모형을 받으면 다시 쓴다는 뜻입니다.</p>
      </div>`;
  }

  // ── 손 ──────────────────────────────────────────────────────────────────
  const select = (key) => {
    selected = key || null;
    mobileView = 'detail';
    draw();
    outlet.querySelector('.map-detail-pane').scrollTop = 0;
  };
  const onResize = () => { const g = buildGraph(); drawLines(g, selected && g.nodes.has(selected) ? chainOf(g, selected) : null); };
  window.addEventListener('resize', onResize);

  const stops = [
    delegate(outlet, 'click', '[data-node]', (_e, b) => select(selected === b.dataset.node && b.classList.contains('node') ? null : b.dataset.node)),
    delegate(outlet, 'click', '[data-select]', (_e, b) => select(b.dataset.select)),
    delegate(outlet, 'click', '[data-back]', () => { mobileView = 'board'; draw(); }),
    store.subscribe(draw),
    () => window.removeEventListener('resize', onResize),
    () => outlet.classList.remove('fill'),
  ];

  draw();
  return () => { for (const s of stops) s(); };
}
