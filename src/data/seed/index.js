/**
 * 씨앗 넣기. (docs/앱-청사진.md 8절)
 *
 * 들어갔는지는 Firestore의 `settings/seed` 문서의 version으로 안다. 컬렉션이 비었는지로
 * 판단하지 않는 이유는, 사용자가 주제를 전부 지웠을 때 다시 들어가면 안 되기 때문이다.
 *
 * 씨앗은 단계(version)로 쌓인다. 앱을 만들면서 씨앗이 늘어나는데, 이미 1을 넣은 자료에
 * 2만 더 넣어야 한다. 한 단계 안의 것은 한 번만 들어가고, 사용자가 고친 것을 덮어쓰지 않는다
 * (이미 있는 문서는 건너뛴다).
 *
 * 주장(Claim)은 따로 적지 않고 주제의 "확인할 질문"을 kind: question으로 만든다.
 * 읽기 전부터 지도의 빈칸이 보이게 하려는 것이다. 읽은 뒤 사용자가 주장으로 바꾼다.
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';

import { getFirebase } from '../firebase.js';
import { emptyPaper } from '../papers.js';
import { byId, saveMany } from '../store.js';
import { ANCHORS } from './anchors.js';
import { PAPERS } from './papers.js';
import { SECTIONS, sectionForTopic } from './sections.js';
import { TOPICS } from './topics.js';

function buildBase() {
  const entries = [];
  for (const topic of TOPICS) entries.push({ collection: 'topics', data: { id: topic.code, ...topic } });
  for (const anchor of ANCHORS) entries.push({ collection: 'anchors', data: { id: anchor.code, ...anchor } });
  for (const section of SECTIONS) entries.push({ collection: 'sections', data: { id: section.code, ...section } });

  let position = 0;
  for (const topic of TOPICS) {
    if (!topic.question) continue;
    const section = sectionForTopic(topic.code);
    if (!section) continue;
    position += 1;
    entries.push({
      collection: 'claims',
      data: { id: `seed-${topic.code}`, section, text: topic.question, kind: 'question', topicCodes: [topic.code], position },
    });
  }
  return entries;
}

function buildPapers() {
  return PAPERS.map((paper) => ({ collection: 'papers', data: { ...emptyPaper(), ...paper } }));
}

/** 순서대로 쌓인다. 새 씨앗은 뒤에 더한다. 앞의 것을 고치지 않는다. */
const STEPS = [
  { version: 1, build: buildBase },
  { version: 2, build: buildPapers },
];

export const SEED_VERSION = STEPS[STEPS.length - 1].version;

/** 아직 안 들어간 단계가 있으면 넣는다. 넣은 단계 수를 돌려준다. */
export async function seedIfNeeded() {
  const { db } = getFirebase();
  const marker = doc(db, 'settings', 'seed');
  const snapshot = await getDoc(marker);
  const current = snapshot.exists() ? (snapshot.data().version ?? 0) : 0;

  let applied = 0;
  for (const step of STEPS) {
    if (step.version <= current) continue;
    // 이미 있는 문서는 건너뛴다. 사용자가 고친 것을 씨앗이 덮어쓰면 안 된다.
    const entries = step.build().filter((e) => !byId(e.collection, e.data.id));
    if (entries.length) await saveMany(entries);
    await setDoc(marker, { version: step.version, at: Date.now() }, { merge: true });
    applied += 1;
  }
  return applied;
}
