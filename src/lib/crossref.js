/**
 * DOI 등록 기관이 주는 서지(JSON)를 이 앱의 논문 모양으로. (docs/앱-청사진.md 9절 6단계 "DOI로 서지 채우기")
 *
 * Crossref(학술지 대부분, KCI·DBpia의 한국 DOI 포함)와 DataCite(arXiv 일부, 데이터, 학위논문)의 모양이 다르다.
 * 둘 다 여기서 같은 조각으로 바꾼다. 가져오는 일(fetch)은 data/doi-lookup.js. 순수 모듈이라 node --test로 검사한다.
 *
 * 채울 때는 "빈 칸만"이 기본이다. AI 서지 채우기와 같은 원칙: 채우기만 하고 저장은 사람이 누른다.
 */

import { normalizeDoi } from './doi.js';

const HANGUL = /[가-힣]/;

function first(value) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function guessLanguage(explicit, title) {
  const lang = String(explicit ?? '').toLowerCase().slice(0, 2);
  if (lang === 'ko') return 'ko';
  if (lang === 'en') return 'en';
  return HANGUL.test(title) ? 'ko' : 'en';
}

/** 한글 이름은 family에 전체를 두고 given은 비운다(이 앱의 저자 규칙). */
function person(family, given, whole) {
  const f = String(family ?? '').trim();
  const g = String(given ?? '').trim();
  if (f && HANGUL.test(f)) return { family: `${f}${g}` };
  if (f) return g ? { family: f, given: g } : { family: f };
  const w = String(whole ?? '').trim();
  if (!w) return null;
  if (HANGUL.test(w)) return { family: w.replace(/\s+/g, '') };
  // "Kim, Dae Soo" 꼴이면 가른다. 아니면 통째로.
  const m = w.match(/^([^,]+),\s*(.+)$/);
  return m ? { family: m[1].trim(), given: m[2].trim() } : { family: w };
}

/** Crossref 초록은 JATS XML(<jats:p>…)이다. 태그를 떼고, 앞머리의 "Abstract" 제목도 뗀다. */
function cleanAbstract(xml) {
  return String(xml ?? '').replace(/<jats:title>[^<]*<\/jats:title>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/^Abstract\s*/i, '').trim();
}

/** Crossref `GET /works/{doi}`의 message. */
export function paperFromCrossref(message) {
  const m = message ?? {};
  const title = [first(m.title), first(m.subtitle)].filter(Boolean).join(': ').trim();
  const dateParts = (m.issued ?? m['published-print'] ?? m['published-online'] ?? m.created)?.['date-parts']?.[0] ?? [];
  const year = Number(dateParts[0]) || null;
  const type = String(m.type ?? '');
  const container = first(m['container-title']);
  const journal = container || (type === 'dissertation' || type === 'book' || type === 'monograph' || type === 'report' ? String(m.publisher ?? '') : '');
  const language = guessLanguage(m.language, title);
  return {
    title,
    authors: (m.author ?? []).map((a) => person(a.family, a.given, a.name)).filter(Boolean),
    year,
    journal,
    volume: String(m.volume ?? ''),
    issue: String(m.issue ?? ''),
    pages: String(m.page ?? '').replace(/–/g, '-'),
    doi: normalizeDoi(m.DOI),
    url: m.URL && !m.DOI ? String(m.URL) : '',
    language,
    origin: language === 'ko' ? 'domestic' : 'foreign',
    isPreprint: type === 'posted-content' || String(m.subtype ?? '') === 'preprint',
    abstract: cleanAbstract(m.abstract),
    source: 'Crossref',
  };
}

/** DataCite `GET /dois/{doi}`의 data.attributes. */
export function paperFromDatacite(attributes) {
  const a = attributes ?? {};
  const title = String(a.titles?.[0]?.title ?? '').trim();
  const c = a.container ?? {};
  const pages = c.firstPage ? `${c.firstPage}${c.lastPage ? `-${c.lastPage}` : ''}` : '';
  const language = guessLanguage(a.language, title);
  const general = String(a.types?.resourceTypeGeneral ?? '');
  return {
    title,
    authors: (a.creators ?? []).map((p) => person(p.familyName, p.givenName, p.name)).filter(Boolean),
    year: Number(a.publicationYear) || null,
    journal: String(c.title ?? a.publisher ?? ''),
    volume: String(c.volume ?? ''),
    issue: String(c.issue ?? ''),
    pages,
    doi: normalizeDoi(a.doi),
    url: '',
    language,
    origin: language === 'ko' ? 'domestic' : 'foreign',
    isPreprint: general === 'Preprint' || String(a.types?.resourceType ?? '').toLowerCase().includes('preprint'),
    abstract: String((a.descriptions ?? []).find((d) => d.descriptionType === 'Abstract')?.description ?? '').trim(),
    source: 'DataCite',
  };
}

/** 가져온 조각 가운데 값이 있는 것. 폼에 넣을 칸만 남긴다. */
const FILL_KEYS = ['title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'url', 'language', 'origin', 'isPreprint', 'abstract'];
const FILL_LABEL = { title: '제목', authors: '저자', year: '연도', journal: '학술지', volume: '권', issue: '호', pages: '쪽', doi: 'DOI', url: '주소', language: '원문 언어', origin: '국내·국외', isPreprint: '심사 전 원고', abstract: '초록' };

function isEmpty(value) {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'boolean') return value === false;
  return String(value).trim() === '';
}

function same(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * 지금 폼의 값(current)에 가져온 것(fetched)을 포갠다.
 * overwrite가 아니면 빈 칸만 채운다. 언어·국내외 같은 기본값 칸은 "제목이 비어 있을 때만" 바꾼다(기본값은 늘 차 있으므로).
 * 돌려주는 것: { values: 넣을 칸들, filled: 채운 칸 이름, kept: 값이 달라 두어 둔 칸 이름 }
 */
export function mergeFetched(current, fetched, { overwrite = false } = {}) {
  const values = {};
  const filled = [];
  const kept = [];
  const freshPaper = isEmpty(current.title);
  for (const key of FILL_KEYS) {
    const next = fetched[key];
    if (isEmpty(next)) continue;
    const now = current[key];
    const defaultsKey = key === 'language' || key === 'origin';
    const canFill = overwrite || isEmpty(now) || (defaultsKey && freshPaper);
    if (same(now, next)) continue;
    if (canFill) { values[key] = next; filled.push(key); } else kept.push(key);
  }
  return { values, filled, kept };
}

export function labelKeys(keys) {
  return keys.map((k) => FILL_LABEL[k] ?? k).join(', ');
}
