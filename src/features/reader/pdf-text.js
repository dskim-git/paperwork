/**
 * PDF에서 글자를 뽑는다. AI 읽기 전 요약의 재료. (docs/앱-청사진.md 11절)
 *
 * 쪽마다 [p.N] 표식을 앞에 붙인다. 모델이 쪽 번호를 짚을 수 있게 하려는 것이다.
 * 글자 층이 없는 스캔본은 빈 글자만 나온다. 그때는 부르는 쪽이 "요약할 수 없다"고 알린다.
 */

import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

/**
 * @param {ArrayBuffer|Uint8Array} bytes
 * @param {{ maxPages?: number, onPage?: (done: number, total: number) => void }} [options]
 * @returns {Promise<{ text: string, pages: number, usedPages: number, truncated: boolean }>}
 */
export async function extractPdfText(bytes, { maxPages = 80, onPage } = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const task = pdfjs.getDocument({ data });
  const pdf = await task.promise;
  try {
    const total = pdf.numPages;
    const usedPages = Math.min(total, maxPages);
    const chunks = [];
    for (let n = 1; n <= usedPages; n += 1) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const lines = [];
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) { lines.push(line); line = ''; } else if (item.str && !item.str.endsWith(' ')) line += ' ';
      }
      if (line) lines.push(line);
      chunks.push(`[p.${n}]\n${lines.join('\n').replace(/[ \t]+\n/g, '\n').trim()}`);
      onPage?.(n, usedPages);
    }
    return { text: chunks.join('\n\n'), pages: total, usedPages, truncated: usedPages < total };
  } finally {
    await task.destroy(); // pdfjs-dist 6: destroy는 문서가 아니라 읽기 작업에 있다
  }
}
