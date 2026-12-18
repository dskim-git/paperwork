// 수기 연구의 사전·사후 설문 추가 분석 (관리자만, 2026-12-04 사용자 요청)
// 평균·표준편차·95% 신뢰구간·dz·α는 미리 계산한 통계(paperStats/survey)를 그대로 쓰고,
// 여기서는 학생별 응답(paperSurveys)으로 검정, 응답 분포, 천장 효과, 학생별 변화, 반 비교를 화면에서 계산한다.
// 학생별 응답으로 다시 낸 학생 수와 평균이 미리 계산한 값과 다르면 추가 분석을 보여 주지 않는다.

import { mean, spearman } from './paperAnalysis.js';

const EPS = 1e-9;
const round = (v) => Math.round(v * 1e9) / 1e9; // 평균끼리 빼며 생기는 아주 작은 차이를 같은 값으로 본다
const sum = (list) => list.reduce((s, x) => s + x, 0);
export const sdOf = (list) => {
  if (list.length < 2) return null;
  const m = mean(list);
  return Math.sqrt(sum(list.map((x) => (x - m) ** 2)) / (list.length - 1));
};

// ── 분포 함수 ──
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function logGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  const t = z + 7.5;
  const a = LANCZOS.reduce((s, c, i) => s + c / (z + i + 1), 0.99999999999980993);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}
function betaFraction(a, b, x) {
  const tiny = 1e-300;
  const safe = (v) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1;
  let d = 1 / safe(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= 300; m += 1) {
    let step = 1;
    for (const num of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 / safe(1 + num * d);
      c = safe(1 + num / c);
      step = d * c;
      h *= step;
    }
    if (Math.abs(step - 1) < 1e-14) break;
  }
  return h;
}
function incompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(a, b, x)) / a : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}
/** t 분포의 양쪽 p값 */
export const tTwoSided = (t, df) => incompleteBeta(df / 2, 0.5, df / (df + t * t));
/** 표준정규분포의 양쪽 p값 */
export function zTwoSided(z) {
  // 오차함수: 작은 값은 급수, 큰 값은 연분수
  const x = Math.abs(z) / Math.SQRT2;
  if (x < 2.5) {
    let term = x;
    let total = x;
    for (let n = 1; n < 80; n += 1) {
      term *= -(x * x) / n;
      total += term / (2 * n + 1);
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * total;
  }
  let f = 0;
  for (let n = 60; n > 0; n -= 1) f = (n / 2) / (x + f);
  return Math.exp(-x * x) / (Math.sqrt(Math.PI) * (x + f));
}

/** 대응표본 t 검정. 차이가 모두 같으면 계산할 수 없어 null */
export function pairedT(diffs) {
  const n = diffs.length;
  const sd = sdOf(diffs);
  if (!sd || sd < EPS) return null;
  const t = mean(diffs) / (sd / Math.sqrt(n));
  return { t, df: n - 1, p: tTwoSided(t, n - 1) };
}

/** 같은 값은 평균 순위. { ranks, ties: 같은 값 묶음마다 t³−t의 합 } */
function rankWithTies(values) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const ranks = Array(values.length);
  let ties = 0;
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j += 1;
    for (let k = i; k <= j; k += 1) ranks[order[k][1]] = (i + j) / 2 + 1;
    const size = j - i + 1;
    ties += size ** 3 - size;
    i = j + 1;
  }
  return { ranks, ties };
}

/**
 * 윌콕슨 부호순위 검정(차이가 0인 학생은 뺌, 같은 값 보정한 정규근사, 연속성 보정 없음).
 * r: 대응표본 순위 이연 상관 = (오른 순위합 − 내린 순위합) / 전체 순위합
 */
export function wilcoxon(diffs) {
  const d = diffs.map(round).filter((v) => Math.abs(v) > EPS);
  const n = d.length;
  if (n < 6) return null;
  const { ranks, ties } = rankWithTies(d.map(Math.abs));
  const plus = sum(ranks.filter((_, i) => d[i] > 0));
  const total = (n * (n + 1)) / 2;
  const variance = (n * (n + 1) * (2 * n + 1)) / 24 - ties / 48;
  const z = (plus - total / 2) / Math.sqrt(variance);
  return { n, plus, minus: total - plus, z, p: zTwoSided(z), r: (2 * plus - total) / total };
}

/** 맨휘트니 U 검정(두 집단, 같은 값 보정한 정규근사). r: 순위 이연 상관(첫 집단이 높으면 +) */
export function mannWhitney(a, b) {
  if (a.length < 3 || b.length < 3) return null;
  const { ranks, ties } = rankWithTies([...a, ...b].map(round));
  const [n, m] = [a.length, b.length];
  const u = sum(ranks.slice(0, n)) - (n * (n + 1)) / 2;
  const N = n + m;
  const variance = ((n * m) / 12) * (N + 1 - ties / (N * (N - 1)));
  if (variance <= 0) return null;
  const z = (u - (n * m) / 2) / Math.sqrt(variance);
  return { u, z, p: zTwoSided(z), r: (2 * u) / (n * m) - 1 };
}

/** 홀름 보정(여러 번 비교). null은 그대로 두고 비교한 수에서 뺀다 */
export function holm(ps) {
  const order = ps.map((p, i) => [p, i]).filter(([p]) => p != null).sort((a, b) => a[0] - b[0]);
  const out = ps.map(() => null);
  let last = 0;
  order.forEach(([p, i], k) => {
    last = Math.max(last, Math.min(1, p * (order.length - k)));
    out[i] = last;
  });
  return out;
}

// ── 학생 고르기 ──
const flatAnswers = (a) => new Set(a).size === 1;
const SET_TESTS = {
  all: () => true,
  noDup: (s) => !s.resubmitted,
  noFlat: (s) => !flatAnswers(s.pre) && !flatAnswers(s.post),
  c9: (s) => Number(s.class) === 9,
  c10: (s) => Number(s.class) === 10,
};
/** 사전·사후를 모두 낸 학생 중 이 묶음에 드는 학생. 모르는 묶음이면 null */
export function membersOf(surveys, setId) {
  const test = SET_TESTS[setId];
  if (!test) return null;
  return surveys.filter((s) => s.pre?.length && s.post?.length && test(s)).sort((a, b) => a.code.localeCompare(b.code));
}

/** 학생마다 문항 평균: [{ code, class, pre, post, diff }] */
export const studentScores = (members, nums) => members.map((s) => {
  const pre = mean(nums.map((n) => s.pre[n - 1]));
  const post = mean(nums.map((n) => s.post[n - 1]));
  return { code: s.code, class: Number(s.class), pre, post, diff: round(post - pre) };
});

/** 응답 1~5가 차지하는 비율. agree: 4·5점, disagree: 1·2점 */
export function distribution(members, nums, when) {
  const counts = [0, 0, 0, 0, 0];
  members.forEach((s) => nums.forEach((n) => { counts[s[when][n - 1] - 1] += 1; }));
  const total = sum(counts);
  const shares = counts.map((c) => (total ? c / total : 0));
  return { counts, total, shares, agree: shares[3] + shares[4], disagree: shares[0] + shares[1] };
}

export const CEILING = 4.5;
export const MAX_SCORE = 5;

/** 영역(또는 문항) 하나의 추가 분석 */
function analyse(members, name, nums) {
  const rows = studentScores(members, nums);
  const diffs = rows.map((r) => r.diff);
  const pre = mean(rows.map((r) => r.pre));
  const post = mean(rows.map((r) => r.post));
  const share = (list, test) => (list.length ? list.filter(test).length / list.length : null);
  return {
    name,
    nums,
    rows,
    pre,
    post,
    t: pairedT(diffs),
    w: wilcoxon(diffs),
    dist: { pre: distribution(members, nums, 'pre'), post: distribution(members, nums, 'post') },
    ceiling: { pre: share(rows, (r) => r.pre >= CEILING - EPS), post: share(rows, (r) => r.post >= CEILING - EPS), preMax: share(rows, (r) => r.pre >= MAX_SCORE - EPS), postMax: share(rows, (r) => r.post >= MAX_SCORE - EPS) },
    // 평균 정규화 향상도: 더 오를 수 있었던 점수 가운데 실제로 오른 비율(학급 평균으로 계산)
    gain: MAX_SCORE - pre > EPS ? (post - pre) / (MAX_SCORE - pre) : null,
  };
}

export const PRE_BANDS = [
  { id: 'low', label: '사전 3.5점 미만', test: (v) => v < 3.5 - EPS },
  { id: 'mid', label: '사전 3.5점 이상 4.5점 미만', test: (v) => v >= 3.5 - EPS && v < CEILING - EPS },
  { id: 'high', label: '사전 4.5점 이상', test: (v) => v >= CEILING - EPS },
];
export const CHANGE_BINS = [
  { id: 'down2', label: '−0.5 아래', full: '0.5점 넘게 내림', test: (d) => d < -0.5 - EPS },
  { id: 'down1', label: '조금 내림', full: '내림(0.5점까지)', test: (d) => d >= -0.5 - EPS && d < -EPS },
  { id: 'same', label: '같음', full: '변화 없음', test: (d) => Math.abs(d) <= EPS },
  { id: 'up1', label: '조금 오름', full: '오름(0.5점까지)', test: (d) => d > EPS && d <= 0.5 + EPS },
  { id: 'up2', label: '+0.5~1', full: '0.5점 넘게 1점까지 오름', test: (d) => d > 0.5 + EPS && d <= 1 + EPS },
  { id: 'up3', label: '+1 넘게', full: '1점 넘게 오름', test: (d) => d > 1 + EPS },
];

/**
 * 한 묶음(set: 미리 계산한 통계의 sets 하나)의 추가 분석.
 * 반환: { factors: [전체, 하위요인…], items: [20문항], students, bands, bins } 또는 응답이 없거나 맞지 않으면 null
 * 보정한 p(pAdj): 하위요인끼리 홀름 보정(전체는 하나뿐이라 그대로), 문항 20개끼리 홀름 보정
 */
export function surveyDetail(surveys, set) {
  const members = membersOf(surveys ?? [], set?.id);
  if (!members?.length || members.length !== set.n) return null;
  const factors = set.factors.map((f) => analyse(members, f.name, f.items));
  if (factors.some((a, i) => Math.abs(a.pre - set.factors[i].pre) > 1e-6 || Math.abs(a.post - set.factors[i].post) > 1e-6)) return null;
  const items = set.items.map((f, i) => analyse(members, f.name, [i + 1]));
  const adjust = (list) => {
    const t = holm(list.map((a) => a.t?.p ?? null));
    const w = holm(list.map((a) => a.w?.p ?? null));
    list.forEach((a, i) => { a.pAdj = t[i]; a.wAdj = w[i]; });
  };
  adjust(factors.slice(0, 1));
  adjust(factors.slice(1));
  adjust(items);
  const students = factors[0].rows;
  return {
    factors,
    items,
    students,
    bands: PRE_BANDS.map((b) => {
      const list = students.filter((r) => b.test(r.pre));
      return { ...b, n: list.length, pre: mean(list.map((r) => r.pre)), post: mean(list.map((r) => r.post)), diff: mean(list.map((r) => r.diff)), up: list.filter((r) => r.diff > EPS).length };
    }),
    bins: CHANGE_BINS.map((b) => ({ ...b, count: students.filter((r) => b.test(r.diff)).length })),
  };
}

/** 9반과 10반의 변화(학생별 사후 − 사전)가 다른지 */
export function classCompare(surveys, set) {
  const members = membersOf(surveys ?? [], 'all');
  if (!members?.length || !set) return [];
  return set.factors.map((f) => {
    const rows = studentScores(members, f.items);
    const of = (k) => rows.filter((r) => r.class === k).map((r) => r.diff);
    const [a, b] = [of(9), of(10)];
    return { name: f.name, c9: { n: a.length, diff: mean(a) }, c10: { n: b.length, diff: mean(b) }, test: mannWhitney(a, b) };
  });
}

export const LINK_MIN = 10;
/** 스피어만 상관과 어림한 95% 신뢰구간(피셔 변환, 표준오차 √(1.06/(n−3))). 학생이 LINK_MIN명보다 적으면 계산하지 않는다 */
export function correlation(points) {
  const n = points.length;
  const rho = n < LINK_MIN ? null : spearman(points.map((p) => [p.x, p.y]));
  if (rho == null) return { n, rho: null, lo: null, hi: null };
  if (Math.abs(rho) > 1 - EPS) return { n, rho, lo: rho, hi: rho };
  const z = Math.atanh(rho);
  const half = 1.96 * Math.sqrt(1.06 / (n - 3));
  return { n, rho, lo: Math.tanh(z - half), hi: Math.tanh(z + half) };
}

// ── 말로 풀기 ──
export function effectWord(d) {
  const v = Math.abs(d);
  if (v < 0.2) return '아주 작음';
  if (v < 0.5) return '작음';
  if (v < 0.8) return '중간';
  return '큼';
}
export const pText = (p) => (p == null ? '–' : p < 0.001 ? '< .001' : p.toFixed(3).replace(/^0/, ''));
/** 변화를 얼마나 분명하다고 말할 수 있는지: 신뢰구간과 보정한 p를 함께 본다 */
export function verdict(f, detail) {
  const clear = f.lo > 0 || f.hi < 0;
  const word = f.diff >= 0 ? '상승' : '하락';
  if (!detail) return clear ? { id: 'clear', label: `분명한 ${word}` } : { id: 'unsure', label: '변화가 분명하지 않음' };
  const p = detail.pAdj;
  const w = detail.wAdj;
  if (clear && p != null && p < 0.05 && w != null && w < 0.05) return { id: 'clear', label: `분명한 ${word}` };
  if (clear || (detail.t?.p ?? 1) < 0.05) return { id: 'weak', label: `${word}, 근거는 약함` };
  return { id: 'unsure', label: '변화가 분명하지 않음' };
}
