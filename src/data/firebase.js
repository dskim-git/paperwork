/**
 * Firebase 초기화. 값은 .env.local에서 온다. (docs/앱-청사진.md 6.4절)
 *
 * 모듈을 불러오는 것만으로 초기화하지 않는다. 값이 비어 있을 때 화면이
 * "무엇이 빠졌는지"를 보여 줄 수 있어야 하기 때문이다. 그래서 main.js가
 * missingEnv()를 먼저 보고, 비어 있지 않을 때만 getFirebase()를 부른다.
 */

import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

const REQUIRED = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_GOOGLE_CLIENT_ID',
];

/** 비어 있는 설정값의 이름 목록. 비어 있지 않으면 빈 배열. */
export function missingEnv() {
  return REQUIRED.filter((name) => !import.meta.env[name]);
}

/** 보안 규칙에 적힌 한 사람의 UID. 아직 없으면 null. (6.1절) */
export function ownerUid() {
  return import.meta.env.VITE_OWNER_UID || null;
}

let instance = null;

export function getFirebase() {
  if (instance) return instance;

  const env = import.meta.env;
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });

  /*
    오프라인 캐시를 켠다. 화면을 옮길 때마다 다시 읽지 않고, 네트워크가 끊겨도
    마지막 자료를 보여 준다. 여러 탭을 열어도 한 캐시를 같이 쓴다.
  */
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });

  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  // 계정이 여럿인 기기에서 어느 계정인지 늘 고르게 한다. 엉뚱한 계정으로 들어가 막히는 일을 줄인다.
  provider.setCustomParameters({ prompt: 'select_account' });

  instance = { app, db, auth, provider };
  return instance;
}
