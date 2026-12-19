// node --test tests/  로 돈다. 내보내기의 글 만들기(src/lib/export.js)만 검사한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  authorYear, buildBackup, claimsMarkdown, csvCell, mdTable, parseBackup, planImport, referenceLists, searchLogMarkdown,
  summaryCsv, summaryMarkdown, toCsv,
} from '../src/lib/export.js';

const TOPICS = [{ code: 'A-2', title: 'AI 활용의 시점과 순서', position: 1 }, { code: 'B-1', title: '생산적 실패', position: 2 }];
const PAPERS = [
  { id: 'p1', title: 'Attempt before AI', authors: [{ family: 'Yoon', given: 'H' }, { family: 'Kim', given: 'D' }, { family: 'Lee', given: 'K' }], year: 2024, language: 'en', journal: 'ZDM', status: 'fulltext', topicCodes: ['A-2'], overview: '고1 30명, 증명 과제', keyFindings: '먼저 시도한 집단이 | 더 높았다', limitations: '소표본', relation: 'supports', relationNote: '직접 근거' },
  { id: 'p2', title: '생성형 AI와 증명', authors: [{ family: '김대수' }], year: 2025, language: 'ko', journal: '수학교육', status: 'abstract', topicCodes: ['A-2', 'B-1'] },
  { id: 'p3', title: '', authors: [], year: null, language: 'en', status: 'remembered', topicCodes: [] },
];

test('CSV 칸: 쉼표, 따옴표, 줄바꿈이 있으면 감싼다. BOM과 CRLF', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(toCsv(['x', 'y'], [['1', 'a\nb']]), '﻿x,y\r\n1,"a\nb"\r\n');
});

test('Markdown 표: 세로줄은 피하고 줄바꿈은 <br>', () => {
  assert.equal(mdTable(['h'], [['a|b\nc']]), '| h |\n| --- |\n| a\\|b<br>c |');
});

test('저자(연도): 국문·영문, 1·2·3명 이상, 연도 없음', () => {
  assert.equal(authorYear(PAPERS[0]), 'Yoon et al. (2024)');
  assert.equal(authorYear(PAPERS[1]), '김대수 (2025)');
  assert.equal(authorYear({ authors: [{ family: 'Kim', given: 'D' }, { family: 'Lee', given: 'K' }], year: 2020, language: 'en' }), 'Kim & Lee (2020)');
  assert.equal(authorYear({ authors: [{ family: '김대수' }, { family: '이경화' }], year: null, language: 'ko' }), '김대수, 이경화 (n.d.)');
});

test('요약표: 주제마다 묶고, 전문 읽은 것이 먼저. 주제 하나만 뽑기', () => {
  const md = summaryMarkdown(PAPERS, TOPICS);
  assert.ok(md.startsWith('### A-2 AI 활용의 시점과 순서'));
  assert.ok(md.includes('### B-1 생산적 실패'));
  assert.ok(md.includes('먼저 시도한 집단이 \\| 더 높았다'));
  assert.ok(md.indexOf('Yoon et al.') < md.indexOf('김대수'));
  assert.ok(md.includes('지지: 직접 근거'));
  const one = summaryMarkdown(PAPERS, TOPICS, { topicCode: 'B-1' });
  assert.ok(!one.includes('A-2 AI') && one.includes('김대수'));
  const csv = summaryCsv(PAPERS, TOPICS);
  assert.equal(csv.split('\r\n').filter(Boolean).length, 1 + 3); // 머리 + A-2 둘 + B-1 하나
});

test('참고문헌: 전문 읽은 것만 기본, 국문·영문 가름', () => {
  const only = referenceLists(PAPERS);
  assert.equal(only.korean.length, 0);
  assert.equal(only.english.length, 1);
  assert.ok(only.english[0].includes('Yoon, H.'));
  const all = referenceLists(PAPERS, { onlyFulltext: false });
  assert.equal(all.korean.length, 1);
  assert.equal(all.english.length, 1); // 제목 없는 p3는 빠진다
});

test('주장과 근거 Markdown: 절 제목, 질문 표시, 근거 종류, 원문과 쪽', () => {
  const sections = [{ code: '2-1', chapter: 2, position: 3, title: '생성형 AI와 학습' }];
  const claims = [{ id: 'c1', section: '2-1', position: 1, kind: 'question', text: '순서가 학습에 영향을 주는가', topicCodes: ['A-2'] }, { id: 'c2', section: '2-1', position: 2, kind: 'claim', text: '근거 없는 주장', topicCodes: [] }];
  const notes = [{ id: 'n1', originalText: 'Students who attempted first\nlearned more.', locator: { page: 7 } }];
  const evidence = [
    { id: 'e1', claimId: 'c1', paperId: 'p1', noteId: 'n1', stance: 'supports', note: '' },
    { id: 'e2', claimId: 'c1', paperId: 'p2', noteId: null, stance: 'contradicts', note: '대학생 대상' },
  ];
  const md = claimsMarkdown({ claims, evidence, papers: PAPERS, notes, sections });
  assert.ok(md.startsWith('## 2장 1절 생성형 AI와 학습'));
  assert.ok(md.includes('1. (확인할 질문) 순서가 학습에 영향을 주는가 _[A-2]_'));
  assert.ok(md.includes('   - 받친다: Yoon et al. (2024) "Students who attempted first learned more." (7쪽)'));
  assert.ok(md.includes('   - 반대한다: 김대수 (2025) [초록 읽음] — 대학생 대상'));
  assert.ok(md.includes('2. 근거 없는 주장\n   - 근거 없음'));
});

test('검색 기록 표: 날짜순, 주제 이름', () => {
  const md = searchLogMarkdown([
    { date: '2026-12-18', where: 'RISS', query: '생산적 실패', topicCode: 'B-1', found: 12, picked: 2, note: '' },
    { date: '2026-12-17', where: 'AI 웹 검색', query: 'attempt before AI', topicCode: 'A-2', found: 8, picked: 1, note: 'q1 · q2' },
  ], TOPICS);
  const lines = md.split('\n');
  assert.ok(lines[2].startsWith('| 2026-12-17 | AI 웹 검색 |'));
  assert.ok(lines[3].includes('| B-1 생산적 실패 | 12 | 2 |'));
});

test('백업: 만들고, 풀고, 들여올 계획 세우기', () => {
  const backup = buildBackup({ papers: PAPERS, notes: [] }, new Date('2026-12-19T00:00:00Z'));
  assert.equal(backup.app, 'paperwork');
  assert.deepEqual(backup.counts, { papers: 3, notes: 0 });

  const text = JSON.stringify({ ...backup, data: { ...backup.data, weird: [{ id: 'x' }], papers: [...PAPERS, { title: 'id 없음' }] } });
  const { backup: parsed, errors } = parseBackup(text, ['papers', 'notes']);
  assert.ok(parsed);
  assert.equal(parsed.data.papers.length, 3);
  assert.ok(errors.some((e) => e.includes('weird')));
  assert.ok(errors.some((e) => e.includes('id가 없는 문서 1개')));

  const existing = { papers: new Set(['p1']), notes: new Set() };
  const over = planImport(parsed, existing, 'overwrite');
  assert.deepEqual(over.summary.papers, { add: 2, update: 1, skip: 0 });
  assert.equal(over.entries.length, 3);
  const missing = planImport(parsed, existing, 'missing');
  assert.deepEqual(missing.summary.papers, { add: 2, update: 1, skip: 1 });
  assert.equal(missing.entries.length, 2);

  assert.equal(parseBackup('not json', ['papers']).backup, null);
  assert.equal(parseBackup('{"app":"other","data":{}}', ['papers']).backup, null);
});
