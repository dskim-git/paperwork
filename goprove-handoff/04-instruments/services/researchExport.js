// 연구 데이터 내려받기 (로드맵 6-1, 2026-11-29 사용자 결정)
// 연구 분석 화면의 "내려받기" 칸에서 쓰는 CSV 네 가지. 모두 연구 번호만 쓰고(researchRoster.exportCode),
// 연구 분석의 보기 설정(포함할 세션, 예시 학생, 연구에 동의하지 않은 학생)을 그대로 따른다.
// - 증명 원문: 학생 × 명제 × 단계(1·2·4) 한 줄. 증명 글, 필기면 AI가 읽은 글(교사가 고친 글이 있으면 그것)
// - 2단계 대화: 메시지 하나에 한 줄. 증명 도움 정도·가드레일·모델·프롬프트 버전, 채점자마다 대화 태그
// - 채점자별 점수: 채점 대상 × 채점자 한 줄(긴 형식). 채점자 일치도를 통계 프로그램에서 직접 구할 때
// - AI 요청 기록: 서버 모드는 sessions/{회차}/aiLogs(토큰·비용 포함), 그 밖(예시 학생, 프로토타입)은 학생 기록의 AI 답
// 첫 줄은 한국어 열 이름, Excel용 UTF-8 BOM. 원본 기록은 읽기만 한다.

import { ACTUAL_METHOD_OPTIONS, COMPLETENESS_OPTIONS, GRADED_STAGES, STUCK_OVERCOME_OPTIONS, TRANSCRIPT_OPTIONS } from '../data/rubric.js';
import { methodOptionLabel, optionLabel, REVISION_CHECKLIST } from '../data/research.js';
import { getProblem } from '../data/problems/index.js';
import { inkStats } from '../state/inkModel.js';
import { activeChatTags, activeRubric, aiGradeOf, chatTagRecord, getGrading, readingEditOf } from '../state/gradingStore.js';
import { conversationKey, exportCode, readingFor, targetKey } from '../state/researchRoster.js';
import { className } from '../state/sessionStore.js';
import { CONSENT_LABELS, consentStatus } from './surveyAnalysis.js';
import { isProofHelp } from './proofHelp.js';

export const csvCell = (v) => {
  if (v == null) return '';
  const s = Array.isArray(v) ? v.join(';') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
const yn = (v) => (v == null ? '' : v ? 'Y' : 'N');

/** 모든 파일의 앞 열: 학생과 세션 */
const STUDENT_HEAD = ['연구 번호', '가명', '예시', '연구 동의', '세션 id', '학급', '회차'];
const studentCells = (s) => [
  exportCode(s), s.pseudonym, s.sample ? 'Y' : 'N', CONSENT_LABELS[consentStatus(s)],
  s.session?.id ?? '', s.session ? className(s.session.classId) : '', s.session?.round ?? '',
];
const propCells = (s, problemId) => [problemId, (s.record.propositionIds ?? []).indexOf(problemId) + 1 || ''];

const itemOf = (s, n, problemId) => s.record.stages?.[String(n)]?.items?.[problemId] ?? null;
const submittedAt = (s, n) => s.record.stages?.[String(n)]?.submittedAt ?? null;

// ── 증명 원문 ──

export function proofTextRows(students) {
  const rows = [];
  students.forEach((s) => (s.record.propositionIds ?? []).forEach((problemId) => GRADED_STAGES.forEach((def) => {
    const item = itemOf(s, def.n, problemId);
    if (!item) return;
    const text = String(item[def.field] ?? '').trim();
    const strokes = inkStats(item.ink?.[def.field]).strokes;
    if (!text && !strokes) return;
    const reading = strokes ? readingFor(s.id, def.n, problemId, item, def.field) : null;
    rows.push({ s, problemId, def, item, text, strokes, reading });
  })));
  return rows;
}

export function proofTextCsv(students) {
  const head = [...STUDENT_HEAD, '명제 id', '명제 순서', '명제', '단계', '단계 이름', '제출 시각', '고른 증명법', '증명법 직접 쓰기', '확신(1~5)',
    '입력 방식', '필기 획 수', '증명 글', 'AI가 읽은 필기 글', '교사가 고친 읽은 글', '중간 저장본 수', '옮겨 적기 일치도(2단계)', '작업 시간(분)'];
  const lines = [head];
  proofTextRows(students).forEach(({ s, problemId, def, item, text, strokes, reading }) => {
    const mode = item.inputMode?.[def.field] ?? (strokes ? 'pen' : 'keyboard');
    lines.push([
      ...studentCells(s), ...propCells(s, problemId), getProblem(problemId)?.statement ?? '',
      def.n, def.label, submittedAt(s, def.n), methodOptionLabel(item[def.methodField]), item[def.otherField] ?? '', item.confidence ?? '',
      mode === 'pen' ? '펜' : '키보드', strokes, text, reading?.text ?? '', reading?.edited ? 'Y' : (strokes ? 'N' : ''),
      item.track?.snapshots?.length ?? 0, def.n === 2 ? item.transcriptMatch ?? '' : '',
      item.track?.activeMs == null ? '' : Math.round(item.track.activeMs / 6000) / 10,
    ]);
  });
  return toCsv(lines);
}

// ── 2단계 대화 ──

export function chatRows(students) {
  const rows = [];
  students.forEach((s) => (s.record.propositionIds ?? []).forEach((problemId) => {
    (itemOf(s, 2, problemId)?.chat?.messages ?? []).forEach((m, index) => rows.push({ s, problemId, m, index }));
  }));
  return rows;
}

export function chatCsv(students) {
  const g = getGrading();
  const raters = g.raters ?? [];
  const tagLabel = (id) => activeChatTags().find((t) => t.id === id)?.label ?? '(지운 태그)';
  const head = [...STUDENT_HEAD, '명제 id', '명제 순서', '2단계 제출 시각', '메시지 번호', '보낸 쪽', '시각', '내용',
    '질문 분류(가드레일)', 'AI가 대신 답함(가드레일)', '가드레일 판', '증명 도움 정도(0~1)', '증명 도움 답', '교육과정 밖 표현',
    '모델', '대체 모델 사용', '프롬프트 버전', '요청 id',
    ...raters.flatMap((r) => [`${r.name} 메시지 태그`, `${r.name} 대화 전체 태그`])];
  const lines = [head];
  chatRows(students).forEach(({ s, problemId, m, index }) => {
    const ai = m.role === 'ai';
    const key = conversationKey(s.id, problemId);
    lines.push([
      ...studentCells(s), ...propCells(s, problemId), submittedAt(s, 2), index + 1, ai ? 'AI' : '학생', m.at ?? '', m.text ?? '',
      ai ? '' : m.topic ?? '', ai ? yn(Boolean(m.guard)) : '', ai ? m.guardVersion ?? '' : '',
      ai && m.coverage != null ? Math.round(m.coverage * 100) / 100 : '', ai ? yn(isProofHelp(m)) : '', ai ? m.curriculumFlags ?? [] : '',
      ai ? m.model ?? '' : '', ai && m.model !== undefined ? yn(m.usedFallback) : '', ai ? m.promptVersion ?? '' : '', ai ? m.requestId ?? '' : '',
      ...raters.flatMap((r) => {
        const rec = chatTagRecord(r.id, key);
        return [(rec?.messages?.[index] ?? []).map(tagLabel), (rec?.conversation ?? []).map(tagLabel)];
      }),
    ]);
  });
  return toCsv(lines);
}

// ── 채점자별 점수 ──

export function raterScoreRows(students) {
  const g = getGrading();
  const rows = [];
  students.forEach((s) => (s.record.propositionIds ?? []).forEach((problemId) => GRADED_STAGES.forEach((def) => {
    if (!submittedAt(s, def.n) || !itemOf(s, def.n, problemId)) return;
    const key = targetKey(s.id, def.n, problemId);
    (g.raters ?? []).forEach((r) => {
      const score = g.scores?.[r.id]?.[key] ?? null;
      const ai = aiGradeOf(r.id, key);
      if (score || ai) rows.push({ s, problemId, def, rater: r, score, ai, key });
    });
  })));
  return rows;
}

export function raterScoreCsv(students) {
  const rubric = activeRubric();
  const sum = (criteria) => (criteria ? Object.values(criteria).reduce((t, v) => t + Number(v), 0) : null);
  const head = [...STUDENT_HEAD, '명제 id', '명제 순서', '단계', '채점자 자리', '채점자 이름', '채점 시각', '블라인드',
    ...rubric.map((c) => `${c.title}(${c.max})`), '합계', '완성도', '실제 증명법', '옮겨 적기 확인(2단계)', '막힌 점 극복(4단계)',
    '보완됨(4단계)', '보완 안 됨(4단계)', '메모', 'AI 제안을 본 뒤 저장', 'AI 보기 전 합계',
    ...rubric.map((c) => `AI 제안 ${c.title}`), 'AI 제안 합계', 'AI 제안 완성도', 'AI 제안 실제 증명법', 'AI 제안 모델', 'AI 제안 프롬프트 버전', '읽은 글을 교사가 고침'];
  const revisionLabel = (id) => REVISION_CHECKLIST.find((c) => c.id === id)?.label ?? id;
  const lines = [head];
  raterScoreRows(students).forEach(({ s, problemId, def, rater, score, ai, key }) => {
    const revs = Object.entries(score?.revisions ?? {});
    lines.push([
      ...studentCells(s), ...propCells(s, problemId), def.n, rater.id, rater.name, score?.gradedAt ?? '', score ? yn(score.blind) : '',
      ...rubric.map((c) => score?.criteria?.[c.id] ?? ''), sum(score?.criteria) ?? '',
      optionLabel(COMPLETENESS_OPTIONS, score?.completeness), optionLabel(ACTUAL_METHOD_OPTIONS, score?.actualMethod),
      optionLabel(TRANSCRIPT_OPTIONS, score?.transcript), optionLabel(STUCK_OVERCOME_OPTIONS, score?.stuckOvercome),
      revs.filter(([, v]) => v === 'fixed').map(([k]) => revisionLabel(k)), revs.filter(([, v]) => v === 'not').map(([k]) => revisionLabel(k)),
      score?.note ?? '', score ? yn(score.aiSeen) : '', sum(score?.criteriaBeforeAi) ?? '',
      ...rubric.map((c) => ai?.criteria?.[c.id] ?? ''), ai ? sum(ai.criteria) : '',
      optionLabel(COMPLETENESS_OPTIONS, ai?.completeness), optionLabel(ACTUAL_METHOD_OPTIONS, ai?.actualMethod), ai?.model ?? '', ai?.promptVersion ?? '',
      readingEditOf(key) ? 'Y' : '',
    ]);
  });
  return toCsv(lines);
}

// ── AI 요청 기록 ──

/**
 * 요청 한 줄씩. serverLogs: 서버 aiLogs 목록(서버 모드) 또는 null.
 * uid가 있는 학생(서버 모드)은 서버 기록, 그 밖의 학생은 학생 기록의 AI 답으로 만든다(토큰·비용 없음).
 * 포함한 학생의 기록만 넣는다(교사 미리보기·빠진 학생의 기록은 넣지 않음).
 */
export function aiLogRows(students, serverLogs) {
  const byKey = new Map(students.filter((s) => s.uid).map((s) => [`${s.session?.id}_${s.uid}`, s]));
  const rows = [];
  (serverLogs ?? []).forEach((log) => {
    const s = byKey.get(`${log.sessionId}_${log.uid}`);
    if (s) rows.push({ s, source: 'server', log });
  });
  students.filter((s) => !s.uid || !serverLogs).forEach((s) => (s.record.propositionIds ?? []).forEach((problemId) => {
    (itemOf(s, 2, problemId)?.chat?.messages ?? []).forEach((m, i, all) => {
      if (m.role !== 'ai' || m.guard) return;
      const before = all.slice(0, i).filter((x) => x.role !== 'ai' || !x.guard).length;
      rows.push({ s, source: 'record', log: { propositionId: problemId, at: m.at, model: m.model ?? null, usedFallback: m.usedFallback, promptVersion: m.promptVersion ?? null, output: m.text, id: m.requestId ?? '', curriculumFlags: m.curriculumFlags ?? [], inputCount: before } });
    });
  }));
  const order = (r) => `${r.s.session?.id ?? ''}|${exportCode(r.s)}|${r.log.at ?? ''}`;
  return rows.sort((a, b) => order(a).localeCompare(order(b)));
}

export function aiLogCsv(students, serverLogs) {
  const head = [...STUDENT_HEAD, '출처', '명제 id', '명제 순서', '시각', '결과', '정한 모델(기본)', '정한 모델(대체)', '실제 모델', '대체 모델 사용', '다시 만듦(교육과정 밖)',
    '프롬프트 id', '프롬프트 버전', '고친 프롬프트', '가드레일 판', '보낸 대화 수', '답 글자 수', '입력 토큰', '출력 토큰', '비용(USD)', '교육과정 밖 표현', '오류', '기록 id'];
  const lines = [head];
  aiLogRows(students, serverLogs).forEach(({ s, source, log }) => {
    const server = source === 'server';
    const usage = log.usage ?? {};
    lines.push([
      ...studentCells(s), server ? '서버 기록' : '학생 기록(토큰·비용 없음)', ...propCells(s, log.propositionId), log.at ?? '',
      log.error ? '오류' : '답함', log.requested?.[0] ?? '', log.requested?.[1] ?? '', log.model ?? '', log.model == null ? '' : yn(log.usedFallback), server ? yn(log.retried) : '',
      log.promptId ?? '', log.promptVersion ?? '', server ? yn(log.promptEdited) : '', log.guardrail ?? '',
      server ? (log.input?.length ?? '') : log.inputCount, log.output == null ? '' : String(log.output).length,
      usage.promptTokens ?? '', usage.completionTokens ?? '', usage.costUsd ?? '', log.curriculumFlags ?? [], log.error ?? '', log.id ?? '',
    ]);
  });
  return toCsv(lines);
}
