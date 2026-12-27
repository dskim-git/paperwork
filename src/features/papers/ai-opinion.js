/**
 * "AI 의견" 단추. 기록 칸마다 하나씩 붙어, 누르면 그 칸 아래에 AI 미리 읽기(prereads)에서 그 칸에 해당하는 글이
 * 펼쳐지고 다시 누르면 접힌다. (docs/앱-청사진.md 2.8절)
 *
 * 왜 이렇게 하나: 미리 읽기는 읽기 전 초벌이다. 그 글을 바로 기록에 넣기보다, 논문을 읽으면서 자기가 적은 것과
 * 견주어 보는 쓰임이 본래다. 그래서 글을 칸에 밀어 넣는 대신 칸 아래에서 **보기만** 하고, 넣고 싶으면 "이 칸에 넣기".
 *
 * 논문 화면(editor.js)과 읽기 작업대의 논문 탭(reader.js)이 같이 쓴다. 미리 읽기 결과는 Firestore `prereads`에
 * 논문마다 하나(id = paperId) 있어, 어느 화면이든 store에서 같은 것을 읽는다.
 */

import { labelOf, RELATIONS } from '../../data/papers.js';
import { OPINION_EXTRAS, OPINION_FIELDS, hasOpinion, opinionText, prereadCaption } from '../../data/prereads.js';
import * as store from '../../data/store.js';
import { delegate, esc } from '../../ui/dom.js';

const APPLY_KEYS = new Set(OPINION_FIELDS.map((f) => f.key));

/** 칸의 이름표 옆에 넣는 단추. */
export function opinionButtonHtml(key) {
  return `<button type="button" class="ai-opinion-btn" data-opinion="${esc(key)}" aria-expanded="false" title="AI 미리 읽기가 이 칸에 대해 쓴 글을 아래에 펼칩니다">AI 의견</button>`;
}

/** 칸 아래에 두는 빈 상자. 단추를 누를 때 채운다. */
export function opinionBoxHtml(key) {
  return `<div class="ai-opinion" data-opinion-box="${esc(key)}" hidden></div>`;
}

/**
 * 기록에 짝이 되는 칸이 없는 것(읽기 전에, 특히 볼 곳, 주의). 적는 칸 없이 이름표와 단추, 상자만 있다.
 * 읽기 전과 읽는 중에 보는 안내라 기록 칸들 위에 둔다.
 */
export function opinionExtrasHtml({ compact = false } = {}) {
  return `
    <div class="ai-extras ${compact ? 'compact' : ''}">
      <div class="ai-extras-head"><span class="label">AI가 읽기 전에 본 것 <span class="muted">미리 읽기 결과. 적는 칸은 없고 보기만</span></span></div>
      ${OPINION_EXTRAS.map((f) => `
        <div class="ai-extra-row">
          <span class="ai-extra-label">${esc(f.label)}${compact ? '' : ` <span class="muted">${esc(f.hint)}</span>`}</span>
          ${opinionButtonHtml(f.key)}
          ${opinionBoxHtml(f.key)}
        </div>`).join('')}
    </div>`;
}

/**
 * 단추와 상자를 산다.
 * @param {HTMLElement} root       단추와 상자가 들어 있는 그릇
 * @param {string} paperId
 * @param {{ onApply?: (key: string, text: string) => void, prereadHref?: string }} o
 *   onApply: "이 칸에 넣기"를 눌렀을 때. 없으면 그 단추를 그리지 않는다.
 *   prereadHref: 결과가 없을 때 안내할 미리 읽기 자리(같은 화면이면 '#ai-host' 같은 id, 다른 화면이면 주소)
 * @returns {() => void} 정리
 */
export function bindOpinions(root, paperId, { onApply, prereadHref = '' } = {}) {
  const names = {
    topic: (code) => store.byId('topics', code)?.title ?? '',
    anchor: (code) => store.byId('anchors', code)?.title ?? code,
    relation: (v) => labelOf(RELATIONS, v) || v,
  };
  const preread = () => store.byId('prereads', paperId);

  function boxHtml(key) {
    const p = preread();
    if (!p) {
      return `<p class="ai-opinion-empty">아직 이 논문의 AI 미리 읽기가 없습니다.${prereadHref ? ` <a href="${esc(prereadHref)}">PDF로 미리 읽기 →</a>` : ''}</p>`;
    }
    const text = opinionText(p, key, names);
    if (!text.trim()) return `<p class="ai-opinion-empty">AI가 이 칸에는 쓴 것이 없습니다.</p>`;
    return `
      <div class="ai-opinion-text">${esc(text)}</div>
      <div class="ai-opinion-foot">
        <span class="muted">AI 미리 읽기 · ${esc(prereadCaption(p))}</span>
        ${onApply && APPLY_KEYS.has(key) ? `<button type="button" class="small" data-opinion-apply="${esc(key)}">이 칸에 넣기</button>` : ''}
      </div>`;
  }

  function fill(key) {
    const box = root.querySelector(`[data-opinion-box="${CSS.escape(key)}"]`);
    if (box) box.innerHTML = boxHtml(key);
  }

  /** 단추의 모양을 맞춘다: 결과가 있고 그 칸에 글이 있으면 진하게. 펼쳐 둔 상자는 새 결과로 다시 채운다. */
  function refresh() {
    const p = preread();
    for (const b of root.querySelectorAll('[data-opinion]')) {
      const key = b.dataset.opinion;
      b.classList.toggle('has', hasOpinion(p, key));
      if (b.getAttribute('aria-expanded') === 'true') fill(key);
    }
  }

  const stops = [
    delegate(root, 'click', '[data-opinion]', (_e, b) => {
      const key = b.dataset.opinion;
      const box = root.querySelector(`[data-opinion-box="${CSS.escape(key)}"]`);
      if (!box) return;
      const open = box.hidden;
      if (open) fill(key);
      box.hidden = !open;
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    }),
    delegate(root, 'click', '[data-opinion-apply]', (_e, b) => {
      const key = b.dataset.opinionApply;
      onApply?.(key, opinionText(preread(), key, names));
    }),
    store.subscribe(refresh),
  ];
  refresh();
  return () => { for (const s of stops) s(); };
}
