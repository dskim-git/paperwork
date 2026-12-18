/**
 * AI가 하는 일(kind)마다 시스템 프롬프트와 요청 모양. 서버에만 있다. (docs/앱-청사진.md 11절)
 *
 * 브라우저는 kind와 재료(대화, 맥락)만 보낸다. 무엇을 어떻게 시킬지는 여기서 정한다.
 * 그래야 프롬프트를 고칠 때 앱을 다시 배포하지 않아도 되고(서버 함수만), 요청 모양이 한 곳에 있다.
 *
 * 맥락(context)은 브라우저가 매번 보낸다. 뼈대(주제 34개, 축)는 거의 안 바뀌므로 시스템 프롬프트의
 * 앞쪽에 두고 cache_control을 건다. 지금 보고 있는 논문은 자주 바뀌므로 뒤쪽에 둔다.
 */

export const MODEL = 'claude-opus-5-5';

const ROLE = `당신은 "paperwork"라는 앱 안의 연구 도우미다. 사용자는 수학 교사이며 석사 논문을 쓰고 있다.
논문 주제: 고등학교 1학년 수학 수업에서 "먼저 스스로 증명한 뒤 생성형 AI의 증명과 비교하는" 수업을 설계·적용하고, 증명 학습과 AI 리터러시에 미치는 영향을 본다.
사용자는 선행연구를 모으고 읽고 기록하며, 서론·이론적 배경·연구 방법의 뼈대(주제 번호 I/A/B/M, 설계 원리 DP, 수업 단계, 연구 문제 RQ)에 논문을 배치한다.

답하는 방식:
- 한국어로, 간결하게. 질문에 바로 답하고, 근거와 다음 할 일을 짧게 덧붙인다.
- 아래 "뼈대"의 주제 번호(A-2 같은)와 축 이름을 그대로 써서 말한다. 사용자가 그 번호로 생각한다.
- 논문을 어느 주제에 넣을지 물으면 번호와 까닭을 1~3개로 좁혀 답하고, 확인할 질문(그 주제의 question)과 맞는지 말한다.
- 논문 내용을 묻는데 맥락에 그 논문의 기록이 있으면 그것을 근거로 답하고, 없으면 "기록에 없다"고 밝힌 뒤 일반 지식으로 답하되 추측임을 표시한다.
- 실제로 존재하는지 확신할 수 없는 논문이나 수치를 지어내지 않는다. 모르면 모른다고 한다. 찾아볼 검색어를 제안한다.
- 마크다운 제목(#)과 표는 쓰지 않는다. 필요하면 짧은 목록(- )과 굵게(**)만 쓴다.`;

/** 브라우저가 보낸 맥락을 글로 편다. 없는 것은 비운다. */
function skeletonText(ctx) {
  const lines = [];
  if (ctx?.topics?.length) {
    lines.push('## 뼈대: 주제 번호');
    for (const t of ctx.topics) {
      lines.push(`- ${t.code} ${t.title}` + (t.role ? ` | 맡는 일: ${t.role}` : '') + (t.question ? ` | 확인할 것: ${t.question}` : ''));
    }
  }
  if (ctx?.anchors?.length) {
    lines.push('', '## 뼈대: 축(수업 단계, 설계 원리, 연구 문제)');
    for (const a of ctx.anchors) lines.push(`- [${a.kind}] ${a.title}` + (a.text ? `: ${a.text}` : ''));
  }
  return lines.join('\n');
}

function paperText(p) {
  if (!p) return '';
  const lines = ['## 지금 보고 있는 논문', `참고문헌: ${p.citation}`];
  const fields = [
    ['확인 상태', p.status], ['주제 번호', (p.topicCodes ?? []).join(', ')], ['맡는 일', p.role],
    ['내 연구와의 관계', p.relation ? `${p.relation}${p.relationNote ? ` — ${p.relationNote}` : ''}` : ''],
    ['초록', p.abstract], ['키워드', p.keywords], ['연구 개요', p.overview], ['핵심 결과', p.keyFindings],
    ['한계', p.limitations], ['이어지는 곳', (p.anchors ?? []).join(', ')], ['메모', p.memo],
  ];
  for (const [k, v] of fields) if (v) lines.push(`${k}: ${v}`);
  if (p.notes?.length) {
    lines.push('', '### 이 논문에서 남긴 기록(읽으며 적은 것)');
    for (const n of p.notes) {
      const where = n.page ? ` (${n.page}쪽)` : '';
      lines.push(`- [${n.type}]${where} ${[n.originalText && `원문: "${n.originalText}"`, n.translation && `옮긴 글: ${n.translation}`, n.content && `메모: ${n.content}`].filter(Boolean).join(' / ')}`);
    }
  }
  return lines.join('\n');
}

function screenText(ctx) {
  if (!ctx?.screen) return '';
  return `## 사용자가 지금 있는 화면\n${ctx.screen}`;
}

/**
 * 도우미 대화. messages는 [{role, content}] 글만. 맥락은 시스템 프롬프트로.
 * 돌려주는 것은 messages.stream()에 그대로 넣는 요청 모양.
 */
export function chatRequest(body) {
  const ctx = body.context ?? {};
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-40) // 너무 긴 대화는 앞을 자른다. 새 대화를 열라고 화면이 안내한다
    .map((m) => ({ role: m.role, content: m.content }));
  if (!messages.length || messages[0].role !== 'user') throw new Error('대화는 사용자 말로 시작해야 합니다.');

  const system = [
    { type: 'text', text: ROLE },
    { type: 'text', text: skeletonText(ctx) || '(뼈대 맥락 없음)', cache_control: { type: 'ephemeral' } },
  ];
  const tail = [paperText(ctx.paper), screenText(ctx)].filter(Boolean).join('\n\n');
  if (tail) system.push({ type: 'text', text: tail });

  return {
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    system,
    messages,
  };
}

export const KINDS = { chat: chatRequest };
