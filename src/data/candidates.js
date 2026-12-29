/**
 * 논문 후보(Candidate)의 모양과 순수 함수. (docs/앱-청사진.md 2.7절, 3.8절)
 *
 * 후보는 "검색으로 건졌지만 아직 읽을지 정하지 않은 논문"이다. 논문(Paper)과 따로 두는 까닭은,
 * 검색이 가져온 것을 모두 논문 목록에 넣으면 읽어야 할 것과 그냥 걸린 것이 섞여 목록이 믿을 수 없게 되기 때문이다.
 * 후보 화면에서 사람이 살펴보고 "논문에 넣기"를 눌러야 논문이 된다.
 *
 * 한 후보가 여러 주제(topics)에 걸칠 수 있다. 주제마다 "왜 이 주제에 닿는가"(fit) 한 줄이 붙고,
 * 논문으로 넣을 때 그 한 줄이 논문의 topicNotes로 옮겨 가 읽기 작업대의 "이 논문에서 볼 것"이 된다.
 *
 * 여기 있는 함수는 브라우저도 Firestore도 모른다. node --test로 검사한다.
 */

import { normalizeDoi } from '../lib/doi.js';
import { emptyPaper } from './papers.js';

export const CANDIDATE_STATUSES = [
  { value: 'pending', label: '검토 전', hint: '아직 살펴보지 않았다' },
  { value: 'accepted', label: '넣음', hint: '논문 목록에 넣었다' },
  { value: 'rejected', label: '제외', hint: '이 연구에 맞지 않아 뺐다' },
];

/** 찾은 쪽이 어디까지 확인했나. 후보 카드의 꼬리표. */
export const CONFIDENCE = {
  high: { label: '서지·내용 확인', cls: 'ok' },
  medium: { label: '서지 확인', cls: '' },
  low: { label: '서지 불완전', cls: 'warn' },
};

export const CANDIDATE_KINDS = {
  journal: '학술지', thesis: '학위논문', conference: '학회', preprint: '심사 전 원고', report: '보고서', book: '책', chapter: '책의 장',
};

export function emptyCandidate() {
  return {
    title: '', titleAlt: '', authors: [], year: null, journal: '', volume: '', issue: '', pages: '', doi: null, url: '',
    language: 'en', origin: 'foreign', isPreprint: false, kind: 'journal',
    abstract: '', summary: '',
    topics: [], topicCodes: [],
    source: '', verified: 'web', confidence: 'medium', keywordsHit: [],
    status: 'pending', paperId: null, decidedAt: null, note: '', foundAt: '', logId: null,
  };
}

/** 제목을 견주기 위한 꼴. 대소문자, 문장부호, 띄어쓰기를 없앤다. */
export function normTitle(s) {
  return String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
}

/** 같은 논문인가. DOI가 같거나(둘 다 있을 때) 정규화한 제목이 같다. 제목이 너무 짧으면(8자 미만) 제목만으로는 같다고 보지 않는다. */
export function sameWork(a, b) {
  const da = String(a?.doi ?? '').toLowerCase();
  const db = String(b?.doi ?? '').toLowerCase();
  if (da && db) return da === db;
  const ta = normTitle(a?.title);
  const tb = normTitle(b?.title);
  return ta.length >= 8 && ta === tb;
}

export function findSame(list, c) {
  return list.find((x) => sameWork(x, c)) ?? null;
}

/** topics에서 topicCodes를 다시 만든다(순서 유지, 중복 제거). 둘이 어긋나면 topics가 원본이다. */
export function withTopicCodes(c) {
  const codes = [];
  for (const t of c.topics ?? []) if (t?.code && !codes.includes(t.code)) codes.push(t.code);
  return { ...c, topicCodes: codes };
}

/** 여러 주제에 걸치는가. 연구자가 모든 주제에서 검토해야 하므로 눈에 띄게 표시한다. */
export function isMultiTopic(c) {
  return (c.topics ?? []).length > 1;
}

/**
 * 지금 상태. "넣음"인데 가리키는 논문이 지워졌으면 다시 "검토 전"으로 본다(논문 리셋 뒤, 또는 논문을 손으로 지운 뒤).
 * 저장된 값을 고치지 않고 보는 쪽에서 셈한다. 화면과 셈이 같은 함수를 쓴다.
 */
export function effectiveStatus(c, papersById) {
  if (c.status === 'accepted' && !(c.paperId && papersById?.has(c.paperId))) return 'pending';
  return c.status ?? 'pending';
}

/**
 * 후보를 논문 문서로. 고른 주제(codes)만 넣고, 주제마다의 "왜 이 논문"을 topicNotes에 둔다.
 * 서지는 후보의 것을 그대로 옮긴다. 확인 상태는 "존재 확인"이고, 서지가 불완전한(low) 것은 "기억 후보"로 두어 다시 확인하게 한다.
 */
export function paperFromCandidate(c, { codes, today }) {
  const chosen = (c.topics ?? []).filter((t) => codes.includes(t.code));
  const topicNotes = {};
  for (const t of chosen) if (t.fit) topicNotes[t.code] = t.fit;
  const memo = [
    `후보에서 넣음(${today}). 찾은 곳: ${c.source || '모름'}${c.foundAt ? `, ${c.foundAt}` : ''}`,
    c.summary && `검색 결과 요약: ${c.summary}`,
    c.note && `후보 메모: ${c.note}`,
  ].filter(Boolean).join('\n');
  return {
    ...emptyPaper(),
    title: c.title ?? '',
    authors: (c.authors ?? []).filter((a) => a?.family).map((a) => (a.given ? { family: a.family, given: a.given } : { family: a.family })),
    year: Number.isInteger(c.year) ? c.year : null,
    journal: c.journal ?? '',
    volume: c.volume ?? '',
    issue: c.issue ?? '',
    pages: c.pages ?? '',
    doi: c.doi || null,
    url: c.url ?? '',
    language: c.language === 'ko' ? 'ko' : 'en',
    origin: c.origin === 'domestic' || c.language === 'ko' ? 'domestic' : 'foreign',
    isPreprint: !!c.isPreprint,
    abstract: c.abstract ?? '',
    topicCodes: chosen.map((t) => t.code),
    topicNotes,
    status: c.confidence === 'low' ? 'remembered' : 'found',
    memo,
    candidateId: c.id ?? null,
  };
}

/**
 * 이미 있는 논문에 후보의 주제를 보탠다(같은 논문을 손으로 먼저 넣었을 때). 주제 번호는 합치고,
 * topicNotes는 비어 있는 칸만 채운다. 돌려주는 것은 저장할 조각이다.
 */
export function mergeIntoPaper(paper, c, { codes }) {
  const chosen = (c.topics ?? []).filter((t) => codes.includes(t.code));
  const topicCodes = [...(paper.topicCodes ?? [])];
  for (const t of chosen) if (!topicCodes.includes(t.code)) topicCodes.push(t.code);
  const topicNotes = { ...(paper.topicNotes ?? {}) };
  for (const t of chosen) if (t.fit && !topicNotes[t.code]) topicNotes[t.code] = t.fit;
  return { id: paper.id, topicCodes, topicNotes };
}

export const CANDIDATE_SORTS = [
  { value: 'relevance', label: '이 주제에 가까운 순' },
  { value: 'year-desc', label: '최근 연도부터' },
  { value: 'year-asc', label: '오래된 연도부터' },
  { value: 'title', label: '제목순' },
];

const CONF_RANK = { high: 0, medium: 1, low: 2 };

/**
 * 조건에 맞는 후보를 골라 정렬한다. 순수 함수.
 * f: { topic, status, origin, multi, q, sort }. status는 effectiveStatus로 본다(papersById).
 * relevance: 이 주제가 첫 주제인 것 → 확인 수준 → 최근 연도.
 */
export function selectCandidates(list, f, papersById = new Map()) {
  const q = String(f.q ?? '').trim().toLowerCase();
  const out = list.filter((c) => {
    const codes = c.topicCodes ?? (c.topics ?? []).map((t) => t.code);
    if (f.topic && !codes.includes(f.topic)) return false;
    if (f.status && effectiveStatus(c, papersById) !== f.status) return false;
    if (f.origin && (c.origin ?? (c.language === 'ko' ? 'domestic' : 'foreign')) !== f.origin) return false;
    if (f.multi && !isMultiTopic(c)) return false;
    if (q) {
      const hay = [c.title, c.titleAlt, c.journal, c.summary, c.note, ...(c.authors ?? []).map((a) => `${a.family} ${a.given ?? ''}`), ...(c.topics ?? []).map((t) => t.fit)]
        .join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const yearOf = (c) => (Number.isInteger(c.year) ? c.year : null);
  const byYearDesc = (a, b) => {
    const ya = yearOf(a); const yb = yearOf(b);
    if (ya === null && yb === null) return 0;
    if (ya === null) return 1;
    if (yb === null) return -1;
    return yb - ya;
  };
  const sort = f.sort ?? 'relevance';
  if (sort === 'relevance') {
    const primary = (c) => (f.topic && (c.topics ?? [])[0]?.code === f.topic ? 0 : 1);
    out.sort((a, b) => primary(a) - primary(b) || (CONF_RANK[a.confidence] ?? 1) - (CONF_RANK[b.confidence] ?? 1) || byYearDesc(a, b) || normTitle(a.title).localeCompare(normTitle(b.title)));
  } else if (sort === 'year-desc') {
    out.sort((a, b) => byYearDesc(a, b) || normTitle(a.title).localeCompare(normTitle(b.title)));
  } else if (sort === 'year-asc') {
    out.sort((a, b) => -byYearDesc(a, b) || normTitle(a.title).localeCompare(normTitle(b.title)));
  } else {
    out.sort((a, b) => String(a.title ?? '').localeCompare(String(b.title ?? ''), 'ko'));
  }
  return out;
}

/** 주제 하나의 후보 셈. 현황판과 후보 화면의 왼쪽 목록이 쓴다. code가 비어 있으면 전체. */
export function tallyCandidates(list, code, papersById = new Map()) {
  const t = { total: 0, pending: 0, accepted: 0, rejected: 0, domestic: 0, foreign: 0, multi: 0 };
  for (const c of list) {
    const codes = c.topicCodes ?? (c.topics ?? []).map((x) => x.code);
    if (code && !codes.includes(code)) continue;
    t.total += 1;
    t[effectiveStatus(c, papersById)] += 1;
    if ((c.origin ?? (c.language === 'ko' ? 'domestic' : 'foreign')) === 'domestic') t.domestic += 1; else t.foreign += 1;
    if (isMultiTopic(c)) t.multi += 1;
  }
  return t;
}

/**
 * 손으로 적은 후보 폼을 읽는다. { candidate, errors }.
 * topics는 폼의 topicCodes 체크박스와 fit 한 줄로 만든다(모든 주제에 같은 한 줄).
 */
export function readCandidateForm(form, { parseAuthors }) {
  const errors = [];
  const text = (name) => String(form.get(name) ?? '').trim();
  const title = text('title');
  if (!title) errors.push('제목을 적어 주세요.');
  const codes = [...new Set(form.getAll('topicCodes').map(String).filter(Boolean))];
  if (!codes.length) errors.push('주제를 하나 이상 골라 주세요.');
  const yearText = text('year');
  let year = null;
  if (yearText) {
    year = Number(yearText);
    if (!Number.isInteger(year) || year < 1000 || year > 2200) { errors.push('발행 연도를 확인해 주세요.'); year = null; }
  }
  const language = text('language') === 'ko' ? 'ko' : 'en';
  const fit = text('fit');
  const doiRaw = text('doi').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim().toLowerCase();
  const candidate = withTopicCodes({
    ...emptyCandidate(),
    title,
    authors: parseAuthors(form.get('authors')),
    year,
    journal: text('journal'),
    doi: /^10\.\S+\/\S+$/.test(doiRaw) ? doiRaw : null,
    url: text('url'),
    language,
    origin: language === 'ko' ? 'domestic' : 'foreign',
    summary: text('summary'),
    topics: codes.map((code) => ({ code, fit })),
    source: text('source') || '직접 적음',
    verified: 'web',
    confidence: 'medium',
  });
  if (doiRaw && !candidate.doi) errors.push('DOI는 10.으로 시작해야 합니다.');
  return { candidate, errors };
}

/**
 * 카드 아래에 놓는 바깥 링크. [{ label, href, title }].
 *   - "원문 쪽"이 DOI 주소와 같으면 내지 않는다. 같은 곳을 두 번 여는 셈이라, 출판사가 내려가면 둘 다 막힌다.
 *   - 출판사와 상관없이 찾을 길을 늘 둔다: Google Scholar(제목), 국외는 Semantic Scholar(초록과 공개 PDF), 국내는 RISS.
 */
export function candidateLinks(c) {
  const links = [];
  const doi = normalizeDoi(c.doi);
  const title = encodeURIComponent(c.title ?? '');
  if (doi) links.push({ label: 'DOI', href: `https://doi.org/${doi}`, title: '출판사 쪽으로 갑니다. 열리지 않으면 초록이나 옆의 Scholar를 쓰세요' });
  if (c.url && !(doi && normalizeDoi(c.url) === doi)) links.push({ label: '원문 쪽', href: c.url, title: '찾은 곳의 주소' });
  if (c.title) {
    links.push({ label: 'Scholar', href: `https://scholar.google.com/scholar?q=${title}`, title: 'Google Scholar에서 제목으로 찾기. "모든 버전"에 공개 PDF가 있을 때가 많습니다' });
    if (c.language === 'ko') links.push({ label: 'RISS', href: `https://www.riss.kr/search/Search.do?queryText=${title}&searchGubun=true&colName=re_a_kor`, title: 'RISS에서 제목으로 찾기' });
    else links.push({ label: 'Semantic Scholar', href: `https://www.semanticscholar.org/search?q=${title}`, title: 'Semantic Scholar에서 제목으로 찾기. 출판사 사이트 없이 초록을 볼 수 있습니다' });
  }
  return links;
}
