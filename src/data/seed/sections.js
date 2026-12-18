/**
 * 절 씨앗: 학과 논문 목차. 청사진 "학과 논문 목차와의 대응"과 "2장의 절 구성(안)"을 옮겼다.
 *
 * 주장(Claim)이 이 절 아래에 놓인다. topicCodes는 그 절에 들어갈 주제 번호다.
 * 번호는 담지 않고 화면이 position을 보고 센다.
 */

export const SECTIONS = [
  { code: '1-1', chapter: 1, position: 1, title: '연구의 필요성과 목적', topicCodes: ['I-1', 'I-2', 'I-3', 'I-4', 'I-5', 'I-6'],
    note: '연구 문제가 바로 뒤에 온다. 선행연구에 남은 질문(A-7)을 이 절 끝에서 한두 문단으로 먼저 말한다. "사고선행"과 "AI 리터러시"를 한 문장씩 정의한다.' },
  { code: '1-2', chapter: 1, position: 2, title: '연구 문제', topicCodes: [],
    note: '2장을 읽기 전에도 뜻이 통하는 말로 쓴다.' },

  { code: '2-1', chapter: 2, position: 3, title: '생성형 AI와 학습', topicCodes: ['A-1', 'A-2', 'A-3', 'B-1', 'B-8', 'B-9'],
    note: '끝에서 끌어내는 시사점: 사고 선행, 독립된 두 증명' },
  { code: '2-2', chapter: 2, position: 4, title: 'AI 리터러시', topicCodes: ['A-4', 'B-5', 'B-6', 'B-7'],
    note: '끝에서 끌어내는 시사점: 비판적 평가와 책임 있는 사용의 정의, 원리 이해 선행' },
  { code: '2-3', chapter: 2, position: 5, title: '수학적 증명의 교수와 학습', topicCodes: ['A-5', 'A-6', 'B-2', 'B-3', 'B-4'],
    note: '끝에서 끌어내는 시사점: 구조화된 비교, 루브릭과 체크리스트의 기준' },
  { code: '2-4', chapter: 2, position: 6, title: '선행연구의 종합', topicCodes: ['A-7'],
    note: '남은 질문과 수업 설계에 주는 시사점. 1장 1절의 문제 제기와 같은 말이어야 한다.' },

  { code: '3-1', chapter: 3, position: 7, title: '연구 대상', topicCodes: [],
    note: '문헌 주제는 없다. 표집 방식과 학생의 AI 사용 경험을 적는다.' },
  { code: '3-2', chapter: 3, position: 8, title: '연구 설계 및 절차', topicCodes: ['M-1', 'M-2', 'M-10'],
    note: '수업의 차시 흐름과 설계 과정. 분석 틀마다 2장의 어느 이론에서 나왔는지 밝힌다.' },
  { code: '3-3', chapter: 3, position: 9, title: '연구 도구', topicCodes: ['M-3', 'M-4', 'M-11', 'M-12'],
    note: '루브릭, 설문, 활동지, 연구 명제, AI 도구' },
  { code: '3-4', chapter: 3, position: 10, title: '자료 수집', topicCodes: [],
    note: '단계마다 무엇을 어떤 형태로 모았는지 표로 쓴다.' },
  { code: '3-5', chapter: 3, position: 11, title: '자료 분석', topicCodes: ['M-5', 'M-6', 'M-7', 'M-8', 'M-9'],
    note: '연구 문제마다 쓰는 자료와 분석을 한 표로 대응시킨다.' },

  { code: '4-1', chapter: 4, position: 12, title: '수업 설계 (RQ1)', topicCodes: [], note: '선행연구와의 비교는 쓰지 않는다.' },
  { code: '4-2', chapter: 4, position: 13, title: '증명의 변화 (RQ2)', topicCodes: [] },
  { code: '4-3', chapter: 4, position: 14, title: 'AI 리터러시 (RQ3)', topicCodes: [] },

  { code: '5-1', chapter: 5, position: 15, title: '논의', topicCodes: ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6'],
    note: '결과마다 견줄 선행연구를 읽을 때 미리 표시해 둔다. A-2의 엇갈린 결과가 논의의 중심이 된다.' },
  { code: '5-2', chapter: 5, position: 16, title: '결론', topicCodes: [], note: '한 줄 논리, 연구 문제별 답. 새 내용을 넣지 않는다.' },
  { code: '5-3', chapter: 5, position: 17, title: '연구의 한계 및 후속 연구 제언', topicCodes: [],
    note: '논리의 약한 고리 1, 2, 4, 7, 8, 9. 후속 연구는 AI 활용 순서를 비교하는 집단 설계와 AI 없이 푸는 새 과제다.' },
];

/** 주제 번호가 처음 들어갈 절. 주장 씨앗을 놓을 때 쓴다. 2장 주제는 2장 절에, 5장 논의에는 놓지 않는다. */
export function sectionForTopic(code) {
  const found = SECTIONS.find((s) => s.chapter !== 5 && s.topicCodes.includes(code));
  return found ? found.code : null;
}
