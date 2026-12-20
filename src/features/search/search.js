/**
 * 논문 찾기와 검색 기록. (docs/앱-청사진.md 3.7절, 11절 1번)
 *
 * 위: 주제를 고르면 그 주제의 국문·영문 검색어가 들어온다. 고쳐도 된다. "AI로 찾기"는 서버가 웹 검색 도구로
 * 후보를 모아 온다. 후보마다 "후보에 넣기"를 누르면 그 주제가 붙은 후보(candidates)가 생긴다. 논문 목록에 바로
 * 넣지 않는다(2026-12-19): 후보 화면에서 살펴본 뒤 "논문에 넣기"를 눌러야 논문이 된다.
 * 같은 DOI나 제목이 이미 후보나 논문에 있으면 그쪽으로 가는 길이 나온다.
 *
 * 가운데: 사이트 바로가기. 주소에 검색어를 실을 수 있는 곳은 바로 열고, 안 되는 곳은 검색어를 복사해 두고 연다.
 *
 * 아래: 검색 기록. AI 찾기와 바로가기 열기가 한 줄씩 남는다(날짜, 어디서, 검색어, 주제, 찾은 수, 고른 수).
 * 찾은 수·고른 수는 줄에서 바로 고친다. 논문의 연구 방법 장에 그대로 쓸 수 있다(2.6절).
 *
 * AI 찾기의 후보는 기록 줄에 같이 저장한다(result). 토큰을 써서 찾은 것을 그때 추가하지 않았다고 다시 찾게 하지 않는다.
 * 기록 줄의 "후보 보기"로 다시 꺼내 넣을 수 있고, 화면을 열면 마지막 찾기가 그대로 보인다.
 * "고른 수"는 후보 화면에서 논문에 넣을 때 오른다(후보가 logId로 이 줄을 가리킨다).
 */

import { currentQuery } from '../../app/router.js';
import { AiError, estimateCost, streamAi } from '../../data/ai.js';
import { emptyCandidate, findSame, withTopicCodes } from '../../data/candidates.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';

/** 사이트 바로가기. url이 있으면 검색어를 실어 연다. 없으면 검색어를 복사해 두고 home을 연다. */
const SITES = [
  { key: 'scholar', label: 'Google Scholar', url: (q) => `https://scholar.google.com/scholar?q=${q}` },
  { key: 'dbpia', label: 'DBpia', url: (q) => `https://www.dbpia.co.kr/search/topSearch?query=${q}` },
  { key: 'eric', label: 'ERIC', url: (q) => `https://eric.ed.gov/?q=${q}` },
  { key: 'openalex', label: 'OpenAlex', url: (q) => `https://openalex.org/works?search=${q}` },
  { key: 'arxiv', label: 'arXiv', url: (q) => `https://arxiv.org/search/?searchtype=all&query=${q}` },
  { key: 'riss', label: 'RISS', home: 'https://www.riss.kr' },
  { key: 'kci', label: 'KCI', home: 'https://www.kci.go.kr' },
  { key: 'scienceon', label: 'ScienceON', home: 'https://scienceon.kisti.re.kr' },
  { key: 'crossref', label: 'Crossref', home: 'https://search.crossref.org' },
];

const CONFIDENCE = { high: ['확인함', 'ok'], medium: ['서지만 확인', 'warn'], low: ['불확실', 'bad'] };

const state = { topicCode: '', ko: '', en: '', extra: '', scope: 'both', touched: false, phase: 'idle', note: '', result: null, error: '', armedDelete: null };

/** 기록 줄에 저장된 결과를 화면의 result 모양으로. */
function resultFromLog(log) {
  if (!log?.result) return null;
  return { data: log.result, usage: log.usage ?? null, model: log.model ?? null, logId: log.id, date: log.date, query: log.query, topicCode: log.topicCode };
}

/** 같은 논문이 이미 어디에 있나. 논문 목록이 먼저, 그다음 후보. */
function findExisting(c) {
  const paper = findSame(store.all('papers'), c);
  if (paper) return { kind: 'paper', doc: paper };
  const candidate = findSame(store.all('candidates'), c);
  if (candidate) return { kind: 'candidate', doc: candidate };
  return null;
}

function authorsText(list) {
  return (list ?? []).filter((a) => a.family).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join('; ');
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function searchView(_params, outlet) {
  const topics = store.all('topics').sort((a, b) => a.position - b.position);
  const q = currentQuery();
  if (q.get('topic') && q.get('topic') !== state.topicCode) { state.topicCode = q.get('topic'); state.touched = false; }
  if (!state.topicCode && topics[0]) state.topicCode = topics[0].code;
  const fillFromTopic = () => {
    const t = topics.find((x) => x.code === state.topicCode);
    if (t && !state.touched) { state.ko = t.keywordsKo ?? ''; state.en = t.keywordsEn ?? ''; }
  };
  fillFromTopic();
  if (!state.result) {
    // 마지막 AI 찾기를 그대로 보인다. 화면을 옮겼다 와도 다시 찾지 않게.
    const last = store.all('searchLogs').filter((l) => l.result).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
    state.result = resultFromLog(last);
  }

  let controller = null;

  function draw() {
    const topic = topics.find((t) => t.code === state.topicCode);
    const logs = store.all('searchLogs').sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 60);
    const r = state.result;
    render(outlet, `
      <div class="page">
        <div class="page-head"><h1>논문 찾기</h1></div>

        <form class="card" id="search-form">
          <div class="grid-2">
            <div class="field"><label>주제</label>
              <select name="topic">${TOPIC_GROUPS.map((g) => `<optgroup label="${esc(g.code)} ${esc(g.title)}">${topics.filter((t) => t.group === g.code)
                .map((t) => `<option value="${esc(t.code)}" ${t.code === state.topicCode ? 'selected' : ''}>${esc(t.code)} ${esc(t.title)}</option>`).join('')}</optgroup>`).join('')}</select>
              ${topic?.question ? `<p class="hint">확인할 것: ${esc(topic.question)}</p>` : ''}
            </div>
            <div class="field"><label>범위</label>
              <div class="segmented" role="radiogroup">
                ${[['both', '국내 + 국외'], ['ko', '국내만'], ['en', '국외만']].map(([v, l]) => `<label class="seg"><input type="radio" name="scope" value="${v}" ${state.scope === v ? 'checked' : ''} /><span>${l}</span></label>`).join('')}
              </div>
            </div>
          </div>
          <div class="grid-2">
            <div class="field"><label>국문 검색어 <span class="muted">주제의 것이 들어옵니다. 고쳐도 됩니다</span></label><textarea name="ko" rows="2">${esc(state.ko)}</textarea></div>
            <div class="field"><label>영문 검색어</label><textarea name="en" rows="2">${esc(state.en)}</textarea></div>
          </div>
          <div class="field"><label>덧붙이는 조건 <span class="muted">(선택)</span></label><input name="extra" value="${esc(state.extra)}" placeholder="예: 2020년 이후, 고등학생 대상, 증명 수업" /></div>
          <div class="form-actions compact">
            ${state.phase === 'running'
              ? `<span class="preread-progress"><span class="spinner"></span>${esc(state.note || '찾는 중…')}</span> <button type="button" class="small" data-action="cancel">취소</button>`
              : `<button type="submit" class="primary">AI로 찾기</button> <span class="small muted">웹 검색 4~6번. 한 번에 15~20센트 안팎</span>`}
          </div>
          ${state.phase === 'error' ? `<p class="small tag bad">${esc(state.error)}</p>` : ''}
        </form>

        ${r ? `
        <div class="card">
          <h2>후보 ${r.data.candidates.length}편 <span class="muted">${esc(r.topicCode ?? '')} · ${esc(r.date ?? '')} · ${esc(r.query ?? '')}</span></h2>
          <p class="small muted">"후보에 넣기"를 누르면 <a href="#/candidates?topic=${encodeURIComponent(r.topicCode ?? '')}">후보 화면</a>에 들어갑니다. 거기서 살펴본 뒤 논문에 넣습니다. 지금 넣지 않아도 아래 기록의 "후보 보기"로 다시 꺼낼 수 있습니다.</p>
          ${r.data.dropped ? `<p class="small muted">이미 논문이나 후보에 있는 ${r.data.dropped}편은 뺐습니다.</p>` : ''}
          ${r.data.candidates.length === 0 ? '<p class="empty">새로 찾은 후보가 없습니다.</p>' : `<ul class="cand-list">${r.data.candidates.map((c, i) => {
            const [confText, confClass] = CONFIDENCE[c.confidence] ?? CONFIDENCE.low;
            const added = c.candidateId ? store.byId('candidates', c.candidateId) : null;
            const existing = added ? { kind: 'candidate', doc: added } : findExisting(c);
            const bits = [c.journal, c.year].filter(Boolean).join(', ');
            return `<li class="cand">
              <div class="cand-head"><span class="tag ${confClass}">${confText}</span> <span class="tag">${esc(c.language === 'ko' ? '국내' : '국외')}</span> <span class="muted small">${esc(c.source)}</span></div>
              <p class="cand-title">${esc(c.title)}</p>
              <p class="small">${esc(authorsText(c.authors))}${bits ? ` · ${esc(bits)}` : ''}</p>
              ${c.summary ? `<p class="small cand-summary">${esc(c.summary)}</p>` : ''}
              ${c.fit ? `<p class="small cand-fit"><span class="muted">왜 이 주제에</span> ${esc(c.fit)}</p>` : ''}
              <div class="cand-actions">
                ${existing
                  ? (existing.kind === 'paper'
                    ? `<span class="small tag warn">이미 논문에 있습니다</span> <a href="#/papers/${esc(existing.doc.id)}" class="small">열기 →</a>`
                    : `<span class="small tag ${added ? 'ok' : 'warn'}">${added ? '후보에 넣었습니다' : '이미 후보에 있습니다'}</span> <a href="#/candidates?topic=${encodeURIComponent(r.topicCode ?? '')}" class="small">후보 화면 →</a>`)
                  : `<button type="button" class="primary small" data-add="${i}">후보에 넣기</button>`}
                ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener" class="small">원문 쪽</a>` : ''}
                ${c.doi ? `<a href="https://doi.org/${esc(c.doi)}" target="_blank" rel="noopener" class="small">DOI</a>` : ''}
                <a href="https://scholar.google.com/scholar?q=${encodeURIComponent(c.title)}" target="_blank" rel="noopener" class="small">Scholar</a>
              </div>
            </li>`;
          }).join('')}</ul>`}
          ${r.data.note ? `<p class="small muted" style="margin-top: var(--space-3); white-space: pre-wrap">${esc(r.data.note)}</p>` : ''}
          ${r.data.queriesUsed?.length ? `<p class="small muted">넣은 검색어: ${r.data.queriesUsed.map(esc).join(' · ')}</p>` : ''}
          ${r.usage ? `<p class="small muted">입력 ${r.usage.input} · 출력 ${r.usage.output} 토큰 · 검색 ${r.usage.searches ?? 0}회 · 약 $${estimateCost(r.usage, r.model).toFixed(2)}</p>` : ''}
        </div>` : ''}

        <div class="card">
          <h2>사이트 바로가기 <span class="muted">위 검색어로 엽니다. RISS·KCI·ScienceON·Crossref는 검색어를 복사해 두고 사이트만 엽니다</span></h2>
          <div class="site-row">
            <span class="small muted">국문:</span> ${SITES.filter((s) => ['dbpia', 'riss', 'kci', 'scienceon', 'scholar'].includes(s.key)).map((s) => `<button type="button" class="small" data-site="${s.key}" data-lang="ko">${esc(s.label)}</button>`).join('')}
          </div>
          <div class="site-row">
            <span class="small muted">영문:</span> ${SITES.filter((s) => ['scholar', 'eric', 'openalex', 'arxiv', 'crossref'].includes(s.key)).map((s) => `<button type="button" class="small" data-site="${s.key}" data-lang="en">${esc(s.label)}</button>`).join('')}
          </div>
          <p id="site-flash" class="small tag ok" hidden></p>
        </div>

        <div class="card">
          <h2>검색 기록 <span class="muted">연구 방법 장의 자료 수집에 그대로 쓸 수 있습니다. 찾은 수·고른 수는 여기서 고칩니다</span></h2>
          ${logs.length === 0 ? '<p class="empty">아직 기록이 없습니다.</p>' : `
          <table class="log-table">
            <thead><tr><th>날짜</th><th>어디서</th><th>검색어</th><th>주제</th><th class="num">찾은 수</th><th class="num">고른 수</th><th></th></tr></thead>
            <tbody>${logs.map((l) => `
              <tr data-log="${esc(l.id)}">
                <td class="mono small">${esc(l.date ?? '')}</td>
                <td class="small">${esc(l.where ?? '')}</td>
                <td class="small log-query">${esc(l.query ?? '')}${l.result ? ` <button type="button" class="link small" data-show="${esc(l.id)}">후보 ${l.result.candidates.length}편 보기</button>` : ''}</td>
                <td><span class="tag mono">${esc(l.topicCode ?? '')}</span></td>
                <td class="num"><input type="number" min="0" inputmode="numeric" name="found" value="${l.found ?? ''}" /></td>
                <td class="num"><input type="number" min="0" inputmode="numeric" name="picked" value="${l.picked ?? ''}" /></td>
                <td><button type="button" class="link small muted" data-del="${esc(l.id)}">${state.armedDelete === l.id ? '정말 지우기' : '지우기'}</button></td>
              </tr>`).join('')}</tbody>
          </table>`}
        </div>
      </div>
    `);
  }

  function readForm() {
    const form = outlet.querySelector('#search-form');
    if (!form) return;
    const data = new FormData(form);
    state.ko = String(data.get('ko') ?? '').trim();
    state.en = String(data.get('en') ?? '').trim();
    state.extra = String(data.get('extra') ?? '').trim();
    state.scope = String(data.get('scope') ?? 'both');
  }

  async function run() {
    readForm();
    const topic = topics.find((t) => t.code === state.topicCode);
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    Object.assign(state, { phase: 'running', note: '', result: null, error: '' });
    draw();
    try {
      // 이미 있는 논문과 후보는 모델에게도 알리고(제목·DOI), 받은 뒤에도 한 번 더 거른다. 모델이 빼먹는 일이 있다.
      const known = [...store.all('papers'), ...store.all('candidates').filter((c) => (c.topicCodes ?? []).includes(state.topicCode))];
      const existing = known.filter((p) => p.title).map((p) => p.doi ? `${p.title} (doi:${p.doi})` : p.title);
      const result = await streamAi({
        kind: 'search',
        topic: topic ? { code: topic.code, title: topic.title, role: topic.role ?? '', question: topic.question ?? '' } : null,
        queryKo: state.scope === 'en' ? '' : state.ko,
        queryEn: state.scope === 'ko' ? '' : state.en,
        extra: state.extra,
        scope: state.scope,
        existing,
      }, (_t, event) => { if (event?.note) { state.note = event.note; const el = outlet.querySelector('.preread-progress'); if (el) el.lastChild.textContent = event.note; } }, signal);
      if (signal.aborted) return;
      if (!result.data) throw new AiError('답을 받지 못했습니다.');
      const all = result.data.candidates ?? [];
      const fresh = all.filter((c) => !findExisting(c));
      const dropped = all.length - fresh.length;
      result.data = { ...result.data, candidates: fresh, dropped };
      state.phase = 'done';
      const log = await store.save('searchLogs', {
        date: today(), where: 'AI 웹 검색', query: [state.ko, state.en].filter(Boolean).join(' / '), topicCode: state.topicCode,
        found: result.data.candidates.length, picked: 0, note: (result.data.queriesUsed ?? []).join(' · '),
        result: result.data, usage: result.usage ?? null, model: result.model ?? null, // 후보를 같이 남긴다
      });
      state.result = resultFromLog(log);
    } catch (error) {
      if (signal.aborted) return;
      state.phase = 'error';
      state.error = error instanceof AiError ? error.message : `찾지 못했습니다: ${error.message}`;
    }
    draw();
  }

  /** AI가 찾은 후보를 후보 화면(candidates)에 넣는다. 논문은 아직 아니다. 주제는 이 찾기의 주제 하나, fit은 모델의 한 줄. */
  async function addCandidate(i) {
    const c = state.result?.data?.candidates?.[i];
    if (!c) return;
    const topicCode = state.result.topicCode ?? state.topicCode;
    const saved = await store.save('candidates', withTopicCodes({
      ...emptyCandidate(),
      title: c.title,
      authors: (c.authors ?? []).filter((a) => a.family).map((a) => (a.given ? { family: a.family, given: a.given } : { family: a.family })),
      year: Number.isInteger(c.year) ? c.year : null,
      journal: c.journal ?? '',
      doi: c.doi || null,
      url: c.url ?? '',
      language: c.language === 'ko' ? 'ko' : 'en',
      origin: c.language === 'ko' ? 'domestic' : 'foreign',
      summary: c.summary ?? '',
      topics: topicCode ? [{ code: topicCode, fit: c.fit ?? '' }] : [],
      source: `AI 웹 검색(${c.source ?? ''})`,
      verified: 'web',
      confidence: c.confidence ?? 'medium',
      foundAt: today(),
      logId: state.result.logId ?? null, // 논문에 넣을 때 이 줄의 고른 수가 오른다
    }));
    c.candidateId = saved.id;
    if (state.result.logId) await store.save('searchLogs', { id: state.result.logId, result: state.result.data });
    draw();
  }

  async function openSite(key, lang) {
    readForm();
    const site = SITES.find((s) => s.key === key);
    const query = lang === 'ko' ? state.ko : state.en;
    const first = query.split(',')[0].trim() || query;
    const flash = outlet.querySelector('#site-flash');
    if (site.url) {
      window.open(site.url(encodeURIComponent(first)), '_blank', 'noopener');
    } else {
      try { await navigator.clipboard.writeText(first); } catch { /* 복사 못 해도 사이트는 연다 */ }
      window.open(site.home, '_blank', 'noopener');
      if (flash) { flash.textContent = `"${first}"을(를) 복사했습니다. 사이트의 검색 칸에 붙여 넣으세요.`; flash.hidden = false; setTimeout(() => { flash.hidden = true; }, 5000); }
    }
    await store.save('searchLogs', { date: today(), where: site.label, query: first, topicCode: state.topicCode, found: null, picked: null, note: '' });
  }

  const cleanups = [];
  cleanups.push(delegate(outlet, 'change', '#search-form [name="topic"]', (_e, sel) => { readForm(); state.topicCode = sel.value; state.touched = false; fillFromTopic(); draw(); }));
  cleanups.push(delegate(outlet, 'input', '#search-form textarea', () => { state.touched = true; }));
  cleanups.push(delegate(outlet, 'submit', '#search-form', (e) => { e.preventDefault(); run(); }));
  cleanups.push(delegate(outlet, 'click', '[data-action="cancel"]', () => { controller?.abort(); state.phase = 'idle'; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-add]', (_e, b) => addCandidate(Number(b.dataset.add))));
  cleanups.push(delegate(outlet, 'click', '[data-site]', (_e, b) => openSite(b.dataset.site, b.dataset.lang)));
  cleanups.push(delegate(outlet, 'change', '.log-table input', (_e, input) => {
    const id = input.closest('tr').dataset.log;
    const value = input.value === '' ? null : Number(input.value);
    store.save('searchLogs', { id, [input.name]: value });
  }));
  cleanups.push(delegate(outlet, 'click', '[data-show]', (_e, b) => {
    state.result = resultFromLog(store.byId('searchLogs', b.dataset.show));
    draw();
    outlet.querySelector('.cand-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  cleanups.push(delegate(outlet, 'click', '[data-del]', async (_e, b) => {
    // 후보가 딸린 줄은 두 번 눌러야 지워진다. 토큰을 써서 찾은 것이 같이 사라진다.
    const id = b.dataset.del;
    const log = store.byId('searchLogs', id);
    if (log?.result && state.armedDelete !== id) {
      state.armedDelete = id; draw();
      setTimeout(() => { if (state.armedDelete === id) { state.armedDelete = null; draw(); } }, 4000);
      return;
    }
    state.armedDelete = null;
    if (state.result?.logId === id) state.result = null;
    await store.remove('searchLogs', id);
  }));
  cleanups.push(store.subscribe(() => { if (state.phase !== 'running') { readForm(); draw(); } }));

  draw();
  return () => { controller?.abort(); for (const fn of cleanups) fn(); };
}
