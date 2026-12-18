/**
 * DOI 다루기. threadmark papers/schema.ts의 normalizeDoi를 옮겼다.
 *
 * 사람들은 DOI를 여러 모양으로 복사해 온다. 전부 같은 값이다.
 *   https://doi.org/10.1234/abcd   doi:10.1234/abcd   10.1234/abcd
 * 다른 모양으로 담아 두면 같은 논문을 두 번 넣었는지 찾을 수 없다. 담을 때는 알맹이만 남긴다.
 *
 * 순수 모듈.
 */

/** 알맹이만, 소문자로. `10.`으로 시작하지 않으면 DOI가 아니므로 null. */
export function normalizeDoi(value) {
  let text = String(value ?? '').trim();
  if (text.length === 0) return null;
  text = text.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  text = text.replace(/^doi:\s*/i, '');
  text = text.trim().toLowerCase();
  if (!text.startsWith('10.')) return null;
  return text;
}

/** 적었는데 알아볼 수 없는 경우. 조용히 버리지 않고 알려 주기 위해 가린다. */
export function doiWasRejected(raw) {
  return String(raw ?? '').trim().length > 0 && normalizeDoi(raw) === null;
}

export function doiUrl(doi) {
  return doi ? `https://doi.org/${doi}` : null;
}
