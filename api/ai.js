/**
 * Claude를 부르는 서버 함수. Vercel에서는 /api/ai, 로컬에서는 vite.config.js가 같은 함수를 5173에 붙인다.
 * (docs/앱-청사진.md 11절)
 *
 * 왜 서버인가: ANTHROPIC_API_KEY는 Firebase 설정값과 달리 진짜 비밀이다. 브라우저 번들에 넣으면
 * 누구나 꺼내 쓴다. 그래서 키는 이 함수가 도는 곳의 환경변수(Vercel 설정, 로컬 .env.local)에만 있다.
 *
 * 누가 부를 수 있나: Firebase 로그인 토큰(ID token)을 Authorization: Bearer로 받아 Google의 공개 키로
 * 검증하고, UID가 VITE_OWNER_UID와 같을 때만 Claude를 부른다. firestore.rules와 같은 한 사람 규칙이다.
 * 서비스 계정 키 없이 검증한다(jose + 공개 JWKS).
 *
 * 응답: Server-Sent Events. {type:'text', text} 조각이 오다가 {type:'done', usage}로 끝난다.
 * 오류는 {type:'error', message}. 스트리밍이라야 긴 답에서 시간 초과가 안 난다.
 */

import Anthropic from '@anthropic-ai/sdk';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { isAllowedModel } from './_lib/models.js';
import { KINDS } from './_lib/prompts.js';

/*
  최대 실행 시간(초). 미리 읽기는 PDF 전체를 읽고 깊게 생각한 뒤 JSON을 쓰므로 60초를 넘기기 쉽다.
  60으로 두었을 때 Vercel이 504로 끊었다(2026-12-24). Hobby + Fluid compute의 최대가 300이다.
  코드의 값이 vercel.json·대시보드보다 앞선다.
*/
export const config = { maxDuration: 300 };

/** 모델이 생각만 하고 글자를 내지 않는 동안에도 연결이 살아 있게 보내는 신호의 간격. */
const HEARTBEAT_MS = 15_000;

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

function json(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

/** 토큰이 그 한 사람의 것인지. 아니면 이유를 담은 오류를 던진다. */
async function requireOwner(request) {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
  const ownerUid = process.env.VITE_OWNER_UID;
  if (!projectId || !ownerUid) throw Object.assign(new Error('서버에 VITE_FIREBASE_PROJECT_ID 또는 VITE_OWNER_UID가 없습니다.'), { status: 500 });

  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw Object.assign(new Error('로그인 토큰이 없습니다.'), { status: 401 });

  let payload;
  try {
    ({ payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    }));
  } catch (error) {
    throw Object.assign(new Error(`로그인 토큰을 확인하지 못했습니다: ${error.message}`), { status: 401 });
  }
  if (payload.sub !== ownerUid) throw Object.assign(new Error('이 앱은 한 사람만 씁니다.'), { status: 403 });
  return payload;
}

async function handler(request) {
  if (request.method !== 'POST') return json(405, { error: 'POST만 받습니다.' });

  try {
    await requireOwner(request);
  } catch (error) {
    return json(error.status ?? 401, { error: error.message });
  }

  if (!process.env.ANTHROPIC_API_KEY) return json(500, { error: '서버에 ANTHROPIC_API_KEY가 없습니다.' });

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: '본문이 JSON이 아닙니다.' });
  }

  const kind = KINDS[body?.kind];
  if (!kind) return json(400, { error: `모르는 일입니다: ${body?.kind}` });

  let params;
  try {
    params = kind.build(body);
  } catch (error) {
    return json(400, { error: error.message });
  }
  // 브라우저가 고른 모델(설정 화면, 11.3절). 허용 목록에 없으면 그 일의 기본값 그대로.
  if (isAllowedModel(body.model)) params.model = body.model;
  // 거절 시 다른 모델로 다시 돌리는 fallback은 Opus·Sonnet에만 있다. Haiku에는 보내지 않는다.
  const withFallback = !params.model.startsWith('claude-haiku');

  const client = new Anthropic();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      // 첫 바이트를 바로 보내 응답을 연다. 그 뒤로는 주기적으로 살아 있다는 신호만 보낸다(화면은 무시한다).
      send({ type: 'progress' });
      const heartbeat = setInterval(() => { try { send({ type: 'progress' }); } catch { /* 이미 닫힘 */ } }, HEARTBEAT_MS);
      try {
        /*
          안전 분류기가 거절하면(stop_reason: refusal) 같은 요청을 다른 모델로 서버가 다시 돌린다.
          fallbacks: 'default'는 거절 종류에 따라 서버가 고른다. 모델 목록을 우리가 들고 있지 않아도 된다.
        */
        const request = (messages) => (withFallback
          ? { ...params, messages, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
          : { ...params, messages });
        let collected = '';
        let sinceProgress = 0;
        let messages = params.messages;
        let final;
        const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0, searches: 0 };
        /*
          웹 검색 같은 서버 도구는 서버가 여러 번 돌다가 한도에 닿으면 pause_turn으로 멈춘다.
          그때는 지금까지의 답을 assistant 차례로 붙여 같은 요청을 다시 보내면 이어서 돈다. 많아야 3번.
        */
        for (let round = 0; round < 4; round += 1) {
          const run = client.beta.messages.stream(request(messages));
          for await (const event of run) {
            if (event.type === 'content_block_start' && event.content_block?.type === 'server_tool_use') {
              send({ type: 'progress', note: '웹 검색 중…' });
            }
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              if (kind.json) {
                // JSON은 조각으로 보여 줄 것이 없다. 살아 있다는 신호만 가끔 보낸다.
                collected += event.delta.text;
                sinceProgress += event.delta.text.length;
                if (sinceProgress > 1500) { sinceProgress = 0; send({ type: 'progress', chars: collected.length }); }
              } else {
                send({ type: 'text', text: event.delta.text });
              }
            }
          }
          final = await run.finalMessage();
          usage.input += final.usage?.input_tokens ?? 0;
          usage.output += final.usage?.output_tokens ?? 0;
          usage.cache_read += final.usage?.cache_read_input_tokens ?? 0;
          usage.cache_write += final.usage?.cache_creation_input_tokens ?? 0;
          usage.searches += final.usage?.server_tool_use?.web_search_requests ?? 0;
          if (final.stop_reason !== 'pause_turn') break;
          messages = [...messages, { role: 'assistant', content: final.content }];
        }
        if (final.stop_reason === 'pause_turn') {
          send({ type: 'error', message: '웹 검색이 너무 길어져 멈췄습니다. 다시 시도해 주세요.' });
        } else if (final.stop_reason === 'refusal') {
          send({ type: 'error', message: `모델이 답을 거절했습니다${final.stop_details?.explanation ? `: ${final.stop_details.explanation}` : '.'}` });
        } else if (final.stop_reason === 'max_tokens') {
          send({ type: 'error', message: '답이 길이 한도에 닿아 끊겼습니다.' });
        } else if (kind.json) {
          try {
            send({ type: 'result', data: JSON.parse(collected) });
          } catch {
            send({ type: 'error', message: '모델의 답을 JSON으로 읽지 못했습니다. 다시 시도해 주세요.' });
          }
        }
        send({
          type: 'done',
          stop_reason: final.stop_reason,
          model: final.model,
          usage,
        });
      } catch (error) {
        const message = error instanceof Anthropic.AuthenticationError ? 'ANTHROPIC_API_KEY가 맞지 않습니다.'
          : error instanceof Anthropic.RateLimitError ? '요청이 너무 잦습니다. 잠시 뒤 다시 해 주세요.'
          : error instanceof Anthropic.APIError ? `Claude API 오류 ${error.status}: ${error.message}`
          : error?.message ?? String(error);
        send({ type: 'error', message });
      } finally {
        clearInterval(heartbeat);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}

/*
  Vercel은 `export default function (request)`를 옛 Node 방식 (req, res)로 읽어, 돌려준 Response를 쓰지 않고
  res.end()를 기다리다 시간 제한에 504로 끊는다(2026-12-25 확인: 배포본의 /api/ai가 어떤 요청에도 답하지 않았다).
  웹 표준 방식은 fetch를 가진 객체를 내보내는 것이다. 로컬 개발 서버(vite.config.js)도 같은 fetch를 부른다.
*/
export default { fetch: handler };
