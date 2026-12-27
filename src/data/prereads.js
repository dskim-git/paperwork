/**
 * AI 미리 읽기 결과(Preread)의 순수 함수. (docs/앱-청사진.md 2.8절, 11절 2번)
 *
 * 미리 읽기는 논문을 읽기 전에 초벌로 돌리는 것이다. 그 결과를 바로 기록에 넣기보다, 남겨 두었다가
 * 논문을 읽으면서 그리고 다 읽고 나서 자기가 적은 것과 견주어 쓰는 쪽이 본래 쓰임이다(2026-12-28).
 * 그래서 결과는 Firestore `prereads`에 논문마다 하나(id = paperId) 남고, 기록 칸마다 "AI 의견" 단추로 꺼내 본다.
 *
 * 여기에는 Firestore도 DOM도 없다. 결과 JSON에서 "이 칸에 해당하는 AI의 글"을 고르는 일만 한다.
 */

/** 서버가 돌려주는 결과(summarize의 JSON 스키마) 가운데 기록 칸과 짝이 되는 것. key는 Paper의 칸 이름. */
export const OPINION_FIELDS = [
  { key: 'topicCodes', label: '주제 번호' },
  { key: 'role', label: '맡는 일' },
  { key: 'relation', label: '내 연구와의 관계' },
  { key: 'overview', label: '연구 개요' },
  { key: 'keyFindings', label: '핵심 결과' },
  { key: 'limitations', label: '한계' },
  { key: 'anchorIds', label: '이어지는 곳' },
  { key: 'keywords', label: '키워드' },
];

/** 기록에 짝이 되는 칸이 없는 것. 읽기 전·읽는 중에 보는 안내라 따로 칸을 만들어 보인다. */
export const OPINION_EXTRAS = [
  { key: 'summary', label: '읽기 전에', hint: '무엇을, 누구에게, 어떻게 했고, 무엇을 찾았는지' },
  { key: 'readingGuide', label: '특히 볼 곳', hint: '절 이름과 쪽 번호' },
  { key: 'cautions', label: '주의', hint: 'AI가 확신하지 못한 곳' },
];

const ALL_KEYS = new Set([...OPINION_FIELDS, ...OPINION_EXTRAS].map((f) => f.key));

/** Firestore에 둘 문서. 논문마다 하나라 id는 paperId다. */
export function prereadDoc(paperId, result, { fileId = null, fileName = '', at = Date.now() } = {}) {
  return {
    id: paperId,
    paperId,
    data: result.data ?? {},
    usage: result.usage ?? null,
    model: result.model ?? '',
    fileId,
    fileName,
    at,
  };
}

/**
 * 칸 하나에 대한 AI의 글. 없으면 ''.
 * 목록으로 오는 것(주제 번호, 이어지는 곳)은 "코드 — 까닭" 줄로 펴고, 관계는 "값 — 한 줄"로 만든다.
 * names: { topic(code) → 제목, anchor(code) → 제목, relation(value) → 이름 } 화면이 이름을 붙일 때 넘긴다.
 */
export function opinionText(preread, key, names = {}) {
  const d = preread?.data;
  if (!d || !ALL_KEYS.has(key)) return '';
  const topicName = names.topic ?? (() => '');
  const anchorName = names.anchor ?? ((code) => code);
  const relationName = names.relation ?? ((v) => v);
  switch (key) {
    case 'topicCodes':
      return (d.topicSuggestions ?? []).map((t) => `${t.code}${topicName(t.code) ? ` ${topicName(t.code)}` : ''}${t.reason ? ` — ${t.reason}` : ''}`).join('\n');
    case 'anchorIds':
      return (d.anchorSuggestions ?? []).map((a) => `${anchorName(a.code)}${a.reason ? ` — ${a.reason}` : ''}`).join('\n');
    case 'role':
      return d.roleSuggestion ?? '';
    case 'relation': {
      const r = d.relationSuggestion;
      if (!r?.value && !r?.note) return '';
      return [r.value ? relationName(r.value) : '', r.note ?? ''].filter(Boolean).join(' — ');
    }
    default:
      return String(d[key] ?? '');
  }
}

/** 칸마다 AI의 글이 있는지. 단추를 보일지 정할 때 쓴다. */
export function hasOpinion(preread, key) {
  return opinionText(preread, key).trim() !== '';
}

/** 미리 읽기 하나의 짧은 꼬리말: 언제, 어느 파일로, 어느 모델이. */
export function prereadCaption(preread) {
  if (!preread) return '';
  const when = preread.at ? new Date(preread.at).toISOString().slice(0, 10) : '';
  return [when, preread.fileName, preread.model].filter(Boolean).join(' · ');
}
