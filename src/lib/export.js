/**
 * 내보내기의 글 만들기. (docs/앱-청사진.md 3.6절, 6.5절)
 *
 * 화면은 자료를 모아 여기 넘기고, 여기서 Markdown·CSV·참고문헌 글·백업 JSON을 만든다.
 * 브라우저도 Firestore도 모른다. node --test로 검사한다.
 *
 * 들여오기(백업 JSON → 문서들)도 여기서 푼다. 저장은 화면이 store.saveMany로 한다.
 */

import { buildCitation, citationSortKey, isKoreanStyle } from './apa.js';
import { STANCES, sectionLabel, sortClaims } from '../data/claims.js';
import { PAPER_STATUSES, RELATIONS, labelOf } from '../data/papers.js';

// ── 표 조각 ────────────────────────────────────────────────────────────────

export function csvCell(value) {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 엑셀이 한글을 깨뜨리지 않게 BOM을 앞에 둔다. 줄 끝은 CRLF. */
export function toCsv(headers, rows) {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function mdCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n+/g, '<br>').trim();
}

export function mdTable(headers, rows) {
  const line = (cells) => `| ${cells.map(mdCell).join(' | ')} |`;
  return [line(headers), `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(line)].join('\n');
}

/** "Yoon 외 (2024)" / "Kim & Lee (2024)" 꼴. 표의 첫 칸. */
export function authorYear(paper) {
  const list = paper.authors ?? [];
  const ko = isKoreanStyle(paper);
  const name = (a) => (ko && a.given ? `${a.family}${a.given}` : a.family);
  let who;
  if (list.length === 0) who = (paper.title ?? '').slice(0, 20);
  else if (list.length === 1) who = name(list[0]);
  else if (list.length === 2) who = ko ? `${name(list[0])}, ${name(list[1])}` : `${name(list[0])} & ${name(list[1])}`;
  else who = ko ? `${name(list[0])} 외` : `${name(list[0])} et al.`;
  return `${who} (${paper.year ?? 'n.d.'})`;
}

// ── 주제별 요약표 ──────────────────────────────────────────────────────────

export const SUMMARY_HEADERS = ['주제', '저자(연도)', '제목', '연구 개요(대상·과제·설계·측정)', '핵심 결과', '한계', '내 연구와의 관계', '확인 상태'];

/** 주제마다 그 주제가 붙은 논문. 한 논문이 여러 주제에 들어갈 수 있다. 전문 읽은 것이 먼저, 그다음 저자 순. */
export function summaryByTopic(papers, topics, { topicCode = '' } = {}) {
  const chosen = topics.filter((t) => !topicCode || t.code === topicCode);
  return chosen.map((t) => {
    const mine = papers
      .filter((p) => (p.topicCodes ?? []).includes(t.code))
      .sort((a, b) => Number(b.status === 'fulltext') - Number(a.status === 'fulltext') || citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
    return { topic: t, papers: mine };
  }).filter((g) => g.papers.length > 0);
}

function summaryRow(topic, p) {
  const relation = p.relation ? `${labelOf(RELATIONS, p.relation)}${p.relationNote ? `: ${p.relationNote}` : ''}` : '';
  return [`${topic.code} ${topic.title}`, authorYear(p), p.title ?? '', p.overview ?? '', p.keyFindings ?? '', p.limitations ?? '', relation, labelOf(PAPER_STATUSES, p.status)];
}

export function summaryMarkdown(papers, topics, options = {}) {
  const groups = summaryByTopic(papers, topics, options);
  if (!groups.length) return '(해당하는 논문이 없습니다.)';
  return groups.map(({ topic, papers: list }) => [
    `### ${topic.code} ${topic.title}`,
    '',
    mdTable(SUMMARY_HEADERS.slice(1), list.map((p) => summaryRow(topic, p).slice(1))),
  ].join('\n')).join('\n\n');
}

export function summaryCsv(papers, topics, options = {}) {
  const rows = summaryByTopic(papers, topics, options).flatMap(({ topic, papers: list }) => list.map((p) => summaryRow(topic, p)));
  return toCsv(SUMMARY_HEADERS, rows);
}

// ── 참고문헌 ───────────────────────────────────────────────────────────────

/**
 * 국문(가나다)과 영문(알파벳)으로 갈라 정렬한 참고문헌 글. { korean: string[], english: string[] }
 * 기본은 전문을 읽은 논문만. 인용하지 않은 것은 참고문헌에 넣지 않는다(청사진 2.3절의 상태 원칙).
 */
export function referenceLists(papers, { onlyFulltext = true } = {}) {
  const chosen = papers.filter((p) => p.title && (!onlyFulltext || p.status === 'fulltext'));
  const sorted = [...chosen].sort((a, b) => citationSortKey(a).localeCompare(citationSortKey(b), 'ko'));
  return {
    korean: sorted.filter((p) => isKoreanStyle(p)).map((p) => buildCitation(p).text),
    english: sorted.filter((p) => !isKoreanStyle(p)).map((p) => buildCitation(p).text),
  };
}

export function referencesText(papers, options = {}) {
  const { korean, english } = referenceLists(papers, options);
  const parts = [];
  if (korean.length) parts.push(korean.join('\n\n'));
  if (english.length) parts.push(english.join('\n\n'));
  return parts.join('\n\n') || '(참고문헌에 넣을 논문이 없습니다. 전문을 읽은 논문만 넣습니다.)';
}

// ── 주장과 근거 지도 ───────────────────────────────────────────────────────

export function claimsMarkdown({ claims, evidence, papers, notes, sections }) {
  const papersById = new Map(papers.map((p) => [p.id, p]));
  const notesById = new Map(notes.map((n) => [n.id, n]));
  const ordered = sortClaims(claims, sections);
  const bySection = new Map();
  for (const c of ordered) {
    if (!bySection.has(c.section)) bySection.set(c.section, []);
    bySection.get(c.section).push(c);
  }
  const out = [];
  for (const [code, list] of bySection) {
    out.push(`## ${sectionLabel(sections.find((s) => s.code === code), sections)}`, '');
    list.forEach((c, i) => {
      out.push(`${i + 1}. ${c.kind === 'question' ? '(확인할 질문) ' : ''}${c.text}${(c.topicCodes ?? []).length ? ` _[${c.topicCodes.join(', ')}]_` : ''}`);
      const mine = evidence.filter((e) => e.claimId === c.id);
      if (!mine.length) { out.push('   - 근거 없음'); return; }
      for (const stance of STANCES) {
        for (const e of mine.filter((x) => x.stance === stance.value)) {
          const p = papersById.get(e.paperId);
          const n = e.noteId ? notesById.get(e.noteId) : null;
          const quote = n?.originalText ? ` "${n.originalText.replace(/\s+/g, ' ').trim()}"${n.locator?.page ? ` (${n.locator.page}쪽)` : ''}` : '';
          out.push(`   - ${stance.label}: ${p ? authorYear(p) : '(지워진 논문)'}${p && p.status !== 'fulltext' ? ` [${labelOf(PAPER_STATUSES, p.status)}]` : ''}${quote}${e.note ? ` — ${e.note}` : ''}`);
        }
      }
    });
    out.push('');
  }
  return out.join('\n').trim() || '(주장이 없습니다.)';
}

// ── 검색 기록 ──────────────────────────────────────────────────────────────

export const SEARCH_HEADERS = ['날짜', '찾은 곳', '검색어', '주제', '찾은 수', '고른 수', '메모'];

export function searchLogRows(logs, topics) {
  const title = (code) => { const t = topics.find((x) => x.code === code); return t ? `${t.code} ${t.title}` : (code ?? ''); };
  return [...logs]
    .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')) || (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map((l) => [l.date ?? '', l.where ?? '', l.query ?? '', title(l.topicCode), l.found ?? '', l.picked ?? '', l.note ?? '']);
}

export function searchLogMarkdown(logs, topics) {
  const rows = searchLogRows(logs, topics);
  return rows.length ? mdTable(SEARCH_HEADERS, rows) : '(검색 기록이 없습니다.)';
}

export function searchLogCsv(logs, topics) {
  return toCsv(SEARCH_HEADERS, searchLogRows(logs, topics));
}

// ── 전체 자료 백업과 들여오기 ──────────────────────────────────────────────

export const BACKUP_FORMAT = 1;

/** collections: { topics: [...], papers: [...], ... } */
export function buildBackup(collections, now = new Date()) {
  const data = {};
  const counts = {};
  for (const [name, docs] of Object.entries(collections)) {
    data[name] = docs;
    counts[name] = docs.length;
  }
  return { app: 'paperwork', format: BACKUP_FORMAT, exportedAt: now.toISOString(), counts, data };
}

/** 글을 백업 모양으로 푼다. { backup, errors } */
export function parseBackup(text, knownCollections) {
  const errors = [];
  let raw;
  try { raw = JSON.parse(text); } catch { return { backup: null, errors: ['JSON이 아닙니다. paperwork에서 내려받은 백업 파일인지 확인하세요.'] }; }
  if (!raw || raw.app !== 'paperwork' || typeof raw.data !== 'object') return { backup: null, errors: ['paperwork 백업 파일이 아닙니다.'] };
  if (Number(raw.format) > BACKUP_FORMAT) errors.push(`이 파일은 더 새 판(${raw.format})입니다. 앱을 먼저 갱신하세요.`);
  const data = {};
  for (const [name, docs] of Object.entries(raw.data)) {
    if (!knownCollections.includes(name)) { errors.push(`모르는 자료 묶음 "${name}"은 건너뜁니다.`); continue; }
    if (!Array.isArray(docs)) { errors.push(`"${name}"이 목록이 아닙니다.`); continue; }
    data[name] = docs.filter((d) => d && typeof d.id === 'string' && d.id);
    if (data[name].length !== docs.length) errors.push(`"${name}"에서 id가 없는 문서 ${docs.length - data[name].length}개를 건너뜁니다.`);
  }
  return { backup: { ...raw, data }, errors };
}

/**
 * 무엇이 새로 들어가고 무엇이 덮이는지 센다. 그리고 저장할 항목을 만든다.
 * mode 'overwrite': 같은 id는 백업 것으로 덮는다. 'missing': 없는 것만 더한다.
 */
export function planImport(backup, existingIds, mode = 'overwrite') {
  const summary = {};
  const entries = [];
  for (const [name, docs] of Object.entries(backup.data)) {
    const have = existingIds[name] ?? new Set();
    let add = 0;
    let update = 0;
    for (const d of docs) {
      if (have.has(d.id)) {
        update += 1;
        if (mode === 'overwrite') entries.push({ collection: name, data: d });
      } else {
        add += 1;
        entries.push({ collection: name, data: d });
      }
    }
    summary[name] = { add, update, skip: mode === 'overwrite' ? 0 : update };
  }
  return { summary, entries };
}
