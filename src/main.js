/**
 * 진입점. 순서는 설정값 확인 → 로그인 → 그 한 사람인지 확인 → 씨앗 → 구독 → 화면.
 *
 * 각 단계가 막히면 그 자리에서 안내 화면을 보이고 멈춘다. 왜 막혔는지가 화면에 적혀야
 * 콘솔을 열지 않고도 다음 할 일을 안다. (docs/앱-청사진.md 6절)
 */

import './style.css';

import { registerRoutes, MENU, activeMenuPath } from './app/routes.js';
import { startRouter } from './app/router.js';
import { isOwner, signIn, signOut, watchAuth } from './data/auth.js';
import { loadAiSettings } from './data/ai-settings.js';
import { setDriveAccount } from './data/drive.js';
import { getFirebase, missingEnv, ownerUid } from './data/firebase.js';
import { seedIfNeeded } from './data/seed/index.js';
import * as store from './data/store.js';
import { mountAssistant } from './features/assistant/assistant.js';
import { delegate, esc, render } from './ui/dom.js';

const app = document.getElementById('app');

function notice(html) {
  render(app, `<div class="notice">${html}</div>`);
}

function showMissingEnv(names) {
  notice(`
    <h1>설정값이 비어 있습니다</h1>
    <p>프로젝트 루트의 <code>.env.example</code>을 복사해 <code>.env.local</code>을 만들고 아래 값을 채운 뒤, 개발 서버를 다시 켜 주세요. (<code>.env.local</code>을 고치면 Vite를 다시 켜야 읽습니다.)</p>
    <pre>${names.map(esc).join('\n')}</pre>
  `);
}

function showLogin(error) {
  notice(`
    <h1>paperwork</h1>
    <p>선행연구를 기록하고 논문의 논리 틀을 잡는 앱입니다. Google 계정으로 로그인합니다.</p>
    ${error ? `<p class="tag bad">${esc(error)}</p>` : ''}
    <p><button class="primary" data-action="sign-in">Google로 로그인</button></p>
  `);
}

/** UID를 아직 .env.local과 firestore.rules에 적지 않았을 때. 첫 로그인 뒤 한 번 보는 화면이다. */
function showFirstRun(user) {
  notice(`
    <h1>처음 설정: 이 계정을 그 한 사람으로 적기</h1>
    <p><strong>${esc(user.email)}</strong>로 로그인했습니다. 이 계정의 UID는 아래와 같습니다.</p>
    <pre>${esc(user.uid)}</pre>
    <ol>
      <li><code>.env.local</code>에 <code>VITE_OWNER_UID=${esc(user.uid)}</code> 한 줄을 더하고 개발 서버를 다시 켭니다.</li>
      <li>프로젝트 루트의 <code>firestore.rules</code>에서 <code>OWNER_UID</code>를 위 값으로 바꿉니다.</li>
      <li>Firebase 콘솔 → Firestore Database → 규칙 탭에 그 파일 내용을 붙여 넣고 <strong>게시</strong>합니다.</li>
    </ol>
    <p class="small muted">이 두 곳이 "한 사람만 쓴다"를 지킵니다. 화면은 안내만 하고, 실제로 막는 것은 규칙입니다.</p>
    <p><button data-action="sign-out">로그아웃</button></p>
  `);
}

function showBlocked(user) {
  notice(`
    <h1>이 앱은 한 사람만 씁니다</h1>
    <p><strong>${esc(user.email)}</strong>은(는) 이 앱의 사용자가 아닙니다.</p>
    <p><button data-action="sign-out">로그아웃</button></p>
  `);
}

function showStoreError(error) {
  const denied = error?.code === 'permission-denied';
  notice(`
    <h1>자료를 읽지 못했습니다</h1>
    ${denied
      ? `<p>Firestore 보안 규칙이 막았습니다. <code>firestore.rules</code>의 UID가 로그인한 계정과 같은지, 규칙을 콘솔에 게시했는지 확인해 주세요.</p>`
      : `<p>${esc(error?.message ?? String(error))}</p>`}
    <p><button data-action="sign-out">로그아웃</button></p>
  `);
}

function showShell(user) {
  render(app, `
    <header class="topbar">
      <a class="brand" href="#/">paperwork</a>
      <nav>${MENU.map((m) => `<a href="#${m.path}" data-path="${m.path}">${esc(m.label)}</a>`).join('')}</nav>
      <span class="who"><a href="#/settings" class="settings-link" title="설정">설정</a> ${esc(user.email)} <button data-action="sign-out">로그아웃</button></span>
    </header>
    <main class="outlet"></main>
    <div id="assistant-host"></div>
  `);

  const outlet = app.querySelector('main.outlet');
  const links = [...app.querySelectorAll('.topbar nav a')];
  startRouter(outlet, (path) => {
    const active = activeMenuPath(path);
    for (const link of links) link.classList.toggle('active', link.dataset.path === active);
  });
  stopAssistant?.();
  stopAssistant = mountAssistant(app.querySelector('#assistant-host'));
}

let stopAssistant = null;

/** 구독을 걸고 첫 자료가 올 때까지 기다린다. 규칙에 막히면 그 오류로 거부된다. */
function waitForStore() {
  return new Promise((resolve, reject) => {
    store.startStore();
    const unsubscribe = store.subscribe(() => {
      const error = store.storeError();
      if (error) {
        unsubscribe();
        store.stopStore();
        reject(error);
        return;
      }
      if (store.isReady()) {
        unsubscribe();
        resolve();
      }
    });
  });
}

async function enter(user) {
  notice(`<p class="empty">자료를 준비하는 중…</p>`);
  try {
    /*
      구독이 먼저다. 씨앗 넣기가 "이미 있는 문서는 건너뛴다"를 하려면 지금 자료를 알아야 한다.
      씨앗이 들어가면 구독이 바뀐 것을 받아 화면이 저절로 다시 그려진다.
    */
    await waitForStore();
  } catch (error) {
    showStoreError(error);
    return;
  }
  showShell(user);
  /*
    씨앗 확인과 AI 설정은 서버에 한 번씩 다녀온다. 첫 화면을 그 둘이 끝날 때까지 세우지 않는다(2026-12-28 최적화).
    씨앗이 들어가면 구독이 바뀐 것을 받아 화면이 저절로 다시 그려지고, AI 설정은 요청을 보낼 때 읽으므로 늦어도 된다.
  */
  Promise.all([
    seedIfNeeded().catch((error) => console.error('씨앗을 넣지 못했습니다', error)),
    loadAiSettings(),
  ]);
}

function boot() {
  const missing = missingEnv();
  if (missing.length) {
    showMissingEnv(missing);
    return;
  }

  getFirebase();
  registerRoutes();

  delegate(app, 'click', '[data-action="sign-in"]', async () => {
    try {
      await signIn();
    } catch (error) {
      // 팝업을 닫은 것은 오류가 아니다. 그 밖의 것만 보인다.
      if (error?.code !== 'auth/popup-closed-by-user') showLogin(error?.message ?? String(error));
    }
  });
  delegate(app, 'click', '[data-action="sign-out"]', async () => {
    stopAssistant?.();
    stopAssistant = null;
    store.stopStore();
    await signOut();
    location.hash = '';
  });

  watchAuth((user) => {
    if (!user) {
      showLogin();
      return;
    }
    const owner = isOwner(user);
    if (owner === null) {
      showFirstRun(user);
      return;
    }
    if (!owner) {
      showBlocked(user);
      return;
    }
    setDriveAccount(user.email);
    enter(user);
  });
}

boot();
