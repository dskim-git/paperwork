/**
 * 기록(Note)의 모양. (docs/앱-청사진.md 2.4절)
 *
 * 원문(originalText), 옮긴 글(translation), 내 메모(content)를 다른 칸에 담는다.
 * 한 칸에 섞으면 나중에 무엇이 인용이고 무엇이 내 해석인지 구분할 수 없다.
 * 인용은 원문이 없으면 저장하지 않는다. 그 구분이 이름뿐이면 안 된다.
 */

export const NOTE_TYPES = [
  { value: 'quote', label: '인용', needsOriginal: true, hint: '원문을 그대로 옮깁니다. 내 생각은 메모란에.' },
  { value: 'summary', label: '요약', needsOriginal: false, hint: '한 대목을 줄인 것' },
  { value: 'interpretation', label: '해석', needsOriginal: false, hint: '내가 읽은 뜻' },
  { value: 'question', label: '질문', needsOriginal: false, hint: '확인할 것' },
  { value: 'counterpoint', label: '반론', needsOriginal: false, hint: '동의하기 어려운 점과 근거' },
  { value: 'todo', label: '할 일', needsOriginal: false, hint: '참고문헌에서 따라갈 논문 등' },
];

export function noteTypeLabel(value) {
  return NOTE_TYPES.find((t) => t.value === value)?.label ?? '기록';
}

export function requiresOriginal(type) {
  return NOTE_TYPES.find((t) => t.value === type)?.needsOriginal ?? false;
}

/** 입력을 확인한다. { note, errors } */
export function validateNote(input) {
  const errors = [];
  const type = NOTE_TYPES.some((t) => t.value === input.type) ? input.type : 'interpretation';
  const originalText = (input.originalText ?? '').trim();
  const translation = (input.translation ?? '').trim();
  const content = (input.content ?? '').trim();

  if (requiresOriginal(type) && !originalText) errors.push('인용은 원문이 있어야 합니다.');
  if (!originalText && !translation && !content) errors.push('내용을 적어 주세요.');

  return {
    note: {
      ...input,
      type,
      originalText: originalText || null,
      translation: translation || null,
      content: content || null,
      claimIds: input.claimIds ?? [],
    },
    errors,
  };
}
