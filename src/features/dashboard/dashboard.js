/**
 * 현황판. (docs/앱-청사진.md 3.1절)
 *
 * "근거가 없는 주장이 한눈에 보여야 한다." 주제 번호마다 모은 논문 수, 읽은 수,
 * 주장과 근거 없는 주장 수를 보인다. 위에는 경고와 다음 읽을 것.
 *
 * 셈은 전부 화면에서 한다. Firestore에 집계를 두면 저장할 때마다 두 곳을 고쳐야 하고,
 * 어긋나면 어느 쪽이 맞는지 알 수 없다. 자료가 수천 건이어도 셈은 한순간이다.
 */

import { PAPER_STATUSES } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import { count, esc, render } from '../../ui/dom.js';

/** 주제 하나의 셈. 순수 함수라 검사할 수 있다. */
export function tallyTopic(code, papers, claims, evidence) {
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

export function dashboardView(_params, outlet) {
  const draw = () => {
    if (!store.isReady()) {
      render(outlet, `<p class="empty">자료를 불러오는 중…</p>`);
      return;
    }

    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const papers = store.all('papers');
    const claims = store.all('claims');
    const evidence = store.all('evidence');

    const tallies = new Map(topics.map((t) => [t.code, tallyTopic(t.code, papers, claims, evidence)]));

    const alerts = [];
    const noTopic = papers.filter((p) => !(p.topicCodes ?? []).length).length;
    if (noTopic) alerts.push(`주제 번호가 없는 논문 ${noTopic}편`);
    const noRole = papers.filter((p) => !p.role).length;
    if (noRole) alerts.push(`맡는 일이 비어 있는 논문 ${noRole}편`);
    const unsupported = [...tallies.values()].reduce((n, t) => n + t.unsupported, 0);
    if (unsupported) alerts.push(`근거 없는 주장 ${unsupported}개`);
    const questions = claims.filter((c) => c.kind === 'question').length;
    if (questions) alerts.push(`아직 "확인할 질문"인 채로 남은 것 ${questions}개`);

    const next = nextReadingStep(topics, papers);

    const groups = TOPIC_GROUPS.map((group) => {
      const rows = topics.filter((t) => t.group === group.code);
      const sum = rows.reduce((n, t) => n + tallies.get(t.code).total, 0);
      return `
        <section class="dash-group">
          <h2>${esc(group.code)}. ${esc(group.title)} <span class="muted">논문 ${sum}편</span></h2>
          <table>
            <thead>
              <tr>
                <th>번호</th><th>주제</th><th class="role">맡는 일</th>
                <th class="num">논문</th><th class="num">전문</th><th class="num">초록</th><th class="num">후보</th>
                <th class="num">국내/국외</th><th class="num">주장</th><th class="num">근거 없음</th><th class="num">반대 근거</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((t) => topicRow(t, tallies.get(t.code))).join('')}
            </tbody>
          </table>
        </section>`;
    });

    render(outlet, `
      <h1>현황판</h1>
      ${alerts.length
        ? `<div class="dash-alerts">${alerts.map((a) => `<div class="dash-alert">${esc(a)}</div>`).join('')}</div>`
        : `<div class="dash-alerts"><div class="dash-alert ok">빈 곳이 없습니다.</div></div>`}
      ${next ? `
        <div class="dash-next">
          <strong>다음 읽을 것</strong> <span class="muted small">읽는 순서 ${next.step}단계</span><br />
          ${next.topics.map((t) => `<span class="tag">${esc(t.code)}</span> ${esc(t.title)}`).join('<br />')}
        </div>` : ''}
      ${groups.join('')}
    `);
  };

  draw();
  return store.subscribe(draw);
}

function topicRow(topic, t) {
  const candidates = t.byStatus.remembered + t.byStatus.found + t.byStatus.bibliography;
  return `
    <tr>
      <td class="code"><a href="#/papers?topic=${encodeURIComponent(topic.code)}">${esc(topic.code)}</a></td>
      <td>${esc(topic.title)}</td>
      <td class="role small">${esc(topic.role)}</td>
      <td class="num">${count(t.total)}</td>
      <td class="num">${count(t.byStatus.fulltext)}</td>
      <td class="num">${count(t.byStatus.abstract)}</td>
      <td class="num">${count(candidates)}</td>
      <td class="num">${count(t.domestic)}/${count(t.foreign)}</td>
      <td class="num">${count(t.claims)}</td>
      <td class="num">${t.unsupported ? `<span class="tag warn">${t.unsupported}</span>` : count(0)}</td>
      <td class="num">${count(t.contradicting)}</td>
    </tr>`;
}
