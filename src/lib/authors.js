/**
 * 저자 이름 다루기. threadmark papers/schema.ts의 규칙을 옮겼다.
 *
 * 이름을 통짜 글자로 담지 않는 이유가 참고문헌에 있다. APA 7판은 영문 저자를
 * `Kim, D.`처럼 성과 이름을 갈라 적는다. "Daesoo Kim"만 들고 있으면 어디까지가
 * 성인지 알 수 없다. 사람 이름은 규칙으로 가를 수 없으므로 넣을 때 갈라 받는다.
 *
 * 저자 하나는 { family, given? }이다. given이 없으면 그대로 쓴다. 기관과 한국어 이름이 그렇다.
 *
 * 순수 모듈. 브라우저도 Firestore도 모른다. node --test로 검사한다.
 */

/**
 * 적어 넣은 저자 목록을 읽는다. 한 줄에 한 사람. 쉼표가 있으면 앞이 성, 뒤가 이름.
 *
 *   Kim, Daesoo        -> { family: "Kim", given: "Daesoo" }
 *   김대수              -> { family: "김대수" }
 *   한국교육과정평가원   -> { family: "한국교육과정평가원" }
 *
 * 쉼표가 없으면 가르지 않는다. 추측해서 가르면 틀리고, 잘못 가른 이름은 알아채기 어렵다.
 */
export function parseAuthorsInput(value) {
  return String(value ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const comma = line.indexOf(',');
      if (comma === -1) return { family: line };
      const family = line.slice(0, comma).trim();
      const given = line.slice(comma + 1).trim();
      if (family.length === 0) return { family: given };
      return given.length > 0 ? { family, given } : { family };
    })
    .filter((author) => author.family.length > 0);
}

/** 저장된 저자 목록을 다시 입력란에 넣을 수 있는 글로. */
export function formatAuthorsInput(authors) {
  return (authors ?? [])
    .map((a) => (a.given ? `${a.family}, ${a.given}` : a.family))
    .join('\n');
}

/**
 * 이름의 머리글자. "Kyeong-Hwa" -> "K.-H.", "Oh Nam" -> "O. N."
 * 붙임표로 이어진 이름은 붙임표를 남긴다. APA가 그렇게 적는다.
 */
export function initials(given) {
  return String(given ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) =>
      part
        .split('-')
        .filter(Boolean)
        .map((piece) => `${piece[0].toUpperCase()}.`)
        .join('-'),
    )
    .join(' ');
}

/** 한 사람을 짧게. 목록과 "저자 (연도)" 표시에 쓴다. 영문이면 성만, 한글이면 그대로. */
export function shortAuthors(authors, korean) {
  const list = authors ?? [];
  if (list.length === 0) return '';
  const name = (a) => (korean && a.given ? `${a.family}${a.given}` : a.family);
  if (list.length === 1) return name(list[0]);
  if (list.length === 2) return korean ? `${name(list[0])}, ${name(list[1])}` : `${name(list[0])} & ${name(list[1])}`;
  return korean ? `${name(list[0])} 외` : `${name(list[0])} et al.`;
}
