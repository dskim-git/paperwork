// 수기 연구의 확신·증명법·체크 분석 (관리자만, 2026-12-06 사용자 요청)
// 쓰는 자료: 세 차시의 확신(별)과 체크한 증명 방법, 3차시의 보완할 점 체크·반영 비율, 채점이 끝난 점수와 채점자가 기록한 실제 증명법.
// 화면에서 계산만 하고 저장하거나 보내지 않는다. ok(id)로 확인한 답만 쓸 수 있다(확신·방법·체크는 AI 판독이 섞여 있을 수 있다).
// 증명 단위(학생 × 명제)를 "한 묶음(unit)"으로 세고, 상관과 검정은 학생마다 먼저 평균을 낸 값으로 한다.

import { PAPER_CHECKS, PAPER_METHODS, paperProblem } from '../data/paperStudy.js';
import { ACTUAL_METHOD_OPTIONS, DEFAULT_RUBRIC } from '../data/rubric.js';
import { isConfirmed, paperValue, scoresFrom } from '../state/paperStore.js';
import { mean } from './paperAnalysis.js';
import { ratioType } from './paperReflectStats.js';
import { gradeField, judge, paired, START_BANDS } from './paperScoreStats.js';
import { correlation } from './paperSurveyStats.js';

const EPS = 1e-9;
export const STAGES = [1, 2, 3];
export const PROPS = [1, 2, 3];
const known = (list) => list.filter((v) => v != null && Number.isFinite(v));
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());
const total = (scores) => (scores ? Math.round(DEFAULT_RUBRIC.reduce((s, c) => s + Number(scores[c.id]), 0) * 1e9) / 1e9 : null);
const share = (k, n) => (n ? k / n : null);

/** 학생 × 명제마다 한 줄: s[차시] = { id, conf, methods, method(하나만 체크했을 때), total, actual, confirmed, checks, mine } 또는 null(그 차시 활동지가 없거나 쓸 수 없음) */
export function unitRows(items, source, ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const units = new Map();
  items.forEach((i) => {
    const key = `${i.code}-${i.prop}`;
    if (!units.has(key)) units.set(key, { code: i.code, klass: Number(i.class), prop: i.prop });
  });
  return [...units.values()].map((u) => {
    const s = {};
    STAGES.forEach((n) => {
      const it = at.get(`${u.code}-w${n}-${u.prop}`);
      if (!it || !ok(it.id)) {
        s[n] = null;
        return;
      }
      const conf = paperValue(it.id, 'confidence');
      const methods = paperValue(it.id, 'method') ?? [];
      const scores = scoresFrom(it.id, source);
      s[n] = {
        id: it.id,
        conf: conf == null ? null : Number(conf),
        methods,
        method: methods.length === 1 ? methods[0] : null,
        total: total(scores),
        scores,
        actual: scores ? gradeField(it.id, source, 'actualMethod') : null,
        confirmed: isConfirmed(it.id),
        checks: n === 3 ? paperValue(it.id, 'checks') ?? [] : null,
        mine: n === 3 ? paperValue(it.id, 'mine') : null,
      };
    });
    return { ...u, s };
  });
}

/** 학생마다 평균: v[차시] = 확신 평균, score/improve/pct 등 */
export function studentRows(units) {
  return [...groupBy(units, (u) => u.code)].map(([code, own]) => {
    const conf = Object.fromEntries(STAGES.map((n) => [n, mean(known(own.map((u) => u.s[n]?.conf)))]));
    const first = mean(known(own.map((u) => u.s[1]?.total)));
    const last = mean(known(own.map((u) => u.s[3]?.total)));
    return {
      code,
      klass: own[0].klass,
      n: own.length,
      v: conf,
      d13: conf[1] != null && conf[3] != null ? conf[3] - conf[1] : null,
      first,
      last,
      improve: first != null && last != null ? last - first : null,
      pct: (() => { const m = mean(known(own.map((u) => u.s[3]?.mine))); return m == null ? null : m * 10; })(),
    };
  }).sort((a, b) => a.code.localeCompare(b.code));
}

// ── 확신 ──
export const STAR_LEVELS = [1, 2, 3, 4, 5];
const confDist = (units, n) => {
  const present = units.filter((u) => u.s[n]);
  const counts = STAR_LEVELS.map((l) => present.filter((u) => u.s[n].conf === l).length);
  const marked = counts.reduce((s, c) => s + c, 0);
  const avg = marked ? counts.reduce((s, c, i) => s + c * (i + 1), 0) / marked : null;
  return { stage: n, n: present.length, marked, none: present.length - marked, counts, shares: counts.map((c) => (marked ? c / marked : 0)), mean: avg, five: marked ? counts[4] / marked : null };
};

/** 확신이 얼마나 달라졌는가. 증명 단위의 오름·같음·내림과, 학생 단위(평균) 검정 */
export function confidence(units, students) {
  const dist = (list) => STAGES.map((n) => confDist(list, n));
  const by = (list) => ({ dist: dist(list), v: Object.fromEntries(STAGES.map((n) => [n, confDist(list, n).mean])) });
  const pairs = [[1, 3, '3차시 − 1차시', '최종 증명의 확신이 처음 내 증명의 확신보다 높은가'], [1, 2, '2차시 − 1차시', 'AI 증명의 확신이 내 증명의 확신보다 높은가'], [2, 3, '3차시 − 2차시', '최종 증명의 확신이 AI 증명의 확신보다 높은가']];
  const changes = pairs.map(([from, to, label, ask]) => {
    const own = units.filter((u) => u.s[from]?.conf != null && u.s[to]?.conf != null);
    const d = own.map((u) => u.s[to].conf - u.s[from].conf);
    const st = students.filter((s) => s.v[from] != null && s.v[to] != null);
    const cmp = st.length ? paired(st, from, to) : null;
    return { from, to, label, ask, n: own.length, up: d.filter((x) => x > EPS).length, same: d.filter((x) => Math.abs(x) <= EPS).length, down: d.filter((x) => x < -EPS).length, cmp };
  });
  judge(changes.map((c) => c.cmp).filter(Boolean));
  const ceiling = STAGES.map((n) => confDist(units, n).five);
  return { all: by(units), byProp: PROPS.map((p) => ({ prop: p, ...by(units.filter((u) => u.prop === p)) })), changes, ceiling };
}

/** 확신의 변화(최종 − 1차시)가 무엇과 함께 움직였나 */
export function confidenceLinks(units, students) {
  const points = (key) => students.filter((s) => s.d13 != null && s[key] != null).map((s) => ({ x: s[key], y: s.d13 }));
  const links = [
    { label: '확신의 변화 × 1차시 점수', ask: '처음에 잘 쓴 학생은 확신이 덜 올랐나', c: correlation(points('first')) },
    { label: '확신의 변화 × 점수 향상(최종 − 1차시)', ask: '점수가 많이 오른 학생은 확신도 더 올랐나', c: correlation(points('improve')) },
    { label: '확신의 변화 × 나의 답변 비율', ask: 'AI 답을 많이 쓴 학생은 확신이 더 올랐나', c: correlation(points('pct')) },
  ];
  const withChange = units.filter((u) => u.s[1]?.conf != null && u.s[3]?.conf != null);
  const row = (label, list) => ({ label, n: list.length, c1: mean(list.map((u) => u.s[1].conf)), c3: mean(list.map((u) => u.s[3].conf)), d: mean(list.map((u) => u.s[3].conf - u.s[1].conf)), up: list.filter((u) => u.s[3].conf > u.s[1].conf).length });
  const bandOf = (u) => { const v = u.s[1]?.total; return v == null ? null : START_BANDS.find((b) => b.test(v))?.id ?? null; };
  const groups = [
    ...START_BANDS.map((b) => row(b.label.replace('1차시 평균', '1차시 점수'), withChange.filter((u) => bandOf(u) === b.id))),
    ...['low', 'mid', 'high'].map((id) => {
      const t = { low: 'AI 답을 많이 씀(나 30% 이하)', mid: '반반 섞음(나 35~65%)', high: '내 답을 많이 씀(나 70% 이상)' }[id];
      return row(t, withChange.filter((u) => u.s[3].mine != null && ratioType(u.s[3].mine).id === id));
    }),
    row('"보완할 점을 찾지 못했다"를 고름', withChange.filter((u) => u.s[3].checks.includes('none'))),
    row('보완할 점을 하나 이상 체크함', withChange.filter((u) => u.s[3].checks.length && !u.s[3].checks.includes('none'))),
  ];
  return { links, groups };
}

// ── 증명법 ──
export const METHOD_IDS = PAPER_METHODS.map((m) => m.id);
export const intendedOf = (prop) => paperProblem(prop).intendedMethod;

/** 차시 × 명제마다 그 방법을 체크한 증명의 비율(여러 개 체크한 증명은 체크한 방법마다 센다) */
export function methodShares(units, props = PROPS) {
  return props.map((prop) => {
    const own = units.filter((u) => u.prop === prop);
    const stages = Object.fromEntries(STAGES.map((n) => {
      const present = own.filter((u) => u.s[n]);
      const none = present.filter((u) => !u.s[n].methods.length).length;
      return [n, {
        n: present.length,
        none,
        multi: present.filter((u) => u.s[n].methods.length > 1).length,
        share: Object.fromEntries(METHOD_IDS.map((m) => [m, present.length ? (present.filter((u) => u.s[n].methods.includes(m)).length / present.length) * 100 : null])),
        counts: Object.fromEntries(METHOD_IDS.map((m) => [m, present.filter((u) => u.s[n].methods.includes(m)).length])),
      }];
    }));
    return { prop, intended: intendedOf(prop), stages };
  });
}

/** 1차시 방법 → 최종 방법: 세 차시 모두 하나만 체크한 증명으로. AI 증명의 방법을 따라갔는가, 의도한 증명법으로 바꿨는가 */
export function methodFlow(units) {
  const own = units.filter((u) => STAGES.every((n) => u.s[n]?.method));
  const matrix = Object.fromEntries(METHOD_IDS.map((a) => [a, Object.fromEntries(METHOD_IDS.map((b) => [b, own.filter((u) => u.s[1].method === a && u.s[3].method === b).length]))]));
  const differ = own.filter((u) => u.s[1].method !== u.s[2].method);
  const changed = own.filter((u) => u.s[1].method !== u.s[3].method);
  const notIntended = own.filter((u) => u.s[1].method !== intendedOf(u.prop));
  return {
    n: own.length,
    matrix,
    keptAll: own.filter((u) => u.s[1].method === u.s[2].method && u.s[2].method === u.s[3].method).length,
    changed: changed.length,
    toAi: changed.filter((u) => u.s[3].method === u.s[2].method).length,
    differ: differ.length,
    followAi: differ.filter((u) => u.s[3].method === u.s[2].method).length,
    keepMine: differ.filter((u) => u.s[3].method === u.s[1].method).length,
    notIntended: notIntended.length,
    movedToIntended: notIntended.filter((u) => u.s[3].method === intendedOf(u.prop)).length,
    aiShowedIntended: own.filter((u) => u.s[2].method === intendedOf(u.prop)).length,
  };
}

/** 체크한 증명법이 채점자가 기록한 실제 증명법과 맞았나(하나만 체크했고, 채점했고, 판단 어려움이 아닌 것) */
export function actualMatch(units) {
  const stages = STAGES.map((n) => {
    const own = units.filter((u) => u.s[n]?.method && u.s[n].actual && u.s[n].actual !== 'unclear');
    const byMethod = METHOD_IDS.map((m) => {
      const list = own.filter((u) => u.s[n].method === m);
      return { method: m, n: list.length, k: list.filter((u) => u.s[n].actual === m).length };
    });
    return { stage: n, n: own.length, k: own.filter((u) => u.s[n].method === u.s[n].actual).length, byMethod };
  });
  const rows = units.flatMap((u) => STAGES.filter((n) => u.s[n]?.method && u.s[n].actual && u.s[n].actual !== 'unclear').map((n) => ({ code: u.code, prop: u.prop, stage: n, checked: u.s[n].method, actual: u.s[n].actual })));
  const confusion = METHOD_IDS.map((m) => ({ method: m, counts: ACTUAL_METHOD_OPTIONS.filter((o) => o.id !== 'unclear').map((o) => rows.filter((r) => r.checked === m && r.actual === o.id).length) }));
  const scoreBy = STAGES.map((n) => ({ stage: n, rows: ACTUAL_METHOD_OPTIONS.filter((o) => o.id !== 'unclear').map((o) => {
    const list = units.filter((u) => u.s[n]?.actual === o.id && u.s[n].total != null);
    return { id: o.id, n: list.length, mean: mean(list.map((u) => u.s[n].total)) };
  }) }));
  return { stages, confusion, pooled: { n: rows.length, k: rows.filter((r) => r.checked === r.actual).length }, scoreBy };
}

// ── 체크 ──
const CHECK_IDS = PAPER_CHECKS.map((c) => c.id);
export function checkStats(units) {
  const own = units.filter((u) => u.s[3]);
  const n = own.length;
  const countOf = (list, id) => list.filter((u) => u.s[3].checks.includes(id)).length;
  const per = PAPER_CHECKS.map((c) => ({ ...c, count: countOf(own, c.id), byProp: PROPS.map((p) => ({ prop: p, n: own.filter((u) => u.prop === p).length, count: countOf(own.filter((u) => u.prop === p), c.id) })) }));
  const sizeOf = (list) => [0, 1, 2, 3].map((k) => list.filter((u) => (k === 3 ? u.s[3].checks.length >= 3 : u.s[3].checks.length === k)).length);
  const sizes = sizeOf(own);
  const real = own.filter((u) => u.s[3].checks.some((c) => c !== 'none'));
  const pairs = new Map();
  own.forEach((u) => {
    const list = u.s[3].checks.filter((c) => c !== 'none').sort();
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) pairs.set(`${list[i]}|${list[j]}`, (pairs.get(`${list[i]}|${list[j]}`) ?? 0) + 1);
  });
  const none = own.filter((u) => u.s[3].checks.includes('none'));
  const found = own.filter((u) => u.s[3].checks.length && !u.s[3].checks.includes('none'));
  const profile = (label, list) => ({
    label, n: list.length,
    conf: mean(known(list.map((u) => u.s[3].conf))),
    first: mean(known(list.map((u) => u.s[1]?.total))),
    pct: (() => { const m = mean(known(list.map((u) => u.s[3].mine))); return m == null ? null : m * 10; })(),
    improve: mean(known(list.map((u) => (u.s[1]?.total != null && u.s[3].total != null ? u.s[3].total - u.s[1].total : null)))),
  });
  return {
    n,
    empty: sizes[0],
    per,
    sizes,
    sizesByProp: PROPS.map((p) => { const list = own.filter((u) => u.prop === p); return { prop: p, n: list.length, sizes: sizeOf(list), none: list.filter((u) => u.s[3].checks.includes('none')).length }; }),
    noneShare: share(none.length, n),
    noneByProp: PROPS.map((p) => ({ prop: p, n: own.filter((u) => u.prop === p).length, k: none.filter((u) => u.prop === p).length })),
    noneByClass: [9, 10].map((k) => ({ klass: k, n: own.filter((u) => u.klass === k).length, k: none.filter((u) => u.klass === k).length })),
    pairs: [...pairs].map(([key, count]) => ({ ids: key.split('|'), count })).sort((a, b) => b.count - a.count).slice(0, 5),
    realAvg: real.length ? mean(real.map((u) => u.s[3].checks.filter((c) => c !== 'none').length)) : null,
    profiles: [profile('"보완할 점을 찾지 못했다"를 고름', none), profile('보완할 점을 하나 이상 체크함', found)],
  };
}

// ── 자료 확인 상태와 학생 고르기 ──
export function quality(items, ok = () => true) {
  const usable = items.filter((i) => ok(i.id));
  const stage = (n, key) => {
    const list = usable.filter((i) => i.stage === n);
    const marked = list.filter((i) => { const v = paperValue(i.id, key); return Array.isArray(v) ? v.length > 0 : v != null; });
    return { n: list.length, marked: marked.length, confirmed: marked.filter((i) => isConfirmed(i.id)).length };
  };
  return {
    asked: items.length,
    used: usable.length,
    confirmed: usable.filter((i) => isConfirmed(i.id)).length,
    conf: STAGES.map((n) => ({ stage: n, ...stage(n, 'confidence') })),
    method: STAGES.map((n) => ({ stage: n, ...stage(n, 'method') })),
    checks: stage(3, 'checks'),
  };
}

export function robustness(items, source) {
  const mk = (filter, ok) => {
    const units = unitRows(items.filter(filter), source, ok);
    const st = studentRows(units);
    const conf = confidence(units, st);
    const flow = methodFlow(units);
    const chk = checkStats(units);
    return { units, students: st, five: conf.ceiling, changed: flow.n ? flow.changed / flow.n : null, flowN: flow.n, none: chk.noneShare, checkN: chk.n, up: conf.changes[0].up, confN: conf.changes[0].n };
  };
  return [
    { id: 'all', label: '확인하지 않은 판독까지 모두', ...mk(() => true, () => true) },
    { id: 'confirmed', label: '확인한 답만', ...mk(() => true, (id) => isConfirmed(id)) },
    { id: 'c9', label: '9반', ...mk((i) => Number(i.class) === 9, () => true) },
    { id: 'c10', label: '10반', ...mk((i) => Number(i.class) === 10, () => true) },
  ];
}

export { CHECK_IDS };
