// node --test tests/  로 돈다. 연결 지도의 셈(src/lib/map.js)만 검사한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { chainOf, findGaps, mapEdges, papersOfAnchor, papersOfTopics, rqCodesInText, rqOutline, tally, theoryCodesOf, topicKey, topicsInto } from '../src/lib/map.js';
import { ANCHORS as SEED_ANCHORS } from '../src/data/seed/anchors.js';
import { TOPICS as SEED_TOPICS } from '../src/data/seed/topics.js';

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

// ── 연결과 사슬(2026-12-28 점검). 씨앗 자료 그대로 검사한다. ──────────────────────────
const SEED = { anchors: SEED_ANCHORS.map((a) => ({ id: a.code, ...a })), topics: SEED_TOPICS };
const edgeIds = (edges) => new Set(edges.map(([a, b]) => `${a}>${b}`));

test('mapEdges: 선행연구(A) 일곱 주제가 모두 이어지고, B-9는 DP1에, 원리는 RQ1-1에, 단계는 RQ1-2에 이어진다', () => {
  const edges = mapEdges(SEED);
  const ids = edgeIds(edges);
  for (let i = 1; i <= 7; i += 1) assert.ok(edges.some(([a]) => a === `a:A-${i}`), `A-${i}에서 나가는 연결`);
  for (let i = 1; i <= 9; i += 1) assert.ok(edges.some(([a]) => a === `b:B-${i}`), `B-${i}에서 나가는 연결`);
  assert.ok(ids.has('a:A-2>dp:DP1'));
  assert.ok(ids.has('a:A-5>stage:stage-2'));
  assert.ok(ids.has('a:A-4>rq:RQ3'));
  assert.ok(ids.has('b:B-9>dp:DP1'));
  for (let i = 1; i <= 6; i += 1) assert.ok(ids.has(`dp:DP${i}>rq:RQ1-1`));
  for (let i = 0; i <= 4; i += 1) assert.ok(ids.has(`stage:stage-${i}>rq:RQ1-2`));
  assert.ok(!ids.has('stage:stage-5>rq:RQ1-2'), '원리가 걸리지 않은 마무리 단계는 RQ1-2에 잇지 않는다');
  // 들어오는 연결이 없는 하위 문제가 없어야 한다.
  for (const rq of SEED.anchors.filter((a) => a.kind === 'rq' && a.parent)) assert.ok(edges.some(([, b]) => b === `rq:${rq.code}`), `${rq.code}로 들어오는 연결`);
  // 같은 연결을 두 번 내지 않고, 없는 카드로는 잇지 않는다.
  assert.equal(ids.size, edges.length);
  assert.deepEqual(mapEdges({ anchors: [], topics: SEED_TOPICS }), []);
});

test('topicKey, topicsInto, theoryCodesOf: A는 이론 수에 넣지 않고 B-9는 DP1의 이론에 넣는다', () => {
  assert.equal(topicKey('A-3'), 'a:A-3');
  assert.equal(topicKey('B-9'), 'b:B-9');
  assert.equal(topicKey('M-4'), null);
  assert.deepEqual(topicsInto('dp:DP1', 'A'), ['A-1', 'A-2']);
  assert.deepEqual(topicsInto('dp:DP1', 'B'), ['B-9']);
  assert.deepEqual(topicsInto('rq:RQ1-3'), []);
  const dp1 = SEED.anchors.find((a) => a.code === 'DP1');
  assert.deepEqual(theoryCodesOf(dp1), ['B-1', 'B-2', 'B-9']);
  // B-9 논문만 있어도 DP1은 "논문이 하나도 없는 원리"가 아니다. A 논문만 있으면 여전히 비었다.
  const gapCodes = (papers) => findGaps({ ...SEED, papers }).filter((g) => g.kind === 'dp-empty').map((g) => g.code);
  assert.ok(!gapCodes([{ id: 'p', topicCodes: ['B-9'] }]).includes('DP1'));
  assert.ok(gapCodes([{ id: 'p', topicCodes: ['A-2'] }]).includes('DP1'));
});

test('chainOf: 걸어간 연결만 켠다. 윗 문제는 하위 문제 모두에서, 하위 문제는 윗 문제의 선행연구까지', () => {
  const graph = { edges: mapEdges(SEED), anchors: SEED.anchors };

  // 단계를 고르면 왼쪽으로 원리·이론·선행연구, 오른쪽으로 연구 문제.
  const s1 = chainOf(graph, 'stage:stage-1');
  for (const k of ['dp:DP1', 'b:B-1', 'b:B-2', 'b:B-9', 'a:A-1', 'a:A-2', 'rq:RQ2-1', 'rq:RQ1-2', 'rq:RQ2', 'rq:RQ1']) assert.ok(s1.lit.has(k), k);
  assert.ok(!s1.lit.has('rq:RQ2-2'), '닿지 않은 형제 문제는 켜지 않는다');
  assert.ok(!s1.lit.has('dp:DP2'));
  assert.ok(s1.used.has('a:A-2>dp:DP1'));
  assert.ok(!s1.used.has('a:A-1>rq:RQ2'), '양 끝이 켜져도 걸어가지 않은 연결은 그리지 않는다');
  assert.ok(!s1.used.has('dp:DP1>rq:RQ1-1'));

  // 윗 문제를 고르면 하위 문제에 답하는 것이 모두 켜진다.
  const rq2 = chainOf(graph, 'rq:RQ2');
  for (const k of ['rq:RQ2-1', 'rq:RQ2-2', 'stage:stage-1', 'stage:stage-2', 'stage:stage-4', 'a:A-1', 'a:A-5', 'a:A-6', 'a:A-7', 'dp:DP1']) assert.ok(rq2.lit.has(k), k);
  assert.ok(rq2.used.has('a:A-6>rq:RQ2'));
  assert.ok(rq2.used.has('stage:stage-1>rq:RQ2-1'));
  assert.ok(!rq2.lit.has('stage:stage-0'));
  assert.ok(!rq2.lit.has('rq:RQ3-1'));

  // 하위 문제를 고르면 윗 문제와 거기로 들어온 선행연구는 켜지고 형제는 꺼진다.
  const rq33 = chainOf(graph, 'rq:RQ3-3');
  for (const k of ['rq:RQ3', 'a:A-4', 'a:A-7', 'stage:stage-0', 'stage:stage-5', 'dp:DP6', 'b:B-6']) assert.ok(rq33.lit.has(k), k);
  assert.ok(!rq33.lit.has('rq:RQ3-1'));
  assert.ok(!rq33.lit.has('a:A-3'));

  // 선행연구 주제를 고르면 이어진 곳으로 나아간다. 윗 문제에 닿으면 하위 문제도 켠다.
  const a4 = chainOf(graph, 'a:A-4');
  assert.deepEqual([...a4.used], ['a:A-4>rq:RQ3']);
  for (const k of ['rq:RQ3', 'rq:RQ3-1', 'rq:RQ3-2', 'rq:RQ3-3']) assert.ok(a4.lit.has(k), k);

  // RQ1-1은 설계 원리 여섯에서 온다.
  const rq11 = chainOf(graph, 'rq:RQ1-1');
  for (let i = 1; i <= 6; i += 1) assert.ok(rq11.lit.has(`dp:DP${i}`));
  assert.ok(!rq11.lit.has('stage:stage-1'));
});
