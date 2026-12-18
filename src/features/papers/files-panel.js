/**
 * 논문 화면의 PDF 칸. 올리기, 드라이브에서 고르기, 읽기, 목록에서 빼기. (docs/앱-청사진.md 6.2절)
 *
 * 드라이브 연결은 따로 한 번 누르게 한다. 토큰 팝업은 사용자가 누른 직후에만 열리는데,
 * 파일 고르기 창이 닫힌 뒤에는 그 "직후"가 아니라서 팝업이 막힌다. 그래서 연결이 없으면
 * 올리기 단추가 먼저 "드라이브 연결"이 되고, 연결된 뒤에 파일 창을 연다.
 */

import { disconnect, isConnected, pickPdf, requestToken, uploadPdf, fileMeta } from '../../data/drive.js';
import { removeCachedFile } from '../../data/file-cache.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function filesPanel(host, paper) {
  let busy = '';
  let armed = null;

  const draw = () => {
    const files = store.where('paperFiles', (f) => f.paperId === paper.id).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const connected = isConnected();
    render(host, `
      <section class="card">
        <h2>PDF <span class="muted">${connected ? '드라이브 연결됨 · <button type="button" class="link small" data-action="disconnect">끊기</button>' : '드라이브 연결 안 됨'}</span></h2>
        ${files.length === 0 ? `<p class="muted small">아직 PDF가 없습니다. 올리면 드라이브의 <code>paperwork/pdf/</code>에 들어갑니다.</p>` : `
          <ul class="file-list">${files.map((f) => `
            <li>
              <a class="btn" href="#/read/${esc(paper.id)}?file=${esc(f.id)}">읽기</a>
              <span class="file-name">${esc(f.name)}</span>
              <span class="muted small">${formatSize(f.size)}${f.lastPage ? ` · ${f.lastPage}쪽까지` : ''}</span>
              <button type="button" class="link small muted" data-action="remove" data-id="${esc(f.id)}">${armed === f.id ? '정말 빼기 (드라이브 파일은 남습니다)' : '목록에서 빼기'}</button>
            </li>`).join('')}</ul>`}
        <div class="file-actions">
          <button type="button" data-action="${connected ? 'upload' : 'connect'}">${connected ? 'PDF 올리기' : '드라이브 연결'}</button>
          ${connected ? `<button type="button" data-action="pick">드라이브에서 고르기</button>` : ''}
          <input type="file" accept="application/pdf" id="pdf-file-input" hidden />
          <span class="small ${busy.startsWith('!') ? 'tag bad' : 'muted'}">${esc(busy.replace(/^!/, ''))}</span>
        </div>
      </section>
    `);
  };

  const setBusy = (text) => { busy = text; draw(); };

  const addFile = async (meta) => {
    const saved = await store.save('paperFiles', {
      paperId: paper.id, driveId: meta.id, name: meta.name, size: meta.size, checksum: meta.checksum, mimeType: meta.mimeType,
    });
    // AI 미리 읽기 카드가 듣고 서지를 채우러 간다. 서로 모듈을 모르게 문서 이벤트로 알린다.
    document.dispatchEvent(new CustomEvent('paperwork:file-added', { detail: { paperId: paper.id, fileId: saved.id } }));
  };

  const stopClick = delegate(host, 'click', '[data-action]', async (_e, b) => {
    const action = b.dataset.action;
    try {
      if (action === 'connect') {
        setBusy('드라이브 연결 창을 여는 중…');
        await requestToken({ interactive: true });
        setBusy('');
      } else if (action === 'disconnect') {
        disconnect();
        draw();
      } else if (action === 'upload') {
        host.querySelector('#pdf-file-input').click();
      } else if (action === 'pick') {
        setBusy('드라이브 창을 여는 중…');
        const picked = await pickPdf();
        if (!picked) { setBusy(''); return; }
        setBusy('파일 정보를 읽는 중…');
        const meta = await fileMeta(picked.id);
        await addFile(meta);
        setBusy('');
      } else if (action === 'remove') {
        const id = b.dataset.id;
        if (armed !== id) { armed = id; draw(); setTimeout(() => { if (armed === id) { armed = null; draw(); } }, 4000); return; }
        armed = null;
        const f = store.byId('paperFiles', id);
        await store.remove('paperFiles', id);
        if (f) await removeCachedFile(f.driveId);
      }
    } catch (error) {
      setBusy(`!${error.message}`);
    }
  });

  const onFile = async (e) => {
    const input = e.target;
    if (!input.matches('#pdf-file-input') || !input.files?.[0]) return;
    const file = input.files[0];
    try {
      setBusy(`올리는 중… ${file.name} (${formatSize(file.size)})`);
      const meta = await uploadPdf(file);
      await addFile(meta);
      setBusy('');
    } catch (error) {
      setBusy(`!올리지 못했습니다: ${error.message}`);
    }
  };
  host.addEventListener('change', onFile);

  draw();
  const unsubscribe = store.subscribe(draw);
  return () => { unsubscribe(); stopClick(); host.removeEventListener('change', onFile); };
}
