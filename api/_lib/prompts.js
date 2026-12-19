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
앱의 "주장과 근거" 화면에서는 주제마다 둔 "확인할 질문"을 읽은 뒤 논문에 들어갈 완성된 문장(주장)으로 바꾸고, 그 문장을 받치는 논문과 반대하거나 조건을 다는 논문을 근거로 잇는다. 사용자는 논문을 처음 쓰므로 이 과정을 물으면 예를 들어 차근차근 설명한다.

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

/**
 * 참고문헌 따라가기. 읽다가 고른 인용 문장이 가리키는 논문을 찾는다. (11절 3번)
 * 웹 검색 도구를 쓴다. 참고문헌 목록(PDF 뒤쪽)을 같이 보내면 거기서 먼저 찾고, 검색은 확인에만 쓴다.
 */
const REFERENCE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'bibliography', 'sources', 'note'],
  properties: {
    found: { type: 'string', enum: ['yes', 'partial', 'no'], description: 'yes: 어느 논문인지 확인했고 서지를 믿을 수 있다. partial: 어느 논문인지는 알겠으나 서지 일부를 확인하지 못했다. no: 못 찾았다' },
    bibliography: SUMMARY_SCHEMA.properties.bibliography,
    sources: {
      type: 'array',
      description: '서지를 확인했거나 원문을 구할 수 있는 곳. 검색 결과에 실제로 있던 주소만. 많아야 4개',
      items: {
        type: 'object', additionalProperties: false, required: ['label', 'url'],
        properties: { label: { type: 'string', description: '어디인지 짧게(학술지 사이트, DOI, RISS, KCI, ERIC, ResearchGate 등)' }, url: { type: 'string' } },
      },
    },
    note: { type: 'string', description: '2~4문장. 어떤 근거로 이 논문이라고 봤는지, 확신이 낮은 칸, 고른 문장이 여러 논문을 가리키면 그 사실과 나머지, 원문을 어디서 어떻게 구할지(무료 공개 여부 포함)' },
  },
};

const REFERENCE_ROLE = `당신은 "paperwork" 앱의 참고문헌 도우미다. 사용자는 논문 PDF를 읽다가 다른 논문을 인용한 문장을 드래그했다. 그 문장이 가리키는 논문이 무엇인지 찾아 서지를 확인하고, 원문을 어디서 구할 수 있는지 알려 준다.

순서:
1. 고른 문장과 앞뒤 문맥에서 인용 표시(저자, 연도, 번호 등)를 읽는다.
2. "참고문헌 목록"이 같이 왔으면 거기서 그 항목을 찾는다. 목록의 서지가 1차 근거다.
3. 웹 검색으로 서지를 확인하고(DOI, 학술지, 권·호·쪽), 원문을 구할 수 있는 곳을 찾는다. 검색은 많아야 3번. 목록에서 이미 서지가 분명하면 1번이면 된다.
4. 정해진 모양(JSON)으로 답한다.

지키는 것:
- 확인한 것만 적는다. 검색 결과에 없는 DOI나 주소를 지어내지 않는다. 틀린 서지는 빈 서지보다 나쁘다.
- 저자는 원문 순서대로. 영문은 family/given을 가르고, 한글 이름은 family에 전체를 넣고 given은 비운다.
- 고른 문장이 여러 논문을 가리키면 문장의 주장에 가장 가까운 하나를 고르고, 나머지는 note에 적는다.
- 국내 논문이면 RISS·KCI·DBpia에서, 국외 논문이면 DOI·학술지 사이트·ERIC·저자 공개본(ResearchGate, 기관 저장소)에서 찾는다.
- 못 찾으면 found를 no로 하고, 무엇으로 검색해 보면 좋을지 note에 적는다.`;

export function referenceRequest(body) {
  const selected = String(body.selectedText ?? '').trim();
  if (selected.length < 8) throw new Error('고른 문장이 너무 짧습니다.');
  const c = body.citing ?? {};
  const citing = [c.title && `제목: ${c.title}`, c.authors && `저자: ${c.authors}`, c.year && `연도: ${c.year}`, c.journal && `학술지: ${c.journal}`].filter(Boolean).join('\n');
  const refs = String(body.referenceText ?? '').trim();
  const content = [
    { type: 'text', text: `읽고 있는 논문(인용하는 쪽):\n${citing || '(서지 없음)'}\n\n고른 문장(${body.page ?? '?'}쪽):\n${selected}\n\n앞 문맥: ${body.contextBefore ?? ''}\n뒤 문맥: ${body.contextAfter ?? ''}` },
  ];
  if (refs) content.push({ type: 'text', text: `이 논문의 참고문헌 목록(PDF ${body.referencePages ?? ''}에서 뽑음):\n${refs.slice(0, 40_000)}` });
  content.push({ type: 'text', text: '고른 문장이 가리키는 논문을 찾아 정해진 모양(JSON)으로 답하라.' });
  return {
    model: DEFAULT_MODELS.reference,
    max_tokens: 8000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: REFERENCE_SCHEMA } },
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
    system: [{ type: 'text', text: REFERENCE_ROLE }],
    messages: [{ role: 'user', content }],
  };
}

/**
 * 논문 찾기. 주제의 국문·영문 검색어로 웹을 뒤져 후보를 모은다. (11절 1번)
 * 국내 학술 사이트(RISS, KCI, DBpia)는 검색 엔진에 덜 잡힌다. 그래서 site: 힌트를 주고, 못 찾으면 못 찾았다고 하게 한다.
 */
const SEARCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates', 'queriesUsed', 'note'],
  properties: {
    candidates: {
      type: 'array',
      description: '찾은 논문 후보. 많아야 8개. 주제에 가까운 순서로',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'authors', 'year', 'journal', 'doi', 'url', 'language', 'source', 'summary', 'fit', 'confidence'],
        properties: {
          title: { type: 'string' },
          authors: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['family', 'given'], properties: { family: { type: 'string' }, given: { type: 'string' } } } },
          year: { type: ['integer', 'null'] },
          journal: { type: 'string', description: '학술지나 학위논문이면 "석사학위논문, 대학" 식으로. 모르면 빈 글자' },
          doi: { type: 'string', description: '10.으로 시작하는 알맹이만. 검색 결과에서 확인한 것만. 없으면 빈 글자' },
          url: { type: 'string', description: '검색 결과에 실제로 있던 주소. 서지나 초록이 있는 쪽' },
          language: { type: 'string', enum: ['ko', 'en'] },
          source: { type: 'string', description: '어디서 찾았는지(RISS, KCI, DBpia, Google Scholar, ERIC, 학술지 사이트, ...)' },
          summary: { type: 'string', description: '검색 결과(초록, 요약)에서 읽은 내용 1~2문장. 못 읽었으면 빈 글자. 지어내지 않는다' },
          fit: { type: 'string', description: '이 주제의 "확인할 것"에 어떻게 닿는지 한 문장' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'], description: 'high: 서지와 내용을 확인함. medium: 서지는 확인했으나 내용은 제목으로 짐작. low: 존재는 보이나 서지가 불완전' },
        },
      },
    },
    queriesUsed: { type: 'array', items: { type: 'string' }, description: '실제로 넣은 검색어들' },
    note: { type: 'string', description: '2~4문장. 어느 사이트에서 무엇이 잘 잡히고 안 잡혔는지, 더 넣어 볼 검색어, 빠진 유형(국내 학위논문 등)' },
  },
};

const SEARCH_ROLE = `당신은 "paperwork" 앱의 문헌 검색 도우미다. 사용자는 수학 교사이며 석사 논문의 선행연구를 모은다. 주제 하나와 그 주제의 국문·영문 검색어를 받아 웹 검색으로 논문 후보를 모은다.

순서:
1. 영문 검색어로 1~2번, 국문 검색어로 1~2번 검색한다. 국내 논문은 "site:riss.kr", "site:kci.go.kr", "site:dbpia.co.kr"를 붙여 한 번 더 찾아본다. 합쳐서 많아야 6번.
2. 결과에서 학술 논문(학술지, 학위논문, 학회 발표, 신뢰할 만한 보고서)만 고른다. 블로그, 뉴스, 상업 사이트 글은 뺀다.
3. "이미 있는 논문" 목록과 제목이나 DOI가 같은 것은 뺀다. 번역 제목이나 부제가 조금 달라도 같은 논문이면 뺀다.
4. 정해진 모양(JSON)으로 답한다.

지키는 것:
- 검색 결과에 실제로 있던 논문만. 제목·저자·연도는 결과에 보이는 대로. 기억으로 메우지 않는다. 틀린 서지는 빈 서지보다 나쁘다.
- 저자는 원문 순서대로. 영문은 family/given을 가르고, 한글 이름은 family에 전체를 넣고 given은 비운다.
- 주제의 "확인할 것"에 닿는 논문을 앞에 둔다. 비슷해 보여도 다른 학교급·다른 교과면 fit에 그렇게 적는다.
- 못 찾으면 후보를 비우고 note에 왜 안 잡히는지, 무엇으로 다시 찾을지 적는다.`;

export function searchRequest(body) {
  const ko = String(body.queryKo ?? '').trim();
  const en = String(body.queryEn ?? '').trim();
  if (!ko && !en) throw new Error('검색어를 적어 주세요.');
  const t = body.topic ?? {};
  const topic = [t.code && t.title && `${t.code} ${t.title}`, t.role && `맡는 일: ${t.role}`, t.question && `확인할 것: ${t.question}`].filter(Boolean).join('\n');
  const existing = Array.isArray(body.existing) ? body.existing.slice(0, 150) : [];
  const scope = body.scope === 'ko' ? '국내 논문만 찾는다(국문 검색어와 국내 사이트).' : body.scope === 'en' ? '국외 논문만 찾는다(영문 검색어).' : '국내와 국외를 모두 찾는다.';
  return {
    model: DEFAULT_MODELS.search,
    max_tokens: 12000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SEARCH_SCHEMA } },
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }],
    system: [{ type: 'text', text: SEARCH_ROLE }],
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: `주제:\n${topic || '(주제 없음)'}\n\n국문 검색어: ${ko || '(없음)'}\n영문 검색어: ${en || '(없음)'}\n${body.extra ? `덧붙이는 조건: ${body.extra}\n` : ''}범위: ${scope}` },
        { type: 'text', text: `이미 있는 논문(빼라):\n${existing.length ? existing.map((x) => `- ${x}`).join('\n') : '(없음)'}` },
        { type: 'text', text: '웹 검색으로 후보를 모아 정해진 모양(JSON)으로 답하라.' },
      ],
    }],
  };
}

/** kind → { build, json }. json이면 서버가 답 전체를 JSON으로 풀어 result로 보낸다. */
export const KINDS = {
  chat: { build: chatRequest, json: false },
  summarize: { build: summarizeRequest, json: true },
  bibliography: { build: bibliographyRequest, json: true },
  reference: { build: referenceRequest, json: true },
  search: { build: searchRequest, json: true },
};
