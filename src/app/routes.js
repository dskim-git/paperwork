/**
 * 주소와 화면의 대응. 메뉴도 여기서 나온다. (docs/앱-청사진.md 3절)
 *
 * 아직 만들지 않은 화면은 자리만 둔다. 메뉴에는 보이되 "몇 단계에서 만든다"고 적는다.
 * 숨기면 전체 모양이 안 보이고, 보이는데 아무것도 안 하면 고장인 줄 안다.
 *
 * 순서가 뜻이 있다. `/papers/new`가 `/papers/:id`보다 앞에 와야 "new"가 id로 읽히지 않는다.
 */

import { claimsView } from '../features/claims/claims.js';
import { dashboardView } from '../features/dashboard/dashboard.js';
import { mapView } from '../features/map/map.js';
import { paperEditorView } from '../features/papers/editor.js';
import { papersListView } from '../features/papers/list.js';
import { readerView } from '../features/reader/reader.js';
import { searchView } from '../features/search/search.js';
import { settingsView } from '../features/settings/settings.js';
import { esc, render } from '../ui/dom.js';
import { addRoute } from './router.js';

export const MENU = [
  { path: '/', label: '현황' },
  { path: '/papers', label: '논문' },
  { path: '/claims', label: '주장과 근거' },
  { path: '/map', label: '연결 지도' },
  { path: '/search', label: '논문 찾기' },
  { path: '/export', label: '내보내기' },
];

function placeholder(title, step) {
  return (_params, outlet) => {
    render(outlet, `<h1>${esc(title)}</h1><p class="empty">${esc(step)}에서 만듭니다.</p>`);
  };
}

export function registerRoutes() {
  addRoute('/', dashboardView);
  addRoute('/papers', papersListView);
  addRoute('/papers/new', paperEditorView);
  addRoute('/papers/:id', paperEditorView);
  addRoute('/read/:id', readerView);
  addRoute('/claims', claimsView);
  addRoute('/map', mapView);
  addRoute('/export', placeholder('내보내기', '5단계'));
  addRoute('/search', searchView);
  addRoute('/settings', settingsView);
}

/** 메뉴의 어느 항목이 켜져야 하는가. `/papers/abc`는 `/papers`다. */
export function activeMenuPath(path) {
  if (path === '/') return '/';
  const top = `/${path.split('/')[1]}`;
  if (top === '/read') return '/papers';
  return MENU.some((m) => m.path === top) ? top : null;
}
