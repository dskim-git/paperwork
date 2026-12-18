// 수기 연구의 반영 비율·자기 진단·AI 대화 분석 (관리자만, 2026-12-06 사용자 요청)
// 쓰는 자료: 3차시의 반영 비율(학생이 표시), 보완할 점 체크, "AI 증명에서 보완할 점", 세 차시의 채점 점수와 증명 글,
// 선생님이 확인한 AI 대화(태그, 옮겨 적은 방법, 메모). 화면에서 계산만 하고 저장하거나 보내지 않는다.
// - 학생 단위(학생마다 먼저 평균)와 증명 단위(학생 × 명제)를 구별해서 쓴다. 상관과 집단 비교는 학생 단위다.
// - 반영 비율, 체크, AI 판독 글은 확인하지 않은 것이 섞여 있을 수 있다(ok(id)로 확인한 답만 고를 수 있음).

import { DEFAULT_CHAT_TAGS } from '../data/chatTags.js';
import { COPY_OPTIONS, MARK_STYLES, PAPER_CHECKS } from '../data/paperStudy.js';
import { DEFAULT_RUBRIC } from '../data/rubric.js';
import { chatReview, isConfirmed, paperChats, paperValue, scoresFrom } from '../state/paperStore.js';
import { isNoneAnswer } from './classInsights.js';
import { chatPart, mean, spearman } from './paperAnalysis.js';
import { random } from './paperScoreStats.js';
import { correlation, mannWhitney } from './paperSurveyStats.js';
import { containment } from './textMatch.js';

const EPS = 1e-9;
const round = (v) => Math.round(v * 1e9) / 1e9;
const total = (scores) => (scores ? round(DEFAULT_RUBRIC.reduce((s, c) => s + Number(scores[c.id]), 0)) : null);
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());
const sum = (list) => list.reduce((s, x) => s + x, 0);
const known = (list) => list.filter((v) => v != null && Number.isFinite(v));
const text = (item) => String(item ? paperValue(item.id, 'proof') ?? '' : '').replace(/\[(\?|지움|판독 불가)\]/g, '').trim();

/** 반영 비율(칸, 한 칸은 10%)로 나눈 세 유형. 학생이 어느 한쪽으로 몰리는지 보려고 가운데를 좁게 잡았다 */
export const RATIO_TYPES = [
  { id: 'low', label: 'AI 답을 많이 씀', range: '나 30% 이하', test: (v) => v <= 3 + EPS, tone: 2 },
  { id: 'mid', label: '반반 섞음', range: '나 35~65%', test: (v) => v > 3 + EPS && v < 7 - EPS, tone: 3 },
  { id: 'high', label: '내 답을 많이 씀', range: '나 70% 이상', test: (v) => v >= 7 - EPS, tone: 5 },
];
export const ratioType = (mine) => RATIO_TYPES.find((t) => t.test(mine));

// ── 증명 단위 자료 ──
/** 반영 비율을 알 수 있는 3차시 증명마다 한 줄. ok(id): 쓸 수 있는 답인지(확인한 답만 쓰기) */
export function reflectRows(items, source, ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  return items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const mine = paperValue(i.id, 'mine');
    if (mine == null) return [];
    const first = at.get(`${i.code}-w1-${i.prop}`);
    const ai = at.get(`${i.code}-w2-${i.prop}`);
    const score = (x) => (x ? total(scoresFrom(x.id, source)) : null);
    const [s1, s2, s3] = [score(first), score(ai), score(i)];
    const [p1, p2, p3] = [text(first), text(ai), text(i)];
    const own = p1 && p3 ? containment(p3, p1) : null;
    const aiOverlap = p2 && p3 ? containment(p3, p2) : null;
    return [{
      id: i.id, code: i.code, klass: Number(i.class), prop: i.prop, mine, pct: mine * 10, type: ratioType(mine).id, style: paperValue(i.id, 'markStyle') ?? null, confirmed: isConfirmed(i.id),
      s1, s2, s3, improve: s1 != null && s3 != null ? s3 - s1 : null, toAi: s2 != null && s3 != null ? s3 - s2 : null,
      own, ai: aiOverlap, diff: own != null && aiOverlap != null ? own - aiOverlap : null,
    }];
  });
}

/** 학생마다 평균 */
export const studentRows = (rows) => [...groupBy(rows, (r) => r.code)].map(([code, own]) => ({
  code,
  klass: own[0].klass,
  n: own.length,
  pct: mean(own.map((r) => r.pct)),
  s1: mean(known(own.map((r) => r.s1))),
  s2: mean(known(own.map((r) => r.s2))),
  s3: mean(known(own.map((r) => r.s3))),
  improve: mean(known(own.map((r) => r.improve))),
  toAi: mean(known(own.map((r) => r.toAi))),
  diff: mean(known(own.map((r) => r.diff))),
  own: mean(known(own.map((r) => r.own))),
  ai: mean(known(own.map((r) => r.ai))),
})).sort((a, b) => a.code.localeCompare(b.code));

// ── 1. 반영 비율의 분포 ──
export function ratioOverview(items, rows, students) {
  const stage3 = items.filter((i) => i.stage === 3);
  const share = (list) => RATIO_TYPES.map((t) => list.filter((r) => r.type === t.id).length);
  const row = (label, list) => {
    const counts = share(list);
    const per = studentRows(list);
    return { label, n: list.length, students: per.length, counts, shares: counts.map((c) => (list.length ? c / list.length : 0)), mean: per.length ? mean(per.map((s) => s.pct)) : null };
  };
  return {
    asked: stage3.length,
    marked: rows.length,
    confirmed: rows.filter((r) => r.confirmed).length,
    mean: mean(students.map((s) => s.pct)),
    bins: Array.from({ length: 11 }, (_, k) => rows.filter((r) => Math.floor(r.mine) === k).length),
    all: row('전체', rows),
    byProp: [1, 2, 3].map((p) => row(`명제 ${p}`, rows.filter((r) => r.prop === p))),
    byClass: [9, 10].map((k) => row(`${k}반`, rows.filter((r) => r.klass === k))),
    styles: MARK_STYLES.map((s) => ({ ...s, count: stage3.filter((i) => paperValue(i.id, 'markStyle') === s.id).length })),
    unmarked: stage3.length - rows.length,
    extremes: rows.length ? rows.filter((r) => r.mine >= 9 || r.mine <= 1).length / rows.length : null,
    middle: rows.length ? rows.filter((r) => r.type === 'mid').length / rows.length : null,
  };
}

// ── 2. 반영 비율과 점수 ──
/** 처음 점수를 같게 본 순위 상관: 세 변수의 쌍별 순위 상관으로 구한다. 학생이 10명보다 적으면 null */
export function partialCorrelation(triples) {
  const n = triples.length;
  if (n < 10) return { n, rho: null, lo: null, hi: null };
  const r = (a, b) => spearman(triples.map((t) => [t[a], t[b]]));
  const [xy, xz, yz] = [r(0, 1), r(0, 2), r(1, 2)];
  if ([xy, xz, yz].some((v) => v == null) || Math.abs(xz) >= 1 - EPS || Math.abs(yz) >= 1 - EPS) return { n, rho: null, lo: null, hi: null };
  const rho = (xy - xz * yz) / Math.sqrt((1 - xz * xz) * (1 - yz * yz));
  if (Math.abs(rho) >= 1 - EPS) return { n, rho, lo: rho, hi: rho };
  const half = 1.96 / Math.sqrt(n - 4);
  return { n, rho, lo: Math.tanh(Math.atanh(rho) - half), hi: Math.tanh(Math.atanh(rho) + half) };
}

export function effects(rows, students) {
  const groups = RATIO_TYPES.map((t) => {
    const own = rows.filter((r) => r.type === t.id);
    const both = own.filter((r) => r.s1 != null && r.s2 != null && r.s3 != null);
    return {
      ...t,
      n: own.length,
      graded: both.length,
      students: new Set(both.map((r) => r.code)).size,
      v: { 1: mean(both.map((r) => r.s1)), 2: mean(both.map((r) => r.s2)), 3: mean(both.map((r) => r.s3)) },
      improve: mean(both.map((r) => r.improve)),
      toAi: mean(both.map((r) => r.toAi)),
    };
  });
  const link = (key, label, ask) => ({ label, ask, c: correlation(students.filter((s) => s[key] != null).map((s) => ({ x: s.pct, y: s[key] }))) });
  const withScores = students.filter((s) => s.s1 != null && s.s3 != null);
  const partial = partialCorrelation(withScores.map((s) => [s.pct, s.s3, s.s1]));
  return {
    groups,
    links: [
      link('improve', '반영 비율 × 점수 향상(최종 − 1차시)', '내 답을 많이 쓸수록 점수가 더 올랐나'),
      link('s3', '반영 비율 × 최종 점수', '내 답을 많이 쓸수록 최종 점수가 높은가'),
      link('s1', '반영 비율 × 1차시 점수', '처음에 잘 쓴 학생이 내 답을 더 많이 썼나'),
      link('toAi', '반영 비율 × (최종 − AI 증명 점수)', '내 답을 많이 쓸수록 최종이 AI 증명보다 높은가'),
      { label: '반영 비율 × 최종 점수 (처음 점수를 같게 보고)', ask: '1차시 점수의 영향을 뺀 관계', c: partial },
    ],
    points: rows.filter((r) => r.improve != null).map((r) => ({ x: r.mine, y: r.improve, label: `${r.code} 명제 ${r.prop}` })),
  };
}

// ── 3. 표시한 비율과 실제 글 ──
export function match(rows, students) {
  const own = rows.filter((r) => r.diff != null);
  const groups = RATIO_TYPES.map((t) => {
    const list = own.filter((r) => r.type === t.id);
    return { ...t, n: list.length, own: mean(list.map((r) => r.own)), ai: mean(list.map((r) => r.ai)), diff: mean(list.map((r) => r.diff)) };
  });
  const over = own.filter((r) => r.mine >= 7 - EPS && r.diff < -0.2).sort((a, b) => a.diff - b.diff);
  const under = own.filter((r) => r.mine <= 3 + EPS && r.diff > 0.2).sort((a, b) => b.diff - a.diff);
  return {
    n: own.length,
    groups,
    link: correlation(students.filter((s) => s.diff != null).map((s) => ({ x: s.pct, y: s.diff }))),
    linkOwn: correlation(students.filter((s) => s.own != null).map((s) => ({ x: s.pct, y: s.own }))),
    linkAi: correlation(students.filter((s) => s.ai != null).map((s) => ({ x: s.pct, y: s.ai }))),
    over,
    under,
  };
}

// ── 4. 스스로 찾은 보완할 점 ──
const PAIRED = DEFAULT_RUBRIC.filter((c) => c.pair);
/** 3차시에 체크한 보완할 점과 1차시 채점 결과(체크가 있고 1차시 증명을 쓴 것만). "찾지 못했다"만 고른 답은 체크 없음으로 센다 */
export function diagnosis(items, source, ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const rows = items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const first = at.get(`${i.code}-w1-${i.prop}`);
    const checks = paperValue(i.id, 'checks') ?? [];
    const scores = first && scoresFrom(first.id, source);
    if (!scores || !checks.length || !text(first)) return [];
    const picked = PAIRED.filter((c) => checks.includes(c.pair));
    const lacks = PAIRED.filter((c) => scores[c.id] < c.max - EPS);
    return [{ id: i.id, code: i.code, checks, scores, none: checks.includes('none'), checked: picked.length, lacking: lacks.length, first: total(scores) }];
  });
  const by = PAIRED.map((c) => {
    const lack = (r) => r.scores[c.id] < c.max - EPS;
    const count = (checked, lacking) => rows.filter((r) => r.checks.includes(c.pair) === checked && lack(r) === lacking).length;
    const [both, missed, extra, neither] = [count(true, true), count(false, true), count(true, false), count(false, false)];
    return {
      id: c.id, title: c.title, check: PAPER_CHECKS.find((x) => x.id === c.pair)?.label ?? c.pair, both, missed, extra, neither,
      recall: both + missed ? both / (both + missed) : null, precision: both + extra ? both / (both + extra) : null,
    };
  });
  const cells = ['both', 'missed', 'extra', 'neither'].map((k) => sum(by.map((x) => x[k])));
  const none = rows.filter((r) => r.none);
  const found = rows.filter((r) => !r.none);
  // 학생마다 체크한 기준 수(pct 자리)와 실제로 부족했던 기준 수(s1 자리)의 평균
  const students = studentRows(rows.map((r) => ({ code: r.code, klass: 0, pct: r.checked, s1: r.lacking, s2: null, s3: null, improve: null, toAi: null, diff: null, own: null, ai: null })));
  return {
    n: rows.length,
    students: new Set(rows.map((r) => r.code)).size,
    by,
    all: { both: cells[0], missed: cells[1], extra: cells[2], neither: cells[3], recall: cells[0] + cells[1] ? cells[0] / (cells[0] + cells[1]) : null, precision: cells[0] + cells[2] ? cells[0] / (cells[0] + cells[2]) : null, accuracy: sum(cells) ? (cells[0] + cells[3]) / sum(cells) : null },
    none: { n: none.length, share: rows.length ? none.length / rows.length : null, blind: none.filter((r) => r.lacking > 0).length, first: mean(none.map((r) => r.first)), lacking: mean(none.map((r) => r.lacking)) },
    found: { n: found.length, first: mean(found.map((r) => r.first)), lacking: mean(found.map((r) => r.lacking)), checked: mean(found.map((r) => r.checked)) },
    link: correlation(students.map((s) => ({ x: s.pct, y: s.s1 }))),
  };
}

// ── 5. AI 증명의 부족한 점 ──
export function aiFlaws(items, source, ok = () => true) {
  const at = new Map(items.map((i) => [i.id, i]));
  const rows = items.filter((i) => i.stage === 3 && ok(i.id)).flatMap((i) => {
    const note = String(paperValue(i.id, 'aiFix') ?? '').trim();
    const ai = at.get(`${i.code}-w2-${i.prop}`);
    const scores = ai && scoresFrom(ai.id, source);
    if (!note || !scores) return [];
    const lacks = DEFAULT_RUBRIC.filter((c) => scores[c.id] < c.max - EPS);
    return [{ id: i.id, code: i.code, prop: i.prop, wrote: !isNoneAnswer(note), flawed: lacks.length > 0, score: total(scores) }];
  });
  const cell = (flawed) => {
    const own = rows.filter((r) => r.flawed === flawed);
    return { n: own.length, k: own.filter((r) => r.wrote).length };
  };
  const answered = items.filter((i) => i.stage === 3 && ok(i.id) && String(paperValue(i.id, 'aiFix') ?? '').trim());
  return {
    n: rows.length,
    answered: answered.length,
    wrote: answered.filter((i) => !isNoneAnswer(paperValue(i.id, 'aiFix'))).length,
    flawed: cell(true),
    perfect: cell(false),
  };
}

// ── 6. AI 대화 ──
const STUDENT_TAGS = DEFAULT_CHAT_TAGS.filter((t) => t.scope === 'student');
export const CHAT_TAGS = [...STUDENT_TAGS, ...DEFAULT_CHAT_TAGS.filter((t) => t.scope !== 'student')];

/** 이 대화의 명제에서 쓰인 태그 */
export function chatTags(chat, prop) {
  const r = chatReview(chat.id);
  const own = new Set(r.whole?.[prop] ?? []);
  chatPart(chat, prop).forEach((m) => (r.tags?.[m.i] ?? []).forEach((t) => own.add(t)));
  return own;
}

export function bootDiff(a, b, times = 5000) {
  if (a.length < 3 || b.length < 3) return { lo: null, hi: null };
  const next = random(20261206);
  const out = new Float64Array(times);
  for (let k = 0; k < times; k += 1) {
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < a.length; i += 1) sa += a[Math.floor(next() * a.length)];
    for (let i = 0; i < b.length; i += 1) sb += b[Math.floor(next() * b.length)];
    out[k] = sa / a.length - sb / b.length;
  }
  out.sort();
  return { lo: out[Math.floor(times * 0.025) - 1], hi: out[Math.ceil(times * 0.975) - 1] };
}

export const OUTCOMES = [
  { key: 'pct', label: '나의 답변 비율', unit: '%p', digits: 0 },
  { key: 'improve', label: '점수 향상(최종 − 1차시)', unit: '점', digits: 1 },
  { key: 's3', label: '최종 점수', unit: '점', digits: 1 },
];

/** 선생님이 확인을 끝낸 대화로, 태그가 있는 학생과 없는 학생을 견준다. 학생 단위(반영 비율은 학생의 평균) */
export function chatAnalysis(chats, rows, students, items, props = [1, 2, 3]) {
  const bySt = new Map(students.map((s) => [s.code, s]));
  const done = chats.filter((c) => chatReview(c.id).doneAt);
  const per = done.map((c) => {
    const own = props.filter((p) => items.some((i) => i.id === `${c.id}-w2-${p}`));
    const tags = new Set(own.flatMap((p) => [...chatTags(c, p)]));
    return { code: c.id, klass: Number(c.class), turns: c.messages.filter((m) => m.role === 'student').length, tags, st: bySt.get(c.id) ?? null };
  });
  const tagRows = CHAT_TAGS.map((t) => {
    const withTag = per.filter((x) => x.tags.has(t.id));
    const without = per.filter((x) => !x.tags.has(t.id));
    const outcomes = OUTCOMES.map((o) => {
      const a = known(withTag.map((x) => x.st?.[o.key]));
      const b = known(without.map((x) => x.st?.[o.key]));
      const diff = a.length && b.length ? mean(a) - mean(b) : null;
      return { ...o, na: a.length, nb: b.length, diff, mean: [a.length ? mean(a) : null, b.length ? mean(b) : null], ...bootDiff(a, b), p: mannWhitney(a, b)?.p ?? null };
    });
    return { ...t, n: withTag.length, none: without.length, outcomes };
  });
  const turnLinks = OUTCOMES.map((o) => ({ ...o, c: correlation(per.filter((x) => x.st?.[o.key] != null).map((x) => ({ x: x.turns, y: x.st[o.key] }))) }));
  // 옮겨 적은 방법(명제마다): 2차시 점수, 최종 점수, 반영 비율
  const copies = [];
  done.forEach((c) => props.forEach((p) => {
    const kind = chatReview(c.id).copy?.[p];
    const row = rows.find((r) => r.code === c.id && r.prop === p);
    if (kind) copies.push({ kind, row });
  }));
  const copyRows = COPY_OPTIONS.map((o) => {
    const own = copies.filter((x) => x.kind === o.id);
    const r = own.map((x) => x.row).filter(Boolean);
    return { ...o, n: own.length, pct: mean(r.map((x) => x.pct)), s2: mean(known(r.map((x) => x.s2))), s3: mean(known(r.map((x) => x.s3))), improve: mean(known(r.map((x) => x.improve))), toAi: mean(known(r.map((x) => x.toAi))) };
  });
  const notes = chats.map((c) => ({ code: c.id, note: String(chatReview(c.id).note ?? '').trim() })).filter((x) => x.note).sort((a, b) => a.code.localeCompare(b.code));
  // AI 답에 오류가 있었다고 태그한 명제에서 학생이 오류를 짚었는가, 그리고 "AI 증명에서 보완할 점"에 썼는가
  const errors = done.flatMap((c) => props.filter((p) => chatTags(c, p).has('ai-error')).map((p) => ({ code: c.id, prop: p, pointed: chatTags(c, p).has('point-error'), id: `${c.id}-w3-${p}` })));
  const wrote = (e) => {
    const note = String(paperValue(e.id, 'aiFix') ?? '').trim();
    return note ? !isNoneAnswer(note) : null;
  };
  return {
    chats: chats.length,
    done: done.length,
    turns: { median: median(per.map((x) => x.turns)), links: turnLinks },
    tagRows,
    copyRows,
    copyN: copies.length,
    notes,
    errors: { n: errors.length, pointed: errors.filter((e) => e.pointed).length, known: errors.filter((e) => wrote(e) != null).length, wroteFix: errors.filter((e) => wrote(e)).length },
    per,
  };
}
function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
}

// ── 7. 믿을 수 있나 ──
export function robustness(items, source) {
  const mk = (filter, okf) => {
    const rows = reflectRows(items.filter(filter), source, okf);
    const st = studentRows(rows);
    return { rows, students: st, c: correlation(st.filter((s) => s.improve != null).map((s) => ({ x: s.pct, y: s.improve }))) };
  };
  const everything = mk(() => true, () => true);
  const confirmed = mk(() => true, (id) => isConfirmed(id));
  return {
    sets: [
      { id: 'all', label: '확인하지 않은 판독까지 모두', ...everything },
      { id: 'confirmed', label: '확인한 답만', ...confirmed },
      { id: 'c9', label: '9반', ...mk((i) => Number(i.class) === 9, () => true) },
      { id: 'c10', label: '10반', ...mk((i) => Number(i.class) === 10, () => true) },
    ].map((s) => ({ ...s, mean: s.students.length ? mean(s.students.map((x) => x.pct)) : null })),
  };
}
