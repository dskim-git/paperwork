/**
 * pdf.js를 필요할 때만 불러온다. (2026-12-28 최적화)
 *
 * pdf.js는 압축 전 470 KB로, 정적으로 import하면 첫 번들에 통째로 들어가 PDF를 열지 않는 화면(현황, 후보, 논문 목록)
 * 에서도 내려받는다. 여기서 동적 import로 바꿔 PDF를 처음 열거나 글자를 뽑을 때 한 번만 받는다(별도 chunk).
 * 작업자(worker) 파일은 전부터 따로 있었고 pdf.js가 스스로 불러온다.
 */

let loading = null;

/** @returns {Promise<typeof import('pdfjs-dist')>} */
export function loadPdfjs() {
  loading ??= import('pdfjs-dist').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    return pdfjs;
  });
  return loading;
}
