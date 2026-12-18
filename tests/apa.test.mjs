// node --test tests/  로 돈다. 브라우저도 Firestore도 없이 순수 함수만 검사한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildCitation, englishAuthors, citationSortKey } from '../src/lib/apa.js';
import { initials, parseAuthorsInput, formatAuthorsInput } from '../src/lib/authors.js';
import { normalizeDoi, doiWasRejected } from '../src/lib/doi.js';

test('저자 입력: 쉼표가 있으면 가르고 없으면 통째로', () => {
  assert.deepEqual(parseAuthorsInput('Kim, Daesoo\n김대수\n\n한국교육과정평가원'), [
    { family: 'Kim', given: 'Daesoo' },
    { family: '김대수' },
    { family: '한국교육과정평가원' },
  ]);
  assert.equal(formatAuthorsInput([{ family: 'Kim', given: 'Daesoo' }, { family: '김대수' }]), 'Kim, Daesoo\n김대수');
});

test('머리글자: 붙임표를 남긴다', () => {
  assert.equal(initials('Kyeong-Hwa'), 'K.-H.');
  assert.equal(initials('Oh Nam'), 'O. N.');
  assert.equal(initials('Daesoo'), 'D.');
});

test('영문 저자 목록: 1, 2, 3명 이상, 21명 이상', () => {
  const k = { family: 'Kim', given: 'D' };
  const l = { family: 'Lee', given: 'K' };
  const p = { family: 'Park', given: 'J' };
  assert.equal(englishAuthors([k]), 'Kim, D.');
  assert.equal(englishAuthors([k, l]), 'Kim, D., & Lee, K.');
  assert.equal(englishAuthors([k, l, p]), 'Kim, D., Lee, K., & Park, J.');
  const many = Array.from({ length: 22 }, (_, i) => ({ family: `A${i}`, given: 'X' }));
  const text = englishAuthors(many);
  assert.ok(text.includes('. . . A21, X.'));
  assert.ok(!text.includes('A19,'));
});

test('DOI: 알맹이만 소문자로, 아니면 null', () => {
  assert.equal(normalizeDoi('https://doi.org/10.1007/S11858-024-01629-0'), '10.1007/s11858-024-01629-0');
  assert.equal(normalizeDoi('doi: 10.1/x'), '10.1/x');
  assert.equal(normalizeDoi('abc'), null);
  assert.equal(doiWasRejected('abc'), true);
  assert.equal(doiWasRejected(''), false);
});

test('영문 참고문헌', () => {
  const { text } = buildCitation({
    language: 'en',
    authors: [{ family: 'Yoon', given: 'Hyejin' }, { family: 'Kwon', given: 'Oh Nam' }],
    year: 2024,
    title: 'Students’ use of generative artificial intelligence for proving',
    journal: 'ZDM – Mathematics Education', volume: '56', issue: '7', pages: '1531-1551',
    doi: '10.1007/s11858-024-01629-0',
  });
  assert.equal(
    text,
    'Yoon, H., & Kwon, O. N. (2024). Students’ use of generative artificial intelligence for proving. ZDM – Mathematics Education, 56(7), 1531–1551. https://doi.org/10.1007/s11858-024-01629-0',
  );
});

test('국문 참고문헌: 이름을 가르지 않고 저자와 연도를 붙인다', () => {
  const { text, html } = buildCitation({
    language: 'ko', authors: [{ family: '김대수' }, { family: '이경화' }], year: 2024,
    title: '증명 수업 연구', journal: '수학교육학연구', volume: '34', issue: '2', pages: '1-20',
  });
  assert.equal(text, '김대수, 이경화(2024). 증명 수업 연구. 수학교육학연구, 34(2), 1–20.');
  assert.ok(html.includes('<i>수학교육학연구</i>'));
});

test('연도 없음은 n.d., 저자 없음은 제목이 앞에, 심사 전 원고 표시', () => {
  assert.equal(buildCitation({ language: 'en', authors: [], title: 'T', isPreprint: true, journal: 'arXiv' }).text, 'T [Preprint]. (n.d.). arXiv.');
});

test('손으로 고친 참고문헌이 있으면 그것을 쓴다', () => {
  const c = buildCitation({ title: 'x', citationOverride: '내가 쓴 것.' });
  assert.equal(c.text, '내가 쓴 것.');
  assert.equal(c.overridden, true);
});

test('정렬 열쇠는 첫 저자 성과 연도', () => {
  assert.equal(citationSortKey({ authors: [{ family: 'Kim' }], year: 2020 }), 'kim 2020');
  assert.equal(citationSortKey({ authors: [], title: 'Zeta' }), 'zeta 9999');
});
