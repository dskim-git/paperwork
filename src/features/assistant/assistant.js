/**
 * AI 도우미. 어느 화면에서나 오른쪽 아래 단추로 열리는 대화 창. (docs/앱-청사진.md 11절)
 *
 * 도우미는 지금 화면을 안다: 뼈대(주제·축)와 보고 있는 논문의 기록을 매번 맥락으로 보낸다(context.js).
 * 대화는 브라우저 세션에만 남는다(sessionStorage). 탭을 닫으면 사라진다. 남길 가치가 있는 결론은
 * 사용자가 논문 기록에 옮겨 적는다. 대화를 Firestore에 쌓으면 읽기 수만 늘고 다시 보는 일은 드물다.
 *
 * 글은 흘러오는 대로 그린다. 중지 단추는 fetch를 끊는다(서버는 그 즉시 Claude 호출도 끊는다).
 */

import { AiError, estimateCost, streamAi } from '../../data/ai.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { buildContext, currentPaperId } from './context.js';

const STORAGE_KEY = 'paperwork.assistant';

const SUGGESTIONS_PAPER = [
  '이 논문은 어느 주제 번호에 넣는 게 맞을까?',
  '이 논문의 기록을 바탕으로 핵심 결과를 세 문장으로 정리해 줘.',
  '이 논문에서 내 연구와 상반되거나 조심할 점은?',
];
const SUGGESTIONS_GENERAL = [
  '지금 뼈대에서 논문이 가장 비어 있는 주제는 어디이고, 무엇부터 찾을까?',
  'A-2 "AI 활용의 시점과 순서"에서 확인할 질문을 풀어서 설명해 줘.',
  '선행연구 요약표에 넣을 항목을 어떻게 잡으면 좋을까?',
];
const SUGGESTIONS_CLAIMS = [
  '"주장"과 "근거"가 논문에서 무엇을 뜻하는지, 처음 논문을 쓰는 사람에게 설명하듯 예를 들어 알려 줘.',
  '주장과 근거 화면에서 무엇부터 시작하면 좋을까? 지금 뼈대를 보고 순서를 제안해 줘.',
  '"확인할 질문"을 논문에 들어갈 주장 문장으로 바꾸는 요령을 예와 함께 알려 줘.',
];

/**
 * 다른 화면이 도우미를 열고 물을 말을 미리 적어 둔다. 보내지는 않는다.
 * 토큰이 드는 일이라 보내기는 사용자가 누른다. 고쳐 쓸 수도 있다.
 */
let openWithText = null;
export function askAssistant(text) {
  openWithText?.(text);
}

/** 아주 작은 마크다운: **굵게**, "- " 목록, 줄바꿈. 그 밖은 글자 그대로. */
export function renderLite(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').split('\n');
  const out = [];
  let inList = false;
  for (const line of lines) {
    const item = line.match(/^\s*[-•]\s+(.*)$/);
    if (item) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${item[1]}</li>`);
    } else {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(line === '' ? '<br />' : `<p>${line}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

function load() {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? { messages: [] }; } catch { return { messages: [] }; }
}
function persist(state) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages: state.messages })); } catch { /* 저장소가 막혀 있으면 메모리에만 */ }
}

export function mountAssistant(host) {
  const state = { ...load(), open: false, busy: false, error: '', last: null };
  let controller = null;

  render(host, `
    <button type="button" class="assistant-fab" id="assistant-fab" title="AI 도우미 (Ctrl+/)" aria-label="AI 도우미">AI</button>
    <section class="assistant-panel" id="assistant-panel" hidden aria-label="AI 도우미">
      <header class="assistant-head">
        <strong>도우미</strong>
        <span class="assistant-context muted small" id="assistant-context"></span>
        <button type="button" class="link small" data-action="reset">새 대화</button>
        <button type="button" class="assistant-close" data-action="close" aria-label="닫기">×</button>
      </header>
      <div class="assistant-messages" id="assistant-messages"></div>
      <form class="assistant-form" id="assistant-form">
        <textarea name="text" rows="1" placeholder="논문, 뼈대, 다음 할 일을 물어보세요. Enter로 보내고 Shift+Enter로 줄을 바꿉니다." autocomplete="off"></textarea>
        <button type="submit" class="primary" id="assistant-send">보내기</button>
        <button type="button" id="assistant-stop" data-action="stop" hidden>중지</button>
      </form>
      <div class="assistant-foot small muted" id="assistant-foot"></div>
    </section>
  `);

  const panel = host.querySelector('#assistant-panel');
  const fab = host.querySelector('#assistant-fab');
  const messagesEl = host.querySelector('#assistant-messages');
  const form = host.querySelector('#assistant-form');
  const textarea = form.querySelector('textarea');
  const sendButton = host.querySelector('#assistant-send');
  const stopButton = host.querySelector('#assistant-stop');
  const contextEl = host.querySelector('#assistant-context');
  const foot = host.querySelector('#assistant-foot');

  const drawContext = () => {
    const id = currentPaperId();
    const p = id ? store.byId('papers', id) : null;
    contextEl.textContent = p ? `보는 논문: ${(p.title || '(제목 없음)').slice(0, 40)}${p.title?.length > 40 ? '…' : ''}` : '뼈대 전체';
    contextEl.title = p?.title ?? '';
  };

  const drawFoot = () => {
    if (state.error) { foot.innerHTML = `<span class="tag bad">${esc(state.error)}</span>`; return; }
    if (state.last?.usage) {
      const u = state.last.usage;
      foot.textContent = `마지막 답: 입력 ${u.input + u.cache_read} · 출력 ${u.output} 토큰 · 약 $${estimateCost(u, state.last.model).toFixed(3)}${u.cache_read ? ' · 캐시 적중' : ''}`;
      return;
    }
    foot.textContent = '대화는 이 탭이 열려 있는 동안만 남습니다.';
  };

  const drawMessages = () => {
    if (state.messages.length === 0) {
      const list = currentPaperId() ? SUGGESTIONS_PAPER : location.hash.startsWith('#/claims') ? SUGGESTIONS_CLAIMS : SUGGESTIONS_GENERAL;
      render(messagesEl, `
        <div class="assistant-empty">
          <p class="muted small">무엇이든 물어보세요. 도우미는 뼈대(주제 번호, 축)와 지금 보는 논문의 기록을 알고 답합니다.</p>
          <div class="assistant-suggestions">${list.map((s) => `<button type="button" class="suggestion" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        </div>`);
      return;
    }
    render(messagesEl, state.messages.map((m, i) => `
      <div class="msg ${m.role}" data-index="${i}">
        <div class="msg-body">${m.role === 'assistant' ? (renderLite(m.content) || (state.busy && i === state.messages.length - 1 ? '<span class="muted">생각하는 중…</span>' : '')) : esc(m.content)}</div>
        ${m.role === 'assistant' && m.content && !(state.busy && i === state.messages.length - 1) ? `<button type="button" class="link small muted" data-copy="${i}">복사</button>` : ''}
      </div>`).join(''));
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  const setBusy = (busy) => {
    state.busy = busy;
    sendButton.hidden = busy;
    stopButton.hidden = !busy;
    textarea.disabled = busy;
  };

  const open = (yes) => {
    state.open = yes;
    panel.hidden = !yes;
    fab.classList.toggle('active', yes);
    if (yes) { drawContext(); drawMessages(); drawFoot(); setTimeout(() => textarea.focus(), 50); }
  };

  const autosize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(160, textarea.scrollHeight)}px`;
  };

  async function send(text) {
    const content = text.trim();
    if (!content || state.busy) return;
    state.error = '';
    state.messages.push({ role: 'user', content });
    state.messages.push({ role: 'assistant', content: '' });
    persist(state);
    textarea.value = '';
    autosize();
    setBusy(true);
    drawMessages();
    drawFoot();

    controller = new AbortController();
    const reply = state.messages[state.messages.length - 1];
    let pending = '';
    let frame = 0;
    const flush = () => {
      frame = 0;
      if (!pending) return;
      reply.content += pending;
      pending = '';
      const el = messagesEl.querySelector(`.msg[data-index="${state.messages.length - 1}"] .msg-body`);
      if (el) { el.innerHTML = renderLite(reply.content); messagesEl.scrollTop = messagesEl.scrollHeight; }
    };

    try {
      const result = await streamAi(
        { kind: 'chat', messages: state.messages.slice(0, -1), context: buildContext() },
        (chunk) => { pending += chunk; if (!frame) frame = requestAnimationFrame(flush); },
        controller.signal,
      );
      flush();
      state.last = result;
    } catch (error) {
      flush();
      if (error?.name === 'AbortError') {
        reply.content += reply.content ? '\n\n(중지했습니다)' : '(중지했습니다)';
      } else {
        state.error = error instanceof AiError ? error.message : `오류: ${error?.message ?? error}`;
        if (!reply.content) state.messages.pop(); // 빈 답은 남기지 않는다. 사용자 말은 남아 다시 보낼 수 있다
      }
    } finally {
      controller = null;
      setBusy(false);
      persist(state);
      drawMessages();
      drawFoot();
      if (state.open) textarea.focus();
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); send(textarea.value); });
  textarea.addEventListener('input', autosize);
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(textarea.value); }
  });

  fab.addEventListener('click', () => open(!state.open));
  const stops = [
    delegate(host, 'click', '[data-action="close"]', () => open(false)),
    delegate(host, 'click', '[data-action="stop"]', () => controller?.abort()),
    delegate(host, 'click', '[data-action="reset"]', () => {
      if (state.busy) controller?.abort();
      state.messages = []; state.last = null; state.error = '';
      persist(state); drawMessages(); drawFoot(); textarea.focus();
    }),
    delegate(host, 'click', '[data-suggest]', (_e, b) => send(b.dataset.suggest)),
    delegate(host, 'click', '[data-copy]', async (_e, b) => {
      const m = state.messages[Number(b.dataset.copy)];
      try { await navigator.clipboard.writeText(m.content); b.textContent = '복사했습니다'; setTimeout(() => { b.textContent = '복사'; }, 1500); } catch { b.textContent = '복사 실패'; }
    }),
  ];

  openWithText = (text) => {
    open(true);
    textarea.value = text;
    autosize();
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    textarea.scrollTop = textarea.scrollHeight;
  };

  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); open(!state.open); } };
  document.addEventListener('keydown', onKey);
  const onHash = () => { if (state.open) { drawContext(); if (state.messages.length === 0) drawMessages(); } };
  window.addEventListener('hashchange', onHash);

  return () => {
    controller?.abort();
    openWithText = null;
    for (const s of stops) s();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', onHash);
    host.innerHTML = '';
  };
}
