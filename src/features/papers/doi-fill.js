/**
 * 논문 화면의 "DOI로 채우기". DOI 칸 옆 단추와 안내 줄.
 *
 * - 단추를 누르면 Crossref/DataCite에서 서지를 가져와 **빈 칸만** 채운다. 이미 적힌 칸은 두고 그 이름을 말해 주며,
 *   "모두 바꾸기"를 누르면 그것도 바꾼다. 저장은 사람이 누른다(폼의 저장 단추).
 * - DOI를 적거나 붙여 넣었는데 제목이 비어 있으면 저절로 돈다. 새 논문을 DOI 하나로 넣는 가장 빠른 길이다.
 * - AI 서지 채우기(PDF 첫 3쪽)와 나란히 있는 다른 길이다. DOI가 있으면 이쪽이 더 정확하고 공짜다.
 */

import { lookupDoi } from '../../data/doi-lookup.js';
import { labelKeys, mergeFetched } from '../../lib/crossref.js';
import { normalizeDoi } from '../../lib/doi.js';
import { esc } from '../../ui/dom.js';

/** 폼 안의 자리 잡기. editor.js의 템플릿이 이 두 요소를 둔다. */
export function doiFillHtml() {
  return `<div class="doi-fill"><button type="button" class="small" data-doi-fill title="Crossref·DataCite에서 서지를 가져와 빈 칸을 채웁니다. 저장은 직접 누릅니다">DOI로 채우기</button><span class="small doi-message" data-doi-message></span></div>`;
}

export function bindDoiFill(form, { getField, setField }) {
  const button = form.querySelector('[data-doi-fill]');
  const message = form.querySelector('[data-doi-message]');
  const doiInput = form.elements.doi;
  if (!button || !message || !doiInput) return () => {};
  let controller = null;
  let last = null; // 마지막으로 가져온 조각. "모두 바꾸기"가 쓴다

  const say = (html, cls = 'muted') => { message.innerHTML = html; message.className = `small doi-message ${cls}`; };

  const apply = (fetched, overwrite) => {
    const current = Object.fromEntries(['title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'url', 'language', 'origin', 'isPreprint', 'abstract'].map((k) => [k, getField(k)]));
    const { values, filled, kept } = mergeFetched(current, fetched, { overwrite });
    for (const [key, value] of Object.entries(values)) setField(key, value);
    if (!filled.length && !kept.length) { say(`${esc(fetched.source)}의 서지와 이미 같습니다.`, 'ok'); return; }
    const overwriteButton = kept.length
      ? `<span class="doi-kept">이미 적힌 <b>${esc(labelKeys(kept))}</b>은(는) 두었습니다. <button type="button" class="small" data-doi-overwrite>${esc(fetched.source)} 것으로 모두 바꾸기</button></span>`
      : '';
    say(
      `${esc(fetched.source)}에서 ${filled.length ? `${esc(labelKeys(filled))}을(를) 채웠습니다.` : '채울 빈 칸이 없습니다.'}`
      + ' <span class="muted">저장을 눌러야 남습니다.</span>'
      + overwriteButton,
      'ok',
    );
  };

  const run = async () => {
    const raw = doiInput.value;
    if (!normalizeDoi(raw)) { say('DOI는 10.으로 시작해야 합니다. 예: 10.1007/s11858-024-01629-0', 'bad'); return; }
    controller?.abort();
    controller = new AbortController();
    button.disabled = true;
    say('서지를 가져오는 중…');
    try {
      last = await lookupDoi(raw, { signal: controller.signal });
      apply(last, false);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      say(esc(error.message ?? String(error)), 'bad');
    } finally {
      button.disabled = false;
    }
  };

  const onClick = (e) => {
    if (e.target.closest('[data-doi-fill]')) { e.preventDefault(); run(); }
    if (e.target.closest('[data-doi-overwrite]') && last) { e.preventDefault(); apply(last, true); }
  };
  // DOI를 적었는데 제목이 비어 있으면 저절로 가져온다. 새 논문을 DOI 하나로 넣는 길.
  const onChange = () => { if (normalizeDoi(doiInput.value) && !String(getField('title') ?? '').trim()) run(); };
  form.addEventListener('click', onClick);
  doiInput.addEventListener('change', onChange);
  return () => { controller?.abort(); form.removeEventListener('click', onClick); doiInput.removeEventListener('change', onChange); };
}
