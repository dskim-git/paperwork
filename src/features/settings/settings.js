/**
 * 설정 화면. 지금은 AI 모델 하나다. (docs/앱-청사진.md 11.3절)
 *
 * 기능마다 모델을 고른다. 값은 Firestore에 저장되어 아이패드와 컴퓨터가 같다.
 * 아래에 모델별 값과 "한 번에 대략 얼마"를 적어 두어 고를 때 비교할 수 있게 한다.
 */

import { AI_FEATURES, AI_MODELS, DEFAULT_MODELS, WEB_SEARCH_COST } from '../../../api/_lib/models.js';
import { currentModels, saveAiSettings } from '../../data/ai-settings.js';
import { esc, render } from '../../ui/dom.js';

/** 기능마다 한 번에 드는 토큰의 대략. 비용 예시 표에 쓴다. */
const TYPICAL = {
  chat: { input: 4000, output: 500, label: '한 턴' },
  summarize: { input: 30000, output: 4000, label: '번역본 한 편' },
  bibliography: { input: 7000, output: 400, label: '한 번' },
  reference: { input: 25000, output: 700, label: '한 번', searches: 1 },
  search: { input: 60000, output: 2500, label: '한 번', searches: 5 },
};

function costOf(model, t) {
  return (t.input * model.input + t.output * model.output) / 1_000_000 + (t.searches ?? 0) * WEB_SEARCH_COST;
}

function money(usd) {
  if (usd >= 0.1) return `$${usd.toFixed(2)}`;
  return `${(usd * 100).toFixed(usd * 100 >= 1 ? 1 : 2)}¢`;
}

export function settingsView(_params, outlet) {
  const models = currentModels();

  render(outlet, `
    <div class="page narrow">
      <div class="page-head"><h1>설정</h1></div>

      <form class="card" id="ai-settings">
        <h2>AI 모델 <span class="muted">기능마다 다르게 고를 수 있습니다. 두 기기에 같이 적용됩니다.</span></h2>
        ${AI_FEATURES.map((f) => `
          <div class="setting-row">
            <div class="setting-label">
              <strong>${esc(f.label)}</strong>
              <div class="muted small">${esc(f.hint)}</div>
            </div>
            <div>
              <select name="${esc(f.key)}">
                ${AI_MODELS.map((m) => `<option value="${esc(m.id)}" ${models[f.key] === m.id ? 'selected' : ''}>${esc(m.label)}${DEFAULT_MODELS[f.key] === m.id ? ' (권장)' : ''} · ${esc(TYPICAL[f.key].label)} 약 ${money(costOf(m, TYPICAL[f.key]))}</option>`).join('')}
              </select>
            </div>
          </div>`).join('')}
        <div class="form-actions compact">
          <button type="submit" class="primary">저장</button>
          <button type="button" class="small" data-action="defaults">권장값으로</button>
          <span id="settings-message" class="small"></span>
        </div>
      </form>

      <div class="card">
        <h2>모델 값 <span class="muted">1M 토큰당 달러. 한글은 영어보다 토큰을 두 배 가까이 씁니다. 참고문헌 찾기와 논문 찾기는 웹 검색(1회 1센트)을 더합니다.</span></h2>
        <table>
          <thead><tr><th>모델</th><th class="num">입력</th><th class="num">출력</th><th>특징</th><th class="num">도우미 한 턴</th><th class="num">미리 읽기 한 편</th><th class="num">서지 한 번</th><th class="num">참고문헌 한 번</th><th class="num">논문 찾기 한 번</th></tr></thead>
          <tbody>
            ${AI_MODELS.map((m) => `
              <tr>
                <td><strong>${esc(m.label)}</strong><div class="muted small mono">${esc(m.id)}</div></td>
                <td class="num">$${m.input}</td><td class="num">$${m.output}</td>
                <td class="small">${esc(m.note)}</td>
                <td class="num">${money(costOf(m, TYPICAL.chat))}</td>
                <td class="num">${money(costOf(m, TYPICAL.summarize))}</td>
                <td class="num">${money(costOf(m, TYPICAL.bibliography))}</td>
                <td class="num">${money(costOf(m, TYPICAL.reference))}</td>
                <td class="num">${money(costOf(m, TYPICAL.search))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
        <p class="small muted" style="margin-top: var(--space-3)">정확한 누적 사용량은 console.anthropic.com의 Usage에서 봅니다. 화면의 비용은 추정입니다.</p>
      </div>
    </div>
  `);

  const form = outlet.querySelector('#ai-settings');
  const message = outlet.querySelector('#settings-message');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const next = Object.fromEntries(AI_FEATURES.map((f) => [f.key, String(data.get(f.key))]));
    message.textContent = '저장하는 중…';
    message.className = 'small muted';
    try {
      await saveAiSettings(next);
      message.textContent = '저장했습니다. 다음 요청부터 적용됩니다.';
      message.className = 'small tag ok';
    } catch (error) {
      message.textContent = `저장하지 못했습니다: ${error.message}`;
      message.className = 'small tag bad';
    }
  });

  form.querySelector('[data-action="defaults"]').addEventListener('click', () => {
    for (const f of AI_FEATURES) form.elements[f.key].value = DEFAULT_MODELS[f.key];
    message.textContent = '권장값을 골랐습니다. 저장을 누르세요.';
    message.className = 'small muted';
  });
}
