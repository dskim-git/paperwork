// 수기 연구의 채점 품질 분석 (관리자만, 2026-12-06 사용자 요청)
// 채점 결과(채점자 1·2·3), 채점자가 함께 기록한 완성도·실제 증명법, AI 채점 제안과 보기 전 점수, 증명 판독 확인을 견준다.
// 화면에서 계산만 하고 저장하거나 보내지 않는다. 채점자 2·3은 차시를 모르는 블라인드 채점이고, 채점자 1은 차시를 알고 AI 채점을 볼 수 있었다.

import { PAPER_RATERS } from '../data/paperStudy.js';
import { ACTUAL_METHOD_OPTIONS, COMPLETENESS_OPTIONS, DEFAULT_RUBRIC, RUBRIC_TOTAL } from '../data/rubric.js';
import { isConfirmed, isRated, paperRating, paperReview, paperValue } from '../state/paperStore.js';
import { weightedKappa } from './agreement.js';
import { mean, spearman } from './paperAnalysis.js';
import { bootstrap, random } from './paperScoreStats.js';
import { pairedT, wilcoxon } from './paperSurveyStats.js';

const EPS = 1e-9;
const STAGES = [1, 2, 3];
const sum = (list) => list.reduce((s, x) => s + x, 0);
const total = (scores) => Math.round(sum(DEFAULT_RUBRIC.map((c) => Number(scores[c.id]))) * 1e9) / 1e9;
const sd = (list) => {
  if (list.length < 2) return null;
  const m = mean(list);
  return Math.sqrt(sum(list.map((x) => (x - m) ** 2)) / (list.length - 1));
};

export const raterLabel = (id) => PAPER_RATERS.find((r) => r.id === id)?.label ?? id;
export const PAIRS = [['r1', 'r2'], ['r1', 'r3'], ['r2', 'r3']].map(([a, b]) => ({ id: `${a}-${b}`, a, b, label: `${raterLabel(a).replace(' (블라인드)', '')} · ${raterLabel(b).replace(' (블라인드)', '')}` }));

const record = (id, rater) => (rater === 'r1' ? paperReview(id) : paperRating(id, rater));

// ── 일치도의 보조 계산 ──
/** 두 범주 값의 일치: 정확 일치율과 코헨 카파(가중하지 않음). 범주가 하나뿐이면 카파는 null */
export function cohenKappa(pairs) {
  const n = pairs.length;
  if (!n) return { n, exact: null, kappa: null };
  const exact = pairs.filter(([a, b]) => a === b).length / n;
  const labels = [...new Set(pairs.flat())];
  const pe = sum(labels.map((l) => (pairs.filter(([a]) => a === l).length / n) * (pairs.filter(([, b]) => b === l).length / n)));
  return { n, exact, kappa: pe >= 1 - EPS ? null : (exact - pe) / (1 - pe) };
}

/** ICC(2,1): 두 채점자가 같은 증명을 채점한 합계의 절대 일치(양쪽 채점자를 무작위로 본 일원 분산분석). 증명이 3개보다 적거나 분산이 없으면 null */
export function icc21(pairs) {
  const n = pairs.length;
  if (n < 3) return null;
  const k = 2;
  const grand = mean(pairs.flat());
  const rowMeans = pairs.map(([a, b]) => (a + b) / 2);
  const colMeans = [mean(pairs.map(([a]) => a)), mean(pairs.map(([, b]) => b))];
  const msr = (k * sum(rowMeans.map((m) => (m - grand) ** 2))) / (n - 1);
  const msc = (n * sum(colMeans.map((m) => (m - grand) ** 2))) / (k - 1);
  const sse = sum(pairs.map(([a, b], i) => (a - rowMeans[i] - colMeans[0] + grand) ** 2 + (b - rowMeans[i] - colMeans[1] + grand) ** 2));
  const mse = sse / ((n - 1) * (k - 1));
  const denom = msr + (k - 1) * mse + (k * (msc - mse)) / n;
  return Math.abs(denom) < EPS ? null : (msr - mse) / denom;
}
/** 증명을 다시 뽑아(2,000번) 구한 95% 구간 */
function bootstrapOf(rows, stat, times = 2000) {
  if (rows.length < 5) return { lo: null, hi: null };
  const next = random(20261206);
  const out = [];
  for (let t = 0; t < times; t += 1) {
    const sample = Array.from({ length: rows.length }, () => rows[Math.floor(next() * rows.length)]);
    const v = stat(sample);
    if (v != null && Number.isFinite(v)) out.push(v);
  }
  if (out.length < times * 0.9) return { lo: null, hi: null };
  out.sort((a, b) => a - b);
  return { lo: out[Math.floor(out.length * 0.025)], hi: out[Math.min(out.length - 1, Math.ceil(out.length * 0.975) - 1)] };
}

export const kappaWord = (k) => (k == null ? '계산할 수 없음' : k >= 0.8 ? '매우 높음' : k >= 0.6 ? '높음' : k >= 0.4 ? '보통' : k >= 0.2 ? '낮음' : '아주 낮음');

// ── 진행 ──
const dayOf = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function progress(items) {
  const raters = PAPER_RATERS.map((r) => ({ id: r.id, label: r.label, n: items.filter((i) => isRated(i.id, r.id)).length, total: items.length }));
  const r1 = items.filter((i) => isRated(i.id, 'r1'));
  const days = new Map();
  r1.forEach((i) => { const d = dayOf(paperReview(i.id).gradedAt); if (d) days.set(d, (days.get(d) ?? 0) + 1); });
  const cells = STAGES.map((n) => ({ stage: n, props: [1, 2, 3].map((p) => { const own = items.filter((i) => i.stage === n && i.prop === p); return { prop: p, n: own.length, graded: own.filter((i) => isRated(i.id, 'r1')).length, both: own.filter((i) => isRated(i.id, 'r1') && (isRated(i.id, 'r2') || isRated(i.id, 'r3'))).length }; }) }));
  return {
    items: items.length,
    raters,
    confirmed: items.filter((i) => isConfirmed(i.id)).length,
    done: items.filter((i) => isRated(i.id, 'r1') && isConfirmed(i.id)).length,
    days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, count })),
    cells,
  };
}

// ── 두 채점자 ──
/** 두 채점자가 모두 채점을 끝낸 증명 */
export function pairRows(items, a, b) {
  return items.filter((i) => isRated(i.id, a) && isRated(i.id, b)).map((i) => {
    const [ra, rb] = [record(i.id, a), record(i.id, b)];
    return { id: i.id, code: i.code, klass: Number(i.class), stage: i.stage, prop: i.prop, sa: ra.scores, sb: rb.scores, ta: total(ra.scores), tb: total(rb.scores), ca: ra.completeness, cb: rb.completeness, ma: ra.actualMethod, mb: rb.actualMethod, aiSeen: Boolean(paperReview(i.id).aiSeen) };
  });
}

export function agreement(rows) {
  const n = rows.length;
  const diffs = rows.map((r) => r.ta - r.tb);
  const totals = rows.map((r) => [r.ta, r.tb]);
  const sdDiff = sd(diffs);
  const bias = n ? mean(diffs) : null;
  return {
    n,
    exact: n ? rows.filter((r) => Math.abs(r.ta - r.tb) < EPS).length / n : null,
    near: n ? rows.filter((r) => Math.abs(r.ta - r.tb) <= 1 + EPS).length / n : null,
    meanAbs: n ? mean(diffs.map(Math.abs)) : null,
    bias,
    biasCi: bootstrap(diffs),
    limits: sdDiff == null ? null : [bias - 1.96 * sdDiff, bias + 1.96 * sdDiff],
    icc: icc21(totals),
    iccCi: bootstrapOf(totals, icc21),
    rho: n >= 5 ? spearman(totals) : null,
    t: pairedT(diffs),
    w: wilcoxon(diffs),
    criteria: DEFAULT_RUBRIC.map((c) => {
      const own = rows.filter((r) => r.sa[c.id] != null && r.sb[c.id] != null);
      const pairs = own.map((r) => [Number(r.sa[c.id]), Number(r.sb[c.id])]);
      return { id: c.id, title: c.title, max: c.max, n: own.length, exact: own.length ? pairs.filter(([x, y]) => x === y).length / own.length : null, kappa: own.length ? weightedKappa(pairs, c.max) : null, bias: own.length ? mean(pairs.map(([x, y]) => x - y)) : null };
    }),
    completeness: { ...cohenKappa(rows.filter((r) => r.ca && r.cb).map((r) => [r.ca, r.cb])), options: COMPLETENESS_OPTIONS },
    method: { ...cohenKappa(rows.filter((r) => r.ma && r.mb && r.ma !== 'unclear' && r.mb !== 'unclear').map((r) => [r.ma, r.mb])), options: ACTUAL_METHOD_OPTIONS },
    points: rows.map((r) => ({ x: r.ta, y: r.tb, label: `${r.code} ${r.stage}차시 명제 ${r.prop}` })),
  };
}

/** 차시를 알고 채점한 채점자 1이 블라인드 채점자보다 높거나 낮게 채점했는가(차시별, AI 채점을 봤는지별). rows: pairRows(items, 'r1', 블라인드) */
export function biasGroups(rows) {
  const group = (label, list) => {
    const diffs = list.map((r) => r.ta - r.tb);
    return { label, n: list.length, mean: list.length ? mean(diffs) : null, ...bootstrap(diffs), a: list.length ? mean(list.map((r) => r.ta)) : null, b: list.length ? mean(list.map((r) => r.tb)) : null };
  };
  return {
    stages: STAGES.map((n) => ({ stage: n, ...group(`${n}차시`, rows.filter((r) => r.stage === n)) })),
    props: [1, 2, 3].map((p) => ({ prop: p, ...group(`명제 ${p}`, rows.filter((r) => r.prop === p)) })),
    ai: [group('AI 채점을 본 증명', rows.filter((r) => r.aiSeen)), group('AI 채점을 보지 않은 증명', rows.filter((r) => !r.aiSeen))],
  };
}

/** 다시 살펴볼 증명: 두 채점자의 합계가 minTotal점 이상 다르거나 어느 기준이 2점 이상 다름 */
export function recheck(rows, minTotal = 3) {
  return rows.map((r) => {
    const crit = DEFAULT_RUBRIC.filter((c) => Math.abs(Number(r.sa[c.id]) - Number(r.sb[c.id])) >= 2);
    return { ...r, diff: r.ta - r.tb, crit: crit.map((c) => c.title) };
  }).filter((r) => Math.abs(r.diff) >= minTotal - EPS || r.crit.length).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.id.localeCompare(y.id));
}

// ── AI 채점 제안 ──
/** 채점자 1이 채점했고 AI 제안을 받은 증명. 보기 전 점수가 온전한 것은 before가 있다 */
export function aiQuality(items) {
  const rows = items.filter((i) => isRated(i.id, 'r1') && paperReview(i.id).ai?.criteria).map((i) => {
    const r = paperReview(i.id);
    const full = (s) => s && DEFAULT_RUBRIC.every((c) => s[c.id] != null);
    return { id: i.id, code: i.code, stage: i.stage, prop: i.prop, ai: r.ai, aiTotal: total(r.ai.criteria), final: r.scores, finalTotal: total(r.scores), before: full(r.scoresBeforeAi) ? r.scoresBeforeAi : null, beforeTotal: full(r.scoresBeforeAi) ? total(r.scoresBeforeAi) : null, fallback: Boolean(r.ai.fallback), model: r.ai.model ?? '(모델 기록 없음)' };
  });
  const cmp = (list, key) => {
    const own = list.filter((r) => r[key] != null);
    const d = own.map((r) => r.aiTotal - r[key]);
    return { n: own.length, exact: own.length ? own.filter((r, i) => Math.abs(d[i]) < EPS).length / own.length : null, near: own.length ? own.filter((r, i) => Math.abs(d[i]) <= 1 + EPS).length / own.length : null, bias: own.length ? mean(d) : null, meanAbs: own.length ? mean(d.map(Math.abs)) : null, rho: own.length >= 5 ? spearman(own.map((r) => [r.aiTotal, r[key]])) : null };
  };
  const withBefore = rows.filter((r) => r.before);
  const moved = withBefore.filter((r) => Math.abs(r.finalTotal - r.beforeTotal) > EPS);
  const toward = moved.filter((r) => Math.abs(r.finalTotal - r.aiTotal) < Math.abs(r.beforeTotal - r.aiTotal) - EPS);
  const criteria = DEFAULT_RUBRIC.map((c) => {
    const exact = (key) => { const own = rows.filter((r) => r[key]?.[c.id] != null && r.ai.criteria[c.id] != null); return own.length ? { n: own.length, k: own.filter((r) => Number(r[key][c.id]) === Number(r.ai.criteria[c.id])).length } : { n: 0, k: 0 }; };
    return { id: c.id, title: c.title, after: exact('final'), before: exact('before') };
  });
  const byModel = [...rows.reduce((m, r) => m.set(r.model, [...(m.get(r.model) ?? []), r]), new Map())].map(([model, list]) => ({ model, n: list.length, fallback: list.filter((r) => r.fallback).length, exact: list.filter((r) => Math.abs(r.aiTotal - r.finalTotal) < EPS).length / list.length, bias: mean(list.map((r) => r.aiTotal - r.finalTotal)) }));
  return {
    n: rows.length,
    after: cmp(rows, 'finalTotal'),
    before: cmp(withBefore, 'beforeTotal'),
    beforeN: withBefore.length,
    moved: moved.length,
    toward: toward.length,
    sameAsAi: { after: withBefore.filter((r) => Math.abs(r.finalTotal - r.aiTotal) < EPS).length, before: withBefore.filter((r) => Math.abs(r.beforeTotal - r.aiTotal) < EPS).length, n: withBefore.length },
    closer: withBefore.length ? mean(withBefore.map((r) => Math.abs(r.beforeTotal - r.aiTotal) - Math.abs(r.finalTotal - r.aiTotal))) : null,
    criteria,
    byModel,
    fallback: rows.filter((r) => r.fallback).length,
    completeness: cohenKappa(rows.filter((r) => r.ai.completeness && paperReview(r.id).completeness).map((r) => [r.ai.completeness, paperReview(r.id).completeness])),
    method: cohenKappa(rows.filter((r) => r.ai.actualMethod && r.ai.actualMethod !== 'unclear' && paperReview(r.id).actualMethod && paperReview(r.id).actualMethod !== 'unclear').map((r) => [r.ai.actualMethod, paperReview(r.id).actualMethod])),
    points: rows.map((r) => ({ x: r.aiTotal, y: r.finalTotal, label: `${r.code} ${r.stage}차시 명제 ${r.prop}` })),
    list: rows,
  };
}

// ── 판독 ──
export const READING_STATES = [{ id: 'same', label: '그대로 맞음', tone: 5 }, { id: 'minor', label: '글자만 다름', tone: 3 }, { id: 'math', label: '수식·논리가 달라짐', tone: 1 }];
export function readingQuality(items) {
  const graded = items.filter((i) => isRated(i.id, 'r1') && paperReview(i.id).reading);
  const row = (label, list) => {
    const counts = READING_STATES.map((s) => list.filter((i) => paperReview(i.id).reading === s.id).length);
    return { label, n: list.length, counts, shares: counts.map((c) => (list.length ? c / list.length : 0)), exact: list.length ? counts[0] / list.length : null };
  };
  const unchecked = items.filter((i) => isRated(i.id, 'r1') && !paperReview(i.id).reading).length;
  return {
    n: graded.length,
    unchecked,
    all: row('전체', graded),
    stages: STAGES.map((n) => row(`${n}차시`, graded.filter((i) => i.stage === n))),
    props: [1, 2, 3].map((p) => row(`명제 ${p}`, graded.filter((i) => i.prop === p))),
    unconfirmed: items.filter((i) => !isConfirmed(i.id)).length,
    uncertain: items.filter((i) => !isConfirmed(i.id) && (i.uncertain ?? []).some((k) => paperValue(i.id, k) != null)).length,
    math: graded.filter((i) => paperReview(i.id).reading === 'math').map((i) => ({ id: i.id, code: i.code, stage: i.stage, prop: i.prop })),
  };
}

// ── 시간에 따른 변화 ──
/** 채점자 1이 채점한 순서(채점 시각)를 셋으로 나눠 차시별 평균 합계를 견준다. 채점 순서가 차시·명제와 겹칠 수 있다 */
export function drift(items) {
  const done = items.filter((i) => isRated(i.id, 'r1') && paperReview(i.id).gradedAt).map((i) => ({ at: paperReview(i.id).gradedAt, stage: i.stage, t: total(paperReview(i.id).scores) })).sort((a, b) => a.at.localeCompare(b.at));
  if (done.length < 12) return { n: done.length, parts: [] };
  const size = Math.ceil(done.length / 3);
  const parts = ['처음 3분의 1', '가운데 3분의 1', '마지막 3분의 1'].map((label, k) => {
    const own = done.slice(k * size, (k + 1) * size);
    return { label, n: own.length, v: Object.fromEntries(STAGES.map((n) => [n, mean(own.filter((x) => x.stage === n).map((x) => x.t))])), counts: Object.fromEntries(STAGES.map((n) => [n, own.filter((x) => x.stage === n).length])), mean: mean(own.map((x) => x.t)) };
  });
  return { n: done.length, parts };
}

export { RUBRIC_TOTAL };
