/**
 * DOI로 서지 가져오기. 브라우저가 Crossref와 DataCite의 공개 API를 직접 부른다(둘 다 CORS를 연다. 열쇠 없음).
 *
 * Crossref를 먼저 본다. 학술지 논문은 거의 다 여기 있고, KCI·DBpia가 발급한 한국 DOI도 Crossref에 등록된다.
 * 없으면(404) DataCite. arXiv의 10.48550, Zenodo, 학위논문 저장소가 여기다.
 * 바꾸는 일은 lib/crossref.js. 여기서는 부르고 실패를 말로 바꾼다.
 */

import { paperFromCrossref, paperFromDatacite } from '../lib/crossref.js';
import { normalizeDoi } from '../lib/doi.js';

export class DoiLookupError extends Error {}

async function getJson(url, signal) {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 404) return null;
  if (!response.ok) throw new DoiLookupError(`서지 서버가 ${response.status}로 답했습니다. 잠시 뒤 다시 해 보세요.`);
  return response.json();
}

/** 서지 조각을 돌려준다. 못 찾으면 DoiLookupError. */
export async function lookupDoi(raw, { signal } = {}) {
  const doi = normalizeDoi(raw);
  if (!doi) throw new DoiLookupError('DOI는 10.으로 시작해야 합니다. 주소나 doi: 접두사는 떼어도 됩니다.');
  const timeout = AbortSignal.timeout(15000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const crossref = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, combined);
    if (crossref?.message) return paperFromCrossref(crossref.message);
    const datacite = await getJson(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, combined);
    if (datacite?.data?.attributes) return paperFromDatacite(datacite.data.attributes);
    throw new DoiLookupError('Crossref와 DataCite 어디에도 이 DOI가 없습니다. 자릿수를 다시 확인하거나, PDF가 있으면 "서지만 채우기"를 쓰세요.');
  } catch (error) {
    if (error instanceof DoiLookupError) throw error;
    if (error?.name === 'TimeoutError') throw new DoiLookupError('서지 서버가 15초 안에 답하지 않았습니다.');
    if (error?.name === 'AbortError') throw error;
    throw new DoiLookupError(`가져오지 못했습니다: ${error?.message ?? error}. 인터넷 연결을 확인하세요.`);
  }
}
