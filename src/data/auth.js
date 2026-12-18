/**
 * 로그인. Firebase 인증의 Google 로그인 하나만 쓴다. (docs/앱-청사진.md 6절)
 *
 * 쓰는 사람이 한 명이므로 "누가 들어왔나"보다 "그 한 사람인가"가 전부다.
 * 그 판단은 두 곳에서 한다. 여기(화면에서 막기)와 firestore.rules(자료에서 막기).
 * 화면의 판단은 안내를 위한 것이고, 실제로 지키는 것은 규칙이다.
 */

import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';

import { getFirebase, ownerUid } from './firebase.js';

/** 로그인 상태가 바뀔 때마다 user(또는 null)를 준다. 처음 한 번도 부른다. */
export function watchAuth(callback) {
  const { auth } = getFirebase();
  return onAuthStateChanged(auth, callback);
}

/**
 * 팝업으로 로그인한다. 리디렉션 방식을 쓰지 않는 이유는 Safari가 다른 도메인의
 * 쿠키를 막아 돌아온 뒤 로그인이 풀리는 일이 있기 때문이다. 팝업은 사용자가
 * 단추를 누른 직후에 열어야 막히지 않는다.
 */
export async function signIn() {
  const { auth, provider } = getFirebase();
  return signInWithPopup(auth, provider);
}

export async function signOut() {
  const { auth } = getFirebase();
  return firebaseSignOut(auth);
}

/** 이 사람이 보안 규칙의 그 한 사람인가. UID를 아직 적지 않았으면 null(모름). */
export function isOwner(user) {
  const uid = ownerUid();
  if (!uid) return null;
  return user.uid === uid;
}
