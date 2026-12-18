// 수기 연구의 증명 점수 분석 (관리자만, 2026-12-04 사용자 요청)
// - 점수는 채점을 끝낸 것만 쓴다(AI 제안 점수는 쓰지 않음). 차시를 비교할 때는 한 학생의 같은 명제를 1~3차시 모두 채점한 것만 쓴다.
// - 한 학생이 명제 3개를 증명했으므로 평균과 검정은 학생마다 먼저 평균을 낸 값으로 한다.
// - 확신·보완할 점 체크는 학생이 활동지에 표시한 값(AI 판독 초안이거나 선생님이 고친 값)이다. ok로 확인한 답만 쓸 수 있다.
// 화면에서 계산만 하고 저장하거나 보내지 않는다.

import { PAPER_CHECKS, PAPER_SOURCES } from '../data/paperStudy.js';
import { ACTUAL_METHOD_OPTIONS, COMPLETENESS_OPTIONS, DEFAULT_RUBRIC, RUBRIC_TOTAL } from '../data/rubric.js';
import { isRated, paperRating, paperReview, paperValue, scoresFrom } from '../state/paperStore.js';
import { mean, scoredTriples } from './paperAnalysis.js';
import { correlation, holm, mannWhitney, pairedT, sdOf, verdict, wilcoxon } from './paperSurveyStats.js';

const EPS = 1e-9;
const STAGES = [1, 2, 3];
export const PROPS = [1, 2, 3];
export const MIN_TEST = 10; // 이보다 학생이 적으면 판정을 보류한다
const round = (v) => Math.round(v * 1e9) / 1e9;
const total = (scores) => (scores ? round(DEFAULT_RUBRIC.reduce((s, c) => s + Number(scores[c.id]), 0)) : null);
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());

/** 씨앗이 정해진 난수(같은 자료면 늘 같은 신뢰구간) */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 학생을 10,000번 다시 뽑아 구한 평균의 95% 신뢰구간. 학생이 3명보다 적으면 null */
export function bootstrap(values, times = 10000) {
  const n = values.length;
  if (n < 3) return { lo: null, hi: null };
  const next = random(20261204);
  const means = new Float64Array(times);
  for (let k = 0; k < times; k += 1) {
    let s = 0;
    for (let i = 0; i < n; i += 1) s += values[Math.floor(next() * n)];
    means[k] = s / n;
  }
  means.sort();
  return { lo: means[Math.floor(times * 0.025) - 1], hi: means[Math.ceil(times * 0.975) - 1] };
}

/** 세 차시를 모두 채점한 학생·명제: [{ code, klass, prop, ids, s: { 차시: 합계 }, c: { 차시: { 기준: 점수 } } }] */
export function scoreRows(items, source) {
  return scoredTriples(items, source).map((t) => {
    const c = Object.fromEntries(STAGES.map((n) => [n, scoresFrom(t[n].id, source)]));
    return { code: t.code, klass: Number(t[1].class), prop: t.prop, ids: Object.fromEntries(STAGES.map((n) => [n, t[n].id])), c, s: Object.fromEntries(STAGES.map((n) => [n, total(c[n])])) };
  });
}

/** 학생마다 평균: [{ code, klass, n, v: { 차시: 평균 } }]. value(row, 차시)를 평균 낸다 */
export const perStudent = (rows, value = (r, n) => r.s[n]) => [...groupBy(rows, (r) => r.code)].map(([code, own]) => ({
  code,
  klass: own[0].klass,
  n: own.length,
  v: Object.fromEntries(STAGES.map((n) => [n, mean(own.map((r) => value(r, n)))])),
})).sort((a, b) => a.code.localeCompare(b.code));

/** 학생별 값 두 차시를 짝지어 비교: 평균, 변화, 신뢰구간, 검정 */
export function paired(students, from, to) {
  const diffs = students.map((s) => round(s.v[to] - s.v[from]));
  const sd = sdOf(diffs);
  const diff = mean(diffs);
  return {
    from,
    to,
    n: students.length,
    pre: mean(students.map((s) => s.v[from])),
    post: mean(students.map((s) => s.v[to])),
    diff,
    ...bootstrap(diffs),
    dz: sd > EPS ? diff / sd : null,
    up: diffs.filter((d) => d > EPS).length,
    same: diffs.filter((d) => Math.abs(d) <= EPS).length,
    down: diffs.filter((d) => d < -EPS).length,
    d: { t: pairedT(diffs), w: wilcoxon(diffs) },
  };
}
/** 함께 본 비교끼리 홀름 보정하고 판정을 붙인다. 학생이 MIN_TEST명보다 적으면 판정 보류 */
export function judge(list) {
  const t = holm(list.map((c) => c.d.t?.p ?? null));
  const w = holm(list.map((c) => c.d.w?.p ?? null));
  list.forEach((c, i) => {
    c.d.pAdj = t[i];
    c.d.wAdj = w[i];
    c.v = c.n < MIN_TEST || c.lo == null ? { id: 'unsure', label: '학생이 적어 판정 보류' } : verdict(c, c.d);
  });
  return list;
}

export const COMPARISONS = [
  { id: 'improve', from: 1, to: 3, label: '3차시 − 1차시', ask: '처음보다 최종이 높은가' },
  { id: 'gap', from: 1, to: 2, label: '2차시 − 1차시', ask: 'AI 증명이 나의 증명보다 높은가' },
  { id: 'beyond', from: 2, to: 3, label: '3차시 − 2차시', ask: '최종이 AI 증명보다 높은가' },
];

const stageMeans = (students) => Object.fromEntries(STAGES.map((n) => [n, mean(students.map((s) => s.v[n]))]));

export const BANDS = [
  { id: 'b1', label: '0~3점', test: (v) => v < 4 - EPS },
  { id: 'b2', label: '4~5점', test: (v) => v >= 4 - EPS && v < 6 - EPS },
  { id: 'b3', label: '6~7점', test: (v) => v >= 6 - EPS && v < 8 - EPS },
  { id: 'b4', label: '8~9점', test: (v) => v >= 8 - EPS && v < RUBRIC_TOTAL - EPS },
  { id: 'b5', label: '10점 만점', test: (v) => v >= RUBRIC_TOTAL - EPS },
];
const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
};
/** 차시마다 증명(학생 × 명제) 점수의 분포 */
export const distributions = (rows) => STAGES.map((n) => {
  const list = rows.map((r) => r.s[n]);
  const counts = BANDS.map((b) => list.filter(b.test).length);
  return {
    stage: n,
    n: list.length,
    counts,
    shares: counts.map((c) => (list.length ? c / list.length : 0)),
    mean: mean(list),
    median: median(list),
    sd: sdOf(list),
    high: list.length ? list.filter((v) => v >= 8 - EPS).length / list.length : null,
    full: counts[4],
  };
});

export const TRANSITIONS = [
  { id: 'kept', label: '처음부터 만점 유지' },
  { id: 'fixed', label: '만점으로 고침' },
  { id: 'better', label: '올랐지만 아직 부족' },
  { id: 'still', label: '그대로 부족' },
  { id: 'worse', label: '점수가 내려감' },
];
export function transitionOf(before, after, max) {
  if (after < before - EPS) return 'worse';
  if (after >= max - EPS) return before >= max - EPS ? 'kept' : 'fixed';
  return after > before + EPS ? 'better' : 'still';
}

/** 채점 기준마다: 학생별 달성률(%) 평균, 1→3 비교(기준끼리 홀름), 1차시→3차시 이동, 부족했던 것을 고친 비율 */
export function criteria(rows) {
  const list = DEFAULT_RUBRIC.map((c) => {
    const students = perStudent(rows, (r, n) => (r.c[n][c.id] / c.max) * 100);
    const moves = rows.map((r) => transitionOf(r.c[1][c.id], r.c[3][c.id], c.max));
    const lacking = rows.filter((r) => r.c[1][c.id] < c.max - EPS);
    return {
      ...c,
      rate: stageMeans(students),
      change: paired(students, 1, 3),
      moves: TRANSITIONS.map((t) => moves.filter((m) => m === t.id).length),
      lacking: lacking.length,
      repaired: lacking.filter((r) => r.c[3][c.id] >= c.max - EPS).length,
    };
  });
  judge(list.map((c) => c.change));
  return list;
}

/** 최종 증명이 나의 증명·AI 증명과 어떤 관계인지(증명마다 하나) */
export const PATTERNS = [
  { id: 'beyond', label: '나와 AI의 증명보다 모두 높음', test: (a, b, c) => c > a + EPS && c > b + EPS },
  { id: 'reach', label: 'AI 점수만큼 올라감', test: (a, b, c) => c > a + EPS && Math.abs(c - b) <= EPS },
  { id: 'partway', label: '올랐지만 AI에는 못 미침', test: (a, b, c) => c > a + EPS && c < b - EPS },
  { id: 'full', label: '처음부터 만점이고 그대로', test: (a, b, c) => a >= RUBRIC_TOTAL - EPS && c >= RUBRIC_TOTAL - EPS },
  { id: 'same', label: '처음 점수 그대로(만점 아님)', test: (a, b, c) => Math.abs(c - a) <= EPS && a < RUBRIC_TOTAL - EPS },
  { id: 'down', label: '처음보다 낮아짐', test: (a, b, c) => c < a - EPS },
];
/** AI 증명이 더 높았던 증명에서 최종이 격차(AI − 나)를 얼마나 메웠는지 나누기. g: 격차, u: 향상(최종 − 나) */
export const CLOSE_KINDS = [
  { id: 'over', label: 'AI보다 높게 올라감(격차를 넘어섬)', test: (g, u) => u > g + EPS },
  { id: 'full', label: 'AI 점수까지 올라감(다 메움)', test: (g, u) => Math.abs(u - g) <= EPS },
  { id: 'part', label: '올랐지만 일부만 메움', test: (g, u) => u > EPS && u < g - EPS },
  { id: 'none', label: '처음 점수 그대로', test: (g, u) => Math.abs(u) <= EPS },
  { id: 'back', label: '처음보다 내려감', test: (g, u) => u < -EPS },
];
/** 격차의 크기(10점 만점에서 AI가 앞선 점수) */
export const GAP_SIZES = [
  { id: 'small', label: '격차 2점 이하', test: (g) => g <= 2 + EPS },
  { id: 'large', label: '격차 2점 넘게', test: (g) => g > 2 + EPS },
];
const closeOf = (list) => {
  const g = list.reduce((s, r) => s + (r.s[2] - r.s[1]), 0);
  const u = list.reduce((s, r) => s + (r.s[3] - r.s[1]), 0);
  return { n: list.length, gap: list.length ? g / list.length : null, gained: list.length ? u / list.length : null, closure: g > EPS ? u / g : null };
};
/** 격차를 메운 정도의 자세한 분석(증명 단위). behind: AI 증명이 더 낮았던 증명에서 최종이 따라 내려갔는지 */
export function gapClosing(rows) {
  const ahead = rows.filter((r) => r.s[2] > r.s[1] + EPS);
  const gapOf = (r) => r.s[2] - r.s[1];
  const upOf = (r) => r.s[3] - r.s[1];
  const behind = rows.filter((r) => r.s[2] < r.s[1] - EPS);
  const same = rows.filter((r) => Math.abs(r.s[2] - r.s[1]) <= EPS);
  return {
    ...closeOf(ahead),
    kinds: CLOSE_KINDS.map((k) => ({ ...k, count: ahead.filter((r) => k.test(gapOf(r), upOf(r))).length })),
    median: median(ahead.map((r) => upOf(r) / gapOf(r))),
    reached: ahead.filter((r) => upOf(r) >= gapOf(r) - EPS).length,
    byProp: [1, 2, 3].map((prop) => ({ prop, ...closeOf(ahead.filter((r) => r.prop === prop)) })),
    bySize: GAP_SIZES.map((x) => ({ ...x, ...closeOf(ahead.filter((r) => x.test(gapOf(r)))) })),
    behind: { n: behind.length, down: behind.filter((r) => r.s[3] < r.s[1] - EPS).length, toAi: behind.filter((r) => r.s[3] < r.s[1] - EPS && r.s[3] <= r.s[2] + EPS).length },
    same: { n: same.length, up: same.filter((r) => r.s[3] > r.s[1] + EPS).length, down: same.filter((r) => r.s[3] < r.s[1] - EPS).length },
  };
}

export function aiRelation(rows) {
  const patterns = PATTERNS.map((p) => ({ ...p, count: rows.filter((r) => p.test(r.s[1], r.s[2], r.s[3])).length }));
  const ahead = rows.filter((r) => r.s[2] > r.s[1] + EPS);
  const gap = ahead.reduce((s, r) => s + (r.s[2] - r.s[1]), 0);
  const gained = ahead.reduce((s, r) => s + (r.s[3] - r.s[1]), 0);
  // 기준마다: AI 증명이 그 기준을 맞혔는지에 따라, 처음 부족했던 것이 최종에서 만점이 된 비율
  const cell = (list, c) => ({ n: list.length, k: list.filter((r) => r.c[3][c.id] >= c.max - EPS).length });
  const by = DEFAULT_RUBRIC.map((c) => {
    const lack = rows.filter((r) => r.c[1][c.id] < c.max - EPS);
    const mine = rows.filter((r) => r.c[1][c.id] >= c.max - EPS);
    return {
      id: c.id,
      title: c.title,
      shown: cell(lack.filter((r) => r.c[2][c.id] >= c.max - EPS), c), // AI가 맞게 보여 줌
      notShown: cell(lack.filter((r) => r.c[2][c.id] < c.max - EPS), c), // AI도 부족
      kept: cell(mine.filter((r) => r.c[2][c.id] < c.max - EPS), c), // 나는 맞았는데 AI가 부족: 최종에서도 지킴
    };
  });
  const sum = (key) => by.reduce((s, x) => ({ n: s.n + x[key].n, k: s.k + x[key].k }), { n: 0, k: 0 });
  return { patterns, ahead: ahead.length, closure: gap > EPS ? gained / gap : null, closing: gapClosing(rows), by, all: { shown: sum('shown'), notShown: sum('notShown'), kept: sum('kept') }, points: rows.map((r) => ({ x: r.s[2] - r.s[1], y: r.s[3] - r.s[1], label: `${r.code} 명제 ${r.prop}` })) };
}

/** 채점자가 함께 기록한 완성도·실제 증명법. 점수 출처가 평균이면 채점자 1의 것 */
export function gradeField(id, source, key) {
  const rater = source === 'avg' ? 'r1' : source;
  if (!isRated(id, rater)) return null;
  return (rater === 'r1' ? paperReview(id) : paperRating(id, rater))[key] ?? null;
}
export function forms(rows, source) {
  const count = (key, options) => STAGES.map((n) => {
    const list = rows.map((r) => gradeField(r.ids[n], source, key)).filter(Boolean);
    return { stage: n, n: list.length, counts: options.map((o) => list.filter((v) => v === o.id).length) };
  });
  const methods = rows.map((r) => STAGES.map((n) => gradeField(r.ids[n], source, 'actualMethod')));
  const known = methods.filter((m) => m.every((v) => v && v !== 'unclear'));
  const differ = known.filter(([a, b]) => a !== b);
  return {
    completeness: count('completeness', COMPLETENESS_OPTIONS),
    methods: count('actualMethod', ACTUAL_METHOD_OPTIONS),
    follow: {
      known: known.length,
      differ: differ.length,
      toAi: differ.filter(([, b, c]) => c === b).length,
      keptMine: differ.filter(([a, , c]) => c === a).length,
      other: differ.filter(([a, b, c]) => c !== a && c !== b).length,
      same: known.length - differ.length,
      sameKept: known.filter(([a, b, c]) => a === b && c === a).length,
    },
  };
}

/** 명제 × 채점 기준의 1차시·3차시 달성률(%) */
export const heat = (rows) => DEFAULT_RUBRIC.map((c) => ({
  id: c.id,
  title: c.title,
  cells: PROPS.map((prop) => {
    const own = rows.filter((r) => r.prop === prop);
    const rate = (n) => (own.length ? mean(own.map((r) => (r.c[n][c.id] / c.max) * 100)) : null);
    return { prop, n: own.length, before: rate(1), after: rate(3) };
  }),
}));

export const START_BANDS = [
  { id: 'low', label: '1차시 평균 4점 미만', test: (v) => v < 4 - EPS },
  { id: 'mid', label: '1차시 평균 4점 이상 8점 미만', test: (v) => v >= 4 - EPS && v < 8 - EPS },
  { id: 'high', label: '1차시 평균 8점 이상', test: (v) => v >= 8 - EPS },
];
export const startBands = (students) => START_BANDS.map((b) => {
  const own = students.filter((s) => b.test(s.v[1]));
  return { ...b, n: own.length, v: stageMeans(own), diff: mean(own.map((s) => s.v[3] - s.v[1])), up: own.filter((s) => s.v[3] > s.v[1] + EPS).length };
});

export const CHANGE_BINS = [
  { id: 'down', label: '내림', full: '내림', test: (d) => d < -EPS },
  { id: 'same', label: '같음', full: '변화 없음', test: (d) => Math.abs(d) <= EPS },
  { id: 'up1', label: '+1 이하', full: '오름(1점까지)', test: (d) => d > EPS && d <= 1 + EPS },
  { id: 'up2', label: '+1~2', full: '1점 넘게 2점까지 오름', test: (d) => d > 1 + EPS && d <= 2 + EPS },
  { id: 'up3', label: '+2~4', full: '2점 넘게 4점까지 오름', test: (d) => d > 2 + EPS && d <= 4 + EPS },
  { id: 'up4', label: '+4 넘게', full: '4점 넘게 오름', test: (d) => d > 4 + EPS },
];

/**
 * 스스로 찾은 보완할 점이 고쳐졌는가: 1차시와 3차시를 모두 채점했고 3차시에 체크가 있는 증명에서,
 * 1차시에 그 기준이 부족했던 것을 "체크함/안 함"으로 나눠 최종에서 만점이 된 비율. "찾지 못했다"만 고른 답은 체크 안 함이다.
 */
export function selfCheck(items, source, ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const rows = items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const first = at.get(`${i.code}-w1-${i.prop}`);
    const checks = paperValue(i.id, 'checks') ?? [];
    const before = first ? scoresFrom(first.id, source) : null;
    const after = scoresFrom(i.id, source);
    return before && after && checks.length && String(paperValue(first.id, 'proof') ?? '').trim() ? [{ code: i.code, checks, before, after }] : [];
  });
  const by = DEFAULT_RUBRIC.filter((c) => c.pair).map((c) => {
    const lack = rows.filter((r) => r.before[c.id] < c.max - EPS);
    const cell = (list) => ({ n: list.length, k: list.filter((r) => r.after[c.id] >= c.max - EPS).length });
    return { id: c.id, title: c.title, check: PAPER_CHECKS.find((x) => x.id === c.pair)?.label ?? c.pair, checked: cell(lack.filter((r) => r.checks.includes(c.pair))), unchecked: cell(lack.filter((r) => !r.checks.includes(c.pair))) };
  });
  const sum = (key) => by.reduce((s, x) => ({ n: s.n + x[key].n, k: s.k + x[key].k }), { n: 0, k: 0 });
  return { n: rows.length, students: new Set(rows.map((r) => r.code)).size, by, all: { checked: sum('checked'), unchecked: sum('unchecked') } };
}

/** 확신(별 1~5)과 점수: 채점했고 별을 표시한 증명. 상관은 학생마다 평균을 낸 뒤 구한다 */
export function calibration(items, source, ok = () => true) {
  const stages = STAGES.map((n) => {
    const list = items.filter((i) => i.stage === n && ok(i.id)).flatMap((i) => {
      const conf = paperValue(i.id, 'confidence');
      const s = total(scoresFrom(i.id, source));
      return conf == null || s == null ? [] : [{ code: i.code, conf: Number(conf), score: s }];
    });
    const students = [...groupBy(list, (x) => x.code).values()].map((own) => ({ x: mean(own.map((o) => o.conf)), y: mean(own.map((o) => o.score)) }));
    return {
      stage: n,
      n: list.length,
      students: students.length,
      levels: [1, 2, 3, 4, 5].map((level) => {
        const own = list.filter((x) => x.conf === level);
        return { level, n: own.length, score: mean(own.map((x) => x.score)) };
      }),
      over: list.filter((x) => x.conf >= 4 && x.score <= 5 + EPS).length,
      sure: list.filter((x) => x.conf >= 4).length,
      under: list.filter((x) => x.conf <= 2 && x.score >= 8 - EPS).length,
      unsure: list.filter((x) => x.conf <= 2).length,
      link: correlation(students),
    };
  });
  return stages;
}

/** 채점이 어디까지 됐는지: 차시 × 명제마다 채점한 수, 세 차시를 모두 채점한 학생·명제 */
export function coverage(items, source) {
  const graded = (i) => Boolean(scoresFrom(i.id, source));
  const units = [...groupBy(items, (i) => `${i.code}-${i.prop}`).values()];
  const whole = units.filter((g) => STAGES.every((n) => g.some((i) => i.stage === n)));
  const done = whole.filter((g) => STAGES.every((n) => graded(g.find((i) => i.stage === n))));
  return {
    items: items.length,
    graded: items.filter(graded).length,
    possible: whole.length,
    triples: done.length,
    students: new Set(done.map((g) => g[0].code)).size,
    missing2: whole.filter((g) => graded(g.find((i) => i.stage === 1)) && graded(g.find((i) => i.stage === 3)) && !graded(g.find((i) => i.stage === 2))).length,
    cells: STAGES.map((n) => ({ stage: n, props: PROPS.map((prop) => { const own = items.filter((i) => i.stage === n && i.prop === prop); return { prop, n: own.length, graded: own.filter(graded).length }; }) })),
  };
}

/** 점수 출처마다, 반마다 1→3 변화. items: 반 조건을 걸지 않은 것(명제 조건은 걸어도 됨) */
export function robustness(items, source) {
  const sources = PAPER_SOURCES.map((x) => {
    const students = perStudent(scoreRows(items, x.id));
    return students.length ? { ...x, c: judge([paired(students, 1, 3)])[0] } : { ...x, c: null };
  });
  const all = perStudent(scoreRows(items, source));
  const classes = [9, 10].map((k) => {
    const own = all.filter((s) => s.klass === k);
    return { klass: k, n: own.length, c: own.length ? paired(own, 1, 3) : null, diffs: own.map((s) => s.v[3] - s.v[1]) };
  });
  return { sources, classes, test: mannWhitney(classes[0].diffs, classes[1].diffs) };
}

/** 채점자 1이 AI 채점을 본 증명의 비율(차시마다). AI 제안의 영향을 가늠하는 데 쓴다 */
export const aiSeenShare = (rows) => STAGES.map((n) => {
  const list = rows.filter((r) => isRated(r.ids[n], 'r1'));
  return { stage: n, n: list.length, seen: list.filter((r) => paperReview(r.ids[n]).aiSeen).length };
});

/** 점수 탭 전체 계산 */
export function scoreAnalysis(items, source) {
  const rows = scoreRows(items, source);
  const students = perStudent(rows);
  const comparisons = judge(COMPARISONS.map((c) => ({ ...c, ...paired(students, c.from, c.to) })));
  const byProp = PROPS.map((prop) => {
    const own = rows.filter((r) => r.prop === prop);
    const s = perStudent(own);
    return { prop, n: own.length, v: stageMeans(s), change: s.length ? paired(s, 1, 3) : null };
  });
  judge(byProp.filter((p) => p.change).map((p) => p.change));
  return { rows, students, v: stageMeans(students), comparisons, byProp };
}
