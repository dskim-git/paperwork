/**
 * 주장(Claim)과 근거(Evidence)의 모양. (docs/앱-청사진.md 2.5절)
 *
 * 주장은 내 논문의 서론과 이론적 배경에 들어갈 문장 하나다. 처음에는 청사진의 "확인할 질문"으로
 * 들어와(kind: question) 읽은 뒤 주장(kind: claim)으로 바뀐다. 10절 5번은 (가)로 정했다(2026-12-19):
 * 질문을 주장 후보로 둔다.
 *
 * 근거는 주장과 논문(또는 논문 안의 기록) 사이의 연결이다. 받친다 / 반대한다 / 조건을 단다.
 * 반대와 조건은 화면에서 같은 쪽(오른쪽)에 놓인다. "내 가설과 반대되는 결과도 넣는다"가 여기 산다.
 *
 * 여기 있는 함수는 브라우저도 Firestore도 모른다. 그래서 node --test로 검사한다.
 */

export const CLAIM_KINDS = [
  { value: 'question', label: '확인할 질문', hint: '아직 읽기 전. 읽은 뒤 문장을 고쳐 주장으로 바꾼다' },
  { value: 'claim', label: '주장', hint: '논문에 들어갈 문장. 받치는 논문이 있어야 한다' },
];

/** side: 지도에서 놓이는 쪽. for = 왼쪽(받침), against = 오른쪽(반대·조건). */
export const STANCES = [
  { value: 'supports', label: '받친다', short: '받침', side: 'for',
    description: '이 논문의 결과가 주장과 같은 방향이다. 논문에서 "~라고 보고되었다(저자, 연도)"로 쓸 수 있다' },
  { value: 'contradicts', label: '반대한다', short: '반대', side: 'against',
    description: '이 논문의 결과가 주장과 다르거나 반대다. 엇갈린 결과를 함께 적어야 논의가 솔직해진다' },
  { value: 'qualifies', label: '조건을 단다', short: '조건', side: 'against',
    description: '어떤 대상이나 상황에서만 성립한다고 말한다. "다만 ~한 경우에는"으로 붙는다' },
];

export function stanceOf(value) {
  return STANCES.find((s) => s.value === value) ?? STANCES[0];
}

export function claimKindLabel(value) {
  return CLAIM_KINDS.find((k) => k.value === value)?.label ?? '주장';
}

/** 절 이름. "2장 1절 생성형 AI와 학습". 절 번호는 같은 장 안의 순서로 센다(4절: 번호는 담지 않는다). */
export function sectionLabel(section, sections) {
  if (!section) return '절 없음';
  const siblings = sections.filter((s) => s.chapter === section.chapter).sort((a, b) => a.position - b.position);
  const n = siblings.findIndex((s) => s.code === section.code) + 1;
  return `${section.chapter}장 ${n}절 ${section.title}`;
}

/** 절 순서 → 절 안 position 순서. */
export function sortClaims(claims, sections) {
  const order = new Map(sections.map((s) => [s.code, s.position]));
  return [...claims].sort((a, b) =>
    (order.get(a.section) ?? 999) - (order.get(b.section) ?? 999)
    || (a.position ?? 0) - (b.position ?? 0)
    || (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

/** 절 안에서 맨 뒤에 놓일 position. */
export function nextPosition(claims, section) {
  const mine = claims.filter((c) => c.section === section);
  return mine.reduce((max, c) => Math.max(max, c.position ?? 0), 0) + 1;
}

/**
 * 절 안에서 주장을 한 칸 올리거나 내린다. 바뀐 문서들의 { id, position }을 돌려준다.
 * 끝에 있으면 빈 배열. position이 겹치거나 비어 있어도 되게, 절 전체를 1부터 다시 매긴다.
 */
export function moveClaim(claimsInSection, id, direction) {
  const list = [...claimsInSection].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const index = list.findIndex((c) => c.id === id);
  if (index === -1) return [];
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= list.length) return [];
  [list[index], list[target]] = [list[target], list[index]];
  const updates = [];
  list.forEach((c, i) => {
    if (c.position !== i + 1) updates.push({ id: c.id, position: i + 1 });
  });
  return updates;
}

/** 입력을 확인한다. { claim, errors } */
export function validateClaim(input) {
  const errors = [];
  const text = String(input.text ?? '').trim();
  const section = String(input.section ?? '').trim();
  const kind = CLAIM_KINDS.some((k) => k.value === input.kind) ? input.kind : 'claim';
  if (!text) errors.push('문장을 적어 주세요.');
  if (!section) errors.push('절을 골라 주세요.');
  return {
    claim: {
      ...input,
      text,
      section,
      kind,
      topicCodes: [...new Set((input.topicCodes ?? []).map(String).filter(Boolean))],
    },
    errors,
  };
}

/** 근거 입력을 확인한다. { evidence, errors } */
export function validateEvidence(input) {
  const errors = [];
  const claimId = String(input.claimId ?? '').trim();
  const paperId = String(input.paperId ?? '').trim();
  const stance = STANCES.some((s) => s.value === input.stance) ? input.stance : 'supports';
  if (!claimId) errors.push('주장을 골라 주세요.');
  if (!paperId) errors.push('논문을 골라 주세요.');
  return {
    evidence: {
      ...input,
      claimId,
      paperId,
      noteId: input.noteId ? String(input.noteId) : null,
      stance,
      note: String(input.note ?? '').trim(),
    },
    errors,
  };
}

/** 주장 하나의 근거를 왼쪽(받침)과 오른쪽(반대·조건)으로 가른다. */
export function splitEvidence(evidenceOfClaim) {
  const sorted = [...evidenceOfClaim].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  return {
    supporting: sorted.filter((e) => stanceOf(e.stance).side === 'for'),
    against: sorted.filter((e) => stanceOf(e.stance).side === 'against'),
  };
}

/**
 * 주장 하나의 상태. 현황판과 지도가 같은 셈을 쓴다.
 *   unsupported   근거가 하나도 없다 → 테두리로 드러낸다
 *   isQuestion    아직 "확인할 질문"이다
 *   oneSided      받침만 있고 반대·조건이 없다 → 상반된 결과를 찾아봤는지 묻는다
 *   citable       받침 가운데 전문 읽은 논문이 하나라도 있다
 */
export function claimFlags(claim, evidenceOfClaim, papersById) {
  const { supporting, against } = splitEvidence(evidenceOfClaim);
  const fulltext = (e) => papersById.get(e.paperId)?.status === 'fulltext';
  return {
    unsupported: evidenceOfClaim.length === 0,
    isQuestion: claim.kind === 'question',
    oneSided: supporting.length > 0 && against.length === 0,
    citable: supporting.some(fulltext),
    supporting: supporting.length,
    against: against.length,
  };
}

/**
 * 근거를 지운 뒤 기록의 claimIds에 그 주장이 남아야 하는가.
 * 같은 기록이 같은 주장에 다른 근거로도 이어져 있으면 남긴다.
 */
export function claimIdsAfterRemoval(note, removedEvidence, remainingEvidence) {
  if (!note || !removedEvidence.noteId || removedEvidence.noteId !== note.id) return note?.claimIds ?? [];
  const stillLinked = remainingEvidence.some(
    (e) => e.id !== removedEvidence.id && e.noteId === note.id && e.claimId === removedEvidence.claimId,
  );
  if (stillLinked) return note.claimIds ?? [];
  return (note.claimIds ?? []).filter((id) => id !== removedEvidence.claimId);
}

/**
 * 문장이 지금 어느 단계인가. 순서가 곧 일의 순서다.
 * stageOf(flags, stats): flags는 claimFlags(), stats는 { total, fulltext }(주제에 모은 논문 수와 전문 읽은 수).
 */
export const STAGES = [
  { key: 'find', label: '논문 찾기', hint: '이 주제에 모은 논문이 아직 없다' },
  { key: 'read', label: '읽기', hint: '논문은 있지만 전문을 읽은 것이 없다' },
  { key: 'link', label: '근거 잇기', hint: '읽은 논문을 아직 문장에 잇지 않았다' },
  { key: 'write', label: '문장 쓰기', hint: '근거는 있지만 아직 질문인 채다' },
  { key: 'done', label: '다 됨', hint: '주장이고, 전문을 읽은 근거가 있다' },
];

export function stageOf(flags, stats) {
  if (flags.unsupported) {
    if (stats.total === 0) return 'find';
    if (stats.fulltext === 0) return 'read';
    return 'link';
  }
  if (flags.isQuestion) return 'write';
  if (!flags.citable) return 'read';
  return 'done';
}
