/**
 * DOI로 서지 가져오기. 브라우저가 Crossref와 DataCite의 공개 API를 직접 부른다(둘 다 CORS를 연다. 열쇠 없음).
 *
 * Crossref를 먼저 본다. 학술지 논문은 거의 다 여기 있고, KCI·DBpia가 발급한 한국 DOI도 Crossref에 등록된다.
 * 없으면(404) DataCite. arXiv의 10.48550, Zenodo, 학위논문 저장소가 여기다.
 * 바꾸는 일은 lib/crossref.js. 여기서는 부르고 실패를 말로 바꾼다.
 */

import { abstractFromInvertedIndex, openCopies, paperFromCrossref, paperFromDatacite } from '../lib/crossref.js';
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

/**
 * DOI로 초록만 가져온다. { abstract, source }. 후보 화면의 "초록 불러오기".
 *
 * 출판사 사이트가 내려가 DOI 주소가 열리지 않는 날에도(2026-12-29 Springer Nature 503) 초록은 읽을 수 있게,
 * 출판사가 아닌 공개 색인을 차례로 본다: Crossref → DataCite(arXiv 등) → OpenAlex → Semantic Scholar.
 * 못 찾으면 DoiLookupError(색인에 초록이 없으면 notFound가 참). 모두 열쇠 없이 CORS를 연다. 보내는 것은 DOI뿐이다. 한 곳이 실패해도(503, 한도) 다음 곳으로 넘어간다.
 */
export async function lookupAbstract(raw, { signal } = {}) {
  const doi = normalizeDoi(raw);
  if (!doi) throw new DoiLookupError('DOI가 없어 초록을 불러올 수 없습니다.');
  const path = encodeURIComponent(doi).replace(/%2F/gi, '/');
  const sources = [
    ['Crossref', `https://api.crossref.org/works/${encodeURIComponent(doi)}`, (j) => (j?.message ? paperFromCrossref(j.message).abstract : '')],
    ['DataCite', `https://api.datacite.org/dois/${encodeURIComponent(doi)}`, (j) => (j?.data?.attributes ? paperFromDatacite(j.data.attributes).abstract : '')],
    ['OpenAlex', `https://api.openalex.org/works/doi:${path}?select=abstract_inverted_index`, (j) => abstractFromInvertedIndex(j?.abstract_inverted_index)],
    ['Semantic Scholar', `https://api.semanticscholar.org/graph/v1/paper/DOI:${path}?fields=abstract`, (j) => String(j?.abstract ?? '').trim()],
  ];
  let reached = 0;
  for (const [source, url, pick] of sources) {
    try {
      const timeout = AbortSignal.timeout(12000);
      const json = await getJson(url, signal ? AbortSignal.any([signal, timeout]) : timeout);
      reached += 1;
      const abstract = pick(json);
      if (abstract) return { abstract, source };
    } catch (error) {
      if (error?.name === 'AbortError' && signal?.aborted) throw error;
    }
  }
  // 색인에 닿았는데 초록이 없는 것(notFound)과 닿지 못한 것을 가린다. 앞의 것은 다시 해도 같으므로 화면이 단추를 거둔다.
  if (reached) throw Object.assign(new DoiLookupError('공개 색인(Crossref, OpenAlex, Semantic Scholar)에 이 논문의 초록이 없습니다.'), { notFound: true });
  throw new DoiLookupError('색인 서버에 닿지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 해 보세요.');
}

/**
 * DOI로 누구나 열 수 있는 사본을 찾는다(OpenAlex). [{ label, href, pdf }]. 없으면 빈 목록.
 * 색인에 닿지 못하면 DoiLookupError(다시 해 볼 수 있게 "없음"과 가린다).
 */
export async function lookupOpenCopies(raw, { signal } = {}) {
  const doi = normalizeDoi(raw);
  if (!doi) return [];
  const path = encodeURIComponent(doi).replace(/%2F/gi, '/');
  const timeout = AbortSignal.timeout(12000);
  try {
    const json = await getJson(`https://api.openalex.org/works/doi:${path}?select=locations`, signal ? AbortSignal.any([signal, timeout]) : timeout);
    return openCopies(json?.locations);
  } catch (error) {
    if (error?.name === 'AbortError' && signal?.aborted) throw error;
    throw new DoiLookupError('공개본을 찾는 색인(OpenAlex)에 닿지 못했습니다. 잠시 뒤 다시 해 보세요.');
  }
}
