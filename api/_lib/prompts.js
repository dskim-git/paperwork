/**
 * AI가 하는 일(kind)마다 시스템 프롬프트와 요청 모양. 서버에만 있다. (docs/앱-청사진.md 11절)
 *
 * 브라우저는 kind와 재료(대화, 맥락)만 보낸다. 무엇을 어떻게 시킬지는 여기서 정한다.
 * 그래야 프롬프트를 고칠 때 앱을 다시 배포하지 않아도 되고(서버 함수만), 요청 모양이 한 곳에 있다.
 *
 * 맥락(context)은 브라우저가 매번 보낸다. 뼈대(주제 34개, 축)는 거의 안 바뀌므로 시스템 프롬프트의
 * 앞쪽에 두고 cache_control을 건다. 지금 보고 있는 논문은 자주 바뀌므로 뒤쪽에 둔다.
 */

import { DEFAULT_MODELS } from './models.js';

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
    model: DEFAULT_MODELS.chat,
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    system,
    messages,
  };
}

const PAPER_ROLES = ['실태 근거', '위험 근거', '가까운 선행연구', '상반된 결과', '이론', '설계 원리의 근거', '도구', '분석 방법의 선례', '논의에서 견줄 연구'];

/** 읽기 전 요약이 돌려주는 모양. 서버가 이 틀로 답을 받아(structured output) 브라우저에 그대로 준다. */
const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bibliography', 'summary', 'overview', 'keyFindings', 'limitations', 'keywords', 'topicSuggestions', 'roleSuggestion', 'relationSuggestion', 'anchorSuggestions', 'readingGuide', 'cautions'],
  properties: {
    bibliography: {
      type: 'object', additionalProperties: false,
      required: ['title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'language'],
      properties: {
        title: { type: 'string', description: '원문 제목 그대로. PDF에서 확인되지 않으면 빈 글자' },
        authors: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['family', 'given'], properties: { family: { type: 'string' }, given: { type: 'string', description: '한글 이름은 family에 전체를 넣고 given은 빈 글자' } } } },
        year: { type: 'integer', description: '모르면 0' },
        journal: { type: 'string' }, volume: { type: 'string' }, issue: { type: 'string' }, pages: { type: 'string' },
        doi: { type: 'string', description: '10.으로 시작하는 알맹이만. 없으면 빈 글자' },
        language: { type: 'string', enum: ['ko', 'en', ''] },
      },
    },
    summary: { type: 'string', description: '읽기 전에 볼 안내. 무엇을, 누구에게, 어떻게 했고, 무엇을 찾았는지 한국어 5~8문장' },
    overview: { type: 'string', description: '연구 개요 칸에 넣을 글: 대상(학교급, 인원), 과제, 설계, 측정. 2~4문장' },
    keyFindings: { type: 'string', description: '핵심 결과 칸에 넣을 글. 결과마다 쪽 번호를 (p.12)처럼 붙인다. 3~6문장' },
    limitations: { type: 'string', description: '한계 칸에 넣을 글. 저자가 밝힌 한계와 이 연구가 메울 수 있는 빈 곳. 1~3문장' },
    keywords: { type: 'string', description: '쉼표로 나눈 키워드. 논문에 적힌 것이 있으면 그것' },
    topicSuggestions: { type: 'array', description: '많아야 3개', items: { type: 'object', additionalProperties: false, required: ['code', 'reason'], properties: { code: { type: 'string', description: '뼈대의 주제 번호 그대로(A-2 등)' }, reason: { type: 'string', description: '한 문장' } } } },
    roleSuggestion: { type: 'string', description: `맡는 일 하나. 다음 중 하나이거나 빈 글자: ${PAPER_ROLES.join(', ')}` },
    relationSuggestion: { type: 'object', additionalProperties: false, required: ['value', 'note'], properties: { value: { type: 'string', enum: ['supports', 'contradicts', 'extends', 'borrows', ''] }, note: { type: 'string', description: '관계 한 줄' } } },
    anchorSuggestions: { type: 'array', description: '많아야 4개', items: { type: 'object', additionalProperties: false, required: ['code', 'reason'], properties: { code: { type: 'string', description: '축의 코드 그대로(stage-1, DP1, RQ2-1 등)' }, reason: { type: 'string' } } } },
    readingGuide: { type: 'string', description: '읽을 때 특히 볼 곳. 절 이름과 쪽 번호로 3~5개. 사용자의 연구와 직접 닿는 부분 위주' },
    cautions: { type: 'string', description: '확신이 낮은 곳. 글자가 깨졌거나, 번역본이거나, 표와 그림을 못 읽은 경우 등. 없으면 빈 글자' },
  },
};

const SUMMARIZE_ROLE = `당신은 "paperwork" 앱의 읽기 전 요약 도우미다. 사용자는 수학 교사이며 석사 논문을 쓴다. 지금 한 편의 논문 PDF에서 뽑은 글자를 받는다.
사용자가 이 논문을 읽기 전에 참고할 안내와, 논문 기록 칸(연구 개요, 핵심 결과, 한계)에 넣을 초안을 만든다.

사용자의 연구: 고등학교 1학년 수학 수업에서 "먼저 스스로 증명한 뒤 생성형 AI의 증명과 비교하는" 수업을 설계·적용하고, 증명 학습과 AI 리터러시에 미치는 영향을 본다.

지킬 것:
- 글자에 있는 것만 쓴다. 없는 수치·결과를 지어내지 않는다. 쪽 번호는 글자 앞의 [p.N] 표식을 따른다.
- 서지는 PDF에서 확인되는 것만 채운다. 확인 안 되면 비운다. 그럴듯하게 메우지 않는다.
- 주제 번호와 축은 아래 뼈대에 있는 코드만 쓴다. 맞는 것이 없으면 비운다.
- 번역본이면 원문 제목과 저자는 번역본 머리나 각주에서 찾고, 못 찾으면 비운다.
- 한국어로 쓴다. 전문 용어는 원어를 괄호에 둘 수 있다.`;

function skeletonForSummary(ctx) {
  return skeletonText({ topics: ctx.topics, anchors: ctx.anchors });
}

const MAX_TEXT_CHARS = 600_000; // 대략 20만 토큰. 보통 논문은 10만 글자 안팎이다

export function summarizeRequest(body) {
  const text = String(body.text ?? '');
  if (text.trim().length < 200) throw new Error('PDF에서 뽑은 글자가 너무 적습니다. 스캔본이면 글자 층이 없어 요약할 수 없습니다.');
  const clipped = text.length > MAX_TEXT_CHARS;
  const p = body.paper ?? {};
  const known = [
    p.title && `제목: ${p.title}`, p.authors && `저자: ${p.authors}`, p.year && `연도: ${p.year}`, p.journal && `학술지: ${p.journal}`,
    p.doi && `DOI: ${p.doi}`, p.abstract && `초록(사용자가 적어 둔 것): ${p.abstract}`, p.memo && `사용자 메모: ${p.memo}`,
  ].filter(Boolean).join('\n');

  return {
    model: DEFAULT_MODELS.summarize,
    max_tokens: 16000,
    output_config: { effort: 'high', format: { type: 'json_schema', schema: SUMMARY_SCHEMA } },
    system: [
      { type: 'text', text: SUMMARIZE_ROLE },
      { type: 'text', text: skeletonForSummary(body) || '(뼈대 맥락 없음)', cache_control: { type: 'ephemeral' } },
    ],
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: `이미 적혀 있는 것:\n${known || '(없음)'}\n\nPDF ${body.pages ?? '?'}쪽${body.truncated || clipped ? ' (일부만 보냄)' : ''}에서 뽑은 글자:` },
        { type: 'text', text: clipped ? text.slice(0, MAX_TEXT_CHARS) : text },
        { type: 'text', text: '위 글자로 정해진 모양(JSON)에 맞춰 답하라.' },
      ],
    }],
  };
}

/** 서지만. PDF 첫 몇 쪽으로 빠르고 싸게. 올리거나 고른 직후 저절로 돈다. */
const BIBLIO_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bibliography', 'isTranslation', 'cautions'],
  properties: {
    bibliography: SUMMARY_SCHEMA.properties.bibliography,
    isTranslation: { type: 'boolean', description: '번역본이면 true. 그때 서지는 원문의 것을 적는다' },
    cautions: { type: 'string', description: '확신이 낮은 칸과 까닭. 없으면 빈 글자' },
  },
};

const BIBLIO_ROLE = `당신은 "paperwork" 앱의 서지 도우미다. 논문 PDF의 앞쪽 몇 쪽에서 뽑은 글자를 받아 서지(제목, 저자, 연도, 학술지, 권, 호, 쪽, DOI, 언어)를 찾는다.
- 글자에서 확인되는 것만 적는다. 없으면 비운다. 그럴듯하게 메우지 않는다. 틀린 서지는 빈 서지보다 나쁘다.
- 저자는 PDF에 적힌 순서대로. 영문은 family/given을 가르고, 한글 이름은 family에 전체를 넣고 given은 비운다.
- 머리글·바닥글·DOI 줄·인용 안내(Cite as, To cite this article)가 있으면 그것이 가장 믿을 만하다.
- 번역본이면 원문 제목과 저자를 찾아 적고 isTranslation을 true로 한다.
- DOI는 10.으로 시작하는 알맹이만.`;

export function bibliographyRequest(body) {
  const text = String(body.text ?? '');
  if (text.trim().length < 100) throw new Error('PDF 앞쪽에서 뽑은 글자가 너무 적습니다. 스캔본이면 서지를 읽을 수 없습니다.');
  return {
    model: DEFAULT_MODELS.bibliography,
    max_tokens: 4000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: BIBLIO_SCHEMA } },
    system: [{ type: 'text', text: BIBLIO_ROLE }],
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: `파일 이름: ${body.fileName ?? '(모름)'}

PDF 앞 ${body.usedPages ?? '?'}쪽(전체 ${body.pages ?? '?'}쪽)에서 뽑은 글자:` },
        { type: 'text', text: text.slice(0, 60_000) },
        { type: 'text', text: '정해진 모양(JSON)에 맞춰 서지를 답하라.' },
      ],
    }],
  };
}

/** kind → { build, json }. json이면 서버가 답 전체를 JSON으로 풀어 result로 보낸다. */
export const KINDS = {
  chat: { build: chatRequest, json: false },
  summarize: { build: summarizeRequest, json: true },
  bibliography: { build: bibliographyRequest, json: true },
};
