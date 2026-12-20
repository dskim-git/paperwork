/**
 * 현황판. (docs/앱-청사진.md 3.1절)
 *
 * "근거가 없는 주장이 한눈에 보여야 한다." 주제 번호마다 모은 논문 수, 읽은 수,
 * 주장과 근거 없는 주장 수를 보인다. 위에는 경고와 다음 읽을 것.
 *
 * 위에는 숫자 네 칸과 빈 곳, 다음 읽을 것. 주제 표는 묶음마다 접히고, 기본은 네 숫자만
 * 보인다(논문, 전문, 주장, 근거 없음). "자세히 보기"를 누르면 나머지 열이 나온다.
 *
 * 셈은 전부 화면에서 한다. Firestore에 집계를 두면 저장할 때마다 두 곳을 고쳐야 하고,
 * 어긋나면 어느 쪽이 맞는지 알 수 없다. 자료가 수천 건이어도 셈은 한순간이다.
 */

import { tallyCandidates } from '../../data/candidates.js';
import { PAPER_STATUSES } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import { count, delegate, esc, render } from '../../ui/dom.js';

/** 주제 하나의 셈. 순수 함수라 검사할 수 있다. candidates는 후보 화면의 후보(검토 전 수를 센다). */
export function tallyTopic(code, papers, claims, evidence, candidates = [], papersById = new Map()) {
  const mine = papers.filter((p) => (p.topicCodes ?? []).includes(code));
  const byStatus = Object.fromEntries(PAPER_STATUSES.map((s) => [s.value, 0]));
  let domestic = 0;
  let noRole = 0;
  for (const p of mine) {
    if (p.status in byStatus) byStatus[p.status] += 1;
    if (p.origin === 'domestic') domestic += 1;
    if (!p.role) noRole += 1;
  }

  const myClaims = claims.filter((c) => (c.topicCodes ?? []).includes(code));
  const supported = new Set(evidence.map((e) => e.claimId));
  const unsupported = myClaims.filter((c) => !supported.has(c.id)).length;
  const contradicting = evidence.filter(
    (e) => e.stance === 'contradicts' && myClaims.some((c) => c.id === e.claimId),
  ).length;

  return {
    total: mine.length,
    byStatus,
    domestic,
    foreign: mine.length - domestic,
    noRole,
    claims: myClaims.length,
    unsupported,
    contradicting,
    pendingCandidates: tallyCandidates(candidates, code, papersById).pending,
  };
}

/** 읽는 순서에서 전문을 읽은 논문이 없는 첫 단계. */
export function nextReadingStep(topics, papers) {
  const steps = new Map();
  for (const t of topics) {
    if (!t.readingOrder) continue;
    if (!steps.has(t.readingOrder)) steps.set(t.readingOrder, []);
    steps.get(t.readingOrder).push(t);
  }
  const ordered = [...steps.keys()].sort((a, b) => a - b);
  for (const step of ordered) {
    const codes = steps.get(step).map((t) => t.code);
    const read = papers.some(
      (p) => p.status === 'fulltext' && (p.topicCodes ?? []).some((c) => codes.includes(c)),
    );
    if (!read) return { step, topics: steps.get(step) };
  }
  return null;
}

const DETAIL_KEY = 'paperwork.dashDetail';

export function dashboardView(_params, outlet) {
  let detail = localStorage.getItem(DETAIL_KEY) === '1';
  const openTopics = new Set(); // 설명을 펼친 주제 번호. 다시 그려도 유지된다

  const draw = () => {
    if (!store.isReady()) {
      render(outlet, `<p class="empty">자료를 불러오는 중…</p>`);
      return;
    }

    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const papers = store.all('papers');
    const claims = store.all('claims');
    const evidence = store.all('evidence');

    const candidates = store.all('candidates');
    const papersById = new Map(papers.map((p) => [p.id, p]));
    const tallies = new Map(topics.map((t) => [t.code, tallyTopic(t.code, papers, claims, evidence, candidates, papersById)]));

    const fulltext = papers.filter((p) => p.status === 'fulltext').length;
    const unsupported = [...tallies.values()].reduce((n, t) => n + t.unsupported, 0);
    const topicsWithPapers = [...tallies.values()].filter((t) => t.total > 0).length;

    const alerts = [];
    const noTopic = papers.filter((p) => !(p.topicCodes ?? []).length).length;
    if (noTopic) alerts.push({ text: `주제 번호가 없는 논문 ${noTopic}편`, href: '#/papers' });
    const noRole = papers.filter((p) => !p.role).length;
    if (noRole) alerts.push({ text: `맡는 일이 비어 있는 논문 ${noRole}편`, href: '#/papers?role=__none' });
    if (unsupported) alerts.push({ text: `근거 없는 주장 ${unsupported}개`, href: '#/claims' });
    const pendingCandidates = tallyCandidates(candidates, '', papersById).pending;
    if (pendingCandidates) alerts.push({ text: `검토할 후보 ${pendingCandidates}편`, href: '#/candidates' });
    const questions = claims.filter((c) => c.kind === 'question').length;
    if (questions) alerts.push({ text: `아직 "확인할 질문"인 채로 남은 것 ${questions}개`, href: '#/claims' });

    const next = nextReadingStep(topics, papers);

    const groups = TOPIC_GROUPS.map((group) => {
      const rows = topics.filter((t) => t.group === group.code);
      const sum = rows.reduce((n, t) => n + tallies.get(t.code).total, 0);
      const read = rows.reduce((n, t) => n + tallies.get(t.code).byStatus.fulltext, 0);
      const gaps = rows.reduce((n, t) => n + tallies.get(t.code).unsupported, 0);
      return `
        <details class="card dash-group" open>
          <summary>
            <span>${esc(group.code)}. ${esc(group.title)}</span>
            <span class="muted">논문 ${sum}편 · 전문 ${read}편</span>
            <span class="spacer"></span>
            ${gaps ? `<span class="tag warn">근거 없음 ${gaps}</span>` : ''}
          </summary>
          <p class="small muted group-desc">${esc(group.description)}</p>
          <table>
            <thead>
              <tr>
                <th>번호</th><th>주제</th><th class="role detail">맡는 일</th>
                <th class="num">논문</th><th class="num">전문</th>
                <th class="num detail">초록</th><th class="num detail">검토할 후보</th><th class="num detail">국내/국외</th>
                <th class="num">주장</th><th class="num">근거 없음</th><th class="num detail">반대 근거</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((t) => topicRow(t, tallies.get(t.code), openTopics.has(t.code))).join('')}
            </tbody>
          </table>
        </details>`;
    });

    render(outlet, `
      <div class="page dash" data-detail="${detail ? '1' : '0'}">
        <div class="page-head">
          <h1>현황판</h1>
          <div class="actions">
            <button type="button" class="small dash-detail-toggle" data-action="toggle-detail">${detail ? '간단히 보기' : '자세히 보기'}</button>
          </div>
        </div>

        <div class="stat-row">
          <div class="stat"><div class="label">논문</div><div class="value">${papers.length}</div><div class="sub">전문 읽음 ${fulltext}편</div></div>
          <div class="stat"><div class="label">논문이 있는 주제</div><div class="value">${topicsWithPapers}<span class="muted small"> / ${topics.length}</span></div><div class="sub">비어 있는 주제 ${topics.length - topicsWithPapers}개</div></div>
          <div class="stat ${unsupported ? 'warn' : ''}"><div class="label">주장</div><div class="value">${claims.length}</div><div class="sub">근거 없음 ${unsupported}개</div></div>
          <div class="stat"><div class="label">다음 읽을 것</div><div class="value">${next ? `${next.step}<span class="muted small">단계</span>` : '—'}</div><div class="sub">${next ? '읽는 순서 8단계 가운데' : '모든 단계에 전문을 읽었다'}</div></div>
        </div>

        <div class="card">
          <h2>빈 곳</h2>
          ${alerts.length
            ? `<div class="dash-alerts">${alerts.map((a) => `<a class="dash-alert" href="${a.href}">${esc(a.text)}</a>`).join('')}</div>`
            : `<div class="dash-alerts"><span class="dash-alert ok">빈 곳이 없습니다.</span></div>`}
          ${next ? `
            <h2 style="margin-top: var(--space-5)">다음 읽을 것 <span class="muted">읽는 순서 ${next.step}단계</span></h2>
            <ul class="dash-next-list">
              ${next.topics.map((t) => `<li><span class="tag mono">${esc(t.code)}</span><a href="#/papers?topic=${encodeURIComponent(t.code)}">${esc(t.title)}</a></li>`).join('')}
            </ul>` : ''}
        </div>

        ${groups.join('')}
      </div>
    `);
  };

  const stopToggle = delegate(outlet, 'click', '[data-action="toggle-detail"]', () => {
    detail = !detail;
    localStorage.setItem(DETAIL_KEY, detail ? '1' : '0');
    draw();
  });

  const stopTopic = delegate(outlet, 'click', '[data-topic-toggle]', (_e, b) => {
    const code = b.dataset.topicToggle;
    if (openTopics.has(code)) openTopics.delete(code); else openTopics.add(code);
    draw();
  });

  draw();
  const unsubscribe = store.subscribe(draw);
  return () => { unsubscribe(); stopToggle(); stopTopic(); };
}

/** 묶음마다 칸의 뜻이 다르다(src/data/seed/topics.js 머리말). 설명 줄의 제목을 거기에 맞춘다. */
const TOPIC_LABELS = {
  I: { role: '논문에서 맡는 일', question: '확보할 근거', connection: '본 연구와의 연결' },
  A: { role: '논문에서 맡는 일', question: '확인할 질문', connection: '본 연구와의 연결' },
  B: { role: '맡는 일', question: '가져올 핵심', connection: '대응하는 수업 단계와 기록' },
  M: { role: '쓰는 곳', question: '문헌에서 확보할 것', connection: '본 연구와의 연결' },
};

/** 주제 한 줄 아래 펼쳐지는 설명. 이 주제가 무엇이고, 어디에 쓰이고, 무엇을 찾아야 하는지. */
function topicDetailRow(topic, t) {
  const L = TOPIC_LABELS[topic.group] ?? TOPIC_LABELS.A;
  const items = [
    [L.question, topic.question],
    [L.role, topic.role],
    ['설계 원리', (topic.dpCodes ?? []).join(', ')],
    [L.connection, topic.connection],
    ['지금 상태', topic.currentState],
    ['국문 검색어', topic.keywordsKo],
    ['영문 검색어', topic.keywordsEn],
    ['읽는 순서', topic.readingOrder ? `${topic.readingOrder}단계` : ''],
    ['메모', topic.note],
  ].filter(([, v]) => v);
  return `
    <tr class="topic-detail">
      <td></td>
      <td colspan="10">
        <dl class="topic-dl">
          ${items.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}
        </dl>
        <p class="small topic-links">
          <a href="#/papers?topic=${encodeURIComponent(topic.code)}">이 주제의 논문 ${t.total}편 보기 →</a>
          · <a href="#/candidates?topic=${encodeURIComponent(topic.code)}">검토할 후보 ${t.pendingCandidates}편 →</a>
          · <a href="#/search?topic=${encodeURIComponent(topic.code)}">이 주제로 논문 찾기 →</a>
          · <a href="#/claims?topic=${encodeURIComponent(topic.code)}">이 주제의 주장 ${t.claims}개 보기 →</a>
        </p>
      </td>
    </tr>`;
}

function topicRow(topic, t, open) {
  const empty = t.total === 0 && t.claims === 0;
  return `
    <tr class="${empty ? 'row-empty' : ''} ${open ? 'is-open' : ''}">
      <td class="code"><a href="#/papers?topic=${encodeURIComponent(topic.code)}">${esc(topic.code)}</a></td>
      <td><button type="button" class="topic-title" data-topic-toggle="${esc(topic.code)}" aria-expanded="${open ? 'true' : 'false'}">${esc(topic.title)}</button></td>
      <td class="role small detail">${esc(topic.role)}</td>
      <td class="num">${count(t.total)}</td>
      <td class="num">${count(t.byStatus.fulltext)}</td>
      <td class="num detail">${count(t.byStatus.abstract)}</td>
      <td class="num detail">${t.pendingCandidates ? `<a href="#/candidates?topic=${encodeURIComponent(topic.code)}">${t.pendingCandidates}</a>` : count(0)}</td>
      <td class="num detail">${count(t.domestic)}/${count(t.foreign)}</td>
      <td class="num">${count(t.claims)}</td>
      <td class="num">${t.unsupported ? `<span class="tag warn">${t.unsupported}</span>` : count(0)}</td>
      <td class="num detail">${count(t.contradicting)}</td>
    </tr>
    ${open ? topicDetailRow(topic, t) : ''}`;
}
