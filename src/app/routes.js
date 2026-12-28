/**
 * 주소와 화면의 대응. 메뉴도 여기서 나온다. (docs/앱-청사진.md 3절)
 *
 * 순서가 뜻이 있다. `/papers/new`가 `/papers/:id`보다 앞에 와야 "new"가 id로 읽히지 않는다.
 */

import { candidatesView } from '../features/candidates/candidates.js';
import { claimsView } from '../features/claims/claims.js';
import { dashboardView } from '../features/dashboard/dashboard.js';
import { exportView } from '../features/export/export.js';
import { mapView } from '../features/map/map.js';
import { paperEditorView } from '../features/papers/editor.js';
import { papersListView } from '../features/papers/list.js';
import { questionsView } from '../features/questions/questions.js';
import { readerView } from '../features/reader/reader.js';
import { searchView } from '../features/search/search.js';
import { settingsView } from '../features/settings/settings.js';
import { addRoute } from './router.js';

export const MENU = [
  { path: '/', label: '현황' },
  { path: '/questions', label: '연구 문제' },
  { path: '/papers', label: '논문' },
  { path: '/candidates', label: '후보' },
  { path: '/claims', label: '주장과 근거' },
  { path: '/map', label: '연결 지도' },
  { path: '/search', label: '논문 찾기' },
  { path: '/export', label: '내보내기' },
];

export function registerRoutes() {
  addRoute('/', dashboardView);
  addRoute('/questions', questionsView);
  addRoute('/papers', papersListView);
  addRoute('/papers/new', paperEditorView);
  addRoute('/papers/:id', paperEditorView);
  addRoute('/read/:id', readerView);
  addRoute('/candidates', candidatesView);
  addRoute('/claims', claimsView);
  addRoute('/map', mapView);
  addRoute('/export', exportView);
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
