// node --test tests/  로 돈다. 연결 지도의 셈(src/lib/map.js)만 검사한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findGaps, papersOfAnchor, papersOfTopics, rqCodesInText, rqOutline, tally } from '../src/lib/map.js';

const ANCHORS = [
  { id: 'stage-1', code: 'stage-1', kind: 'stage', title: '1단계 나의 증명', dpCodes: ['DP1'], topicCodes: ['B-1'], rqCodes: ['RQ2-1'] },
  { id: 'stage-2', code: 'stage-2', kind: 'stage', title: '2단계 AI의 증명', dpCodes: ['DP2'], topicCodes: ['B-3'], rqCodes: ['RQ3-1'] },
  { id: 'DP1', code: 'DP1', kind: 'dp', title: '사고 선행', topicCodes: ['B-1'] },
  { id: 'DP2', code: 'DP2', kind: 'dp', title: '독립된 두 증명', topicCodes: ['B-3'] },
];
const TOPICS = [
  { code: 'B-1', group: 'B', title: '생산적 실패' },
  { code: 'B-3', group: 'B', title: '비교를 통한 학습' },
  { code: 'M-5', group: 'M', title: '비판적 평가 행동의 분석 틀', role: 'RQ3-1' },
  { code: 'M-3', group: 'M', title: '증명 평가 루브릭', role: 'RQ2' },
];

test('묶인 논문 세기: 직접(anchorIds)과 주제(topicCodes)', () => {
  const papers = [
    { id: 'a', anchorIds: ['stage-1'], topicCodes: ['B-1'], status: 'fulltext' },
    { id: 'b', anchorIds: [], topicCodes: ['B-1'], status: 'abstract' },
  ];
  assert.deepEqual(papersOfAnchor(papers, 'stage-1').map((p) => p.id), ['a']);
  assert.deepEqual(papersOfTopics(papers, ['B-1']).map((p) => p.id), ['a', 'b']);
  assert.deepEqual(papersOfTopics(papers, []), []);
  assert.deepEqual(tally(papers), { total: 2, fulltext: 1 });
});

test('RQ 번호 뽑기', () => {
  assert.deepEqual(rqCodesInText('RQ3-1, RQ2-2'), ['RQ3-1', 'RQ2-2']);
  assert.deepEqual(rqCodesInText('RQ2, RQ3-3 그리고 RQ2'), ['RQ2', 'RQ3-3']);
  assert.deepEqual(rqCodesInText('연구 절차'), []);
});

test('끊긴 곳: 빈 설계 원리, 활동이 없는 이론, 이론이 없는 도구', () => {
  // 아무 논문도 없으면 DP 둘 다 비었다. 단계 점검과 도구 점검은 걸리지 않는다.
  let gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [] });
  assert.deepEqual(gaps.map((g) => `${g.kind}:${g.code}`), ['dp-empty:DP1', 'dp-empty:DP2']);

  // B-1 논문은 있는데 stage-1에 직접 이어진 것은 없다 → 활동이 없는 이론. DP1은 이론 논문이 있으니 비지 않았다.
  gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [{ id: 'a', topicCodes: ['B-1'], anchorIds: [] }] });
  assert.deepEqual(gaps.map((g) => `${g.kind}:${g.code}`), ['dp-empty:DP2', 'stage-empty:stage-1']);

  // 직접 이으면 풀린다.
  gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [{ id: 'a', topicCodes: ['B-1'], anchorIds: ['stage-1'] }] });
  assert.deepEqual(gaps.map((g) => `${g.kind}:${g.code}`), ['dp-empty:DP2']);

  // M-5(RQ3-1) 도구 논문은 있는데 RQ3-1에 자료를 대는 stage-2의 이론 B-3에 논문이 없다 → 이론이 없는 도구.
  gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [{ id: 'm', topicCodes: ['M-5'], anchorIds: [] }] });
  assert.ok(gaps.some((g) => g.kind === 'tool-no-theory' && g.code === 'M-5'));
  // M-3의 role은 "RQ2"뿐이지만 RQ2-1에 자료를 대는 stage-1의 이론 B-1까지 더듬는다. B-1 논문이 없으면 걸린다.
  gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [{ id: 'm3', topicCodes: ['M-3'], anchorIds: [] }] });
  assert.ok(gaps.some((g) => g.kind === 'tool-no-theory' && g.code === 'M-3'));
  gaps = findGaps({ anchors: ANCHORS, topics: TOPICS, papers: [{ id: 'm3', topicCodes: ['M-3'], anchorIds: [] }, { id: 'b1', topicCodes: ['B-1'], anchorIds: ['stage-1'] }] });
  assert.ok(!gaps.some((g) => g.code === 'M-3'));
});

test('rqOutline: 하위 질문, 단계, 관련 주제, 직접 이어진 논문을 윗 문제로 묶는다', () => {
  const anchors = [
    ...ANCHORS,
    { id: 'RQ2-1', code: 'RQ2-1', kind: 'rq', parent: 'RQ2', position: 2 },
    { id: 'RQ2', code: 'RQ2', kind: 'rq', position: 1 },
    { id: 'RQ3', code: 'RQ3', kind: 'rq', position: 3 },
  ];
  const topics = [{ code: 'M-3', role: 'RQ2' }, { code: 'A-1', connection: 'RQ2-1을 해석하는 기준' }, { code: 'M-2', role: '전체 설계' }];
  const out = rqOutline({ anchors, topics, papers: [{ id: 'p1', anchorIds: ['RQ2-1', 'RQ2'] }, { id: 'p2' }] });
  assert.deepEqual(out.map((q) => q.rq.code), ['RQ2', 'RQ3']);
  assert.deepEqual(out[0].subs.map((s) => [s.rq.code, s.stages.map((x) => x.code)]), [['RQ2-1', ['stage-1']]]);
  assert.deepEqual(out[0].stages.map((s) => s.code), ['stage-1']);
  assert.deepEqual(out[0].topics.map((t) => t.code), ['M-3', 'A-1']);
  assert.deepEqual(out[0].papers.map((p) => p.id), ['p1']);
  assert.deepEqual(out[1].papers, []);
});
