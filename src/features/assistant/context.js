/**
 * 도우미에게 보내는 맥락. 뼈대(주제, 축)와 지금 화면의 논문. (docs/앱-청사진.md 11절)
 *
 * 매번 전부 보낸다. 뼈대는 거의 안 바뀌어 서버가 캐시하고, 논문은 지금 것 하나뿐이라 작다.
 * 기록은 최근 60개까지. 그보다 많으면 사용자가 직접 물을 때 쪽을 짚어 주는 편이 낫다.
 */

import { buildCitation } from '../../lib/apa.js';
import { labelOf, PAPER_STATUSES, RELATIONS } from '../../data/papers.js';
import { noteTypeLabel } from '../../data/notes.js';
import * as store from '../../data/store.js';

/** 지금 주소가 가리키는 논문 id. /papers/:id 또는 /read/:id. 없으면 null. */
export function currentPaperId() {
  const m = location.hash.match(/^#\/(papers|read)\/([^/?]+)/);
  if (!m || m[2] === 'new') return null;
  return m[2];
}

export function describeScreen() {
  const h = location.hash.replace(/^#/, '') || '/';
  if (h === '/') return '현황판';
  if (h.startsWith('/read/')) return '읽기 작업대(PDF를 읽는 중)';
  if (h.startsWith('/papers/new')) return '새 논문 넣기';
  if (h.startsWith('/papers/')) return '논문 한 편 보기·고치기';
  if (h.startsWith('/papers')) return '논문 목록';
  if (h.startsWith('/claims')) return '주장과 근거';
  return h;
}

export function buildContext() {
  const topics = store.all('topics').sort((a, b) => a.position - b.position)
    .map((t) => ({ code: t.code, title: t.title, role: t.role ?? '', question: t.question ?? '' }));
  const anchors = store.all('anchors').sort((a, b) => a.position - b.position)
    .map((a) => ({ kind: a.kind, title: a.title, text: a.text ?? a.activity ?? '' }));

  let paper = null;
  const id = currentPaperId();
  const p = id ? store.byId('papers', id) : null;
  if (p) {
    const anchorTitles = (p.anchorIds ?? []).map((aid) => store.byId('anchors', aid)?.title).filter(Boolean);
    const notes = store.where('notes', (n) => n.paperId === p.id)
      .sort((a, b) => (a.locator?.page ?? 0) - (b.locator?.page ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0))
      .slice(0, 60)
      .map((n) => ({
        type: noteTypeLabel(n.type), page: n.locator?.page ?? null,
        originalText: n.originalText ?? '', translation: n.translation ?? '', content: n.content ?? '',
      }));
    paper = {
      id: p.id,
      citation: buildCitation(p).text,
      status: labelOf(PAPER_STATUSES, p.status),
      topicCodes: p.topicCodes ?? [],
      role: p.role ?? '',
      relation: labelOf(RELATIONS, p.relation),
      relationNote: p.relationNote ?? '',
      abstract: p.abstract ?? '', keywords: p.keywords ?? '',
      overview: p.overview ?? '', keyFindings: p.keyFindings ?? '', limitations: p.limitations ?? '', memo: p.memo ?? '',
      anchors: anchorTitles,
      notes,
    };
  }

  return { topics, anchors, paper, screen: describeScreen() };
}
