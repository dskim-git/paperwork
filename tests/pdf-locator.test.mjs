import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  tidySelectedText, joinSelectedText, trimContextBefore, trimContextAfter,
  toPageRatioRect, mergeRects, describeLocatorPages, MAX_CONTEXT_LENGTH,
} from '../src/lib/pdf-locator.js';

test('다듬기: 줄바꿈은 공백으로, 빈 줄은 문단으로, 붙임표는 그대로', () => {
  assert.equal(tidySelectedText('the stu-\ndents   were\n\nnext'), 'the stu- dents were\nnext');
});

test('잇기: 붙임표로 끝나면 붙이고, 아니면 공백', () => {
  assert.equal(joinSelectedText('develop-', 'ment'), 'develop-ment');
  assert.equal(joinSelectedText('end of page', 'start'), 'end of page start');
  assert.equal(joinSelectedText('soft­', 'x'), 'soft­x');
  assert.equal(joinSelectedText('', 'only'), 'only');
});

test('문맥: 앞은 뒤쪽을, 뒤는 앞쪽을 남긴다', () => {
  const long = 'a'.repeat(400) + 'END';
  assert.ok(trimContextBefore(long).endsWith('END'));
  assert.equal(trimContextBefore(long).length, MAX_CONTEXT_LENGTH);
  const long2 = 'START' + 'b'.repeat(400);
  assert.ok(trimContextAfter(long2).startsWith('START'));
});

test('비율 좌표: 쪽 기준으로 0~1, 빈 조각은 버린다', () => {
  const page = { left: 100, top: 50, width: 200, height: 400 };
  assert.deepEqual(toPageRatioRect({ left: 150, top: 150, width: 100, height: 40 }, page), { x: 0.25, y: 0.25, width: 0.5, height: 0.1 });
  assert.equal(toPageRatioRect({ left: 150, top: 150, width: 0, height: 40 }, page), null);
  assert.equal(toPageRatioRect({ left: 90, top: 40, width: 500, height: 40 }, page).x, 0);
});

test('사각형 합치기: 같은 줄의 이웃 조각을 하나로', () => {
  const merged = mergeRects([
    { x: 0.1, y: 0.2, width: 0.1, height: 0.02 },
    { x: 0.2, y: 0.2, width: 0.1, height: 0.02 },
    { x: 0.1, y: 0.25, width: 0.3, height: 0.02 },
  ]);
  assert.equal(merged.length, 2);
  assert.ok(Math.abs(merged[0].width - 0.2) < 1e-9);
});

test('쪽 표시', () => {
  assert.equal(describeLocatorPages({ page: 9 }), '9쪽');
  assert.equal(describeLocatorPages({ page: 9, endPage: 10 }), '9~10쪽');
  assert.equal(describeLocatorPages({ page: 9, endPage: 9 }), '9쪽');
});
