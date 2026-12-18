/**
 * 해시 라우터. `#/papers/abc` 모양의 주소를 화면으로 잇는다.
 *
 * 라이브러리를 들이지 않는다. 필요한 것은 패턴 맞추기와 바뀜 감지 둘뿐이다.
 * 해시를 쓰는 이유는 Vercel이든 로컬이든 서버 설정 없이 새로고침이 되기 때문이다.
 *
 * 화면 함수는 (params, outlet)을 받고, 정리할 것이 있으면 정리 함수를 돌려준다.
 * (예: store 구독 해제) 다음 화면으로 넘어갈 때 그 함수를 부른다.
 */

const routes = [];
let outlet = null;
let cleanup = null;
let onChange = null;

/** `/papers/:id`처럼 적는다. `:이름`이 params의 열쇠가 된다. */
export function addRoute(pattern, handler) {
  const keys = [];
  const source = pattern
    .replace(/\//g, '\\/')
    .replace(/:(\w+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
  routes.push({ re: new RegExp(`^${source}$`), keys, handler });
}

/** 지금 주소의 경로 부분. `#/papers?x=1` → `/papers` */
export function currentPath() {
  const hash = location.hash.replace(/^#/, '');
  const path = hash.split('?')[0];
  return path.startsWith('/') ? path : `/${path}`;
}

/** 지금 주소의 물음표 뒤. */
export function currentQuery() {
  const index = location.hash.indexOf('?');
  return new URLSearchParams(index === -1 ? '' : location.hash.slice(index + 1));
}

export function navigate(path) {
  location.hash = `#${path}`;
}

/**
 * 라우터를 켠다. `changed`는 화면이 바뀔 때마다 경로를 받는다(위 막대의 활성 표시에 쓴다).
 */
export function startRouter(element, changed) {
  outlet = element;
  onChange = changed;
  window.removeEventListener('hashchange', run); // 두 번 켜도 귀는 하나
  window.addEventListener('hashchange', run);
  run();
}

function run() {
  const path = currentPath();

  // 앞 화면의 정리가 실패해도 다음 화면은 떠야 한다. 여기서 멈추면 주소는 바뀌었는데
  // 화면은 그대로인 채 다음 이동마다 같은 오류가 되풀이된다.
  if (cleanup) {
    const previous = cleanup;
    cleanup = null;
    try {
      previous();
    } catch (error) {
      console.error('화면 정리 중 오류', error);
    }
  }

  for (const route of routes) {
    const match = path.match(route.re);
    if (!match) continue;

    const params = {};
    route.keys.forEach((key, i) => {
      params[key] = decodeURIComponent(match[i + 1]);
    });

    outlet.scrollTop = 0;
    window.scrollTo(0, 0);
    try {
      const result = route.handler(params, outlet);
      cleanup = typeof result === 'function' ? result : null;
    } catch (error) {
      console.error('화면을 그리지 못했습니다', error);
      outlet.innerHTML = `<p class="empty">화면을 그리지 못했습니다: ${String(error?.message ?? error)}. <a href="#/">현황판으로</a></p>`;
    }
    if (onChange) onChange(path);
    return;
  }

  outlet.innerHTML = `<p class="empty">없는 주소입니다. <a href="#/">현황판으로</a></p>`;
  if (onChange) onChange(path);
}
