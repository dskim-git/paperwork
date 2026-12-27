/**
 * 자료 저장소. 화면은 Firestore를 직접 부르지 않고 이 모듈만 쓴다. (docs/앱-청사진.md 6.1절)
 *
 * 앱을 켤 때 컬렉션마다 구독 하나를 걸고 끝까지 유지한다. 화면을 옮길 때
 * 다시 읽지 않는다. 그래야 읽기 수가 늘지 않고 화면이 바로 뜬다.
 * 화면은 subscribe()로 "무엇이든 바뀌면 다시 그려라"를 받는다.
 *
 * 문서 id는 crypto.randomUUID()다. 씨앗 자료는 읽기 좋게 번호(A-2, DP1)를 id로 쓴다.
 * 시각은 Date.now() 숫자다. 정렬이 쉽고 JSON으로 내보낼 때 그대로 나간다.
 */

import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';

import { getFirebase } from './firebase.js';

/** 4절의 모양 하나에 컬렉션 하나. */
export const COLLECTIONS = [
  'topics',
  'anchors',
  'sections',
  'papers',
  'paperFiles',
  'prereads', // AI 미리 읽기 결과. 논문마다 하나(id = paperId). 2026-12-28
  'notes',
  'claims',
  'evidence',
  'searchLogs',
  'candidates',
];

const state = Object.fromEntries(COLLECTIONS.map((name) => [name, new Map()]));
const loaded = new Set();
const listeners = new Set();
const unsubscribers = [];
let lastError = null;

function emit() {
  for (const fn of listeners) fn();
}

/** 구독을 건다. 두 번 불러도 한 번만 건다. */
export function startStore() {
  if (unsubscribers.length > 0) return;
  const { db } = getFirebase();

  for (const name of COLLECTIONS) {
    const unsubscribe = onSnapshot(
      collection(db, name),
      (snapshot) => {
        const map = state[name];
        map.clear();
        snapshot.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        loaded.add(name);
        lastError = null;
        emit();
      },
      (error) => {
        /*
          가장 흔한 것은 permission-denied다. 보안 규칙의 UID와 로그인한 사람이
          다르거나 규칙을 아직 올리지 않은 경우다. 화면이 그 말을 할 수 있게 남긴다.
        */
        lastError = error;
        emit();
      },
    );
    unsubscribers.push(unsubscribe);
  }
}

export function stopStore() {
  while (unsubscribers.length) unsubscribers.pop()();
  loaded.clear();
  for (const map of Object.values(state)) map.clear();
}

/** 바뀔 때마다 부른다. 돌려주는 함수로 해제한다. */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 모든 컬렉션이 한 번은 왔는가. */
export function isReady() {
  return COLLECTIONS.every((name) => loaded.has(name));
}

export function storeError() {
  return lastError;
}

/** 컬렉션의 모든 문서. 배열 사본이라 마음대로 정렬해도 된다. */
export function all(name) {
  return [...state[name].values()];
}

export function byId(name, id) {
  return state[name].get(id) ?? null;
}

/** 조건에 맞는 것만. */
export function where(name, predicate) {
  return all(name).filter(predicate);
}

/**
 * 문서를 저장한다. id가 없으면 새로 만든다. 있는 칸만 덮어쓴다(merge).
 * 저장한 문서를 돌려준다. 화면은 돌아오는 구독으로 다시 그리므로 여기서 state를 손대지 않는다.
 */
export async function save(name, data) {
  const { db } = getFirebase();
  const id = data.id ?? crypto.randomUUID();
  const now = Date.now();
  const payload = { ...data, id, updatedAt: now };
  if (!byId(name, id) && !payload.createdAt) payload.createdAt = now;
  await setDoc(doc(db, name, id), payload, { merge: true });
  return payload;
}

export async function remove(name, id) {
  const { db } = getFirebase();
  await deleteDoc(doc(db, name, id));
}

/**
 * 여러 문서를 한 번에 지운다. 논문 리셋(설정 화면)이 쓴다. 한 묶음은 500개까지라 나눠 보낸다.
 * entries: [{ collection, id }]
 */
export async function removeMany(entries) {
  const { db } = getFirebase();
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db);
    for (const { collection: name, id } of entries.slice(i, i + 400)) batch.delete(doc(db, name, id));
    await batch.commit();
  }
}

/**
 * 여러 문서를 한 번에 쓴다. 씨앗 넣기와 내보낸 자료 들여오기가 쓴다.
 * Firestore의 한 묶음은 500개까지라 나눠 보낸다.
 */
export async function saveMany(entries) {
  const { db } = getFirebase();
  const now = Date.now();
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db);
    for (const { collection: name, data } of entries.slice(i, i + 400)) {
      const id = data.id ?? crypto.randomUUID();
      batch.set(doc(db, name, id), { createdAt: now, ...data, id, updatedAt: now }, { merge: true });
    }
    await batch.commit();
  }
}
