/**
 * 참고문헌 만들기. APA 7판을 따르되, 조각(저자, 연도, 제목, 학술지…)에서 만든다.
 *
 * 문자열만 담지 않는 이유: 조각이 있어야 나중에 표기를 고칠 수 있고, 정렬할 수 있고,
 * 표로 내보낼 수 있다. 사람이 고쳐 쓴 참고문헌(citationOverride)이 있으면 그것을 쓴다.
 *
 * 국문 논문과 영문 논문은 표기가 갈린다.
 *   영문  Kim, D., & Lee, K. (2024). Title. *Journal*, *56*(7), 1531–1551. https://doi.org/…
 *   국문  김대수, 이경화(2024). 제목. 학술지, 56(7), 1531–1551.
 * 한국어 표기는 이름을 가르지 않고, 저자와 연도 사이를 띄우지 않는다. 국내 학술지 관례다.
 *
 * 순수 모듈. 글자(text)와 HTML(html, 기울임 포함) 두 가지를 돌려준다.
 */

import { initials } from './authors.js';
import { doiUrl } from './doi.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function isKoreanStyle(paper) {
  return (paper.language ?? '') === 'ko';
}

export function englishAuthors(authors) {
  const names = (authors ?? []).map((a) => (a.given ? `${a.family}, ${initials(a.given)}` : a.family));
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]}, & ${names[1]}`;
  if (names.length <= 20) return `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`;
  // 21명 이상은 19명, 줄임표, 마지막 저자. APA 7판.
  return `${names.slice(0, 19).join(', ')}, . . . ${names[names.length - 1]}`;
}

export function koreanAuthors(authors) {
  return (authors ?? []).map((a) => (a.given ? `${a.family}${a.given}` : a.family)).join(', ');
}

/** 쪽 범위의 붙임표를 en dash로. "1531-1551" -> "1531–1551" */
function pages(value) {
  return String(value ?? '').trim().replace(/\s*-\s*/g, '–');
}

/**
 * 참고문헌을 만든다. { text, html, overridden }.
 * 빈 조각은 건너뛴다. 연도가 없으면 n.d.다. 비어 있다는 것과 틀린 것은 다르다.
 */
export function buildCitation(paper) {
  const override = (paper.citationOverride ?? '').trim();
  if (override) {
    return { text: override, html: escapeHtml(override), overridden: true };
  }

  const ko = isKoreanStyle(paper);
  const year = paper.year ? String(paper.year) : 'n.d.';
  const title = (paper.title ?? '').trim();
  const titleWithFlag = paper.isPreprint ? `${title} [${ko ? '심사 전 원고' : 'Preprint'}]` : title;
  const journal = (paper.journal ?? '').trim();
  const volume = (paper.volume ?? '').trim();
  const issue = (paper.issue ?? '').trim();
  const pageRange = pages(paper.pages);
  const link = doiUrl(paper.doi) ?? (paper.url ?? '').trim();

  const authors = ko ? koreanAuthors(paper.authors) : englishAuthors(paper.authors);

  const t = []; // text
  const h = []; // html

  if (authors) {
    t.push(ko ? `${authors}(${year}). ` : `${authors} (${year}). `);
    h.push(escapeHtml(t[t.length - 1]));
    if (titleWithFlag) {
      t.push(`${titleWithFlag}. `);
      h.push(escapeHtml(`${titleWithFlag}. `));
    }
  } else if (titleWithFlag) {
    // 저자가 없으면 제목이 저자 자리에 온다. (APA 7판 9.12)
    t.push(`${titleWithFlag}. (${year}). `);
    h.push(escapeHtml(t[t.length - 1]));
  }

  if (journal) {
    let source = journal;
    let sourceHtml = `<i>${escapeHtml(journal)}</i>`;
    if (volume) {
      source += `, ${volume}`;
      sourceHtml += `, <i>${escapeHtml(volume)}</i>`;
      if (issue) {
        source += `(${issue})`;
        sourceHtml += `(${escapeHtml(issue)})`;
      }
    } else if (issue) {
      source += `, (${issue})`;
      sourceHtml += `, (${escapeHtml(issue)})`;
    }
    if (pageRange) {
      source += `, ${pageRange}`;
      sourceHtml += `, ${escapeHtml(pageRange)}`;
    }
    t.push(`${source}. `);
    h.push(`${sourceHtml}. `);
  } else if (paper.publisher) {
    t.push(`${paper.publisher}. `);
    h.push(escapeHtml(`${paper.publisher}. `));
  }

  if (link) {
    t.push(link);
    h.push(`<a href="${escapeHtml(link)}" target="_blank" rel="noopener">${escapeHtml(link)}</a>`);
  }

  return { text: t.join('').trim(), html: h.join('').trim(), overridden: false };
}

/** 참고문헌 목록의 정렬 열쇠. 첫 저자 성, 그다음 연도. 한글과 영문이 섞이면 localeCompare가 가른다. */
export function citationSortKey(paper) {
  const first = paper.authors?.[0];
  const name = first ? first.family : (paper.title ?? '');
  return `${name.toLowerCase()} ${paper.year ?? 9999}`;
}

/** 본문 인용 "(Kim & Lee, 2024)" / "(김대수, 이경화, 2024)"에 쓰는 짧은 꼴. */
export function inTextAuthors(paper) {
  const list = paper.authors ?? [];
  const ko = isKoreanStyle(paper);
  const name = (a) => (ko && a.given ? `${a.family}${a.given}` : a.family);
  if (list.length === 0) return (paper.title ?? '').slice(0, 20);
  if (list.length === 1) return name(list[0]);
  if (list.length === 2) return ko ? `${name(list[0])}, ${name(list[1])}` : `${name(list[0])} & ${name(list[1])}`;
  return ko ? `${name(list[0])} 외` : `${name(list[0])} et al.`;
}
