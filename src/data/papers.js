/**
 * 논문 한 편의 모양과 고르는 값들. (docs/앱-청사진.md 2.3절)
 *
 * 화면이 이 정의로 입력란을 그리고, 셈도 같은 정의를 쓴다.
 * 두 곳에 적으면 한쪽만 고쳐져서 저장되지 않는 칸이 생긴다.
 */

import { parseAuthorsInput } from '../lib/authors.js';
import { doiWasRejected, normalizeDoi } from '../lib/doi.js';

/** 확인 상태. 앞으로만 간다. 청사진의 세 구분(기억 후보 / 존재 확인 / 초록·전문)을 잇는다. */
export const PAPER_STATUSES = [
  { value: 'remembered', label: '기억 후보', hint: '제목, 연도, 학술지를 다시 확인해야 한다' },
  { value: 'found', label: '존재 확인', hint: '검색으로 존재만 확인했다' },
  { value: 'bibliography', label: '서지 확인', hint: '서지 사항을 원문이나 공식 서지에서 확인했다' },
  { value: 'abstract', label: '초록 읽음', hint: '초록까지만 읽었다. 아직 인용하지 않는다' },
  { value: 'fulltext', label: '전문 읽음', hint: '원문을 읽었다. 인용할 수 있다' },
];

/** 논문에서 맡는 일. 하나만 고른다. 청사진 "논문 한 편의 기록 항목". */
export const PAPER_ROLES = [
  '실태 근거',
  '위험 근거',
  '가까운 선행연구',
  '상반된 결과',
  '이론',
  '설계 원리의 근거',
  '도구',
  '분석 방법의 선례',
  '논의에서 견줄 연구',
];

/** 내 연구와의 관계. */
export const RELATIONS = [
  { value: 'supports', label: '지지' },
  { value: 'contradicts', label: '상반' },
  { value: 'extends', label: '확장' },
  { value: 'borrows', label: '차용' },
];

export const ORIGINS = [
  { value: 'domestic', label: '국내' },
  { value: 'foreign', label: '국외' },
];

export const LANGUAGES = [
  { value: 'ko', label: '한국어' },
  { value: 'en', label: '영어' },
];

export function labelOf(list, value) {
  return list.find((item) => item.value === value)?.label ?? value ?? '';
}

export function emptyPaper() {
  return {
    title: '',
    authors: [],
    year: null,
    journal: '',
    volume: '',
    issue: '',
    pages: '',
    doi: null,
    url: '',
    language: 'en',
    isPreprint: false,
    origin: 'foreign',
    abstract: '',
    keywords: '',
    citationOverride: '',
    topicCodes: [],
    topicNotes: {}, // 주제 번호마다 "이 논문이 그 주제에서 하는 일" 한 줄. 후보에서 넣을 때 fit이 들어오고, 읽기 작업대의 초점이 된다
    role: '',
    overview: '',
    keyFindings: '',
    relation: '',
    relationNote: '',
    anchorIds: [],
    limitations: '',
    status: 'found',
    memo: '',
  };
}

/**
 * 기록 항목 9개 가운데 글이나 선택이 들어가야 하는 것. "채운 칸" 셈에 쓴다.
 * 서지는 제목으로 대신 센다. 확인 상태는 늘 값이 있어 세지 않는다.
 */
export const RECORD_FIELDS = [
  { key: 'title', label: '서지', filled: (p) => !!p.title },
  { key: 'topicCodes', label: '주제 번호', filled: (p) => (p.topicCodes ?? []).length > 0 },
  { key: 'role', label: '맡는 일', filled: (p) => !!p.role },
  { key: 'overview', label: '연구 개요', filled: (p) => !!p.overview },
  { key: 'keyFindings', label: '핵심 결과', filled: (p) => !!p.keyFindings },
  { key: 'relation', label: '내 연구와의 관계', filled: (p) => !!p.relation },
  { key: 'anchorIds', label: '이어지는 곳', filled: (p) => (p.anchorIds ?? []).length > 0 },
  { key: 'limitations', label: '한계', filled: (p) => !!p.limitations },
];

export function countFilled(paper) {
  return RECORD_FIELDS.filter((f) => f.filled(paper)).length;
}

/** 폼의 topicNote:<번호> 칸들을 { 번호: 글 }로. 고른 주제 번호의 것만, 빈 칸은 뺀다. */
function readTopicNotes(form) {
  const codes = new Set(form.getAll('topicCodes').map(String));
  const notes = {};
  for (const [key, value] of form.entries()) {
    if (!key.startsWith('topicNote:')) continue;
    const code = key.slice('topicNote:'.length);
    const text = String(value ?? '').trim();
    if (code && codes.has(code) && text) notes[code] = text;
  }
  return notes;
}

/**
 * 폼에서 받은 값을 논문 모양으로. { paper, errors }.
 * 폼은 모든 값을 글자로 보낸다. 연도만 숫자로 바꾸되 빈 칸은 "모른다"이지 0년이 아니다.
 */
export function readPaperForm(form) {
  const errors = [];
  const text = (name) => String(form.get(name) ?? '').trim();

  const title = text('title');
  if (!title) errors.push('제목을 적어 주세요.');

  const yearText = text('year');
  let year = null;
  if (yearText) {
    year = Number(yearText);
    if (!Number.isInteger(year) || year < 1000 || year > 2200) {
      errors.push('발행 연도를 확인해 주세요.');
      year = null;
    }
  }

  const doiRaw = text('doi');
  const doi = normalizeDoi(doiRaw);
  if (doiWasRejected(doiRaw)) errors.push('DOI는 10.으로 시작해야 합니다. 주소나 doi: 접두사는 떼어도 됩니다.');

  const paper = {
    title,
    authors: parseAuthorsInput(form.get('authors')),
    year,
    journal: text('journal'),
    volume: text('volume'),
    issue: text('issue'),
    pages: text('pages'),
    doi,
    url: text('url'),
    language: text('language') || 'en',
    isPreprint: form.get('isPreprint') === 'on',
    origin: text('origin') || 'foreign',
    abstract: text('abstract'),
    keywords: text('keywords'),
    citationOverride: text('citationOverride'),
    topicCodes: form.getAll('topicCodes').map(String),
    topicNotes: readTopicNotes(form),
    role: text('role'),
    overview: text('overview'),
    keyFindings: text('keyFindings'),
    relation: text('relation'),
    relationNote: text('relationNote'),
    anchorIds: form.getAll('anchorIds').map(String),
    limitations: text('limitations'),
    status: text('status') || 'found',
    memo: text('memo'),
  };

  return { paper, errors };
}
