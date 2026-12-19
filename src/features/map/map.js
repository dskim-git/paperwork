/**
 * 연결 지도. (docs/앱-청사진.md 3.5절, 9절 4단계)
 *
 * "수업 단계, 설계 원리, 연구 문제마다 묶인 논문. 이론이 없는 활동과 활동이 없는 이론을 찾는다."
 *
 * 세 표로 그린다(첫 판은 표. 그림은 표가 쓰일 만해진 뒤에). 위에 끊긴 사슬 점검.
 *   1. 설계 원리(DP): 받치는 이론 주제(B) → 원리 → 구현하는 수업 단계 → 연구 문제. 논문 수를 칸마다.
 *   2. 수업 단계: 활동, 설계 원리, 이론 주제, 직접 이어진 논문, 자료와 분석, 연구 문제.
 *   3. 연구 문제: 자료를 대는 단계와 직접 이어진 논문.
 * 칸의 논문 수를 누르면 그 줄 아래에 논문 목록이 펼쳐진다. 한 번에 하나만.
 *
 * 처음 논문을 쓰는 사람을 위해 위에 "이 화면에서 하는 일"을 적는다. 셈은 lib/map.js(순수 함수).
 */

import { ANCHOR_KINDS } from '../../data/seed/anchors.js';
import { PAPER_STATUSES, labelOf } from '../../data/papers.js';
import * as store from '../../data/store.js';
import { findGaps, papersOfAnchor, papersOfTopics, tally } from '../../lib/map.js';
import { citationSortKey } from '../../lib/apa.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { shortCite } from '../claims/evidence.js';

const GUIDE_KEY = 'paperwork.mapGuideClosed';

export function mapView(_params, outlet) {
  let openKey = null; // 펼친 칸. '<표>:<줄>:<칸>'
  let openList = []; // 그 칸의 논문들
  let openLabel = '';
  let guideClosed = localStorage.getItem(GUIDE_KEY) === '1';
  const cells = new Map(); // key → { label, papers }

  function countHtml(key, label, papers) {
    cells.set(key, { label, papers });
    const t = tally(papers);
    if (t.total === 0) return `<span class="map-zero">0</span>`;
    return `<button type="button" class="cell-count ${openKey === key ? 'active' : ''}" data-cell="${esc(key)}" title="${esc(label)}">${t.total}편<span class="muted"> · 전문 ${t.fulltext}</span></button>`;
  }

  function detailRow(prefix, colspan) {
    if (!openKey || !(openKey === prefix || openKey.startsWith(`${prefix}:`))) return ''; // 'rq:RQ1'이 'rq:RQ1-1'에 걸리지 않게
    const sorted = [...openList].sort((a, b) => citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
    return `
      <tr class="map-detail"><td colspan="${colspan}">
        <div class="map-detail-head"><strong>${esc(openLabel)}</strong> <span class="muted small">${sorted.length}편</span> <button type="button" class="link small" data-cell-close>닫기</button></div>
        <ul class="map-paper-list">
          ${sorted.map((p) => `<li><a href="#/papers/${esc(p.id)}">${esc(shortCite(p))}</a> <span class="muted">${esc(p.title ?? '')}</span> <span class="tag ${p.status === 'fulltext' ? 'ok' : ''}">${esc(labelOf(PAPER_STATUSES, p.status))}</span>${p.role ? ` <span class="muted small">· ${esc(p.role)}</span>` : ''}</li>`).join('')}
        </ul>
      </td></tr>`;
  }

  function draw() {
    cells.clear();
    const anchors = store.all('anchors').sort((a, b) => a.position - b.position);
    const topics = store.all('topics');
    const papers = store.all('papers');
    const stages = anchors.filter((a) => a.kind === 'stage');
    const dps = anchors.filter((a) => a.kind === 'dp');
    const rqs = anchors.filter((a) => a.kind === 'rq');
    const byCode = new Map(anchors.map((a) => [a.code, a]));
    const topicOf = (code) => topics.find((t) => t.code === code);
    const topicChip = (code, prefix) => {
      const t = topicOf(code);
      const list = papersOfTopics(papers, [code]);
      return `<span class="topic-chip" title="${esc(t?.title ?? '')}"><span class="mono">${esc(code)}</span> ${esc(t?.title ?? '')} ${countHtml(`${prefix}:topic:${code}`, `${code} ${t?.title ?? ''}의 논문`, list)}</span>`;
    };

    const gaps = findGaps({ anchors, topics, papers });
    const linked = papers.filter((p) => (p.anchorIds ?? []).length > 0).length;

    const dpRows = dps.map((dp) => {
      const direct = papersOfAnchor(papers, dp.id);
      const theory = papersOfTopics(papers, dp.topicCodes);
      const dpStages = stages.filter((s) => (s.dpCodes ?? []).includes(dp.code));
      const rqCodes = [...new Set(dpStages.flatMap((s) => s.rqCodes ?? []))];
      const empty = direct.length === 0 && theory.length === 0;
      const key = `dp:${dp.code}`;
      return `
        <tr class="${empty ? 'row-gap' : ''}">
          <td class="map-name"><strong>${esc(dp.code)} ${esc(dp.title)}</strong>${dp.provisional ? ' <span class="tag warn" title="공동연구 모형을 받으면 다시 쓴다">임시</span>' : ''}<div class="small muted">${esc(dp.text ?? '')}</div></td>
          <td>${(dp.topicCodes ?? []).length ? `<div class="topic-chips">${(dp.topicCodes ?? []).map((c) => topicChip(c, key)).join('')}</div>` : '<span class="muted small">없음</span>'}
            <div class="small muted map-sub">이론 주제의 논문 모두: ${countHtml(`${key}:theory`, `${dp.code}을 받치는 이론 주제의 논문`, theory)}</div></td>
          <td class="num">${countHtml(`${key}:direct`, `${dp.code} ${dp.title}에 직접 이어진 논문`, direct)}</td>
          <td>${dpStages.length ? dpStages.map((s) => `<div>${esc(s.title)} ${countHtml(`${key}:stage:${s.code}`, `${s.title}에 직접 이어진 논문`, papersOfAnchor(papers, s.id))}</div>`).join('') : '<span class="muted small">없음</span>'}</td>
          <td class="small">${rqCodes.length ? rqCodes.map((c) => `<div title="${esc(byCode.get(c)?.text ?? '')}">${esc(c)}</div>`).join('') : '<span class="muted">없음</span>'}</td>
        </tr>
        ${detailRow(key, 5)}`;
    }).join('');

    const stageRows = stages.map((s) => {
      const direct = papersOfAnchor(papers, s.id);
      const key = `stage:${s.code}`;
      const theory = papersOfTopics(papers, s.topicCodes);
      const gap = theory.length > 0 && direct.length === 0;
      return `
        <tr class="${gap ? 'row-gap' : ''}">
          <td class="map-name"><strong>${esc(s.title)}</strong><div class="small muted">${esc(s.activity ?? '')}</div></td>
          <td class="small">${(s.dpCodes ?? []).length ? (s.dpCodes ?? []).map((c) => `<div title="${esc(byCode.get(c)?.text ?? '')}">${esc(c)} ${esc(byCode.get(c)?.title ?? '')}</div>`).join('') : '<span class="muted">없음</span>'}</td>
          <td>${(s.topicCodes ?? []).length ? `<div class="topic-chips">${(s.topicCodes ?? []).map((c) => topicChip(c, key)).join('')}</div>` : '<span class="muted small">없음</span>'}</td>
          <td class="num">${countHtml(`${key}:direct`, `${s.title}에 직접 이어진 논문`, direct)}</td>
          <td class="small">${s.data ? `<div><span class="muted">자료</span> ${esc(s.data)}</div>` : ''}${s.analysis ? `<div><span class="muted">분석</span> ${esc(s.analysis)}</div>` : ''}</td>
          <td class="small">${(s.rqCodes ?? []).length ? (s.rqCodes ?? []).map((c) => `<div title="${esc(byCode.get(c)?.text ?? '')}">${esc(c)}</div>`).join('') : '<span class="muted">없음</span>'}</td>
        </tr>
        ${detailRow(key, 6)}`;
    }).join('');

    const rqRows = rqs.map((rq) => {
      const direct = papersOfAnchor(papers, rq.id);
      const key = `rq:${rq.code}`;
      const feeding = stages.filter((s) => (s.rqCodes ?? []).includes(rq.code));
      return `
        <tr class="${rq.parent ? 'row-child' : 'row-parent'}">
          <td class="map-name"><strong>${esc(rq.title)}</strong><div class="small ${rq.parent ? '' : 'muted'}">${esc(rq.text ?? '')}</div></td>
          <td class="small">${rq.data ? esc(rq.data) : '<span class="muted">위 문제의 자료</span>'}</td>
          <td class="small">${feeding.length ? feeding.map((s) => `<div>${esc(s.title)} ${countHtml(`${key}:stage:${s.code}`, `${s.title}에 직접 이어진 논문`, papersOfAnchor(papers, s.id))}</div>`).join('') : '<span class="muted">직접 대는 단계 없음</span>'}</td>
          <td class="num">${countHtml(`${key}:direct`, `${rq.title}에 직접 이어진 논문`, direct)}</td>
        </tr>
        ${detailRow(key, 4)}`;
    }).join('');

    render(outlet, `
      <div class="page map-page">
        <div class="page-head">
          <h1>연결 지도</h1>
          <div class="actions">
            ${guideClosed ? '<button type="button" class="link small" data-guide="open">이 화면에서 하는 일 보기</button>' : ''}
            <span class="small muted">논문 ${papers.length}편 가운데 축에 이어진 것 ${linked}편</span>
          </div>
        </div>

        ${guideClosed ? '' : `
        <div class="card guide-card">
          <div class="guide-head"><h2>이 화면에서 하는 일</h2><button type="button" class="link small" data-guide="close">설명 접기</button></div>
          <p>이 연구의 수업은 <strong>이론 → 설계 원리 → 수업 단계 → 연구 문제</strong>의 사슬로 짜여 있습니다. 어떤 이론(B 주제)이 있어서 설계 원리(DP)를 세웠고, 그 원리가 수업의 단계(활동)로 구현되며, 각 단계에서 모은 자료가 연구 문제(RQ)에 답합니다. 논문을 쓸 때 심사자가 가장 먼저 보는 것이 이 사슬이 끊기지 않았는가입니다. "이 활동은 무슨 이론에서 나왔나", "이 이론은 수업 어디에 쓰였나"에 답할 수 있어야 합니다.</p>
          <p>이 화면은 그 사슬의 칸마다 <strong>묶인 논문이 몇 편인지</strong>를 보여 줍니다. 논문이 축에 묶이는 길은 둘입니다. 논문 화면의 <strong>"이어지는 곳"</strong>에서 수업 단계, 설계 원리, 연구 문제를 고르면 <em>직접 이어진</em> 것이고, 주제 번호(B-1 같은)를 고르면 그 주제를 받치는 원리와 단계에 <em>이론 주제의 논문</em>으로 보입니다. 두 수를 나눠 보이는 까닭은 뜻이 다르기 때문입니다. 이론 논문은 많은데 "이 단계에 직접 이어진 논문"이 0이면, 그 이론 논문 가운데 이 활동을 받치는 것을 골라 이어 주면 됩니다.</p>
          <p>위의 <strong>"끊긴 곳"</strong>은 세 가지를 찾습니다. 논문이 하나도 없는 설계 원리, 이론 논문은 있는데 단계에 이어진 논문이 없는 곳, 연구 도구(M 주제)는 있는데 그 도구가 재는 개념의 이론이 없는 곳. 끊긴 곳의 문장을 읽고 시키는 대로 하면 됩니다. 아직 논문을 많이 넣기 전이라면 대부분 비어 있는 것이 당연합니다. 논문을 읽고 이어 갈수록 칸이 채워집니다.</p>
          <p class="small muted">숫자를 누르면 그 칸의 논문 목록이 줄 아래 펼쳐집니다. 설계 원리에 붙은 "임시"는 공동연구 모형을 받으면 다시 쓴다는 뜻입니다.</p>
        </div>`}

        <div class="card">
          <h2>끊긴 곳 <span class="muted">${gaps.length ? `${gaps.length}곳` : '없음'}</span></h2>
          ${gaps.length
            ? `<ul class="gap-list">${gaps.map((g) => `<li class="gap-${esc(g.kind)}"><span class="tag warn">${g.kind === 'dp-empty' ? '빈 설계 원리' : g.kind === 'stage-empty' ? '활동이 없는 이론' : '이론이 없는 도구'}</span> ${esc(g.text)}</li>`).join('')}</ul>`
            : '<p class="muted">지금 자료로는 끊긴 곳이 없습니다. 논문이 늘면 다시 셉니다.</p>'}
        </div>

        <div class="card map-card">
          <h2>설계 원리 <span class="muted">이론 → 원리 → 수업 단계 → 연구 문제</span></h2>
          <div class="table-scroll">
            <table class="map-table">
              <thead><tr><th>설계 원리</th><th>받치는 이론 주제(논문 수)</th><th class="num">직접 이어진 논문</th><th>구현하는 수업 단계(직접 이어진 논문)</th><th>연구 문제</th></tr></thead>
              <tbody>${dpRows}</tbody>
            </table>
          </div>
        </div>

        <div class="card map-card">
          <h2>수업 단계 <span class="muted">활동마다 원리, 이론, 자료, 연구 문제</span></h2>
          <div class="table-scroll">
            <table class="map-table">
              <thead><tr><th>단계와 활동</th><th>설계 원리</th><th>이론 주제(논문 수)</th><th class="num">직접 이어진 논문</th><th>자료와 분석</th><th>연구 문제</th></tr></thead>
              <tbody>${stageRows}</tbody>
            </table>
          </div>
        </div>

        <div class="card map-card">
          <h2>연구 문제 <span class="muted">어느 단계의 자료가 답하는가</span></h2>
          <div class="table-scroll">
            <table class="map-table">
              <thead><tr><th>연구 문제</th><th>자료</th><th>자료를 대는 단계(직접 이어진 논문)</th><th class="num">직접 이어진 논문</th></tr></thead>
              <tbody>${rqRows}</tbody>
            </table>
          </div>
        </div>

        <p class="small muted">축의 이름과 설명은 씨앗(청사진)에서 왔습니다. 축 종류: ${ANCHOR_KINDS.map((k) => esc(k.title)).join(', ')}. 논문을 축에 이으려면 논문 화면의 "이어지는 곳"을 고르세요.</p>
      </div>
    `);
  }

  const stops = [
    delegate(outlet, 'click', '[data-cell]', (_e, b) => {
      const key = b.dataset.cell;
      if (openKey === key) { openKey = null; openList = []; draw(); return; }
      const cell = cells.get(key);
      openKey = key;
      openList = cell?.papers ?? [];
      openLabel = cell?.label ?? '';
      draw();
      outlet.querySelector('.map-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }),
    delegate(outlet, 'click', '[data-cell-close]', () => { openKey = null; openList = []; draw(); }),
    delegate(outlet, 'click', '[data-guide]', (_e, b) => {
      guideClosed = b.dataset.guide === 'close';
      localStorage.setItem(GUIDE_KEY, guideClosed ? '1' : '0');
      draw();
    }),
    store.subscribe(draw),
  ];

  draw();
  return () => { for (const s of stops) s(); };
}
