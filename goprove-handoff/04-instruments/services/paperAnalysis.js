// 수기 연구 분석 (관리자만): 점수·확신·증명법·체크리스트·반영 비율 계산과 CSV
// - 값이 없으면 null로 두고 계산에서 뺀다(0으로 세지 않음). 결과마다 쓴 수(n)를 함께 돌려준다.
// - 한 학생이 명제 3개를 증명했으므로 "학생 평균"은 학생마다 먼저 평균을 낸 뒤 평균한다.
// - 차시를 비교할 때는 세 차시를 모두 채점한 학생·명제만 쓴다(학생 구성이 달라 생기는 차이를 막는다).
// - AI가 제안한 점수는 쓰지 않는다. 관리자가 확정한 점수(gradedAt)만 쓴다.

import { COPY_OPTIONS, MARK_STYLES, PAPER_CHECKS, PAPER_METHODS, PAPER_RATERS, paperFields, READING_OPTIONS } from '../data/paperStudy.js';
import { ACTUAL_METHOD_OPTIONS, COMPLETENESS_OPTIONS, DEFAULT_RUBRIC } from '../data/rubric.js';
import {
  chatProps, chatReview, isConfirmed, isEdited, isGraded, isRated, paperItem, paperRating, paperReview, paperValue, scoresFrom, totalScore,
} from '../state/paperStore.js';
import { raterAgreement } from './agreement.js';
import { csvCell } from './researchExport.js';
import { containment, normalizeMath } from './textMatch.js';

export const mean = (list) => {
  const v = list.filter((x) => x != null && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());
/** 학생마다 평균을 낸 뒤 평균. { mean, n: 값이 있는 학생 수 } */
export function studentMean(list, value) {
  const per = [...groupBy(list, (i) => i.code).values()].map((own) => mean(own.map(value))).filter((v) => v != null);
  return { mean: mean(per), n: per.length };
}

const PROPS = [1, 2, 3];
const STAGES = [1, 2, 3];
const sumScores = (s) => (s ? DEFAULT_RUBRIC.reduce((n, c) => n + Number(s[c.id]), 0) : null);

/** 세 차시를 모두 채점한 학생·명제: [{ code, prop, 1: 항목, 2: 항목, 3: 항목 }] */
export function scoredTriples(items, source = 'r1') {
  return [...groupBy(items.filter((i) => scoresFrom(i.id, source)), (i) => `${i.code}-${i.prop}`).values()]
    .filter((g) => STAGES.every((n) => g.some((i) => i.stage === n)))
    .map((g) => ({ code: g[0].code, prop: g[0].prop, ...Object.fromEntries(g.map((i) => [i.stage, i])) }));
}

export function scoreSummary(items, source = 'r1') {
  const score = (i) => sumScores(scoresFrom(i.id, source));
  const triples = scoredTriples(items, source);
  const byStage = (list, value) => Object.fromEntries(STAGES.map((n) => [n, mean(list.map((t) => value(t[n])))]));
  const students = (list) => new Set(list.map((t) => t.code)).size;
  const gap = (t) => score(t[2]) - score(t[1]);
  const improve = (t) => score(t[3]) - score(t[1]);
  return {
    triples: triples.length,
    students: students(triples),
    overall: byStage(triples, score), // 세 차시를 모두 채점한 학생·명제의 차시별 평균
    improve: studentMean(triples, improve),
    gap: studentMean(triples, gap),
    byProp: PROPS.map((prop) => {
      const list = triples.filter((t) => t.prop === prop);
      return { prop, n: list.length, values: byStage(list, score) };
    }),
    // 기준마다 만점이 달라 달성률(%)로 맞춘다
    byCriterion: DEFAULT_RUBRIC.map((c) => ({
      id: c.id,
      title: c.title,
      values: Object.fromEntries(STAGES.map((n) => {
        const v = studentMean(triples, (t) => (scoresFrom(t[n].id, source)[c.id] / c.max) * 100).mean;
        return [n, v];
      })),
    })),
    points: triples.map((t) => ({ x: gap(t), y: improve(t), code: t.code, prop: t.prop })),
  };
}

const answered = (items, stage, key) => items.filter((i) => i.stage === stage && paperValue(i.id, key) != null);

export function answerSummary(items) {
  const value = (key) => (i) => paperValue(i.id, key);
  const stage3 = items.filter((i) => i.stage === 3);
  const ratios = answered(items, 3, 'mine');
  return {
    confidence: PROPS.map((prop) => {
      const cells = STAGES.map((n) => {
        const list = answered(items, n, 'confidence').filter((i) => i.prop === prop);
        return [n, { mean: mean(list.map(value('confidence'))), n: list.length }];
      });
      return { prop, cells: Object.fromEntries(cells), values: Object.fromEntries(cells.map(([n, c]) => [n, c.mean])) };
    }),
    // 여러 개를 체크한 답은 체크한 방법마다 센다
    methods: PROPS.map((prop) => ({
      prop,
      stages: Object.fromEntries(STAGES.map((n) => {
        const list = items.filter((i) => i.stage === n && i.prop === prop);
        const picks = list.map((i) => paperValue(i.id, 'method') ?? []);
        return [n, {
          n: list.length,
          counts: Object.fromEntries(PAPER_METHODS.map((m) => [m.id, picks.filter((p) => p.includes(m.id)).length])),
          none: picks.filter((p) => !p.length).length,
          many: picks.filter((p) => p.length > 1).length,
        }];
      })),
    })),
    checks: {
      n: stage3.length,
      rows: PAPER_CHECKS.map((c) => ({ ...c, count: stage3.filter((i) => (paperValue(i.id, 'checks') ?? []).includes(c.id)).length })),
      empty: stage3.filter((i) => !(paperValue(i.id, 'checks') ?? []).length).length,
    },
    ratio: {
      total: stage3.length,
      n: ratios.length,
      average: studentMean(ratios, value('mine')),
      byProp: PROPS.map((prop) => {
        const list = ratios.filter((i) => i.prop === prop);
        return { prop, n: list.length, mean: mean(list.map(value('mine'))) };
      }),
      bins: Array.from({ length: 11 }, (_, k) => ratios.filter((i) => Math.floor(paperValue(i.id, 'mine')) === k).length),
      styles: MARK_STYLES.map((s) => ({ ...s, count: stage3.filter((i) => paperValue(i.id, 'markStyle') === s.id).length })),
    },
  };
}

/** 스피어만 순위 상관(같은 값은 평균 순위). 값이 모두 같으면 null */
export function spearman(pairs) {
  if (pairs.length < 3) return null;
  const ranks = (list) => {
    const sorted = [...list].sort((a, b) => a - b);
    return list.map((v) => (sorted.indexOf(v) + sorted.lastIndexOf(v)) / 2);
  };
  const x = ranks(pairs.map((p) => p[0]));
  const y = ranks(pairs.map((p) => p[1]));
  const [mx, my] = [mean(x), mean(y)];
  const dot = (a, ma, b, mb) => a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0);
  const d = Math.sqrt(dot(x, mx, x, mx) * dot(y, my, y, my));
  return d ? dot(x, mx, y, my) / d : null;
}

export const RATIO_GROUPS = [
  { id: 'low', label: '나 30% 이하', test: (v) => v <= 3 },
  { id: 'mid', label: '나 35~65%', test: (v) => v > 3 && v < 7 },
  { id: 'high', label: '나 70% 이상', test: (v) => v >= 7 },
];

/** 반영 비율과 향상: 1·3차시를 모두 채점했고 반영 비율을 알 수 있는 학생·명제. ok(id): 쓸 수 있는 반영 비율인지 */
export function ratioImprove(items, source = 'r1', ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const points = items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const first = at.get(`${i.code}-w1-${i.prop}`);
    const mine = paperValue(i.id, 'mine');
    const before = first ? sumScores(scoresFrom(first.id, source)) : null;
    const after = sumScores(scoresFrom(i.id, source));
    return mine == null || before == null || after == null ? [] : [{ code: i.code, prop: i.prop, mine, before, after, improve: after - before }];
  });
  // 한 학생의 명제 3개를 서로 다른 학생처럼 세지 않게, 학생마다 평균을 낸 뒤 순위 상관을 구한다
  const students = [...groupBy(points, (p) => p.code).values()].map((own) => [mean(own.map((p) => p.mine)), mean(own.map((p) => p.improve))]);
  return {
    points,
    students: students.length,
    rho: spearman(students),
    groups: RATIO_GROUPS.map((g) => {
      const own = points.filter((p) => g.test(p.mine));
      return { ...g, n: own.length, students: new Set(own.map((p) => p.code)).size, before: mean(own.map((p) => p.before)), after: mean(own.map((p) => p.after)), improve: mean(own.map((p) => p.improve)) };
    }),
  };
}

/**
 * 자기 진단과 채점 비교: 3차시에 체크한 "내 증명에서 보완할 점"과, 1차시 증명에서 짝이 되는 기준이 만점보다 낮은지.
 * 아무것도 체크하지 않은 답과 1차시 증명이 빈 것은 뺀다.
 */
export function checklistMatch(items, source = 'r1', ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const rows = items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const first = at.get(`${i.code}-w1-${i.prop}`);
    const checks = paperValue(i.id, 'checks') ?? [];
    const scores = first && scoresFrom(first.id, source);
    return scores && checks.length && String(paperValue(first.id, 'proof') ?? '').trim() ? [{ code: i.code, checks, scores }] : [];
  });
  const pairs = DEFAULT_RUBRIC.filter((c) => c.pair);
  const lacks = (r, c) => r.scores[c.id] < c.max;
  const none = rows.filter((r) => r.checks.includes('none'));
  return {
    n: rows.length,
    students: new Set(rows.map((r) => r.code)).size,
    rows: pairs.map((c) => {
      const count = (checked, lack) => rows.filter((r) => r.checks.includes(c.pair) === checked && lacks(r, c) === lack).length;
      return { id: c.id, label: label(PAPER_CHECKS, c.pair), criterion: c.title, both: count(true, true), missed: count(false, true), extra: count(true, false), neither: count(false, false) };
    }),
    none: { n: none.length, lacked: none.filter((r) => pairs.some((c) => lacks(r, c))).length },
  };
}

/** 채점자끼리 얼마나 같은지(두 사람이 모두 채점을 끝낸 증명만) */
export function raterPairs(items) {
  const byRater = Object.fromEntries(PAPER_RATERS.map((r) => [r.id, Object.fromEntries(
    items.filter((i) => isRated(i.id, r.id)).map((i) => [i.id, { criteria: scoresFrom(i.id, r.id) }]),
  )]));
  return {
    counts: PAPER_RATERS.map((r) => ({ ...r, n: Object.keys(byRater[r.id]).length })),
    pairs: PAPER_RATERS.flatMap((a, k) => PAPER_RATERS.slice(k + 1).map((b) => ({ a, b, ...raterAgreement(DEFAULT_RUBRIC, byRater[a.id], byRater[b.id]) }))).filter((p) => p.n),
  };
}

// ── MIZOU 대화 ──
/** 명제 하나를 다룬 말들: [{ ...말, i: 번호 }]. 첫 안내 말은 빠진다 */
export const chatPart = (chat, prop) => chat.messages.map((m, i) => ({ ...m, i })).filter((m) => chatProps(chat.id, m.i).includes(prop));

/** 2차시에 옮겨 적은 증명이 AI 답에서 온 정도(참고용, 0~1). { best: 가장 비슷한 AI 말 번호, match, length: 그 말과 견준 길이 } */
export function copyMatch(chat, prop) {
  const id = `${chat.id}-w2-${prop}`;
  const proof = String(paperValue(id, 'proof') ?? '').replace(/\[(\?|지움|판독 불가)\]/g, '');
  if (!paperItem(id) || !proof.trim()) return null;
  const answers = chatPart(chat, prop).filter((m) => m.role === 'ai');
  if (!answers.length) return null;
  const scored = answers.map((m) => ({ best: m.i, match: containment(proof, m.text), length: normalizeMath(proof).length / Math.max(1, normalizeMath(m.text).length) }));
  return scored.reduce((a, b) => (b.match > a.match ? b : a));
}

/** 대화 요약. 태그와 비교 결과는 확인을 끝낸 대화만 센다 */
export function chatSummary(chats, tags) {
  const done = chats.filter((c) => chatReview(c.id).doneAt);
  const questions = chats.map((c) => c.messages.filter((m) => m.role === 'student').length).sort((a, b) => a - b);
  const half = questions.length / 2;
  const copies = done.flatMap((c) => PROPS.filter((p) => paperItem(`${c.id}-w2-${p}`)).map((p) => chatReview(c.id).copy?.[p] ?? null));
  return {
    chats: chats.length,
    done: done.length,
    questions: questions.reduce((s, n) => s + n, 0),
    median: questions.length ? (questions[Math.ceil(half) - 1] + questions[Math.floor(half)]) / 2 : null,
    bins: [[1, 2], [3, 3], [4, 4], [5, 5], [6, 8], [9, 99]].map(([lo, hi]) => ({ label: hi === 99 ? `${lo}+` : lo === hi ? String(lo) : `${lo}~${hi}`, count: questions.filter((n) => n >= lo && n <= hi).length })),
    tags: tags.map((t) => ({
      ...t,
      chats: done.filter((c) => {
        const r = chatReview(c.id);
        return Object.values(t.scope === 'conversation' ? r.whole ?? {} : r.tags ?? {}).some((list) => list.includes(t.id));
      }).length,
    })),
    copies: { n: copies.filter(Boolean).length, rows: COPY_OPTIONS.map((o) => ({ ...o, count: copies.filter((x) => x === o.id).length })) },
    match: PROPS.map((prop) => {
      const list = chats.map((c) => copyMatch(c, prop)).filter(Boolean);
      return { prop, n: list.length, match: mean(list.map((x) => x.match)), length: mean(list.map((x) => x.length)) };
    }),
  };
}

/** 선생님이 확인한 판독 정확도(증명 글, 채점을 마친 항목) */
export function readingSummary(items) {
  const graded = items.filter((i) => isGraded(i.id));
  return { n: graded.length, rows: READING_OPTIONS.map((o) => ({ ...o, count: graded.filter((i) => paperReview(i.id).reading === o.id).length })) };
}

/** AI 채점을 본 증명에서 AI 제안과 확정 점수가 얼마나 같은지. 먼저 채점하고 나중에 본 것은 보기 전 점수로 따로 센다 */
export function aiAgreement(items) {
  const rows = items.filter((i) => isGraded(i.id) && paperReview(i.id).ai);
  const compare = (list, scoresOf) => {
    if (!list.length) return null;
    const diffs = list.map((i) => paperReview(i.id).ai.total - DEFAULT_RUBRIC.reduce((s, c) => s + scoresOf(paperReview(i.id))[c.id], 0));
    return { n: list.length, diff: mean(diffs), same: diffs.filter((d) => d === 0).length, near: diffs.filter((d) => Math.abs(d) <= 1).length };
  };
  const full = (s) => s && DEFAULT_RUBRIC.every((c) => s[c.id] != null);
  return {
    after: compare(rows, (r) => r.scores),
    before: compare(rows.filter((i) => full(paperReview(i.id).scoresBeforeAi)), (r) => r.scoresBeforeAi),
  };
}

const label = (options, id) => options.find((o) => o.id === id)?.label ?? id ?? '';
const fieldText = (f, v) => {
  if (v == null) return '';
  return f.type === 'multi' ? v.map((id) => label(f.options, id)).join('; ') : f.key === 'markStyle' ? label(f.options, v) : v;
};
/** 엑셀이 수식으로 여기지 않게 한다(학생이 쓴 글은 =, +, -로 시작할 수 있다) */
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map((v) => csvCell(safe(v))).join(',')).join('\r\n')}`;

/** 채점한 증명 × 채점자마다 한 줄(통계 프로그램에서 일치도를 구할 때) */
export function ratingsCsv(items) {
  const head = ['연구 번호', '반', '차시', '명제', '채점자', '블라인드', ...DEFAULT_RUBRIC.map((c) => c.title), '합계', '완성도', '실제 증명법', '채점 메모', 'AI 채점을 봄', '채점 시각'];
  return toCsv([head, ...items.flatMap((i) => PAPER_RATERS.filter((r) => isRated(i.id, r.id)).map((r) => {
    const x = r.id === 'r1' ? paperReview(i.id) : paperRating(i.id, r.id);
    return [i.code, i.class, i.stage, i.prop, r.label, r.id === 'r1' ? 'N' : 'Y', ...DEFAULT_RUBRIC.map((c) => x.scores[c.id]), totalScore(x),
      label(COMPLETENESS_OPTIONS, x.completeness), label(ACTUAL_METHOD_OPTIONS, x.actualMethod), x.note ?? '', r.id === 'r1' && x.aiSeen ? 'Y' : 'N', x.gradedAt];
  }))]);
}

/** 대화의 말마다 한 줄 */
export function chatsCsv(chats, tags) {
  const names = (ids) => (ids ?? []).map((id) => label(tags, id)).join('; ');
  const head = ['연구 번호', '반', '순서', '말한 사람', '다룬 명제', '명제를 직접 고침', '태그', '대화 확인 끝냄', '내용'];
  return toCsv([head, ...chats.flatMap((c) => c.messages.map((m, i) => [c.id, c.class, i + 1, m.role === 'ai' ? 'AI' : '학생',
    chatProps(c.id, i).join('; '), chatReview(c.id).props?.[i] ? 'Y' : 'N', names(chatReview(c.id).tags?.[i]), chatReview(c.id).doneAt ? 'Y' : 'N', m.text]))]);
}

/** 항목(학생 × 차시 × 명제)마다 한 줄. 연구 번호만 쓴다 */
export function paperCsv(items) {
  const fields = [...new Map([1, 2, 3].flatMap((n) => paperFields(n)).map((f) => [f.key, f])).values()];
  const names = { note: '막힌 지점(1차시)·특징적인 점(2차시)', proof: '증명', mine: '나의 반영 비율(0~10칸)', confidence: '확신(별 수)' };
  const head = ['연구 번호', '반', '차시', '명제', ...fields.map((f) => names[f.key] ?? f.label), '고친 칸', '답 확인', '채점 완료', '증명 판독',
    ...DEFAULT_RUBRIC.map((c) => c.title), '합계', '완성도', '실제 증명법', '채점 메모', 'AI 채점을 봄', 'AI 제안 합계'];
  const rows = items.map((i) => {
    const r = paperReview(i.id);
    const graded = isGraded(i.id);
    const own = paperFields(i.stage);
    return [i.code, i.class, i.stage, i.prop,
      ...fields.map((f) => {
        const mine = own.find((x) => x.key === f.key);
        return mine ? fieldText(mine, paperValue(i.id, f.key)) : '';
      }),
      own.filter((f) => isEdited(i.id, f.key)).map((f) => f.label).join('; '), isConfirmed(i.id) ? 'Y' : 'N', graded ? 'Y' : 'N', label(READING_OPTIONS, r.reading),
      ...DEFAULT_RUBRIC.map((c) => (graded ? r.scores[c.id] : '')), graded ? totalScore(r) : '',
      graded ? label(COMPLETENESS_OPTIONS, r.completeness) : '', graded ? label(ACTUAL_METHOD_OPTIONS, r.actualMethod) : '', r.note ?? '',
      r.aiSeen ? 'Y' : 'N', r.ai?.total ?? ''];
  });
  return `﻿${[head, ...rows].map((row) => row.map((v) => csvCell(safe(v))).join(',')).join('\r\n')}`;
}
