/**
 * 서버 함수 /api/ai를 부르는 쪽. (docs/앱-청사진.md 11절)
 *
 * 브라우저는 Claude를 직접 부르지 않는다. 로그인 토큰을 들고 우리 서버 함수에 가고,
 * 서버 함수가 키를 써서 Claude를 부른 뒤 글 조각을 흘려보낸다(SSE).
 * 여기서는 그 조각을 받아 onText로 넘기고, 끝나면 사용량을 돌려준다.
 */

import { estimateCost as estimate } from '../../api/_lib/models.js';
import { modelFor } from './ai-settings.js';
import { getFirebase } from './firebase.js';

export class AiError extends Error {}

/**
 * @param {object} body    { kind, ...재료 }
 * @param {(text: string, event?: object) => void} onText  글 조각이 올 때마다. JSON 일(kind)에서는 진행 신호로 빈 글자가 오고, 둘째 인자에 { note } 같은 안내가 올 수 있다
 * @param {AbortSignal} [signal]
 * @returns {Promise<{usage?: object, model?: string, stop_reason?: string, data?: object}>}  data는 JSON 일의 결과
 */
export async function streamAi(body, onText, signal) {
  const { auth } = getFirebase();
  const user = auth.currentUser;
  if (!user) throw new AiError('로그인이 필요합니다.');
  const token = await user.getIdToken();

  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ model: modelFor(body.kind), ...body }),
    signal,
  });

  if (!response.ok) {
    let message = `서버 오류 ${response.status}`;
    try { message = (await response.json()).error ?? message; } catch { /* 본문이 JSON이 아니면 상태 번호만 */ }
    throw new AiError(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = {};

  const handle = (line) => {
    if (!line.startsWith('data: ')) return;
    const event = JSON.parse(line.slice(6));
    if (event.type === 'text') onText(event.text);
    else if (event.type === 'progress') onText('', event);
    else if (event.type === 'result') result = { ...result, data: event.data };
    else if (event.type === 'error') throw new AiError(event.message);
    else if (event.type === 'done') result = { ...result, ...event };
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop();
    for (const part of parts) for (const line of part.split('\n')) handle(line);
  }
  if (buffer.trim()) for (const line of buffer.split('\n')) handle(line);
  return result;
}

/** 대략의 비용(달러). 모델별 값은 api/_lib/models.js. 화면에 작게 보인다. */
export function estimateCost(usage, modelId) {
  return estimate(usage, modelId);
}
