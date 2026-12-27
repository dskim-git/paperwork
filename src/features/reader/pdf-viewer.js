/**
 * PDF를 화면에 그린다. pdf.js(npm `pdfjs-dist`)로 직접 그린다. (docs/앱-청사진.md 3.3절)
 *
 * iframe이나 브라우저 내장 뷰어를 쓰지 않는 이유: 그 안에서 고른 글자와 좌표에 우리가 닿을 수 없다.
 * 고른 문장을 기록으로 남기려면 우리가 글자 층(text layer)을 직접 깔아야 한다.
 *
 * 뷰어 전체(pdf_viewer.mjs)를 쓰지 않고 필요한 조각만 쓴다. 도구모음·주석 편집기·검색이
 * 딸려 오는데 우리 화면에는 들어갈 자리가 없다. 글자 층 CSS만 text-layer.css로 옮겼다.
 *
 * 쪽은 보일 때 그린다(IntersectionObserver). 200쪽짜리를 한 번에 그리면 멈춘다.
 * 배율을 바꾸면 보이는 쪽만 다시 그린다.
 */

import './text-layer.css';
import { loadPdfjs } from './pdfjs-loader.js'; // pdf.js는 PDF를 처음 열 때 받는다(첫 번들을 가볍게)

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 4;
const PAGE_GAP = 12;
const PAGE_PADDING = 16;

export function createPdfViewer(scrollEl, { onPageChange, onScaleChange } = {}) {
  const pagesEl = document.createElement('div');
  pagesEl.className = 'pdf-pages';
  scrollEl.appendChild(pagesEl);

  let pdfjs = null; // load()에서 불러온다. render()의 TextLayer가 쓴다
  let pdf = null;
  let task = null; // pdfjs-dist 6: destroy()는 문서가 아니라 이 읽기 작업에 있다
  let scale = 1;
  let baseSizes = []; // 배율 1에서의 쪽 크기
  let pages = []; // { el, canvas, textEl, rendered, task, textLayer }
  let observer = null;
  let currentPage = 1;
  let destroyed = false;
  let highlights = [];

  const visible = new Set();

  function pageSize(index) {
    const base = baseSizes[index];
    return { width: Math.floor(base.width * scale), height: Math.floor(base.height * scale) };
  }

  async function load(data, { page = 1, scale: initialScale = null } = {}) {
    clear();
    pdfjs ??= await loadPdfjs();
    if (destroyed) return;
    task = pdfjs.getDocument({ data });
    pdf = await task.promise;
    if (destroyed) return;

    baseSizes = [];
    for (let i = 1; i <= pdf.numPages; i += 1) {
      const p = await pdf.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      baseSizes.push({ width: vp.width, height: vp.height });
    }

    scale = initialScale ?? fitWidthScale();
    buildPlaceholders();
    if (onScaleChange) onScaleChange(scale);
    goTo(page, { instant: true });
  }

  function fitWidthScale() {
    const base = baseSizes[0];
    if (!base) return 1;
    const available = scrollEl.clientWidth - PAGE_PADDING * 2 - 2;
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, available / base.width));
  }

  function buildPlaceholders() {
    pagesEl.innerHTML = '';
    pages = baseSizes.map((_, index) => {
      const el = document.createElement('div');
      el.className = 'pdf-page';
      el.dataset.page = String(index + 1);
      applySize(el, index);
      pagesEl.appendChild(el);
      return { el, canvas: null, textEl: null, rendered: false, task: null, textLayer: null };
    });

    observer?.disconnect();
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number(entry.target.dataset.page) - 1;
          if (entry.isIntersecting) {
            visible.add(index);
            renderPage(index);
          } else {
            visible.delete(index);
          }
        }
      },
      { root: scrollEl, rootMargin: '800px 0px' },
    );
    for (const p of pages) observer.observe(p.el);
  }

  function applySize(el, index) {
    const size = pageSize(index);
    el.style.width = `${size.width}px`;
    el.style.height = `${size.height}px`;
    el.style.setProperty('--scale-factor', String(scale));
    el.style.setProperty('--total-scale-factor', String(scale));
  }

  async function renderPage(index) {
    const entry = pages[index];
    if (!entry || entry.rendered || entry.task) return;

    const pdfPage = await pdf.getPage(index + 1);
    if (destroyed || entry.rendered) return;
    const viewport = pdfPage.getViewport({ scale });
    const dpr = window.devicePixelRatio || 1;

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const context = canvas.getContext('2d', { alpha: false });

    const task = pdfPage.render({ canvasContext: context, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
    entry.task = task;
    try {
      await task.promise;
    } catch (error) {
      entry.task = null;
      if (error?.name === 'RenderingCancelledException') return;
      throw error;
    }
    if (destroyed) return;

    const textEl = document.createElement('div');
    textEl.className = 'textLayer';
    const textLayer = new pdfjs.TextLayer({
      textContentSource: pdfPage.streamTextContent(),
      container: textEl,
      viewport,
    });
    await textLayer.render();
    if (destroyed) return;

    // 드래그할 때 글자 사이 빈틈을 덮는 칸. 없으면 선택이 앞으로 튄다. CSS가 .selecting일 때 끌어올린다.
    const end = document.createElement('div');
    end.className = 'endOfContent';
    textEl.appendChild(end);

    entry.el.replaceChildren(canvas, textEl);
    entry.canvas = canvas;
    entry.textEl = textEl;
    entry.textLayer = textLayer;
    entry.rendered = true;
    entry.task = null;
    drawHighlights(index);
  }

  function resetPage(index) {
    const entry = pages[index];
    if (!entry) return;
    entry.task?.cancel();
    entry.textLayer?.cancel();
    entry.task = null;
    entry.textLayer = null;
    entry.rendered = false;
    entry.canvas = null;
    entry.textEl = null;
    entry.el.replaceChildren();
    applySize(entry.el, index);
  }

  function setScale(next) {
    if (!pdf) return;
    const value = next === 'fit' ? fitWidthScale() : Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    if (Math.abs(value - scale) < 0.001) return;

    // 지금 보는 자리를 비율로 기억했다가 같은 자리로 돌아간다.
    const anchorPage = currentPage;
    const entry = pages[anchorPage - 1];
    const offsetRatio = entry ? (scrollEl.scrollTop - entry.el.offsetTop) / Math.max(1, entry.el.offsetHeight) : 0;

    scale = value;
    pages.forEach((_, index) => resetPage(index));
    for (const index of visible) renderPage(index);
    if (onScaleChange) onScaleChange(scale);

    const target = pages[anchorPage - 1];
    if (target) scrollEl.scrollTop = target.el.offsetTop + offsetRatio * target.el.offsetHeight;
  }

  function goTo(page, { instant = false, offsetRatio = 0 } = {}) {
    const entry = pages[page - 1];
    if (!entry) return;
    const top = Math.max(0, entry.el.offsetTop - PAGE_GAP + offsetRatio * entry.el.offsetHeight - 24);
    scrollEl.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
  }

  function updateCurrentPage() {
    if (pages.length === 0) return;
    const probe = scrollEl.scrollTop + scrollEl.clientHeight / 3;
    let found = 1;
    for (let i = 0; i < pages.length; i += 1) {
      const el = pages[i].el;
      if (el.offsetTop <= probe) found = i + 1;
      else break;
    }
    if (found !== currentPage) {
      currentPage = found;
      if (onPageChange) onPageChange(currentPage);
    }
  }

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; updateCurrentPage(); });
  };
  scrollEl.addEventListener('scroll', onScroll);

  // 드래그 중임을 글자 층에 알린다. (text-layer.css의 .selecting .endOfContent)
  const setSelecting = (on) => {
    for (const p of pages) p.textEl?.classList.toggle('selecting', on);
  };
  const onDown = (e) => { if (e.target.closest('.textLayer')) setSelecting(true); };
  const onUp = () => setSelecting(false);
  scrollEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);

  /** 기록의 자리를 노랗게 칠하고 그리로 간다. rects는 쪽 안의 비율. */
  function highlight(locator) {
    clearHighlight();
    if (!locator?.page) return;
    highlights = (locator.rects ?? []).map((r) => ({ page: locator.page, ...r }));
    drawHighlights(locator.page - 1);
    const first = locator.rects?.[0];
    goTo(locator.page, { offsetRatio: first ? Math.max(0, first.y - 0.08) : 0 });
  }

  function drawHighlights(index) {
    const entry = pages[index];
    if (!entry) return;
    entry.el.querySelectorAll('.pdf-highlight').forEach((n) => n.remove());
    for (const h of highlights) {
      if (h.page !== index + 1) continue;
      const mark = document.createElement('div');
      mark.className = 'pdf-highlight';
      mark.style.left = `${h.x * 100}%`;
      mark.style.top = `${h.y * 100}%`;
      mark.style.width = `${h.width * 100}%`;
      mark.style.height = `${h.height * 100}%`;
      entry.el.appendChild(mark);
    }
  }

  function clearHighlight() {
    highlights = [];
    pagesEl.querySelectorAll('.pdf-highlight').forEach((n) => n.remove());
  }

  function clear() {
    observer?.disconnect();
    observer = null;
    pages.forEach((_, index) => resetPage(index));
    pages = [];
    baseSizes = [];
    visible.clear();
    pagesEl.innerHTML = '';
    task?.destroy();
    task = null;
    pdf = null;
    currentPage = 1;
  }

  function destroy() {
    destroyed = true;
    scrollEl.removeEventListener('scroll', onScroll);
    scrollEl.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    clear();
    pagesEl.remove();
  }

  return {
    load,
    setScale,
    goTo,
    highlight,
    clearHighlight,
    destroy,
    get scale() { return scale; },
    get currentPage() { return currentPage; },
    get pageCount() { return pages.length; },
    get hasText() { return pages.some((p) => p.textEl && p.textEl.querySelector('span')); },
  };
}
