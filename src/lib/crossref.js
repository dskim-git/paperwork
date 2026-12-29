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

/**
 * OpenAlex는 초록을 글이 아니라 "낱말 → 놓인 자리들"(abstract_inverted_index)로 준다. 자리순으로 다시 잇는다.
 * 출판사 사이트가 열리지 않을 때 후보 화면의 "초록 불러오기"가 쓴다.
 */
export function abstractFromInvertedIndex(index) {
  if (!index || typeof index !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(index)) for (const at of positions ?? []) words[at] = word;
  return cleanAbstract(words.filter((w) => w != null).join(' '));
}

/**
 * OpenAlex 작품의 locations에서 누구나 열 수 있는 사본을 고른다. [{ label, href, pdf }], 많아야 넷.
 * 저장소(대학, arXiv, figshare 등)의 사본이 있으면 출판사 사이트가 내려가도 본문을 읽을 수 있다.
 * doi.org 주소는 뺀다(카드에 이미 DOI 링크가 있다). 같은 주소는 한 번만. 저장소 사본을 앞에 둔다.
 */
export function openCopies(locations) {
  const seen = new Set();
  const copies = [];
  for (const loc of locations ?? []) {
    if (!loc?.is_oa) continue;
    const href = loc.pdf_url || loc.landing_page_url;
    let host = '';
    try {
      const url = new URL(href);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue; // 바깥에서 온 주소를 링크로 쓰므로 웹 주소만
      host = url.host.replace(/^www\./, '');
    } catch { continue; }
    if (/(^|\.)doi\.org$/.test(host) || seen.has(href)) continue;
    seen.add(href);
    copies.push({ label: host, href, pdf: Boolean(loc.pdf_url), repository: loc.source?.type === 'repository' });
  }
  return copies.sort((a, b) => Number(b.repository) - Number(a.repository)).slice(0, 4).map(({ repository, ...copy }) => copy);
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
