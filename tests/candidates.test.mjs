// node --test tests/  로 돈다. 논문 후보의 순수 함수만 검사한다(src/data/candidates.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  candidateLinks, effectiveStatus, findSame, isMultiTopic, mergeIntoPaper, normTitle, paperFromCandidate, readCandidateForm, sameWork,
  selectCandidates, tallyCandidates, withTopicCodes,
} from '../src/data/candidates.js';

const C = [
  { id: 'c1', title: 'Before or after? Beyond timing', doi: '10.1007/s11858-026-01800-9', year: 2026, language: 'en', origin: 'foreign', confidence: 'high',
    topics: [{ code: 'A-2', fit: '시점 비교' }, { code: 'A-5', fit: '증명' }], topicCodes: ['A-2', 'A-5'], status: 'pending' },
  { id: 'c2', title: '생성형 AI와 증명 수업', doi: null, year: 2025, language: 'ko', origin: 'domestic', confidence: 'medium',
    topics: [{ code: 'A-5', fit: '국내 수업' }], topicCodes: ['A-5'], status: 'accepted', paperId: 'p-gone' },
  { id: 'c3', title: 'Productive failure', doi: '10.1/pf', year: null, language: 'en', origin: 'foreign', confidence: 'low',
    topics: [{ code: 'A-2', fit: '' }], topicCodes: ['A-2'], status: 'rejected' },
];

test('제목 정규화와 같은 논문 판정: DOI 우선, 없으면 제목', () => {
  assert.equal(normTitle('  Before or After?: Beyond Timing '), 'beforeorafterbeyondtiming');
  assert.ok(sameWork({ doi: '10.1/A', title: 'x' }, { doi: '10.1/a', title: 'y' }));
  assert.ok(!sameWork({ doi: '10.1/a', title: 'same long title here' }, { doi: '10.2/b', title: 'same long title here' }));
  assert.ok(sameWork({ title: 'Students’ use of generative AI' }, { doi: '10.9/z', title: 'students use of generative ai' }));
  assert.ok(!sameWork({ title: 'short' }, { title: 'short' })); // 너무 짧은 제목은 제목만으로 같다고 보지 않는다
  assert.equal(findSame(C, { title: '생성형 AI와 증명 수업!' })?.id, 'c2');
});

test('topics가 원본이고 topicCodes는 거기서 만든다. 여러 주제 표시', () => {
  const c = withTopicCodes({ topics: [{ code: 'A-2' }, { code: 'B-1' }, { code: 'A-2' }] });
  assert.deepEqual(c.topicCodes, ['A-2', 'B-1']);
  assert.ok(isMultiTopic(c));
  assert.ok(!isMultiTopic({ topics: [{ code: 'A-2' }] }));
});

test('넣음인데 논문이 사라졌으면 검토 전으로 본다', () => {
  const papers = new Map([['p1', { id: 'p1' }]]);
  assert.equal(effectiveStatus({ status: 'accepted', paperId: 'p1' }, papers), 'accepted');
  assert.equal(effectiveStatus({ status: 'accepted', paperId: 'p-gone' }, papers), 'pending');
  assert.equal(effectiveStatus({ status: 'rejected' }, papers), 'rejected');
});

test('후보 → 논문: 고른 주제만, fit은 topicNotes로, low는 기억 후보', () => {
  const p = paperFromCandidate(C[0], { codes: ['A-2'], today: '2026-12-19' });
  assert.deepEqual(p.topicCodes, ['A-2']);
  assert.deepEqual(p.topicNotes, { 'A-2': '시점 비교' });
  assert.equal(p.status, 'found');
  assert.equal(p.doi, '10.1007/s11858-026-01800-9');
  assert.equal(p.candidateId, 'c1');
  assert.match(p.memo, /후보에서 넣음\(2026-12-19\)/);
  assert.equal(paperFromCandidate(C[2], { codes: ['A-2'], today: 'd' }).status, 'remembered');
  const ko = paperFromCandidate(C[1], { codes: ['A-5'], today: 'd' });
  assert.equal(ko.language, 'ko');
  assert.equal(ko.origin, 'domestic');
});

test('이미 있는 논문에 보태기: 주제는 합치고 topicNotes는 빈 칸만', () => {
  const paper = { id: 'p1', topicCodes: ['A-5'], topicNotes: { 'A-5': '내가 적은 것' } };
  const patch = mergeIntoPaper(paper, C[0], { codes: ['A-2', 'A-5'] });
  assert.deepEqual(patch.topicCodes, ['A-5', 'A-2']);
  assert.deepEqual(patch.topicNotes, { 'A-5': '내가 적은 것', 'A-2': '시점 비교' });
});

test('거르기와 정렬', () => {
  const papers = new Map();
  assert.deepEqual(selectCandidates(C, { topic: 'A-2', status: 'pending' }, papers).map((c) => c.id), ['c1']);
  assert.deepEqual(selectCandidates(C, { topic: 'A-5', status: 'pending', sort: 'year-desc' }, papers).map((c) => c.id), ['c1', 'c2']); // c2는 논문이 사라져 검토 전
  assert.deepEqual(selectCandidates(C, { topic: 'A-5', status: 'pending', sort: 'relevance' }, papers).map((c) => c.id), ['c2', 'c1']); // A-5가 첫 주제인 것이 앞
  assert.deepEqual(selectCandidates(C, { multi: true }, papers).map((c) => c.id), ['c1']);
  assert.deepEqual(selectCandidates(C, { origin: 'domestic' }, papers).map((c) => c.id), ['c2']);
  assert.deepEqual(selectCandidates(C, { q: '증명' }, papers).map((c) => c.id), ['c1', 'c2']); // fit에도 걸린다
  assert.deepEqual(selectCandidates(C, { sort: 'year-desc' }, papers).map((c) => c.id), ['c1', 'c2', 'c3']); // 연도 모르는 것은 뒤
});

test('셈', () => {
  const t = tallyCandidates(C, 'A-2', new Map());
  assert.equal(t.total, 2);
  assert.equal(t.pending, 1);
  assert.equal(t.rejected, 1);
  assert.equal(t.multi, 1);
  const all = tallyCandidates(C, '', new Map());
  assert.equal(all.total, 3);
  assert.equal(all.domestic, 1);
});

test('직접 적은 후보 폼 읽기', () => {
  const form = new Map([['title', '  새 후보 '], ['authors', '김대수\nKim, Daesoo'], ['year', '2025'], ['language', 'ko'], ['doi', 'https://doi.org/10.1234/ABC.5'], ['fit', '국내 사례']]);
  form.getAll = (k) => (k === 'topicCodes' ? ['A-5', 'A-5', 'B-3'] : []);
  const parseAuthors = (v) => String(v).split('\n').map((s) => ({ family: s }));
  const { candidate, errors } = readCandidateForm(form, { parseAuthors });
  assert.deepEqual(errors, []);
  assert.equal(candidate.title, '새 후보');
  assert.equal(candidate.doi, '10.1234/abc.5');
  assert.equal(candidate.origin, 'domestic');
  assert.deepEqual(candidate.topicCodes, ['A-5', 'B-3']);
  assert.equal(candidate.topics[1].fit, '국내 사례');

  const bad = new Map([['title', ''], ['doi', 'abc']]);
  bad.getAll = () => [];
  assert.equal(readCandidateForm(bad, { parseAuthors }).errors.length, 3);
});

test('candidateLinks: 원문 쪽이 DOI 주소와 같으면 한 번만, 출판사와 상관없는 길을 늘 둔다', () => {
  const labels = (c) => candidateLinks(c).map((l) => l.label);
  const en = { title: 'Before or after?', doi: '10.1007/s11858-026-01800-9', url: 'https://doi.org/10.1007/S11858-026-01800-9', language: 'en' };
  assert.deepEqual(labels(en), ['DOI', 'Scholar', 'Semantic Scholar']);
  assert.equal(candidateLinks(en)[0].href, 'https://doi.org/10.1007/s11858-026-01800-9');
  assert.match(candidateLinks(en)[2].href, /semanticscholar\.org\/search\?q=Before%20or%20after%3F$/);
  // 다른 곳을 가리키는 주소는 남긴다.
  assert.deepEqual(labels({ ...en, url: 'https://arxiv.org/abs/2401.00001' }), ['DOI', '원문 쪽', 'Scholar', 'Semantic Scholar']);
  // 국내 논문은 RISS. DOI가 없으면 원문 쪽부터.
  assert.deepEqual(labels({ title: '증명 교육', url: 'https://koreascience.kr/article/1', language: 'ko' }), ['원문 쪽', 'Scholar', 'RISS']);
  assert.deepEqual(labels({}), []);
});
