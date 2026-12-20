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
 *
 * 2026-12-19: 2단계(옛 논문 후보 69편)는 뺐다. 기억에 근거한 것과 주제에 맞지 않는 것이 섞여 있어 사용자가
 * 논문 목록을 리셋하고 "후보" 화면에서 다시 고르기로 했다. 번호 2는 비워 둔다(이미 2까지 넣은 자료에 3만 더
 * 들어가게). 3단계는 주제별로 다시 찾은 후보(candidates.json)와 그 검색 기록이다.
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';

import { getFirebase } from '../firebase.js';
import { emptyCandidate, withTopicCodes } from '../candidates.js';
import { byId, saveMany } from '../store.js';
import { ANCHORS } from './anchors.js';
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

/** 검색 기록 줄의 id. 후보가 logId로 가리키고, 논문에 넣으면 그 줄의 "고른 수"가 하나 는다. */
export function seedSearchLogId(topicCode) {
  return `seed-search-${topicCode}`;
}

/**
 * 주제별 후보와 검색 기록. candidates.json은 scratchpad의 merge.mjs가 만든다(검색 → Crossref 확인 → 합치기).
 * 파일이 비어 있으면 넣을 것이 없다(아직 검색 전). 그때는 단계를 끝났다고 표시하지 않는다.
 * 파일이 크므로(수백 편, 초록 포함) 이 단계가 아직 안 들어간 기기에서만 따로 내려받는다(dynamic import).
 */
async function buildCandidates() {
  const { default: CANDIDATE_SEED } = await import('./candidates.json');
  const entries = [];
  const foundAt = CANDIDATE_SEED.generatedAt || '';
  for (const log of CANDIDATE_SEED.searchLogs ?? []) {
    entries.push({ collection: 'searchLogs', data: { id: seedSearchLogId(log.topicCode), picked: 0, ...log } });
  }
  for (const c of CANDIDATE_SEED.candidates ?? []) {
    const primary = c.topics?.[0]?.code ?? null;
    entries.push({
      collection: 'candidates',
      data: withTopicCodes({ ...emptyCandidate(), ...c, status: 'pending', paperId: null, decidedAt: null, note: '', foundAt, logId: primary ? seedSearchLogId(primary) : null }),
    });
  }
  return entries;
}

/** 순서대로 쌓인다. 새 씨앗은 뒤에 더한다. 앞의 것을 고치지 않는다. */
const STEPS = [
  { version: 1, build: buildBase },
  { version: 2, build: () => [] }, // 옛 논문 후보. 2026-12-19 리셋으로 비움(위 머리말)
  { version: 3, build: buildCandidates, skipIfEmpty: true },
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
    const built = await step.build();
    if (step.skipIfEmpty && built.length === 0) continue; // 아직 채워지지 않은 씨앗. 다음에 다시 본다
    // 이미 있는 문서는 건너뛴다. 사용자가 고친 것을 씨앗이 덮어쓰면 안 된다.
    const entries = built.filter((e) => !byId(e.collection, e.data.id));
    if (entries.length) await saveMany(entries);
    await setDoc(marker, { version: step.version, at: Date.now() }, { merge: true });
    applied += 1;
  }
  return applied;
}
