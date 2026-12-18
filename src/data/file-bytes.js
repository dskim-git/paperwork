/**
 * PDF 바이트를 가져온다: 이 기기의 사본이 있으면 그것, 없으면 드라이브에서 받아 사본을 둔다.
 * 읽기 작업대(reader.js)와 AI 미리 읽기가 같은 순서를 따른다. (docs/앱-청사진.md 6.2절)
 *
 * interactive가 false인데 토큰이 없으면 NeedsConnect가 난다. 부르는 쪽이 "드라이브 연결" 단추를 내고
 * 그 클릭에서 interactive: true로 다시 부른다.
 */

import { downloadFile, fileMeta, requestToken } from './drive.js';
import { getCachedFile, putCachedFile } from './file-cache.js';

/**
 * @param {{ driveId: string, checksum?: string }} file  paperFiles 문서
 * @returns {Promise<{ bytes: ArrayBuffer, fromCache: boolean, meta: object|null }>}
 */
export async function loadFileBytes(file, { interactive = false, onStatus } = {}) {
  const cached = await getCachedFile(file.driveId);
  if (cached?.bytes && !(file.checksum && cached.checksum && cached.checksum !== file.checksum)) {
    return { bytes: cached.bytes, fromCache: true, meta: null };
  }
  onStatus?.('드라이브에서 내려받는 중…');
  if (interactive) await requestToken({ interactive: true });
  const meta = await fileMeta(file.driveId);
  const bytes = await downloadFile(file.driveId);
  await putCachedFile(file.driveId, bytes, meta.checksum);
  return { bytes, fromCache: false, meta };
}
