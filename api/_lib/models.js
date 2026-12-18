/**
 * AI 기능과 쓸 수 있는 모델. 서버(api/ai.js)와 브라우저(src/data/ai-settings.js)가 같이 읽는다.
 * 한 곳에 두어야 설정 화면의 목록과 서버의 허용 목록이 어긋나지 않는다. (docs/앱-청사진.md 11.3절)
 *
 * 값(달러)은 1M 토큰당. 화면의 비용 추정에만 쓰고, 청구는 Anthropic 콘솔이 기준이다.
 */

export const AI_FEATURES = [
  { key: 'chat', label: '도우미', hint: '뼈대와 논문 기록을 놓고 판단한다. 가장 좋은 모델이 값을 한다.' },
  { key: 'summarize', label: '미리 읽기', hint: 'PDF 전체를 읽고 초안을 쓴다. 토큰이 많이 들어 중간 모델이 알맞다.' },
  { key: 'bibliography', label: '서지만 채우기', hint: '첫 3쪽에서 서지를 뽑는 단순 추출. 가장 싼 모델로 충분하다.' },
  { key: 'reference', label: '참고문헌 찾기', hint: '고른 인용 문장이 가리키는 논문을 웹에서 찾아 서지를 확인한다. 검색 한 번에 1센트가 더 든다.' },
  { key: 'search', label: '논문 찾기', hint: '주제의 검색어로 웹을 뒤져 논문 후보를 모은다. 검색을 4~6번 해 한 번에 15~20센트.' },
];

/** 웹 검색 한 번의 값(달러). 토큰 값과 별도로 청구된다. */
export const WEB_SEARCH_COST = 0.01;

export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, note: '가장 잘 판단한다' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, note: 'Opus의 절반 값' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, note: '빠르고 아주 싸다. 추출·분류에' },
];

export const DEFAULT_MODELS = {
  chat: 'claude-opus-5-5',
  summarize: 'claude-sonnet-5-5',
  bibliography: 'claude-haiku-5-5',
  reference: 'claude-sonnet-5-5',
  search: 'claude-sonnet-5-5',
};

export function isAllowedModel(id) {
  return AI_MODELS.some((m) => m.id === id);
}

/** 사용량으로 대략의 달러. 모델을 모르면 Opus 값으로 넉넉히 센다. */
export function estimateCost(usage, modelId) {
  if (!usage) return 0;
  const m = AI_MODELS.find((x) => x.id === modelId) ?? AI_MODELS[0];
  const tokens = ((usage.input ?? 0) * m.input + (usage.output ?? 0) * m.output + (usage.cache_read ?? 0) * m.cacheRead + (usage.cache_write ?? 0) * m.cacheWrite) / 1_000_000;
  return tokens + (usage.searches ?? 0) * WEB_SEARCH_COST;
}
