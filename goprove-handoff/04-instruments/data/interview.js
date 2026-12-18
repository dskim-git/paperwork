// 연구 모드 면담 (구현 6): 면담 후보 유형, 기준 기본값, 면담 상태, 면담 동의 항목
// AGENTS.md 5절 "교사 화면: 면담"을 따른다. 기준값은 교사가 화면에서 바꾸고(state/interviewStore.js), 판정은 services/interviewCandidates.js.
// 판정 단위는 학생 × 명제이고(사용자 결정 2026-11-27), 목록은 학생별로 묶는다.

/** 면담 후보 유형 6개 (번호는 설계 문서의 번호와 같다) */
export const INTERVIEW_TYPES = [
  { id: 't1', n: 1, label: '처음엔 못 했지만 최종 증명 완성', short: '혼자 못 함 → 최종 완성', desc: '자신의 증명(1단계)은 거의 완성하지 못했으나 최종 증명(4단계)을 잘 쓴 학생' },
  { id: 't2', n: 2, label: '거의 정확했지만 AI를 많이 반영', short: '정확 + AI 반영 높음', desc: '자신의 증명이 거의 정확했으나 최종 증명에 AI 반영 비율이 높은 학생' },
  { id: 't3', n: 3, label: '거의 정확했지만 증명법을 바꾸거나 나빠짐', short: '정확 → 바꿈·나빠짐', desc: '자신의 증명이 거의 정확했으나 최종 증명에서 증명법을 바꾸었거나 최종 증명이 오히려 부정확해진 학생' },
  { id: 't4', n: 4, label: 'AI 대화를 쓰는 방식', short: 'AI 대화 방식', desc: 'AI에게 단계를 나눠 질문한 학생(잘 쓴 예), 짧게 해 달라고 하거나 목적과 다르게 쓴 학생(못 쓴 예). 대화 태그 기준' },
  { id: 't5', n: 5, label: 'AI와 다른 자기 증명법을 고수', short: '자기 증명법 고수', desc: 'AI가 다른 증명법을 제시했지만 자기 증명법을 끝까지 유지한 학생(자기 증명이 부정확했는데도 고수한 경우 포함)' },
  { id: 't6', n: 6, label: '기타 (교사가 직접 지정)', short: '기타', desc: '수업에 대해 자기 의견이 있는 학생 등. 사후 설문 서술형 답을 참고해 교사가 직접 지정' },
];

/**
 * 수기 연구에서만 쓰는 추가 유형(2026-12-06 사용자 요청: 연구 분석 결과를 바탕으로 더 면담하면 좋을 학생).
 * 앱 수업의 면담에는 나오지 않는다. 활동지·채점·설문·AI 대화를 함께 보고, 판정은 services/paperInterview.js.
 * why: 이 기준을 둔 까닭(어느 분석에서 나왔는지)
 */
export const PAPER_INTERVIEW_TYPES = [
  { id: 'p7', n: 7, label: '설문과 증명이 엇갈림', short: '설문 ↔ 증명 엇갈림', desc: '설문 점수는 크게 올랐는데 증명은 나아지지 않았거나, 증명은 크게 나아졌는데 설문은 내려간 학생',
    why: '연구 분석(사전·사후 설문 > 설문 응답과 실제 증명 활동)에서 스스로의 평가와 실제 증명 결과가 따로 움직일 수 있었습니다. 둘이 엇갈린 학생에게 그 까닭을 들으면 설문 결과를 어떻게 읽을지 알 수 있습니다.' },
  { id: 'p8', n: 8, label: '설문이 크게 내려감', short: '설문 크게 내림', desc: '사전보다 사후 설문 평균이 크게 내려간 학생',
    why: '전체 평균은 올랐지만 내린 학생도 있었습니다(사전·사후 설문 > 학생 한 명씩 보기). AI와 증명해 본 경험이 오히려 "AI를 다루기 어렵다"는 생각을 남겼는지, 기준이 엄격해진 것인지 숫자만으로는 알 수 없습니다.' },
  { id: 'p9', n: 9, label: '확신과 점수가 어긋남', short: '확신 ↔ 점수 어긋남', desc: '최종 증명에 별을 많이 주었는데 점수가 낮거나, 별을 적게 주었는데 점수가 높은 학생',
    why: '확신(별)과 실제 점수가 늘 함께 가지는 않았습니다(증명 점수 > 학생의 판단, 확신·증명법·체크). 자기 증명을 어떻게 판단하는지 들을 수 있는 학생입니다.' },
  { id: 'p10', n: 10, label: '보완할 점을 찾지 못함', short: '보완할 점 못 찾음', desc: '3차시에 "보완할 점을 찾지 못했다"를 골랐지만 1차시 채점에서 부족한 기준이 여럿인 학생',
    why: '스스로 찾은 보완할 점이 채점과 다른 경우가 있었습니다(반영 비율과 자기 진단 > 스스로 찾은 보완할 점). 왜 부족한 점이 보이지 않았는지 들을 수 있습니다.' },
  { id: 'p11', n: 11, label: 'AI 증명을 따르거나 넘어섬', short: 'AI 증명 따름·넘어섬', desc: '부족한 AI 증명을 많이 반영해 최종 증명도 부족했거나(따름), 부족한 AI 증명을 고쳐 좋은 최종 증명을 쓴 학생(넘어섬)',
    why: '최종 증명이 AI 증명을 따라갔는지 넘어섰는지는 연구의 핵심 질문입니다(증명 점수 > 최종 증명은 AI를 따라갔나). 두 경우를 견주면 AI 증명을 어떻게 읽었는지 알 수 있습니다.' },
  { id: 'p12', n: 12, label: '반영 비율 표시와 실제 글이 다름', short: '표시 ↔ 글 다름', desc: '"내 답을 많이 썼다"고 표시했는데 최종 증명 글이 AI 증명과 더 비슷하거나, 그 반대인 학생',
    why: '학생이 표시한 반영 비율과 실제 글의 겹침이 다른 경우가 있었습니다(반영 비율과 자기 진단 > 표시한 비율은 실제 글과 맞았나). "내 답"을 어떻게 생각하는지 들을 수 있습니다.' },
  { id: 'p13', n: 13, label: 'AI의 오류를 다룬 방식', short: 'AI 오류 대응', desc: 'AI 답의 오류를 짚은 학생(잘 쓴 예), AI 주장에 끌려가거나 AI 답에 오류가 있었는데 짚지 않은 학생',
    why: 'AI 답에 오류가 있었을 때 학생이 알아챘는지가 AI 리터러시의 핵심입니다(AI 대화 분석 > AI의 답에는 오류가 있었나). 선생님이 붙인 태그와 대화 메모를 씁니다.' },
];

/** 추가 유형의 기준값(수기 연구만, 화면에서 바꾸지 않음). 설문은 20문항 평균(5점 척도), 점수는 10점 만점 */
export const PAPER_EXTRA_THRESHOLDS = {
  surveyUp: 0.5, // 유형 7: 설문이 "크게 오름"
  surveyDown: 0.3, // 유형 7: 설문이 "내려감"
  improveMin: 2, // 유형 7: 증명이 "크게 나아짐"(3차시 − 1차시, 학생 평균)
  surveyDrop: 0.5, // 유형 8: 설문이 "크게 내려감"
  confHigh: 4, // 유형 9: 별이 많음(이상)
  confLow: 2, // 유형 9: 별이 적음(이하)
  lacksMin: 2, // 유형 10: 1차시에 부족한 기준 수(이상, 체크 칸과 짝이 되는 기준만)
  overlapGap: 0.2, // 유형 12: 내 글과의 겹침 − AI 글과의 겹침(연구 분석과 같은 값)
};

export const interviewType = (id) => INTERVIEW_TYPES.find((t) => t.id === id) ?? PAPER_INTERVIEW_TYPES.find((t) => t.id === id) ?? null;

/**
 * 기준 기본값 (10점 만점, "보통 기준", 사용자 결정 2026-11-27)
 * lowMax: "거의 완성하지 못함"의 1단계 최고 점수, highMin: "거의 정확함·완벽함"의 최저 점수,
 * aiShareMin: "AI 반영 비율 높음"(%), dropMin: "부정확해짐"으로 볼 점수 하락, stickWeakMax: 유형 5에서 "부정확한데도 고수"로 볼 1단계 최고 점수
 */
export const DEFAULT_INTERVIEW_THRESHOLDS = { lowMax: 4, highMin: 8, aiShareMin: 70, dropMin: 2, stickWeakMax: 6 };

/** 기준값 입력 칸 (교사 화면) */
export const THRESHOLD_FIELDS = [
  { id: 'lowMax', label: '"거의 완성하지 못함": 1단계 점수', unit: '점 이하', min: 0, max: 10, step: 0.5, types: ['t1'] },
  { id: 'highMin', label: '"거의 정확함", "완벽함": 점수', unit: '점 이상', min: 0, max: 10, step: 0.5, types: ['t1', 't2', 't3'] },
  { id: 'aiShareMin', label: '"AI 반영 비율 높음": 4단계 AI 반영', unit: '% 이상', min: 0, max: 100, step: 10, types: ['t2'] },
  { id: 'dropMin', label: '"최종 증명이 부정확해짐": 점수 하락', unit: '점 이상', min: 0.5, max: 10, step: 0.5, types: ['t3'] },
  { id: 'stickWeakMax', label: '"부정확한데도 고수": 1단계 점수', unit: '점 이하', min: 0, max: 10, step: 0.5, types: ['t5'] },
];

/** 유형 4의 대화 태그 (data/chatTags.js의 기본 태그 id) */
export const GOOD_CHAT_TAGS = ['step-question'];
export const BAD_CHAT_TAGS = ['shorten', 'off-purpose'];

export const INTERVIEW_STATUS = [
  { id: 'planned', label: '예정' },
  { id: 'done', label: '완료' },
  { id: 'cancelled', label: '취소' },
];

/** 면담 동의 (서면 동의서는 종이로 받고 교사가 받은 날짜를 표시, 사용자 결정 2026-11-27). required: 면담 "완료"에 필요 */
export const INTERVIEW_CONSENTS = [
  { id: 'student', label: '학생 면담 동의', required: true },
  { id: 'guardian', label: '보호자 동의', required: true },
  { id: 'recording', label: '녹음 동의', required: false, help: '녹음하려면 필요합니다.' },
];
