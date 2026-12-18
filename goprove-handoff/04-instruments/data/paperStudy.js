// 수기 연구(앱을 만들기 전에 종이 활동지로 진행한 연구) 정의 — 관리자만 보는 화면에서 쓴다. 학생 자료는 코드에 넣지 않는다.
// 활동지 한 장을 명제 3개로 나눈 것이 한 항목이다. 항목 id: P01-w1-1 (연구 번호 - w차시 - 명제)
// 판독 초안(paperItems)은 바꾸지 않고, 관리자가 고친 값과 채점은 따로(paperReviews) 둔다.

import { CHECKLIST_NONE, PROOF_METHOD_OPTIONS, REVISION_CHECKLIST } from './research.js';
import { RESEARCH_PROPOSITIONS } from './researchPropositions.js';

export const PAPER_ID = /^P\d{2}-w[1-3]-[1-3]$/;
export const PAPER_CODE = /^P\d{2}$/;

/** 면담 녹음: 서버 함수가 한 번에 주고받을 수 있는 크기(4.5MB, base64로 커짐)에 맞춰 나눈다 */
export const RECORDING_ID = /^rec-[a-z0-9-]{1,40}$/;
export const RECORDING_PART = 3 * 1024 * 1024;
export const RECORDING_PARTS_MAX = 66; // 약 200MB

/** 채점자 자리. r1은 확인·채점 화면(차시가 보임, AI 채점을 볼 수 있음), 나머지는 블라인드 채점 화면만 쓴다 */
export const PAPER_RATERS = [
  { id: 'r1', label: '채점자 1' },
  { id: 'r2', label: '채점자 2 (블라인드)' },
  { id: 'r3', label: '채점자 3 (블라인드)' },
];
/** 점수 출처(연구 분석, 학생별 결과, 면담 후보) */
export const PAPER_SOURCES = [...PAPER_RATERS, { id: 'avg', label: '채점자 1과 2의 평균' }];
export const BLIND_RATERS = PAPER_RATERS.filter((r) => r.id !== 'r1');

/** 2차시에 옮겨 적은 증명을 MIZOU 대화의 AI 답과 비교한 결과(연구자가 고름) */
export const COPY_OPTIONS = [
  { id: 'same', label: '거의 그대로 옮김' },
  { id: 'short', label: '줄여서 옮김' },
  { id: 'changed', label: '내용을 고쳐서 옮김' },
  { id: 'other', label: '대화에 없는 증명' },
  { id: 'none', label: '옮겨 적지 않음' },
  { id: 'unclear', label: '판단 어려움' },
];

/** 설계 근거의 종류: 본 것과 나중에 해석한 것을 섞지 않는다 */
export const DESIGN_KINDS = [
  { id: 'data', label: '자료에서 확인함' },
  { id: 'class', label: '수업 중 관찰함' },
  { id: 'later', label: '나중에 해석함' },
];
export const DESIGN_FIELDS = [
  { key: 'title', label: '제목', rows: 1 },
  { key: 'finding', label: '종이 활동에서 확인한 점', rows: 3 },
  { key: 'evidence', label: '근거 자료', rows: 2 },
  { key: 'reflected', label: '앱에 반영한 내용', rows: 3 },
  { key: 'check', label: '앱 수업에서 확인할 점', rows: 2 },
];
/** 명제 번호(1~3) → 앱의 연구 명제(활동지와 같은 명제) */
export const paperProblem = (prop) => RESEARCH_PROPOSITIONS[prop - 1];

export const PAPER_STAGES = [
  { n: 1, label: '1차시 나의 증명', short: '1차시' },
  { n: 2, label: '2차시 AI의 증명', short: '2차시' },
  { n: 3, label: '3차시 최종 증명', short: '3차시' },
];
export const paperStage = (n) => PAPER_STAGES.find((s) => s.n === Number(n));

/** 활동지에는 "기타" 증명법이 없다 */
export const PAPER_METHODS = PROOF_METHOD_OPTIONS.filter((m) => m.id !== 'other');
export const PAPER_CHECKS = [...REVISION_CHECKLIST, CHECKLIST_NONE];
export const CONFIDENCE_OPTIONS = [1, 2, 3, 4, 5].map((n) => ({ id: n, label: `${n}개` }));
/** 나의 답변 비율(칸 수, 한 칸은 10%). 반 칸까지 */
export const RATIO_OPTIONS = Array.from({ length: 21 }, (_, i) => ({ id: i / 2, label: `나 ${i * 5}%, AI ${100 - i * 5}%` }));
export const MARK_STYLES = [
  { id: 'fill', label: '색칠·빗금' },
  { id: 'number', label: '숫자' },
  { id: 'line', label: '경계선' },
  { id: 'mixed', label: '여러 방식을 섞음' },
  { id: 'none', label: '표시 없음' },
];

const METHOD = { key: 'method', type: 'multi', label: '체크한 증명 방법', options: PAPER_METHODS };
const PROOF = { key: 'proof', type: 'text', label: '증명', rows: 7 };
const CONFIDENCE = { key: 'confidence', type: 'one', label: '확신 정도 (칠한 별)', options: CONFIDENCE_OPTIONS, none: '표시 없음', mark: true };
const note = (label) => ({ key: 'note', type: 'text', label, rows: 2, open: true });

/** 차시마다 학생이 답한 칸(활동지 순서대로). open: 서술 답, mark: 별·반영 비율 확대 그림을 함께 보여 줄 칸 */
export const PAPER_FIELDS = {
  1: [METHOD, PROOF, CONFIDENCE, note('증명에서 막힌 지점')],
  2: [METHOD, PROOF, CONFIDENCE, note('AI 답변에서 특징적인 점')],
  3: [
    { key: 'checks', type: 'multi', label: '내 증명에서 보완할 점', options: PAPER_CHECKS },
    { key: 'aiFix', type: 'text', label: 'AI 증명에서 보완할 점', rows: 2, open: true },
    { key: 'helpful', type: 'text', label: 'AI의 답변 중 도움이 된 점', rows: 2, open: true },
    METHOD,
    { ...PROOF, label: '최종 증명' },
    CONFIDENCE,
    { key: 'mine', type: 'select', label: '반영 비율', options: RATIO_OPTIONS, none: '표시 없음 (자료 없음)' },
    { key: 'markStyle', type: 'select', label: '반영 비율을 나타낸 방식', options: MARK_STYLES },
  ],
};
export const paperFields = (stage) => PAPER_FIELDS[stage] ?? [];

/** 서술 답(연구 분석 > 서술 답). id는 '차시-칸'이며 묶음을 저장하는 paperOpen 문서의 id로도 쓴다 */
export const PAPER_OPEN = PAPER_STAGES.flatMap((s) => paperFields(s.n).filter((f) => f.open).map((f) => ({ id: `${s.n}-${f.key}`, stage: s.n, key: f.key, label: `${s.short} ${f.label}` })));
export const PAPER_OPEN_ID = /^[1-3]-(note|aiFix|helpful)$/;

/** 증명의 판독이 맞았는지(처음 판독한 글 기준). 판독 정확도를 내는 데 쓴다 */
export const READING_OPTIONS = [
  { id: 'same', label: '그대로 맞음' },
  { id: 'minor', label: '글자만 다름' },
  { id: 'math', label: '수식·논리가 달라짐' },
];
