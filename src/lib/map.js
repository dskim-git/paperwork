/**
 * 연결 지도의 셈. (docs/앱-청사진.md 3.5절)
 *
 * 세 축(수업 단계, 설계 원리, 연구 문제)과 주제(B 이론, M 방법)에 논문이 어떻게 묶였는지 세고,
 * 사슬이 끊긴 곳을 찾는다. 브라우저도 Firestore도 모른다. node --test로 검사한다.
 *
 * 논문이 축에 묶이는 길은 둘이다.
 *   - anchorIds: 논문 화면의 "이어지는 곳"에서 고른 축(stage-1, DP1, RQ2-1 …). 직접 이어진 것.
 *   - topicCodes: 주제 번호. 축 씨앗이 topicCodes로 가리키는 이론 주제(B)를 거쳐 간접으로 이어진 것.
 * 화면은 둘을 나눠 보인다. "직접 이어진 논문"과 "이론 주제의 논문"은 뜻이 다르기 때문이다.
 *
 * 2026-12-28: 선행연구(A) 주제도 지도에 놓는다. A는 설계 원리를 "받치는 이론"이 아니라 설계의 까닭이나
 * 연구 문제를 해석하는 기준이므로, 열을 건너 원리·단계·연구 문제로 바로 이어지고 "이론" 수에는 넣지 않는다(TOPIC_LINKS).
 */

/**
 * 주제에서 축으로 가는 연결 가운데 축 씨앗(topicCodes)에 없는 것. 연구 청사진의 A 표 "본 연구와의 연결"과
 * B-9 "DP1의 조건"을 옮겼다. 열쇠는 주제 번호, 값은 지도 카드의 열쇠('dp:DP1', 'stage:stage-2', 'rq:RQ3-1').
 *
 * 씨앗(Firestore)이 아니라 코드에 두는 까닭: 씨앗은 처음 한 번만 들어가 이미 있는 문서를 바꾸지 못하고,
 * 주제와 축을 고치는 화면이 아직 없다. 그 화면이 생기면 자료로 옮긴다.
 */
export const TOPIC_LINKS = {
  'A-1': ['dp:DP1', 'dp:DP2', 'dp:DP3', 'rq:RQ2'], // 순서, 옮겨 적기, 비교라는 조건을 설계하는 까닭. RQ2를 해석하는 기준
  'A-2': ['dp:DP1'], // 사고선행 설계의 직접 근거
  'A-3': ['rq:RQ3-1'], // AI 의존과 판단
  'A-4': ['rq:RQ3'], // RQ3 전체
  'A-5': ['stage:stage-2', 'rq:RQ2-2'], // 학생마다 받는 AI 증명의 질이 다르다. AI 증명을 같은 루브릭으로 채점하는 까닭
  'A-6': ['stage:stage-3', 'rq:RQ2'], // 루브릭, 증명법 선택, 3단계 체크리스트
  'A-7': ['rq:RQ1', 'rq:RQ2', 'rq:RQ3'], // 종합
  'B-9': ['dp:DP1'], // DP1의 조건(선수지식이 있어야 사고 선행이 성립한다)
};

/** 설계 연구 문제 가운데 지도의 다른 열 전체가 답이 되는 둘: 설계 원리는 RQ1-1에, 원리가 구현된 단계는 RQ1-2에 답한다. */
export const DESIGN_RQ = { principles: 'RQ1-1', realization: 'RQ1-2' };

/** 지도에 놓이는 주제의 카드 열쇠. A는 'a:A-1', B는 'b:B-1'. 그 밖(I, M)은 지도에 없다. */
export function topicKey(code) {
  const group = String(code ?? '')[0];
  return group === 'A' || group === 'B' ? `${group.toLowerCase()}:${code}` : null;
}

/** 이 카드(예: 'dp:DP1')로 이어지는 주제 번호. group('A' | 'B')을 주면 그 묶음만. */
export function topicsInto(key, group, links = TOPIC_LINKS) {
  return Object.entries(links)
    .filter(([code, targets]) => targets.includes(key) && (!group || code[0] === group))
    .map(([code]) => code);
}

/** 축이 기대는 이론(B) 주제: 씨앗의 topicCodes에 TOPIC_LINKS의 B 연결을 더한 것. */
export function theoryCodesOf(anchor, links = TOPIC_LINKS) {
  return [...new Set([...(anchor.topicCodes ?? []), ...topicsInto(`${anchor.kind}:${anchor.code}`, 'B', links)])];
}

/**
 * 지도의 연결. [왼쪽 카드, 오른쪽 카드]의 목록이며 양 끝이 모두 있는 것만 낸다.
 *   이론(B) → 설계 원리(씨앗 topicCodes, B-9)   설계 원리 → 수업 단계(dpCodes)   수업 단계 → 연구 문제(rqCodes)
 *   선행연구(A) → 원리·단계·연구 문제(TOPIC_LINKS)   설계 원리 → RQ1-1, 원리가 있는 단계 → RQ1-2
 */
export function mapEdges({ anchors, topics, links = TOPIC_LINKS }) {
  const stages = anchors.filter((a) => a.kind === 'stage');
  const dps = anchors.filter((a) => a.kind === 'dp');
  const keys = new Set([...anchors.map((a) => `${a.kind}:${a.code}`), ...topics.map((t) => topicKey(t.code)).filter(Boolean)]);
  const edges = [];
  const seen = new Set();
  const add = (from, to) => {
    const id = `${from}>${to}`;
    if (!from || !keys.has(from) || !keys.has(to) || seen.has(id)) return;
    seen.add(id);
    edges.push([from, to]);
  };
  for (const dp of dps) for (const c of dp.topicCodes ?? []) add(`b:${c}`, `dp:${dp.code}`);
  for (const [code, targets] of Object.entries(links)) for (const to of targets) add(topicKey(code), to);
  for (const s of stages) {
    for (const c of s.dpCodes ?? []) add(`dp:${c}`, `stage:${s.code}`);
    for (const c of s.rqCodes ?? []) add(`stage:${s.code}`, `rq:${c}`);
  }
  for (const dp of dps) add(`dp:${dp.code}`, `rq:${DESIGN_RQ.principles}`);
  for (const s of stages) if ((s.dpCodes ?? []).length) add(`stage:${s.code}`, `rq:${DESIGN_RQ.realization}`);
  return edges;
}

/**
 * 고른 카드를 지나는 사슬. { lit: 켜질 카드, used: 그릴 연결('왼쪽>오른쪽') }.
 * 왼쪽으로만 거슬러 간 것과 오른쪽으로만 나아간 것의 합이다. 걸어간 연결만 그린다(양 끝이 켜졌다고 그리지 않는다).
 * 연구 문제는 윗 문제와 하위 문제가 한 식구다.
 *   - 윗 문제를 고르면 하위 문제 모두에서 거슬러 간다(그 문제에 답하는 것 전부).
 *   - 하위 문제를 고르면 윗 문제로 바로 들어온 연결(선행연구)도 함께 켠다. 형제 문제는 켜지 않는다.
 *   - 사슬이 닿은 하위 문제는 윗 문제를, 닿은 윗 문제는 하위 문제들을 켠다.
 */
export function chainOf({ edges, anchors }, key) {
  const forward = new Map();
  const backward = new Map();
  for (const [a, b] of edges) {
    if (!forward.has(a)) forward.set(a, []);
    if (!backward.has(b)) backward.set(b, []);
    forward.get(a).push(b);
    backward.get(b).push(a);
  }
  const parentOf = new Map();
  const childrenOf = new Map();
  for (const rq of anchors.filter((a) => a.kind === 'rq' && a.parent)) {
    parentOf.set(`rq:${rq.code}`, `rq:${rq.parent}`);
    if (!childrenOf.has(`rq:${rq.parent}`)) childrenOf.set(`rq:${rq.parent}`, []);
    childrenOf.get(`rq:${rq.parent}`).push(`rq:${rq.code}`);
  }

  const lit = new Set([key]);
  const used = new Set();
  const walk = (starts, map, edgeId) => {
    const seen = new Set(starts);
    const queue = [...starts];
    while (queue.length) {
      const k = queue.pop();
      for (const next of map.get(k) ?? []) {
        used.add(edgeId(k, next));
        lit.add(next);
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
  };
  const parent = parentOf.get(key);
  const starts = [key, ...(childrenOf.get(key) ?? []), ...(parent ? [parent] : [])];
  for (const s of starts) lit.add(s);
  walk(starts, backward, (to, from) => `${from}>${to}`);
  walk([key], forward, (from, to) => `${from}>${to}`);
  for (const k of [...lit]) {
    if (parentOf.has(k)) lit.add(parentOf.get(k));
    if (k !== parent) for (const c of childrenOf.get(k) ?? []) lit.add(c);
  }
  return { lit, used };
}

/** 축 id에 직접 이어진 논문. */
export function papersOfAnchor(papers, anchorId) {
  return papers.filter((p) => (p.anchorIds ?? []).includes(anchorId));
}

/** 주제 번호들 가운데 하나라도 붙은 논문. */
export function papersOfTopics(papers, codes) {
  const set = new Set(codes ?? []);
  if (set.size === 0) return [];
  return papers.filter((p) => (p.topicCodes ?? []).some((c) => set.has(c)));
}

/** { total, fulltext } */
export function tally(list) {
  return { total: list.length, fulltext: list.filter((p) => p.status === 'fulltext').length };
}

/** M 주제의 role("RQ3-1, RQ2-2" 같은 글)에서 연구 문제 번호를 뽑는다. */
export function rqCodesInText(text) {
  return [...new Set(String(text ?? '').match(/RQ\d(?:-\d)?/g) ?? [])];
}

/**
 * 끊긴 사슬 세 가지. 각 항목은 { kind, code, title, text } 문장으로 돌려준다.
 *   dp-empty      논문이 하나도 없는 설계 원리(직접 이어진 것도, 이론 주제의 것도 없다)
 *   stage-empty   이론(B)에 묶인 논문은 있는데 대응하는 수업 단계에 직접 이어진 논문이 없다
 *   tool-no-theory 연구 방법(M) 도구 주제에 논문이 있는데, 그 도구가 재는 연구 문제에 이어진 단계의 이론 주제에 논문이 없다
 */
export function findGaps({ anchors, topics, papers }) {
  const gaps = [];
  const stages = anchors.filter((a) => a.kind === 'stage');
  const dps = anchors.filter((a) => a.kind === 'dp');
  const topicTitle = (code) => topics.find((t) => t.code === code)?.title ?? code;

  for (const dp of dps) {
    const direct = papersOfAnchor(papers, dp.id ?? dp.code).length;
    const theoryCodes = theoryCodesOf(dp);
    const theory = papersOfTopics(papers, theoryCodes).length;
    if (direct === 0 && theory === 0) {
      gaps.push({
        kind: 'dp-empty', code: dp.code, title: dp.title,
        text: `설계 원리 ${dp.code} "${dp.title}"에 논문이 하나도 없습니다. 이 원리를 받치는 이론 주제(${theoryCodes.join(', ') || '없음'})의 논문을 찾거나, 이미 있는 논문의 "이어지는 곳"에 ${dp.code}를 고르세요.`,
      });
    }
  }

  for (const stage of stages) {
    const theory = papersOfTopics(papers, stage.topicCodes);
    const direct = papersOfAnchor(papers, stage.id ?? stage.code).length;
    if (theory.length > 0 && direct === 0) {
      gaps.push({
        kind: 'stage-empty', code: stage.code, title: stage.title,
        text: `"${stage.title}"의 이론 주제(${(stage.topicCodes ?? []).map((c) => `${c} ${topicTitle(c)}`).join(', ')})에는 논문이 ${theory.length}편 있는데, 이 단계에 직접 이어진 논문은 없습니다. 그 논문들 가운데 이 활동을 받치는 것이 있으면 논문 화면의 "이어지는 곳"에서 이 단계를 고르세요.`,
      });
    }
  }

  const stagesByRq = new Map(); // RQ 번호 → 그 RQ에 자료를 대는 단계들
  for (const stage of stages) for (const rq of stage.rqCodes ?? []) {
    if (!stagesByRq.has(rq)) stagesByRq.set(rq, []);
    stagesByRq.get(rq).push(stage);
  }
  for (const m of topics.filter((t) => t.group === 'M')) {
    const rqs = rqCodesInText(m.role);
    if (rqs.length === 0) continue;
    const toolPapers = papersOfTopics(papers, [m.code]);
    if (toolPapers.length === 0) continue; // 도구 논문도 없으면 "주제가 비었다"는 현황판이 말한다
    // "RQ2"처럼 윗 번호만 적혀 있으면 RQ2-1, RQ2-2에 자료를 대는 단계도 센다.
    const stagesFor = (rq) => rq.includes('-')
      ? (stagesByRq.get(rq) ?? [])
      : [...stagesByRq.entries()].filter(([code]) => code === rq || code.startsWith(`${rq}-`)).flatMap(([, list]) => list);
    const relatedStages = [...new Set(rqs.flatMap(stagesFor))];
    const theoryCodes = [...new Set(relatedStages.flatMap((s) => s.topicCodes ?? []))];
    if (theoryCodes.length === 0) continue;
    const theory = papersOfTopics(papers, theoryCodes).length;
    if (theory === 0) {
      gaps.push({
        kind: 'tool-no-theory', code: m.code, title: m.title,
        text: `${m.code} "${m.title}"에는 논문이 ${toolPapers.length}편 있는데, 이 도구가 재는 연구 문제(${rqs.join(', ')})에 이어진 단계의 이론 주제(${theoryCodes.join(', ')})에는 논문이 없습니다. 재는 개념의 이론 없이 도구만 있는 셈입니다.`,
      });
    }
  }

  return gaps;
}

/**
 * 연구 문제 화면(3.9절)의 자료. 윗 문제마다 하위 질문, 자료가 나오는 수업 단계, 관련 주제, 직접 이어진 논문을 묶는다.
 * 관련 주제는 주제의 role·connection 글에 그 번호가 적힌 것이다. 윗 문제에는 하위 번호의 것까지 모은다.
 */
export function rqOutline({ anchors, topics, papers }) {
  const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  const rqs = anchors.filter((a) => a.kind === 'rq').sort(byPosition);
  const stages = anchors.filter((a) => a.kind === 'stage').sort(byPosition);
  const topicRqs = topics.map((topic) => ({ topic, codes: rqCodesInText(`${topic.role ?? ''} ${topic.connection ?? ''}`) }));
  const stagesOf = (codes) => stages.filter((s) => (s.rqCodes ?? []).some((c) => codes.includes(c)));

  return rqs.filter((rq) => !rq.parent).map((rq) => {
    const children = rqs.filter((c) => c.parent === rq.code);
    const family = [rq, ...children];
    const codes = family.map((f) => f.code);
    const ids = new Set(family.map((f) => f.id ?? f.code));
    return {
      rq,
      subs: children.map((sub) => ({ rq: sub, stages: stagesOf([sub.code]) })),
      stages: stagesOf(codes),
      topics: topicRqs.filter((t) => t.codes.some((c) => codes.includes(c))).map((t) => t.topic),
      papers: papers.filter((p) => (p.anchorIds ?? []).some((id) => ids.has(id))),
    };
  });
}
