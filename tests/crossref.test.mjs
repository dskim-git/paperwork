// node --test tests/  로 돈다. DOI 서지 변환(src/lib/crossref.js)만 검사한다. 서버는 부르지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { abstractFromInvertedIndex, labelKeys, mergeFetched, openCopies, paperFromCrossref, paperFromDatacite } from '../src/lib/crossref.js';

test('Crossref 학술지 논문: 제목·저자·연도·학술지·권호쪽·DOI, 영문', () => {
  const p = paperFromCrossref({
    DOI: '10.1007/S11858-024-01629-0', type: 'journal-article', title: ['Attempt before AI'], subtitle: ['A study'],
    author: [{ family: 'Yoon', given: 'Hyunkyoung' }, { name: 'Korea Institute' }],
    issued: { 'date-parts': [[2024, 5, 1]] }, 'container-title': ['ZDM'], volume: '56', issue: '7', page: '1531–1551', language: 'en', URL: 'https://x',
    abstract: '<jats:title>Abstract</jats:title><jats:p>In this study, we <italic>look</italic>.</jats:p>',
  });
  assert.equal(p.abstract, 'In this study, we look .');
  assert.equal(p.title, 'Attempt before AI: A study');
  assert.deepEqual(p.authors, [{ family: 'Yoon', given: 'Hyunkyoung' }, { family: 'Korea Institute' }]);
  assert.equal(p.year, 2024);
  assert.equal(p.journal, 'ZDM');
  assert.equal(p.pages, '1531-1551');
  assert.equal(p.doi, '10.1007/s11858-024-01629-0');
  assert.equal(p.url, ''); // DOI가 있으면 주소는 비운다
  assert.equal(p.language, 'en');
  assert.equal(p.origin, 'foreign');
  assert.equal(p.isPreprint, false);
});

test('Crossref 한국 논문: 한글 제목이면 ko·국내, 한글 이름은 family에 통째로. 심사 전 원고', () => {
  const p = paperFromCrossref({
    DOI: '10.7468/jksmec.2025.28.1.1', type: 'posted-content', subtype: 'preprint', title: ['생성형 AI와 증명 학습'],
    author: [{ family: '김', given: '대수' }, { name: '이 경화' }], issued: { 'date-parts': [[2025]] }, 'container-title': [],
    publisher: '한국수학교육학회',
  });
  assert.equal(p.language, 'ko');
  assert.equal(p.origin, 'domestic');
  assert.deepEqual(p.authors, [{ family: '김대수' }, { family: '이경화' }]);
  assert.equal(p.isPreprint, true);
  assert.equal(p.journal, ''); // posted-content는 발행처를 학술지로 쓰지 않는다
});

test('Crossref 학위논문·책: 발행처를 학술지 칸에', () => {
  const p = paperFromCrossref({ DOI: '10.1/x', type: 'dissertation', title: ['T'], publisher: 'Seoul National University', issued: { 'date-parts': [[2020]] } });
  assert.equal(p.journal, 'Seoul National University');
});

test('DataCite(arXiv 등): creators, publicationYear, container', () => {
  const p = paperFromDatacite({
    doi: '10.48550/ARXIV.2401.00001', titles: [{ title: 'Proofs with LLMs' }],
    creators: [{ familyName: 'Lee', givenName: 'K' }, { name: 'Park, J' }], publicationYear: 2024,
    container: { title: 'arXiv', firstPage: '1', lastPage: '20' }, types: { resourceTypeGeneral: 'Preprint' }, publisher: 'arXiv',
    descriptions: [{ descriptionType: 'Abstract', description: 'We study…' }],
  });
  assert.equal(p.doi, '10.48550/arxiv.2401.00001');
  assert.deepEqual(p.authors, [{ family: 'Lee', given: 'K' }, { family: 'Park', given: 'J' }]);
  assert.equal(p.pages, '1-20');
  assert.equal(p.isPreprint, true);
  assert.equal(p.abstract, 'We study…');
  assert.equal(p.source, 'DataCite');
});

test('포개기: 빈 칸만 채우고, 다른 값은 두며 이름을 알려 준다. 모두 바꾸기', () => {
  const current = { title: '내가 적은 제목', authors: [], year: null, journal: '', language: 'en', origin: 'foreign', isPreprint: false, abstract: '' };
  const fetched = { title: '가져온 제목', authors: [{ family: 'Kim' }], year: 2024, journal: 'ZDM', language: 'ko', origin: 'domestic', isPreprint: false, abstract: '' };
  const r = mergeFetched(current, fetched);
  assert.deepEqual(r.filled, ['authors', 'year', 'journal']);
  assert.deepEqual(r.kept, ['title', 'language', 'origin']); // 제목이 있으니 언어·국내외 기본값도 함부로 안 바꾼다
  assert.equal(r.values.journal, 'ZDM');
  assert.equal(labelKeys(r.kept), '제목, 원문 언어, 국내·국외');

  const all = mergeFetched(current, fetched, { overwrite: true });
  assert.deepEqual(all.kept, []);
  assert.equal(all.values.title, '가져온 제목');

  // 제목이 비어 있는 새 논문이면 언어·국내외 기본값도 채운다.
  const fresh = mergeFetched({ ...current, title: '' }, fetched);
  assert.ok(fresh.filled.includes('language') && fresh.filled.includes('origin') && fresh.filled.includes('title'));
});

test('OpenAlex 초록: 낱말의 자리로 글을 다시 잇는다', () => {
  assert.equal(abstractFromInvertedIndex({ In: [0], this: [1], 'study,': [2], we: [3, 6], look: [4], and: [5], 'see.': [7] }), 'In this study, we look and we see.');
  assert.equal(abstractFromInvertedIndex({ Abstract: [0], Proof: [1], 'matters.': [2] }), 'Proof matters.');
  assert.equal(abstractFromInvertedIndex(null), '');
  assert.equal(abstractFromInvertedIndex({}), '');
});

test('OpenAlex 공개본: 열 수 있는 사본만, doi.org는 빼고, 저장소를 앞에', () => {
  const copies = openCopies([
    { is_oa: true, landing_page_url: 'https://doi.org/10.3389/x', pdf_url: null, source: { type: 'journal' } },
    { is_oa: true, landing_page_url: 'https://www.frontiersin.org/a', pdf_url: 'https://www.frontiersin.org/a.pdf', source: { type: 'journal' } },
    { is_oa: false, landing_page_url: 'https://closed.example/a' },
    { is_oa: true, landing_page_url: 'https://figshare.com/articles/1', source: { type: 'repository' } },
    { is_oa: true, landing_page_url: 'https://figshare.com/articles/1', source: { type: 'repository' } },
    { is_oa: true, landing_page_url: 'not a url' },
  ]);
  assert.deepEqual(copies, [
    { label: 'figshare.com', href: 'https://figshare.com/articles/1', pdf: false },
    { label: 'frontiersin.org', href: 'https://www.frontiersin.org/a.pdf', pdf: true },
  ]);
  assert.deepEqual(openCopies(undefined), []);
});
