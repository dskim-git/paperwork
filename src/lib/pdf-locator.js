/**
 * PDF에서 고른 자리를 담는 규칙. threadmark captures/pdf-locator.ts를 옮겼다.
 *
 * 위치 앵커는 쪽 + 고른 문장 + 앞뒤 문맥 + 비율 좌표 + 파일 checksum을 함께 담는다.
 * 좌표 하나로는 못 찾는 경우가 많다(2단 편집, 수식, 하이픈). 단서를 여럿 남겨 하나가 틀려도 되짚는다.
 *
 *   { kind: 'pdf-selection', fileId, page, endPage?, selectedText, contextBefore, contextAfter, rects, fileChecksum }
 *   { kind: 'pdf-page', fileId, page, fileChecksum }
 *
 * 순수 모듈. node --test로 검사한다.
 */

export const MAX_CONTEXT_LENGTH = 300;
export const MAX_RECTS = 80;
export const PDF_SELECTION_KIND = 'pdf-selection';
export const PDF_PAGE_KIND = 'pdf-page';

/**
 * 고른 글을 다듬는다. PDF에서 고른 글에는 줄이 끝나서 들어간 줄바꿈이 많다.
 * 문단 안의 줄바꿈은 공백으로, 빈 줄은 문단 구분으로. 줄 끝 붙임표는 건드리지 않는다.
 * `co-operate`처럼 원래 붙임표인 경우와 줄 끝에서 잘린 경우를 가릴 수 없다. 모르면 원문 그대로.
 */
export function tidySelectedText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\n/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter((paragraph) => paragraph.length > 0)
    .join('\n');
}

/** 붙임표 여러 가지. 소프트 하이픈(00AD)은 눈에 보이지 않아 번호로 적는다. */
const HYPHEN_CODES = [0x2d, 0x2010, 0x2011, 0x00ad];

function endsWithHyphen(value) {
  const last = value.codePointAt(value.length - 1);
  return last !== undefined && HYPHEN_CODES.includes(last);
}

/**
 * 쪽을 넘어가는 문장의 두 조각을 잇는다. 앞 조각이 붙임표로 끝나면 공백 없이, 아니면 공백 하나로.
 * 붙임표를 지우지 않는다. 인쇄된 쪽에 그 표가 있고 인용은 원문 그대로여야 한다.
 */
export function joinSelectedText(first, next) {
  const head = tidySelectedText(first);
  const tail = tidySelectedText(next);
  if (head.length === 0) return tail;
  if (tail.length === 0) return head;
  return endsWithHyphen(head) ? `${head}${tail}` : `${head} ${tail}`;
}

/** 고른 글 앞의 문맥. 길면 뒤쪽(고른 글에 붙은 쪽)을 남긴다. */
export function trimContextBefore(value) {
  const cleaned = tidySelectedText(value);
  return cleaned.length <= MAX_CONTEXT_LENGTH ? cleaned : cleaned.slice(cleaned.length - MAX_CONTEXT_LENGTH);
}

/** 고른 글 뒤의 문맥. 길면 앞쪽을 남긴다. */
export function trimContextAfter(value) {
  const cleaned = tidySelectedText(value);
  return cleaned.length <= MAX_CONTEXT_LENGTH ? cleaned : cleaned.slice(0, MAX_CONTEXT_LENGTH);
}

/**
 * 화면 좌표를 0~1 비율로. 기준은 그려진 쪽의 영역이라 배율과 화면 크기에 묶이지 않는다.
 * 범위를 살짝 벗어난 값은 잘라 넣는다. 너비나 높이가 없는 조각은 줄 사이 빈틈이라 버린다.
 */
export function toPageRatioRect(selection, page) {
  if (page.width <= 0 || page.height <= 0) return null;
  if (selection.width <= 0 || selection.height <= 0) return null;
  const clamp = (v) => Math.min(Math.max(v, 0), 1);
  return {
    x: clamp((selection.left - page.left) / page.width),
    y: clamp((selection.top - page.top) / page.height),
    width: clamp(selection.width / page.width),
    height: clamp(selection.height / page.height),
  };
}

/** 겹치거나 거의 같은 사각형을 줄인다. 같은 줄을 글자 조각마다 따로 주는 브라우저가 있다. */
export function mergeRects(rects) {
  const out = [];
  for (const r of rects) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - r.y) < 0.004 && Math.abs(last.height - r.height) < 0.004 && r.x <= last.x + last.width + 0.01) {
      const right = Math.max(last.x + last.width, r.x + r.width);
      last.x = Math.min(last.x, r.x);
      last.width = right - last.x;
    } else {
      out.push({ ...r });
    }
  }
  return out.slice(0, MAX_RECTS);
}

/** `9쪽` 또는 `9~10쪽`. */
export function describeLocatorPages(locator) {
  if (!locator || !locator.page) return '';
  return locator.endPage !== undefined && locator.endPage !== null && locator.endPage !== locator.page
    ? `${locator.page}~${locator.endPage}쪽`
    : `${locator.page}쪽`;
}

export function isSelectionLocator(locator) {
  return locator?.kind === PDF_SELECTION_KIND && typeof locator.selectedText === 'string';
}

export function isPageLocator(locator) {
  return locator?.kind === PDF_PAGE_KIND;
}
