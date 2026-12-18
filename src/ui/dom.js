/**
 * DOM 도우미. 라이브러리 없이 글자 틀(template string)로 화면을 그린다.
 *
 * 사용자가 적은 글(논문 제목, 메모)이 화면에 들어가므로 반드시 esc()를 거친다.
 * 거치지 않으면 `<`가 든 메모가 화면을 깨뜨린다.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** 글자를 HTML에 안전하게 넣을 수 있게 바꾼다. null과 undefined는 빈 글자다. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** 그릇의 내용을 통째로 바꾼다. */
export function render(container, html) {
  container.innerHTML = html;
}

/**
 * 이벤트 위임. 그릇에 한 번만 귀를 달고, 안에서 selector에 맞는 것이 눌렸을 때만 부른다.
 * 화면을 다시 그려도 귀를 다시 달 필요가 없다.
 */
export function delegate(container, type, selector, handler) {
  const listener = (event) => {
    const target = event.target.closest(selector);
    if (target && container.contains(target)) handler(event, target);
  };
  container.addEventListener(type, listener);
  return () => container.removeEventListener(type, listener);
}

/** 숫자를 그대로, 0이면 흐리게. 현황판 표에서 0이 가득하면 숫자가 보이지 않는다. */
export function count(n) {
  return n === 0 ? '<span class="muted">0</span>' : String(n);
}
