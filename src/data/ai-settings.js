/**
 * AI 설정: 기능마다 어떤 모델을 쓸지. Firestore `settings/ai`에 두어 두 기기가 같은 값을 쓴다.
 * (docs/앱-청사진.md 11.3절)
 *
 * 앱을 켤 때 한 번 읽고(enter), 설정 화면에서 저장하면 메모리의 값도 바꾼다.
 * 서버는 받은 모델이 허용 목록에 없으면 기본값으로 돌린다. 그래서 여기 값이 틀려도 요청은 간다.
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';

import { DEFAULT_MODELS, isAllowedModel } from '../../api/_lib/models.js';
import { getFirebase } from './firebase.js';

let models = { ...DEFAULT_MODELS };

export async function loadAiSettings() {
  try {
    const { db } = getFirebase();
    const snap = await getDoc(doc(db, 'settings', 'ai'));
    const saved = snap.exists() ? snap.data().models ?? {} : {};
    models = { ...DEFAULT_MODELS };
    for (const [key, value] of Object.entries(saved)) if (key in DEFAULT_MODELS && isAllowedModel(value)) models[key] = value;
  } catch {
    models = { ...DEFAULT_MODELS }; // 못 읽으면 기본값. 설정 때문에 앱이 멈추지는 않는다
  }
  return { ...models };
}

export function currentModels() {
  return { ...models };
}

export function modelFor(kind) {
  return models[kind] ?? DEFAULT_MODELS[kind] ?? DEFAULT_MODELS.chat;
}

export async function saveAiSettings(next) {
  const clean = {};
  for (const key of Object.keys(DEFAULT_MODELS)) clean[key] = isAllowedModel(next[key]) ? next[key] : DEFAULT_MODELS[key];
  const { db } = getFirebase();
  await setDoc(doc(db, 'settings', 'ai'), { models: clean, updatedAt: Date.now() }, { merge: true });
  models = clean;
  return { ...models };
}
