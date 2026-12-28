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
 */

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
    const theory = papersOfTopics(papers, dp.topicCodes).length;
    if (direct === 0 && theory === 0) {
      gaps.push({
        kind: 'dp-empty', code: dp.code, title: dp.title,
        text: `설계 원리 ${dp.code} "${dp.title}"에 논문이 하나도 없습니다. 이 원리를 받치는 이론 주제(${(dp.topicCodes ?? []).join(', ') || '없음'})의 논문을 찾거나, 이미 있는 논문의 "이어지는 곳"에 ${dp.code}를 고르세요.`,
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
