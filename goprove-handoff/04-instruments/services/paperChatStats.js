// 수기 연구의 AI 대화 분석 (관리자만, 2026-12-06 사용자 요청)
// 2차시에 학생이 MIZOU와 나눈 대화(이름을 지움)와 선생님이 확인한 태그·옮겨 적은 방법·메모를 센다. 화면에서 계산만 하고 저장하거나 보내지 않는다.
// - 학생이 보낸 말의 수와 길이는 모든 대화로, 태그와 옮겨 적은 방법은 선생님이 확인을 끝낸 대화로만 센다.
// - 대화 단위(학생 한 명의 대화 전체)와 증명 단위(대화 × 명제)를 구별한다. 한 말이 여러 명제를 다루면 명제마다 센다.
// 대화의 점수·반영 비율과의 관계는 "반영 비율과 자기 진단" 탭에 있다.

import { COPY_OPTIONS } from '../data/paperStudy.js';
import { chatReview, paperItem, paperValue } from '../state/paperStore.js';
import { isNoneAnswer } from './classInsights.js';
import { chatPart, copyMatch, mean } from './paperAnalysis.js';
import { textLength } from './paperOpenStats.js';
import { CHAT_TAGS, chatTags } from './paperReflectStats.js';

const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
};
const known = (list) => list.filter((v) => v != null && Number.isFinite(v));
export const PROPS = [1, 2, 3];
export const TURN_BINS = [[1, 2], [3, 3], [4, 4], [5, 5], [6, 8], [9, 999]].map(([lo, hi]) => ({ lo, hi, label: hi === 999 ? `${lo}+` : lo === hi ? String(lo) : `${lo}~${hi}` }));
export const MESSAGE_LENGTH_BINS = [
  { id: 'm1', label: '10자 이하', test: (n) => n <= 10, tone: 2 },
  { id: 'm2', label: '11~30자', test: (n) => n > 10 && n <= 30, tone: 3 },
  { id: 'm3', label: '31~80자', test: (n) => n > 30 && n <= 80, tone: 4 },
  { id: 'm4', label: '81자 이상', test: (n) => n > 80, tone: 5 },
];
const STUDENT_TAGS = CHAT_TAGS.filter((t) => t.scope === 'student');

/** 대화 한 개의 요약 */
function chatRow(chat, items, props) {
  const r = chatReview(chat.id);
  const messages = chat.messages.map((m, i) => ({ ...m, i }));
  const student = messages.filter((m) => m.role === 'student');
  const ai = messages.filter((m) => m.role !== 'student');
  const units = props.filter((p) => paperItem(`${chat.id}-w2-${p}`)).map((prop) => {
    const part = chatPart(chat, prop);
    const tags = chatTags(chat, prop);
    const match = copyMatch(chat, prop);
    const note = String(paperValue(`${chat.id}-w3-${prop}`, 'aiFix') ?? '').trim();
    return { prop, turns: part.filter((m) => m.role === 'student').length, aiTurns: part.filter((m) => m.role !== 'student').length, tags, copy: r.copy?.[prop] ?? null, match: match?.match ?? null, length: match?.length ?? null, wroteFix: note ? !isNoneAnswer(note) : null };
  });
  const done = Boolean(r.doneAt);
  const messageTags = new Set([...Object.values(r.tags ?? {}).flat(), ...Object.values(r.whole ?? {}).flat()]);
  return {
    code: chat.id,
    klass: Number(chat.class),
    done,
    turns: student.length,
    aiTurns: ai.length,
    studentLens: student.map((m) => textLength(m.text)),
    aiLens: ai.map((m) => textLength(m.text)),
    breaks: chat.breaks.length,
    unresolved: done ? 0 : chat.unsure.filter((i) => !r.props?.[i]).length,
    note: String(r.note ?? '').trim(),
    tags: messageTags,
    studentTagCounts: Object.fromEntries(STUDENT_TAGS.map((t) => [t.id, student.filter((m) => (r.tags?.[m.i] ?? []).includes(t.id)).length])),
    units,
  };
}

export function chatDash(chats, items, props = PROPS) {
  const rows = chats.map((c) => chatRow(c, items, props));
  const done = rows.filter((r) => r.done);
  const units = done.flatMap((r) => r.units.map((u) => ({ ...u, code: r.code })));
  const lens = rows.flatMap((r) => r.studentLens);
  const aiLens = rows.flatMap((r) => r.aiLens);
  const turns = rows.map((r) => r.turns);
  const studentMsgsDone = done.reduce((s, r) => s + r.turns, 0);

  // 태그: 대화 단위(어느 명제에서든 붙음), 증명 단위
  const tagRows = CHAT_TAGS.map((t) => ({
    ...t,
    chats: done.filter((r) => r.tags.has(t.id)).length,
    units: units.filter((u) => u.tags.has(t.id)).length,
    byProp: props.map((p) => ({ prop: p, n: units.filter((u) => u.prop === p).length, k: units.filter((u) => u.prop === p && u.tags.has(t.id)).length })),
    messages: t.scope === 'student' ? done.reduce((s, r) => s + (r.studentTagCounts[t.id] ?? 0), 0) : null,
  }));
  const pairs = new Map();
  done.forEach((r) => {
    const own = STUDENT_TAGS.map((t) => t.id).filter((id) => r.tags.has(id)).sort();
    for (let i = 0; i < own.length; i += 1) for (let j = i + 1; j < own.length; j += 1) pairs.set(`${own[i]}|${own[j]}`, (pairs.get(`${own[i]}|${own[j]}`) ?? 0) + 1);
  });

  // AI 답의 오류와 학생의 반응(증명 단위)
  const withErr = units.filter((u) => u.tags.has('ai-error'));
  const noErr = units.filter((u) => !u.tags.has('ai-error'));
  const cell = (list, test) => ({ n: list.length, k: list.filter(test).length });
  const errors = {
    units: units.length,
    err: withErr.length,
    byProp: props.map((p) => ({ prop: p, n: units.filter((u) => u.prop === p).length, k: withErr.filter((u) => u.prop === p).length })),
    pointed: { err: cell(withErr, (u) => u.tags.has('point-error')), none: cell(noErr, (u) => u.tags.has('point-error')) },
    led: { err: cell(withErr, (u) => u.tags.has('led-by-ai')), none: cell(noErr, (u) => u.tags.has('led-by-ai')) },
    wroteFix: { err: cell(withErr.filter((u) => u.wroteFix != null), (u) => u.wroteFix), none: cell(noErr.filter((u) => u.wroteFix != null), (u) => u.wroteFix) },
  };

  // 옮겨 적은 방법과 AI 답 겹침(연구자가 고른 방법이 겹침 정도와 맞는지)
  const copy = COPY_OPTIONS.map((o) => {
    const own = units.filter((u) => u.copy === o.id);
    return { ...o, n: own.length, match: mean(known(own.map((u) => u.match))), length: mean(known(own.map((u) => u.length))), matched: known(own.map((u) => u.match)).length };
  });

  const byProp = props.map((p) => {
    const own = rows.flatMap((r) => r.units.filter((u) => u.prop === p));
    return { prop: p, n: own.length, turns: mean(own.map((u) => u.turns)), aiTurns: mean(own.map((u) => u.aiTurns)) };
  });

  const byClass = [9, 10].map((k) => {
    const own = rows.filter((r) => r.klass === k);
    const doneOwn = own.filter((r) => r.done);
    return { klass: k, n: own.length, done: doneOwn.length, turns: median(own.map((r) => r.turns)), long: own.flatMap((r) => r.studentLens).filter((n) => n > 30).length, msgs: own.reduce((s, r) => s + r.turns, 0), tagged: doneOwn.filter((r) => STUDENT_TAGS.some((t) => r.tags.has(t.id))).length };
  });

  return {
    rows,
    n: rows.length,
    done: done.length,
    unresolved: rows.reduce((s, r) => s + r.unresolved, 0),
    breaks: rows.reduce((s, r) => s + r.breaks, 0),
    turns: { total: turns.reduce((s, v) => s + v, 0), median: median(turns), mean: mean(turns), bins: TURN_BINS.map((b) => ({ ...b, count: turns.filter((n) => n >= b.lo && n <= b.hi).length })), max: turns.length ? Math.max(...turns) : null },
    lengths: { n: lens.length, median: median(lens), aiMedian: median(aiLens), bins: MESSAGE_LENGTH_BINS.map((b) => lens.filter(b.test).length), longest: lens.length ? Math.max(...lens) : null },
    studentMsgsDone,
    tagRows,
    anyTag: done.filter((r) => STUDENT_TAGS.some((t) => r.tags.has(t.id))).length,
    pairs: [...pairs].map(([key, count]) => ({ ids: key.split('|'), count })).sort((a, b) => b.count - a.count).slice(0, 5),
    errors,
    copy,
    copyN: copy.reduce((s, c) => s + c.n, 0),
    byProp,
    byClass,
    notes: rows.filter((r) => r.note).sort((a, b) => a.code.localeCompare(b.code)).map((r) => ({ code: r.code, note: r.note })),
  };
}
