/**
 * PDF 바이트의 브라우저 사본. (docs/앱-청사진.md 6절)
 *
 * 진짜 저장소는 Google Drive다. 여기는 같은 파일을 기기마다 한 번만 내려받기 위한 사본이고,
 * 지워져도 잃는 것이 없다. 아이패드 Safari가 7일 안 연 사이트의 저장소를 지우는 것도 그래서 괜찮다.
 *
 * 열쇠는 Drive 파일 id. 값은 { bytes, checksum, at }. checksum이 Drive의 것과 다르면 다시 받는다.
 */

import { openDB } from 'idb';

const DB_NAME = 'paperwork';
const STORE = 'files';

let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
      },
    });
  }
  return dbPromise;
}

export async function getCachedFile(driveId) {
  try {
    return (await (await db()).get(STORE, driveId)) ?? null;
  } catch {
    return null; // 사본은 없어도 된다. 저장소가 막혀 있으면 매번 내려받는다.
  }
}

export async function putCachedFile(driveId, bytes, checksum) {
  try {
    await (await db()).put(STORE, { bytes, checksum: checksum ?? null, at: Date.now() }, driveId);
  } catch {
    /* 담지 못해도 읽는 데는 지장이 없다 */
  }
}

export async function removeCachedFile(driveId) {
  try {
    await (await db()).delete(STORE, driveId);
  } catch {
    /* 없으면 그만 */
  }
}
