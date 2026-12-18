/**
 * 축 씨앗: 수업 단계, 설계 원리, 연구 문제. 청사진의 "연결 지도" 표와 "연구 문제" 표를 옮겼다.
 *
 * 논문의 "이어지는 곳"이 이것을 가리킨다. DP1~DP6은 임시다(provisional).
 * 공동연구의 "선사고 후AI" 모형을 받으면 앱에서 고쳐 쓴다.
 */

export const ANCHOR_KINDS = [
  { kind: 'stage', title: '수업 단계' },
  { kind: 'dp', title: '설계 원리' },
  { kind: 'rq', title: '연구 문제' },
];

export const ANCHORS = [
  // ── 수업 단계 ────────────────────────────────────────────────────────────
  {
    code: 'stage-0', kind: 'stage', position: 0, title: '준비',
    activity: '연구 동의, 사전 설문, "AI는 어떻게 답할까?" 원리 활동',
    dpCodes: ['DP6'], topicCodes: ['B-6'],
    data: '사전 설문, 원리 활동 응답', analysis: '사전·사후 변화', rqCodes: ['RQ3-3'],
  },
  {
    code: 'stage-1', kind: 'stage', position: 1, title: '1단계 나의 증명',
    activity: 'AI 없이 증명, 증명법 선택, 확신, 막힌 점',
    dpCodes: ['DP1'], topicCodes: ['B-1', 'B-2', 'B-9'],
    data: '최초 증명, 증명법, 확신, 막힌 점', analysis: '최초 증명 채점, 확신과 점수의 차이', rqCodes: ['RQ2-1'],
  },
  {
    code: 'stage-2', kind: 'stage', position: 2, title: '2단계 AI의 증명',
    activity: 'AI와 자유 대화, AI의 증명 옮겨 적기, 확신, 특징적인 점',
    dpCodes: ['DP2'], topicCodes: ['B-3', 'B-8'],
    data: '대화 전체, AI의 증명, 옮겨 적은 방식', analysis: 'AI 증명 채점, 대화 태그, AI 답의 오류 여부', rqCodes: ['RQ2-2', 'RQ3-1'],
  },
  {
    code: 'stage-3', kind: 'stage', position: 3, title: '3단계 비교 분석',
    activity: '두 증명 비교, 같은 체크리스트로 내 증명과 AI 증명 점검, 더 정확한 증명 판단, 활용 계획',
    dpCodes: ['DP3'], topicCodes: ['B-3', 'B-4', 'B-5'],
    data: '비교 서술, 체크리스트, 판단 선택', analysis: '자기 진단과 채점의 일치, 판단의 정확도, 서술 답 분석', rqCodes: ['RQ3-1'],
  },
  {
    code: 'stage-4', kind: 'stage', position: 4, title: '4단계 최종 증명',
    activity: '최종 증명, 내 증명과 AI 증명에서 쓴 부분, 반영 비율, 확신',
    dpCodes: ['DP4', 'DP5'], topicCodes: ['B-5', 'B-7'],
    data: '최종 증명, 반영 비율, 가져온 부분', analysis: '최종 증명 채점, 향상과 격차, 수용의 네 칸 분류, 표시한 비율과 실제 글의 겹침',
    rqCodes: ['RQ2-1', 'RQ2-2', 'RQ3-1', 'RQ3-2'],
  },
  {
    code: 'stage-5', kind: 'stage', position: 5, title: '마무리',
    activity: '사후 설문, 면담',
    dpCodes: [], topicCodes: [],
    data: '사후 설문, 면담 기록', analysis: '사전·사후 변화, 설문과 행동의 일치 여부, 사례 해석', rqCodes: ['RQ3-3', 'RQ1-3'],
  },

  // ── 설계 원리 (임시) ─────────────────────────────────────────────────────
  { code: 'DP1', kind: 'dp', position: 1, title: '사고 선행', provisional: true,
    text: 'AI의 증명을 보기 전에 자기 증명, 확신, 막힌 점을 남긴다.', topicCodes: ['B-1', 'B-2'], stageCodes: ['stage-1'] },
  { code: 'DP2', kind: 'dp', position: 2, title: '독립된 두 증명', provisional: true,
    text: 'AI는 학생의 초안을 보지 않고, 학생은 AI의 증명을 고치지 않고 옮겨 적는다. 두 증명이 서로 독립이어야 비교가 성립한다.', topicCodes: ['B-4', 'B-8'], stageCodes: ['stage-2'] },
  { code: 'DP3', kind: 'dp', position: 3, title: '구조화된 비교', provisional: true,
    text: '두 증명을 같은 기준으로 점검한다.', topicCodes: ['B-2', 'B-3', 'B-4'], stageCodes: ['stage-3'] },
  { code: 'DP4', kind: 'dp', position: 4, title: '판단 뒤 재구성', provisional: true,
    text: '비교 분석을 확정한 뒤에 최종 증명을 새로 쓴다.', topicCodes: ['B-5'], stageCodes: ['stage-4'] },
  { code: 'DP5', kind: 'dp', position: 5, title: '기여 밝히기', provisional: true,
    text: '최종 증명에서 자신에게서 온 부분과 AI에게서 온 부분을 구분해 표시한다.', topicCodes: ['B-7'], stageCodes: ['stage-4'] },
  { code: 'DP6', kind: 'dp', position: 6, title: '원리 이해 선행', provisional: true,
    text: 'AI가 답을 만드는 원리와 오류 가능성을 먼저 배운다.', topicCodes: ['B-6'], stageCodes: ['stage-0'] },

  // ── 연구 문제 (안) ───────────────────────────────────────────────────────
  { code: 'RQ1', kind: 'rq', position: 1, title: 'RQ1 수업 설계',
    text: "고등학교 '명제의 증명' 수업에서, 학생이 자기 증명을 먼저 쓰고 AI의 증명과 비교해 최종 증명을 완성하는 사고선행형 AI 활용 수업은 어떻게 설계할 수 있는가?",
    data: '설계 원리 표, 수업안과 활동지, 수기 연구의 설계 근거 기록, 수업 관찰' },
  { code: 'RQ1-1', kind: 'rq', position: 2, parent: 'RQ1', title: 'RQ1-1', text: '선행연구에서 끌어낸 설계 원리는 무엇인가.' },
  { code: 'RQ1-2', kind: 'rq', position: 3, parent: 'RQ1', title: 'RQ1-2', text: '그 원리는 차시, 활동지, AI 환경으로 어떻게 구현되는가.' },
  { code: 'RQ1-3', kind: 'rq', position: 4, parent: 'RQ1', title: 'RQ1-3', text: '실행에서 드러난 개선점은 무엇인가.' },
  { code: 'RQ2', kind: 'rq', position: 5, title: 'RQ2 증명의 변화',
    text: '이 수업에서 학생의 증명은 최초 증명에서 최종 증명으로 어떻게 달라지는가?',
    data: '최초·AI·최종 증명의 루브릭 점수, 증명법, 반영 비율' },
  { code: 'RQ2-1', kind: 'rq', position: 6, parent: 'RQ2', title: 'RQ2-1', text: '총점과 기준별 점수는 어떻게 달라지는가.' },
  { code: 'RQ2-2', kind: 'rq', position: 7, parent: 'RQ2', title: 'RQ2-2', text: '그 변화는 AI 증명의 질, AI 증명을 반영한 방식과 어떤 관계가 있는가.' },
  { code: 'RQ3', kind: 'rq', position: 8, title: 'RQ3 AI 리터러시',
    text: '이 수업에서 학생의 AI 리터러시는 어떻게 나타나고 달라지는가?',
    data: '비교 분석 응답, 자기 진단과 채점의 일치, AI 대화, 반영 비율과 실제 글, 사전·사후 설문, 면담' },
  { code: 'RQ3-1', kind: 'rq', position: 9, parent: 'RQ3', title: 'RQ3-1', text: '학생은 자신과 AI의 증명을 어떻게 비판적으로 분석하는가.' },
  { code: 'RQ3-2', kind: 'rq', position: 10, parent: 'RQ3', title: 'RQ3-2', text: '학생은 최종 증명에서 자신과 AI의 기여를 어떻게 구분해 인식하는가.' },
  { code: 'RQ3-3', kind: 'rq', position: 11, parent: 'RQ3', title: 'RQ3-3', text: '수업 전후 AI 리터러시 자기 평가는 달라지는가.' },
];
