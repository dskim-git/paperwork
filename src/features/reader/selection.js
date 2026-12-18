/**
 * 브라우저에서 고른 글과 그 자리를 읽어낸다. 브라우저에서만 돈다. DOM을 직접 본다.
 *
 * 판단 규칙은 lib/pdf-locator.js에 있고, 여기서는 DOM에서 값을 꺼내 그쪽에 넘기는 일만 한다.
 *
 * 쪽을 가로질러 골랐으면 시작한 쪽만 담고 endPage를 적는다. 좌표는 쪽 안의 비율이라
 * 여러 쪽을 한 묶음에 담을 방법이 없다. 되짚어 갈 자리는 문장이 시작하는 곳이다.
 */

import {
  mergeRects, toPageRatioRect, trimContextAfter, trimContextBefore, tidySelectedText,
} from '../../lib/pdf-locator.js';

const RAW_CONTEXT = 600;

function pageOf(node) {
  const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return el?.closest('.pdf-page') ?? null;
}

function spanOf(node) {
  const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return el?.closest('.textLayer span') ?? null;
}

/** 글자 층의 span들을 순서대로. endOfContent 같은 빈 칸은 뺀다. */
function textSpans(pageEl) {
  return [...pageEl.querySelectorAll('.textLayer span')];
}

/**
 * 지금 선택을 읽는다. 뷰어 안이 아니거나 비어 있으면 null.
 * { page, endPage?, selectedText, contextBefore, contextAfter, rects }
 */
export function readSelection(viewerRoot) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;

  const range = selection.getRangeAt(0);
  const startPage = pageOf(range.startContainer);
  const endPage = pageOf(range.endContainer);
  if (!startPage || !viewerRoot.contains(startPage)) return null;

  const selectedText = tidySelectedText(range.toString());
  if (!selectedText) return null;

  const page = Number(startPage.dataset.page);
  const lastPage = endPage ? Number(endPage.dataset.page) : page;

  // 좌표: 시작한 쪽 안의 조각만.
  const pageRect = startPage.getBoundingClientRect();
  const rects = [];
  for (const r of range.getClientRects()) {
    if (r.bottom < pageRect.top || r.top > pageRect.bottom) continue;
    const ratio = toPageRatioRect(r, pageRect);
    if (ratio) rects.push(ratio);
  }

  // 문맥: 시작한 쪽의 글자 층에서 앞뒤를 긁는다.
  const spans = textSpans(startPage);
  const startSpan = spanOf(range.startContainer);
  const endSpan = endPage === startPage ? spanOf(range.endContainer) : null;
  let before = '';
  let after = '';
  if (startSpan) {
    const i = spans.indexOf(startSpan);
    const head = startSpan.textContent.slice(0, range.startContainer === startSpan.firstChild ? range.startOffset : 0);
    before = `${spans.slice(Math.max(0, i - 40), i).map((s) => s.textContent).join(' ')} ${head}`.slice(-RAW_CONTEXT);
  }
  if (endSpan) {
    const j = spans.indexOf(endSpan);
    const tail = endSpan.textContent.slice(range.endContainer === endSpan.firstChild ? range.endOffset : endSpan.textContent.length);
    after = `${tail} ${spans.slice(j + 1, j + 41).map((s) => s.textContent).join(' ')}`.slice(0, RAW_CONTEXT);
  }

  return {
    page,
    endPage: lastPage !== page ? lastPage : undefined,
    selectedText,
    contextBefore: trimContextBefore(before),
    contextAfter: trimContextAfter(after),
    rects: mergeRects(rects),
  };
}
