// node --test tests/  로 돈다. AI 미리 읽기 결과의 순수 함수만 검사한다(src/data/prereads.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OPINION_EXTRAS, OPINION_FIELDS, hasOpinion, opinionText, prereadCaption, prereadDoc } from '../src/data/prereads.js';

const RESULT = {
  data: {
    summary: '고1 대상 증명 수업 연구.',
    overview: '고등학교 1학년 60명.',
    keyFindings: '선 시도 집단이 나았다 (p.12).',
    limitations: '',
    keywords: 'proof, AI',
    readingGuide: '4절 결과(p.10~13)',
    cautions: '',
    roleSuggestion: '출발점',
    relationSuggestion: { value: 'extends', note: '고1로 넓힌다' },
    topicSuggestions: [{ code: 'A-2', reason: '시점 비교' }, { code: 'A-5', reason: '' }],
    anchorSuggestions: [{ code: 'stage-1', reason: '먼저 증명' }],
  },
  usage: { input: 10, output: 5 },
  model: 'claude-sonnet-5-5',
};

test('prereadDoc: 논문마다 하나라 id가 paperId다', () => {
  const doc = prereadDoc('p1', RESULT, { fileId: 'f1', fileName: 'a.pdf', at: 1 });
  assert.equal(doc.id, 'p1');
  assert.equal(doc.paperId, 'p1');
  assert.equal(doc.data.summary, '고1 대상 증명 수업 연구.');
  assert.equal(doc.model, 'claude-sonnet-5-5');
  assert.equal(doc.fileName, 'a.pdf');
});

test('opinionText: 글 칸은 그대로, 목록과 관계는 줄로 편다', () => {
  const p = prereadDoc('p1', RESULT);
  assert.equal(opinionText(p, 'keyFindings'), '선 시도 집단이 나았다 (p.12).');
  assert.equal(opinionText(p, 'limitations'), '');
  assert.equal(opinionText(p, 'role'), '출발점');
  assert.equal(opinionText(p, 'relation', { relation: (v) => (v === 'extends' ? '확장' : v) }), '확장 — 고1로 넓힌다');
  assert.equal(opinionText(p, 'topicCodes', { topic: (c) => (c === 'A-2' ? '시점과 순서' : '') }), 'A-2 시점과 순서 — 시점 비교\nA-5');
  assert.equal(opinionText(p, 'anchorIds', { anchor: () => '1단계 스스로 증명' }), '1단계 스스로 증명 — 먼저 증명');
  assert.equal(opinionText(p, 'summary'), '고1 대상 증명 수업 연구.');
});

test('opinionText: 모르는 칸과 빈 결과는 빈 글자', () => {
  assert.equal(opinionText(prereadDoc('p1', RESULT), 'memo'), '');
  assert.equal(opinionText(null, 'overview'), '');
  assert.equal(opinionText({ data: null }, 'overview'), '');
});

test('hasOpinion: 글이 있는 칸만 참', () => {
  const p = prereadDoc('p1', RESULT);
  assert.ok(hasOpinion(p, 'overview'));
  assert.ok(!hasOpinion(p, 'limitations'));
  assert.ok(!hasOpinion(p, 'cautions'));
  assert.ok(hasOpinion(p, 'readingGuide'));
});

test('칸 목록은 Paper의 칸 이름을 쓰고, 덧붙이는 칸과 겹치지 않는다', () => {
  const keys = OPINION_FIELDS.map((f) => f.key);
  for (const k of ['overview', 'keyFindings', 'limitations', 'topicCodes', 'anchorIds']) assert.ok(keys.includes(k));
  const extras = OPINION_EXTRAS.map((f) => f.key);
  assert.deepEqual(extras, ['summary', 'readingGuide', 'cautions']);
  assert.ok(!keys.some((k) => extras.includes(k)));
});

test('prereadCaption: 날짜·파일·모델을 점으로 잇고, 없으면 빈 글자', () => {
  assert.equal(prereadCaption(null), '');
  assert.equal(prereadCaption(prereadDoc('p1', RESULT, { fileName: 'a.pdf', at: Date.UTC(2026, 11, 28) })), '2026-12-28 · a.pdf · claude-sonnet-5-5');
});
