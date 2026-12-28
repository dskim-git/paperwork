/**
 * 연구 문제: 내가 잡은 연구 문제와 하위 질문을 한 화면에서 읽는다. (docs/앱-청사진.md 3.9절)
 *
 * 자료는 축(anchors)의 rq다. 연결 지도에도 있지만 거기서는 카드를 하나씩 눌러야 전문이 보인다.
 * 여기는 읽는 화면이라 전문을 펼쳐 두고, 답이 되는 자료·수업 단계·관련 주제·논문을 곁에 붙인다.
 */

import { rqOutline } from '../../lib/map.js';
import * as store from '../../data/store.js';
import { count, esc, render } from '../../ui/dom.js';

const stageNames = (stages) => stages.map((s) => esc(s.title)).join(' · ');

function questionCard({ rq, subs, stages, topics, papers }, topicCount) {
  return `
    <section class="card rq-card">
      <h2>${esc(rq.title)}</h2>
      <p class="rq-text">${esc(rq.text)}</p>
      ${subs.length ? `
        <ol class="rq-subs">
          ${subs.map((s) => `
            <li>
              <span class="tag mono">${esc(s.rq.code)}</span>
              <div>
                <p>${esc(s.rq.text)}</p>
                ${s.stages.length ? `<p class="small muted">자료가 나오는 단계: ${stageNames(s.stages)}</p>` : ''}
              </div>
            </li>`).join('')}
        </ol>` : ''}
      <dl class="topic-dl">
        ${rq.data ? `<dt>답이 되는 자료</dt><dd>${esc(rq.data)}</dd>` : ''}
        ${stages.length ? `<dt>수업 단계</dt><dd>${stageNames(stages)}</dd>` : ''}
      </dl>
      ${topics.length ? `
        <details class="plain">
          <summary class="small">관련 주제 ${topics.length}개 <span class="muted">옆의 수는 그 주제의 논문</span></summary>
          <ul class="rq-topics small">
            ${topics.map((t) => `<li><a href="#/papers?topic=${encodeURIComponent(t.code)}"><span class="mono">${esc(t.code)}</span> ${esc(t.title)}</a> ${count(topicCount(t.code))}</li>`).join('')}
          </ul>
        </details>` : ''}
      <details class="plain">
        <summary class="small">직접 이어진 논문 ${papers.length}편</summary>
        ${papers.length
          ? `<ul class="rq-papers small">${papers.map((p) => `<li><a href="#/papers/${esc(p.id)}">${esc(p.title || '(제목 없음)')}</a>${p.year ? ` <span class="muted">${esc(p.year)}</span>` : ''}</li>`).join('')}</ul>`
          : '<p class="small muted">아직 없습니다. 논문 화면의 "이어지는 곳"에서 이 연구 문제를 고르면 여기 보입니다.</p>'}
      </details>
    </section>`;
}

export function questionsView(_params, outlet) {
  let openState = []; // 다시 그려도 펼친 것이 접히지 않게

  function draw() {
    openState = [...outlet.querySelectorAll('.rq-card details')].map((d) => d.open);
    const papers = store.all('papers');
    const outline = rqOutline({ anchors: store.all('anchors'), topics: store.all('topics').sort((a, b) => a.position - b.position), papers });
    const topicCount = (code) => papers.filter((p) => (p.topicCodes ?? []).includes(code)).length;
    render(outlet, `
      <div class="page narrow">
        <div class="page-head">
          <h1>연구 문제</h1>
          <a href="#/map" class="small">연결 지도에서 보기 →</a>
        </div>
        ${outline.length
          ? outline.map((q) => questionCard(q, topicCount)).join('')
          : '<p class="empty">연구 문제가 없습니다.</p>'}
      </div>`);
    outlet.querySelectorAll('.rq-card details').forEach((d, i) => { if (openState[i]) d.open = true; });
  }

  draw();
  return store.subscribe(draw);
}
