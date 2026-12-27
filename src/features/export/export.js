/**
 * 내보내기. (docs/앱-청사진.md 3.6절, 6.5절, 9절 5단계)
 *
 * 왼쪽에 내보낼 것 다섯 가지, 오른쪽에 고른 것의 설명·선택·미리 보기·복사·내려받기. 다른 화면과 같은 틀이다.
 *   1. 주제별 요약표(Markdown / CSV)   2장 절마다 넣는 선행연구 표
 *   2. 참고문헌(APA 7판 글)            참고문헌 장. 전문 읽은 논문만
 *   3. 주장과 근거 지도(Markdown)       지도교수와 논의할 때
 *   4. 검색 기록(Markdown / CSV)        3장 자료 수집
 *   5. 전체 자료 백업(JSON)과 들여오기   Firebase 바깥의 사본, 다른 브라우저로 옮기기
 * 글 만들기는 lib/export.js. 여기서는 자료를 모아 넘기고, 파일로 내려 주고, 들여온 것을 저장한다.
 * PDF는 드라이브에 있으므로 JSON에 넣지 않는다(6.5절).
 */

import * as store from '../../data/store.js';
import {
  buildBackup, claimsMarkdown, parseBackup, planImport, referencesText, referenceLists, searchLogCsv, searchLogMarkdown,
  summaryByTopic, summaryCsv, summaryMarkdown,
} from '../../lib/export.js';
import { delegate, esc, render } from '../../ui/dom.js';

const KINDS = [
  { key: 'summary', title: '주제별 선행연구 요약표', where: '2장 절마다 넣는 표', formats: ['md', 'csv'],
    desc: '주제 번호마다 그 주제가 붙은 논문을 한 줄씩: 저자(연도), 제목, 연구 개요(대상·과제·설계·측정), 핵심 결과, 한계, 내 연구와의 관계, 확인 상태. 논문 화면의 기록 항목이 그대로 들어가므로, 비어 보이는 칸은 그 논문의 기록이 비어 있는 것입니다. Markdown은 문서 편집기나 노션에 붙여 넣고, CSV는 엑셀이나 구글 시트로 엽니다.' },
  { key: 'references', title: '참고문헌 목록', where: '참고문헌 장', formats: ['txt'],
    desc: '전문을 읽은 논문만 APA 7판으로 만듭니다. 초록만 읽은 논문은 아직 인용하지 않으므로 빠집니다(아래에서 전부 넣기로 바꿀 수 있습니다). 국문은 가나다, 영문은 알파벳 순이고 국문이 먼저 옵니다. 손으로 고쳐 쓴 참고문헌이 있는 논문은 그것이 들어갑니다.' },
  { key: 'claims', title: '주장과 근거 지도', where: '지도교수와 논의할 때', formats: ['md'],
    desc: '절 순서로 주장(아직 질문인 것은 표시)과 그 아래 받치는 논문, 반대하는 논문, 조건을 다는 논문. 이어 둔 기록의 원문과 쪽, 적어 둔 한 줄도 함께 나갑니다. 전문을 읽지 않은 논문은 확인 상태가 붙습니다.' },
  { key: 'search', title: '검색 기록', where: '3장 자료 수집', formats: ['md', 'csv'],
    desc: '날짜, 찾은 곳, 검색어, 주제, 찾은 수, 고른 수, 메모. "자료 수집" 절에 "RISS에서 ○○로 검색해 n편 가운데 m편을 골랐다"로 쓸 수 있습니다. AI 찾기의 후보 자체는 표에 넣지 않습니다.' },
  { key: 'backup', title: '전체 자료 백업과 들여오기', where: '백업, 다른 브라우저로 옮기기', formats: ['json'],
    desc: 'Firestore에 있는 모든 자료(주제, 축, 절, 논문, 파일 목록, AI 미리 읽기 결과, 기록, 주장, 근거, 검색 기록, 후보)를 JSON 한 파일로 내려받습니다. PDF는 드라이브에 있으므로 넣지 않습니다. 들여오기는 같은 id의 문서를 백업 것으로 덮거나, 없는 것만 더합니다. 들여온 뒤 화면은 저절로 바뀝니다.' },
];

const FORMAT_LABEL = { md: 'Markdown', csv: 'CSV', txt: '글', json: 'JSON' };
const FORMAT_EXT = { md: 'md', csv: 'csv', txt: 'txt', json: 'json' };
const FORMAT_MIME = { md: 'text/markdown', csv: 'text/csv', txt: 'text/plain', json: 'application/json' };

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function download(name, text, mime) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportView(_params, outlet) {
  let kind = 'summary';
  let format = 'md';
  let topicCode = '';
  let allRefs = false;
  let importMode = 'overwrite';
  let pending = null; // 고른 백업 파일을 푼 것: { backup, errors, plan, name }
  let message = '';
  let mobileView = 'list';
  outlet.classList.add('fill');

  function build() {
    const papers = store.all('papers');
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    switch (kind) {
      case 'summary': return format === 'csv' ? summaryCsv(papers, topics, { topicCode }) : summaryMarkdown(papers, topics, { topicCode });
      case 'references': return referencesText(papers, { onlyFulltext: !allRefs });
      case 'claims': return claimsMarkdown({ claims: store.all('claims'), evidence: store.all('evidence'), papers, notes: store.all('notes'), sections: store.all('sections') });
      case 'search': return format === 'csv' ? searchLogCsv(store.all('searchLogs'), topics) : searchLogMarkdown(store.all('searchLogs'), topics);
      case 'backup': return JSON.stringify(buildBackup(Object.fromEntries(store.COLLECTIONS.map((n) => [n, store.all(n)]))), null, 2);
      default: return '';
    }
  }

  function fileName() {
    const base = { summary: '선행연구-요약표', references: '참고문헌', claims: '주장과-근거', search: '검색-기록', backup: 'paperwork-백업' }[kind];
    const topic = kind === 'summary' && topicCode ? `-${topicCode}` : '';
    return `${base}${topic}-${today()}.${FORMAT_EXT[format]}`;
  }

  function optionsHtml() {
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const papers = store.all('papers');
    const parts = [];
    const def = KINDS.find((k) => k.key === kind);
    if (def.formats.length > 1) {
      parts.push(`<div class="field"><span class="label">모양</span><div class="segmented" role="radiogroup">${def.formats.map((f) => `<label class="seg"><input type="radio" name="format" value="${f}" ${format === f ? 'checked' : ''} /><span>${FORMAT_LABEL[f]}</span></label>`).join('')}</div></div>`);
    }
    if (kind === 'summary') {
      const groups = summaryByTopic(papers, topics);
      parts.push(`<div class="field"><label>주제 <span class="muted">하나만 뽑을 수 있습니다. 논문이 있는 주제만 나옵니다</span></label>
        <select name="topicCode"><option value="">모든 주제 (${groups.length}개 주제, 논문 ${groups.reduce((n, g) => n + g.papers.length, 0)}줄)</option>
        ${groups.map((g) => `<option value="${esc(g.topic.code)}" ${g.topic.code === topicCode ? 'selected' : ''}>${esc(g.topic.code)} ${esc(g.topic.title)} (${g.papers.length}편)</option>`).join('')}</select></div>`);
    }
    if (kind === 'references') {
      const only = referenceLists(papers, { onlyFulltext: true });
      const all = referenceLists(papers, { onlyFulltext: false });
      parts.push(`<div class="field"><span class="label">어떤 논문을 넣나</span>
        <label class="kind-item"><input type="radio" name="refs" value="fulltext" ${!allRefs ? 'checked' : ''} /><span><strong>전문을 읽은 논문만</strong> <span class="muted">${only.korean.length + only.english.length}편. 논문에 인용할 수 있는 것</span></span></label>
        <label class="kind-item"><input type="radio" name="refs" value="all" ${allRefs ? 'checked' : ''} /><span><strong>제목이 있는 논문 전부</strong> <span class="muted">${all.korean.length + all.english.length}편. 후보까지 훑어볼 때</span></span></label></div>`);
    }
    if (kind === 'backup') {
      const counts = store.COLLECTIONS.map((n) => `${n} ${store.all(n).length}`).join(' · ');
      parts.push(`<p class="small muted">지금 자료: ${esc(counts)}</p>`);
      parts.push(`
        <div class="import-box">
          <h3>들여오기</h3>
          <p class="small muted">다른 브라우저나 예전에 내려받은 백업 JSON을 고릅니다. 먼저 무엇이 바뀌는지 보여 주고, "들여오기"를 눌러야 저장합니다.</p>
          <div class="field"><input type="file" name="backupFile" accept="application/json,.json" /></div>
          <div class="field"><span class="label">같은 id의 문서가 이미 있으면</span>
            <label class="kind-item"><input type="radio" name="importMode" value="overwrite" ${importMode === 'overwrite' ? 'checked' : ''} /><span><strong>백업 것으로 덮는다</strong> <span class="muted">다른 기기에서 고친 것을 이 기기에 맞출 때. 보통 이것</span></span></label>
            <label class="kind-item"><input type="radio" name="importMode" value="missing" ${importMode === 'missing' ? 'checked' : ''} /><span><strong>없는 것만 더한다</strong> <span class="muted">이 기기에서 고친 것을 지키고 빠진 것만 채울 때</span></span></label></div>
          ${pending ? importPlanHtml() : ''}
        </div>`);
    }
    return parts.join('');
  }

  function importPlanHtml() {
    const { backup, errors, plan, name } = pending;
    const rows = Object.entries(plan.summary).map(([n, s]) => `<tr><td>${esc(n)}</td><td class="num">${s.add}</td><td class="num">${s.update}</td><td class="num">${s.skip}</td></tr>`).join('');
    return `
      <div class="import-plan">
        <p class="small"><strong>${esc(name)}</strong> · 내려받은 때 ${esc(backup.exportedAt ?? '모름')}</p>
        ${errors.length ? `<ul class="small">${errors.map((e) => `<li class="tag warn">${esc(e)}</li>`).join('')}</ul>` : ''}
        <table class="small"><thead><tr><th>자료</th><th class="num">새로 더함</th><th class="num">${importMode === 'overwrite' ? '덮음' : '이미 있음'}</th><th class="num">건너뜀</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="form-actions compact">
          <button type="button" class="primary" data-import ${plan.entries.length ? '' : 'disabled'}>들여오기 (${plan.entries.length}개 저장)</button>
          <button type="button" data-import-cancel>취소</button>
        </div>
      </div>`;
  }

  function draw() {
    const def = KINDS.find((k) => k.key === kind);
    const text = build();
    const detailScroll = outlet.querySelector('.claims-detail')?.scrollTop ?? 0;
    render(outlet, `
      <div class="claims-shell export-shell" data-view="${mobileView}">
        <div class="claims-top">
          <div class="claims-title">
            <h1>내보내기</h1>
            <span class="small muted">논문에 붙여 넣을 표와 글, 그리고 백업. 앱 밖으로 가져가는 길은 모두 여기 있습니다.</span>
          </div>
        </div>
        <div class="claims-panes">
          <div class="claims-list">
            ${KINDS.map((k) => `
              <button type="button" class="claim-item ${k.key === kind ? 'active' : ''}" data-kind="${k.key}">
                <span class="claim-item-body">
                  <span class="claim-item-text"><strong>${esc(k.title)}</strong></span>
                  <span class="claim-item-meta">${esc(k.where)} · ${k.formats.map((f) => FORMAT_LABEL[f]).join(' / ')}</span>
                </span>
              </button>`).join('')}
          </div>
          <div class="claims-detail">
            <button type="button" class="link small detail-back" data-back>← 목록으로</button>
            <div class="detail">
              <div class="detail-kind small"><span class="tag">${esc(def.where)}</span></div>
              <h2 class="detail-text">${esc(def.title)}</h2>
              <p class="form-intro small">${esc(def.desc)}</p>
              <form class="export-form note-form" autocomplete="off">${optionsHtml()}</form>
              <div class="claim-actions">
                <button type="button" class="primary" data-download>내려받기 <span class="muted small">${esc(fileName())}</span></button>
                <button type="button" data-copy>복사</button>
                <span class="small" id="export-message">${esc(message)}</span>
              </div>
              <div class="field"><label>미리 보기 <span class="muted">${text.length.toLocaleString()}자</span></label>
                <textarea class="export-preview" readonly rows="18">${esc(text)}</textarea></div>
            </div>
          </div>
        </div>
      </div>`);
    outlet.querySelector('.claims-detail').scrollTop = detailScroll;
  }

  const flash = (text) => { message = text; const el = outlet.querySelector('#export-message'); if (el) el.textContent = text; setTimeout(() => { if (message === text) { message = ''; const e2 = outlet.querySelector('#export-message'); if (e2) e2.textContent = ''; } }, 4000); };

  async function readFile(file) {
    const text = await file.text();
    const { backup, errors } = parseBackup(text, store.COLLECTIONS);
    if (!backup) { pending = null; flash(errors.join(' ')); draw(); return; }
    const existing = Object.fromEntries(store.COLLECTIONS.map((n) => [n, new Set(store.all(n).map((d) => d.id))]));
    pending = { backup, errors, plan: planImport(backup, existing, importMode), name: file.name, text };
    draw();
  }

  const stops = [
    () => outlet.classList.remove('fill'),
    delegate(outlet, 'click', '[data-kind]', (_e, b) => {
      kind = b.dataset.kind;
      const def = KINDS.find((k) => k.key === kind);
      format = def.formats[0];
      pending = null;
      mobileView = 'detail';
      draw();
    }),
    delegate(outlet, 'click', '[data-back]', () => { mobileView = 'list'; draw(); }),
    delegate(outlet, 'change', 'input[name="format"]', (_e, i) => { format = i.value; draw(); }),
    delegate(outlet, 'change', 'select[name="topicCode"]', (_e, s) => { topicCode = s.value; draw(); }),
    delegate(outlet, 'change', 'input[name="refs"]', (_e, i) => { allRefs = i.value === 'all'; draw(); }),
    delegate(outlet, 'change', 'input[name="importMode"]', (_e, i) => {
      importMode = i.value;
      if (pending) {
        const existing = Object.fromEntries(store.COLLECTIONS.map((n) => [n, new Set(store.all(n).map((d) => d.id))]));
        pending.plan = planImport(pending.backup, existing, importMode);
      }
      draw();
    }),
    delegate(outlet, 'change', 'input[name="backupFile"]', (_e, i) => { const f = i.files?.[0]; if (f) readFile(f); }),
    delegate(outlet, 'click', '[data-download]', () => { download(fileName(), build(), FORMAT_MIME[format]); flash('내려받았습니다.'); }),
    delegate(outlet, 'click', '[data-copy]', async () => {
      try { await navigator.clipboard.writeText(build()); flash('복사했습니다. 문서에 붙여 넣으세요.'); } catch { flash('복사하지 못했습니다. 미리 보기에서 직접 긁어 복사하세요.'); }
    }),
    delegate(outlet, 'click', '[data-import-cancel]', () => { pending = null; draw(); }),
    delegate(outlet, 'click', '[data-import]', async (_e, b) => {
      if (!pending?.plan.entries.length) return;
      b.disabled = true;
      b.textContent = '저장하는 중…';
      try {
        await store.saveMany(pending.plan.entries);
        const n = pending.plan.entries.length;
        pending = null;
        flash(`${n}개를 들여왔습니다. 현황판에서 확인하세요.`);
      } catch (error) {
        flash(`들여오지 못했습니다: ${error.message}`);
      }
      draw();
    }),
    store.subscribe(() => { if (!pending) draw(); }),
  ];

  draw();
  return () => { for (const s of stops) s(); };
}
