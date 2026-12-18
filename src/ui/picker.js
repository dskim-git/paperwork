/**
 * 고르기 칸. 긴 체크박스 목록(주제 34개, 이어지는 곳 20여 개)을 평소에는 고른 것만 칩으로 보이고,
 * "+ 고르기"를 눌렀을 때만 목록을 펼친다.
 *
 * 체크박스가 값의 원본이다. 칩은 체크박스를 읽어 그린 것이라 FormData와 어긋나지 않고,
 * 폼을 읽는 코드(readPaperForm)는 고칠 것이 없다. 칩의 ×는 체크박스를 끄는 단추다.
 */

import { delegate, esc } from './dom.js';

/**
 * @param {object} o
 * @param {string} o.name          체크박스 name (FormData의 getAll 키)
 * @param {Array<{title: string, items: Array<{value: string, label: string, code?: string, hint?: string, indent?: boolean}>}>} o.groups
 * @param {string[]} o.selected
 * @param {string} [o.addLabel]
 * @param {string} [o.emptyText]
 */
export function pickerHtml({ name, groups, selected, addLabel = '고르기', emptyText = '아직 없음' }) {
  const sel = new Set(selected ?? []);
  return `
    <div class="picker" id="picker-${esc(name)}" data-picker="${esc(name)}" data-empty="${esc(emptyText)}">
      <details class="picker-list">
        <summary class="picker-head">
          <span class="chips" data-chips></span>
          <span class="chip add"><span class="when-closed">+ ${esc(addLabel)}</span><span class="when-open">닫기</span></span>
        </summary>
        <div class="picker-groups">
          ${groups.map((g) => `
            <details class="check-group" ${g.items.some((i) => sel.has(i.value)) ? 'open' : ''}>
              <summary>${esc(g.title)}</summary>
              ${g.items.map((i) => `
                <label class="check-item ${i.indent ? 'indent' : ''}">
                  <input type="checkbox" name="${esc(name)}" value="${esc(i.value)}" data-chip="${esc(i.code ? `${i.code} ${i.label}` : i.label)}" ${sel.has(i.value) ? 'checked' : ''} />
                  <span>${i.code ? `<span class="mono">${esc(i.code)}</span> ` : ''}${esc(i.label)}${i.hint ? ` <span class="muted small">${esc(i.hint)}</span>` : ''}</span>
                </label>`).join('')}
            </details>`).join('')}
        </div>
      </details>
    </div>`;
}

function drawChips(picker) {
  const chips = picker.querySelector('[data-chips]');
  const checked = [...picker.querySelectorAll('input[type="checkbox"]:checked')];
  if (checked.length === 0) {
    chips.innerHTML = `<span class="muted small">${esc(picker.dataset.empty)}</span>`;
    return;
  }
  chips.innerHTML = checked.map((input) => `
    <span class="chip">${esc(input.dataset.chip)} <button type="button" class="unpick" data-unpick="${esc(input.value)}" aria-label="빼기">×</button></span>`).join('');
}

/** 그릇 안의 모든 picker를 살아 움직이게 한다. 떼는 함수를 돌려준다. */
export function bindPickers(root) {
  root.querySelectorAll('.picker').forEach(drawChips);

  const stopChange = delegate(root, 'change', '.picker input[type="checkbox"]', (_e, input) => {
    drawChips(input.closest('.picker'));
  });

  const stopUnpick = delegate(root, 'click', '.picker [data-unpick]', (event, button) => {
    event.preventDefault(); // summary 안이라 details가 열리고 닫히는 것을 막는다
    event.stopPropagation();
    const picker = button.closest('.picker');
    const input = [...picker.querySelectorAll('input[type="checkbox"]')].find((i) => i.value === button.dataset.unpick);
    if (!input) return;
    input.checked = false;
    input.dispatchEvent(new Event('change', { bubbles: true })); // 폼의 change 귀(미리보기, 채운 칸 셈)도 듣는다
  });

  return () => { stopChange(); stopUnpick(); };
}

/** 체크리스트에서 눌러 그 칸으로 갈 때. 닫힌 details를 열고 보이게 한 뒤 초점을 준다. */
export function revealField(el) {
  if (!el) return;
  let node = el.parentElement;
  while (node) {
    if (node.tagName === 'DETAILS' && !node.classList.contains('check-group')) node.open = true;
    node = node.parentElement;
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el.matches('input, textarea, select')) el.focus({ preventScroll: true });
  else if (el.classList.contains('picker')) el.querySelector('details.picker-list').open = true;
}
