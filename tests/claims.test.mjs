// node --test tests/  로 돈다. 주장과 근거의 순수 함수만 검사한다(src/data/claims.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  STAGES, claimFlags, claimIdsAfterRemoval, moveClaim, nextPosition, sectionLabel, sortClaims, splitEvidence, stageOf,
  validateClaim, validateEvidence,
} from '../src/data/claims.js';

const SECTIONS = [
  { code: '1-1', chapter: 1, position: 1, title: '연구의 필요성과 목적' },
  { code: '1-2', chapter: 1, position: 2, title: '연구 문제' },
  { code: '2-1', chapter: 2, position: 3, title: '생성형 AI와 학습' },
  { code: '2-4', chapter: 2, position: 6, title: '선행연구의 종합' },
];

test('절 이름: 장 안의 순서로 절 번호를 센다', () => {
  assert.equal(sectionLabel(SECTIONS[0], SECTIONS), '1장 1절 연구의 필요성과 목적');
  assert.equal(sectionLabel(SECTIONS[3], SECTIONS), '2장 2절 선행연구의 종합');
  assert.equal(sectionLabel(null, SECTIONS), '절 없음');
});

test('정렬: 절 순서, 그 안에서 position, 없는 절은 뒤로', () => {
  const claims = [
    { id: 'a', section: '2-1', position: 2 },
    { id: 'b', section: '1-1', position: 1 },
    { id: 'c', section: '2-1', position: 1 },
    { id: 'd', section: '9-9', position: 1 },
  ];
  assert.deepEqual(sortClaims(claims, SECTIONS).map((c) => c.id), ['b', 'c', 'a', 'd']);
});

test('다음 position: 절의 맨 뒤', () => {
  const claims = [{ section: '1-1', position: 3 }, { section: '1-1', position: 7 }, { section: '2-1', position: 1 }];
  assert.equal(nextPosition(claims, '1-1'), 8);
  assert.equal(nextPosition(claims, '2-4'), 1);
});

test('순서 바꾸기: 한 칸 올리고 내리며 1부터 다시 매긴다. 끝이면 아무것도 안 한다', () => {
  const list = [
    { id: 'a', position: 1 },
    { id: 'b', position: 5 }, // 틈이 있어도
    { id: 'c', position: 9 },
  ];
  assert.deepEqual(moveClaim(list, 'c', 'up'), [{ id: 'c', position: 2 }, { id: 'b', position: 3 }]);
  assert.deepEqual(moveClaim(list, 'a', 'down'), [{ id: 'b', position: 1 }, { id: 'a', position: 2 }, { id: 'c', position: 3 }]);
  assert.deepEqual(moveClaim(list, 'a', 'up'), []);
  assert.deepEqual(moveClaim(list, 'c', 'down'), []);
  assert.deepEqual(moveClaim(list, 'zzz', 'up'), []);
});

test('주장 확인: 문장과 절이 있어야 하고, 주제 번호는 겹치지 않게', () => {
  const ok = validateClaim({ text: '  먼저 스스로 시도한 뒤 AI를 쓰면 학습이 더 깊다 ', section: '2-1', kind: 'claim', topicCodes: ['A-2', 'A-2', ''] });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.claim.text, '먼저 스스로 시도한 뒤 AI를 쓰면 학습이 더 깊다');
  assert.deepEqual(ok.claim.topicCodes, ['A-2']);

  const bad = validateClaim({ text: '', section: '', kind: 'nonsense' });
  assert.equal(bad.errors.length, 2);
  assert.equal(bad.claim.kind, 'claim');
});

test('근거 확인: 주장과 논문이 있어야 하고, 모르는 stance는 받친다로', () => {
  const ok = validateEvidence({ claimId: 'c1', paperId: 'p1', stance: 'contradicts', note: ' 대학생 대상 ', noteId: '' });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.evidence.note, '대학생 대상');
  assert.equal(ok.evidence.noteId, null);

  const bad = validateEvidence({ claimId: '', paperId: '', stance: 'maybe' });
  assert.equal(bad.errors.length, 2);
  assert.equal(bad.evidence.stance, 'supports');
});

test('근거 가르기: 받침은 왼쪽, 반대와 조건은 오른쪽', () => {
  const { supporting, against } = splitEvidence([
    { id: 'e1', stance: 'qualifies', createdAt: 3 },
    { id: 'e2', stance: 'supports', createdAt: 1 },
    { id: 'e3', stance: 'contradicts', createdAt: 2 },
  ]);
  assert.deepEqual(supporting.map((e) => e.id), ['e2']);
  assert.deepEqual(against.map((e) => e.id), ['e3', 'e1']);
});

test('주장 상태: 근거 없음, 질문, 한쪽만, 인용 가능', () => {
  const papers = new Map([
    ['p-full', { id: 'p-full', status: 'fulltext' }],
    ['p-abs', { id: 'p-abs', status: 'abstract' }],
  ]);
  const empty = claimFlags({ kind: 'question' }, [], papers);
  assert.equal(empty.unsupported, true);
  assert.equal(empty.isQuestion, true);
  assert.equal(empty.oneSided, false);

  const oneSided = claimFlags({ kind: 'claim' }, [{ stance: 'supports', paperId: 'p-abs' }], papers);
  assert.equal(oneSided.unsupported, false);
  assert.equal(oneSided.oneSided, true);
  assert.equal(oneSided.citable, false); // 초록만 읽은 논문으로는 인용하지 않는다

  const both = claimFlags({ kind: 'claim' }, [
    { stance: 'supports', paperId: 'p-full' },
    { stance: 'contradicts', paperId: 'p-abs' },
  ], papers);
  assert.equal(both.oneSided, false);
  assert.equal(both.citable, true);
  assert.equal(both.supporting, 1);
  assert.equal(both.against, 1);
});

test('근거를 지운 뒤 기록의 claimIds: 다른 근거로 같은 주장에 이어져 있으면 남긴다', () => {
  const note = { id: 'n1', claimIds: ['c1', 'c2'] };
  const removed = { id: 'e1', noteId: 'n1', claimId: 'c1' };
  assert.deepEqual(claimIdsAfterRemoval(note, removed, [{ id: 'e2', noteId: 'n1', claimId: 'c2' }]), ['c2']);
  assert.deepEqual(claimIdsAfterRemoval(note, removed, [{ id: 'e3', noteId: 'n1', claimId: 'c1' }]), ['c1', 'c2']);
  // 논문 전체에 이은 근거(noteId 없음)는 기록을 건드리지 않는다.
  assert.deepEqual(claimIdsAfterRemoval(note, { id: 'e9', noteId: null, claimId: 'c1' }, []), ['c1', 'c2']);
});

test('단계: 논문 찾기 → 읽기 → 근거 잇기 → 문장 쓰기 → 다 됨', () => {
  const papers = new Map([['p-full', { status: 'fulltext' }], ['p-abs', { status: 'abstract' }]]);
  const q = { kind: 'question' };
  const c = { kind: 'claim' };
  assert.equal(stageOf(claimFlags(q, [], papers), { total: 0, fulltext: 0 }), 'find');
  assert.equal(stageOf(claimFlags(q, [], papers), { total: 3, fulltext: 0 }), 'read');
  assert.equal(stageOf(claimFlags(q, [], papers), { total: 3, fulltext: 1 }), 'link');
  assert.equal(stageOf(claimFlags(q, [{ stance: 'supports', paperId: 'p-full' }], papers), { total: 3, fulltext: 1 }), 'write');
  // 주장이지만 받침이 초록만 읽은 논문이면 아직 읽기
  assert.equal(stageOf(claimFlags(c, [{ stance: 'supports', paperId: 'p-abs' }], papers), { total: 3, fulltext: 0 }), 'read');
  assert.equal(stageOf(claimFlags(c, [{ stance: 'supports', paperId: 'p-full' }], papers), { total: 3, fulltext: 1 }), 'done');
  assert.deepEqual(STAGES.map((s) => s.key), ['find', 'read', 'link', 'write', 'done']);
});
