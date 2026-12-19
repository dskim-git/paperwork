/**
 * 주장과 근거의 지도. (docs/앱-청사진.md 3.4절, 9절 3단계)
 *
 * 2026-12-19 세 번째 모양: 아래로 길게 나열하지 않고 한눈에 들어오는 틀로 바꿨다.
 *   - 위 한 줄: 단계 타일. 문장마다 "지금 어느 단계인가"(논문 찾기 → 읽기 → 근거 잇기 → 문장 쓰기 → 다 됨)를
 *     셈해 타일에 수를 적는다. 타일을 누르면 그 단계의 문장만 목록에 남는다. 칸반의 열을 가로 한 줄로 접은 것.
 *   - 아래 두 칸: 왼쪽은 절 순서로 묶인 문장 목록(짧게), 오른쪽은 고른 문장 하나의 모든 것(설명, 바탕 주제,
 *     다음에 할 일, 고치기, 근거). 아무것도 고르지 않았으면 오른쪽에 "이 화면에서 하는 일" 설명이 보인다.
 *     이메일 앱과 같은 list-detail 틀이다. 긴 설명은 고른 것 하나에만 나오므로 화면이 길어지지 않는다.
 *   - 좁은 화면(아이패드 세로)에서는 목록과 자세히 보기를 번갈아 보인다.
 *
 * 처음 논문을 쓰는 사람이 화면만 보고 할 일을 알아야 한다는 원칙은 그대로다. 문장마다 바탕 주제를 줄이지 않고
 * 다 보이고, "다음에 할 일" 한 문장을 셈해 보이고, 단추는 말로 적는다. "도우미에게 묻기"는 질문·주제 설명·모은
 * 논문·근거를 담아 도우미 창에 글을 미리 적어 둔다(보내기는 사용자가 누른다).
 *
 * 화면 상태(고른 문장, 고치는 중, 거르기)는 이 함수 안에 산다. 자료가 바뀌면 다시 그리되 폼이 열려 있는 동안은
 * 미룬다. 다시 그릴 때 두 칸의 스크롤 위치를 지킨다.
 */

import { currentQuery } from '../../app/router.js';
import {
  CLAIM_KINDS, STAGES, claimFlags, moveClaim, nextPosition, sectionLabel, sortClaims, splitEvidence, stageOf, stanceOf,
  validateClaim,
} from '../../data/claims.js';
import { PAPER_STATUSES, labelOf } from '../../data/papers.js';
import { TOPIC_GROUPS } from '../../data/seed/topics.js';
import * as store from '../../data/store.js';
import { delegate, esc, render } from '../../ui/dom.js';
import { bindPickers, pickerHtml } from '../../ui/picker.js';
import { askAssistant } from '../assistant/assistant.js';
import {
  evidenceFormHtml, noteFullHtml, readEvidenceForm, refreshNoteSelect, removeEvidence, saveEvidence, shortCite,
} from './evidence.js';

/** 사슬 점검에서 나란히 놓는 두 절. 1장 1절의 문제 제기와 2장 4절의 남은 질문은 같은 말이어야 한다. */
const CHAIN_PAIR = ['1-1', '2-4'];

/** 주제 묶음마다 "question" 칸의 이름이 다르다(seed/topics.js 머리말). */
const QUESTION_LABEL = { I: '확보할 근거', A: '확인할 질문', B: '가져올 핵심', M: '문헌에서 확보할 것' };
function questionLabel(topic) {
  return QUESTION_LABEL[topic?.group] ?? '확인할 질문';
}

const EXAMPLE_CLAIM = '학생이 먼저 스스로 증명을 시도한 뒤 AI의 증명과 비교하면, 처음부터 AI의 증명을 볼 때보다 증명의 구조를 더 잘 이해한다';

export function claimsView(_params, outlet) {
  const query = currentQuery();
  const filter = { topic: query.get('topic') ?? '', stage: query.get('stage') ?? '' };
  let selectedId = query.get('claim') ?? null; // 오른쪽에 자세히 보이는 문장. 'chain'은 사슬 점검
  let editingId = null; // 고치는 문장 id. 새 문장은 'new:<절 번호>'
  let addingTo = null; // 근거를 더하는 문장 id
  let armed = null; // 두 번 눌러 지우기. 'claim:<id>' | 'evidence:<id>'
  let armTimer = null;
  let stopPickers = null;
  let mobileView = selectedId ? 'detail' : 'list'; // 좁은 화면에서 어느 칸을 보이나
  const expanded = new Set(); // 목록에서 편 절. 기본은 모두 접힘(2026-12-19 사용자 요청). 거르는 중이거나 고른 문장이 든 절은 펴진다

  outlet.classList.add('fill');

  // ── 셈 ──────────────────────────────────────────────────────────────────
  /** 주제 번호들에 묶인 논문 수와 전문 읽은 수. "다음에 할 일"과 단계가 쓴다. */
  function topicStats(codes, papers) {
    const mine = papers.filter((p) => (p.topicCodes ?? []).some((c) => codes.includes(c)));
    return { total: mine.length, fulltext: mine.filter((p) => p.status === 'fulltext').length, papers: mine };
  }

  /** 이 문장에서 지금 할 수 있는 한 가지. 완성된 문장으로. */
  function nextStep(claim, flags, stats, stage) {
    const first = (claim.topicCodes ?? [])[0];
    const searchHref = first ? `#/search?topic=${encodeURIComponent(first)}` : '#/search';
    const papersHref = first ? `#/papers?topic=${encodeURIComponent(first)}` : '#/papers';
    const what = flags.isQuestion ? '질문' : '주장';
    switch (stage) {
      case 'find':
        return { text: '이 주제에 모은 논문이 아직 없습니다. 아래 "바탕"에서 이 주제가 논문에서 맡는 일과 찾아야 할 것을 읽은 뒤, 논문 찾기에서 검색어로 후보를 모으세요.', href: searchHref, label: '이 주제로 논문 찾기 →' };
      case 'read':
        if (flags.unsupported) return { text: `논문 ${stats.total}편을 모았지만 아직 전문을 읽은 것이 없습니다. 한 편을 골라 PDF를 올리고 읽기 작업대에서 읽으며 기록(인용 문장, 요약, 내 생각)을 남기세요.`, href: papersHref, label: '이 주제의 논문 보기 →' };
        return { text: '근거는 있지만, 받치는 논문 가운데 전문을 읽은 것이 없습니다. 초록만 읽은 논문은 아직 인용하지 않습니다. 전문을 읽은 뒤 확인 상태를 "전문 읽음"으로 바꾸세요.', href: papersHref, label: '이 주제의 논문 보기 →' };
      case 'link':
        return { text: `전문을 읽은 논문이 ${stats.fulltext}편 있습니다. 그 논문이 이 ${what}에 어떻게 답하는지 "근거 더하기"로 이으세요. 읽기 작업대의 기록 탭에서 기록 옆 "주장에 잇기"를 눌러도 됩니다.`, action: 'add-evidence', label: '근거 더하기' };
      case 'write':
        return { text: `근거가 ${flags.supporting + flags.against}개 이어졌습니다. 이제 이 질문을, 읽은 논문이 말해 주는 완성된 한 문장으로 고쳐 써서 주장으로 바꾸세요. 문장이 떠오르지 않으면 "도우미에게 묻기"를 누르세요.`, action: 'edit', label: '문장으로 고쳐 쓰기' };
      default:
        if (flags.oneSided) return { text: '주장이 되었고 전문을 읽은 근거가 있습니다. 다만 받치는 논문만 있습니다. 반대되거나 조건을 다는 결과를 낸 연구도 찾아 함께 적어 두면 논의가 균형 잡힙니다. 찾아봤는데 없다면 그대로 두어도 됩니다.', href: searchHref, label: '이 주제로 논문 찾기 →', ok: true };
        return { text: '받치는 논문과 반대·조건을 다는 논문이 함께 있고, 전문을 읽은 논문이 있습니다. 이 문장은 논문에 쓸 수 있습니다.', ok: true };
    }
  }

  function buildContext() {
    const sections = store.all('sections').sort((a, b) => a.position - b.position);
    const topics = store.all('topics').sort((a, b) => a.position - b.position);
    const topicsByCode = new Map(topics.map((t) => [t.code, t]));
    const papers = store.all('papers');
    const papersById = new Map(papers.map((p) => [p.id, p]));
    const notesById = new Map(store.all('notes').map((n) => [n.id, n]));
    const claims = sortClaims(store.all('claims'), sections);
    const evidenceByClaim = new Map();
    for (const e of store.all('evidence')) {
      if (!evidenceByClaim.has(e.claimId)) evidenceByClaim.set(e.claimId, []);
      evidenceByClaim.get(e.claimId).push(e);
    }
    const info = new Map(); // claim id → { flags, stats, stage, step }
    for (const c of claims) {
      const flags = claimFlags(c, evidenceByClaim.get(c.id) ?? [], papersById);
      const stats = topicStats(c.topicCodes ?? [], papers);
      const stage = stageOf(flags, stats);
      info.set(c.id, { flags, stats, stage, step: nextStep(c, flags, stats, stage) });
    }
    const topicGroups = TOPIC_GROUPS.map((g) => ({
      title: `${g.code}. ${g.title}`,
      items: topics.filter((t) => t.group === g.code).map((t) => ({ value: t.code, code: t.code, label: t.title })),
    }));
    return { sections, topics, topicsByCode, topicGroups, papers, papersById, notesById, claims, evidenceByClaim, info };
  }

  // ── 그리기 ──────────────────────────────────────────────────────────────
  function draw() {
    const ctx = buildContext();
    const { sections, topics, claims, info } = ctx;

    const visible = claims.filter((c) => {
      if (filter.topic && !(c.topicCodes ?? []).includes(filter.topic)) return false;
      if (filter.stage && info.get(c.id).stage !== filter.stage) return false;
      return true;
    });
    const byTopic = filter.topic ? claims.filter((c) => (c.topicCodes ?? []).includes(filter.topic)) : claims;
    const stageCount = Object.fromEntries(STAGES.map((s) => [s.key, byTopic.filter((c) => info.get(c.id).stage === s.key).length]));

    const selected = selectedId && selectedId !== 'chain' ? claims.find((c) => c.id === selectedId) ?? null : null;
    if (selectedId && selectedId !== 'chain' && !selected && !String(editingId).startsWith('new:')) selectedId = null;

    // 다시 그려도 스크롤이 튀지 않게
    const listScroll = outlet.querySelector('.claims-list')?.scrollTop ?? 0;
    const detailScroll = outlet.querySelector('.claims-detail')?.scrollTop ?? 0;

    render(outlet, `
      <div class="claims-shell" data-view="${mobileView}">
        <div class="claims-top">
          <div class="claims-title">
            <h1>주장과 근거</h1>
            <label class="small muted filter-inline">주제
              <select id="claims-topic" class="small">
                <option value="">전부</option>
                ${topics.map((t) => `<option value="${esc(t.code)}" ${t.code === filter.topic ? 'selected' : ''}>${esc(t.code)} ${esc(t.title)}</option>`).join('')}
              </select>
            </label>
            <button type="button" class="link small" data-select="chain">사슬 점검</button>
            <button type="button" class="link small" data-select="">이 화면에서 하는 일</button>
          </div>
          <div class="stage-row" role="tablist">
            <button type="button" class="stage-tile ${filter.stage === '' ? 'active' : ''}" data-stage="">
              <span class="stage-count">${byTopic.length}</span><span class="stage-label">문장 전부</span>
              <span class="stage-hint">질문 ${byTopic.filter((c) => c.kind === 'question').length} · 주장 ${byTopic.filter((c) => c.kind !== 'question').length}</span>
            </button>
            ${STAGES.map((s, i) => `
              <button type="button" class="stage-tile stage-${s.key} ${filter.stage === s.key ? 'active' : ''}" data-stage="${s.key}">
                <span class="stage-count">${stageCount[s.key]}</span><span class="stage-label"><span class="stage-no">${i + 1}</span> ${esc(s.label)}</span>
                <span class="stage-hint">${esc(s.hint)}</span>
              </button>`).join('')}
          </div>
        </div>
        <div class="claims-panes">
          <div class="claims-list">${listHtml(visible, ctx)}</div>
          <div class="claims-detail">${detailHtml(selected, ctx)}</div>
        </div>
      </div>
    `);

    const listEl = outlet.querySelector('.claims-list');
    const detailEl = outlet.querySelector('.claims-detail');
    listEl.scrollTop = listScroll;
    detailEl.scrollTop = detailScroll;

    stopPickers?.();
    stopPickers = outlet.querySelector('.picker') ? bindPickers(outlet) : null;

    const openForm = outlet.querySelector('.claim-form, .evidence-form');
    if (openForm) {
      openForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      openForm.querySelector('textarea, select, input:not([type="radio"])')?.focus({ preventScroll: true });
    }
  }

  function listHtml(visible, { sections, info }) {
    const filtering = !!filter.topic || !!filter.stage;
    const groups = sections.map((section) => {
      const mine = visible.filter((c) => c.section === section.code);
      if (filtering && mine.length === 0 && editingId !== `new:${section.code}`) return '';
      const isCollapsed = !expanded.has(section.code) && !filtering && editingId !== `new:${section.code}` && !mine.some((c) => c.id === selectedId);
      return `
        <section class="list-group" data-section="${esc(section.code)}">
          <button type="button" class="list-head" data-collapse="${esc(section.code)}" title="${esc(section.note ?? '')}">
            <span class="list-caret">${isCollapsed ? '▸' : '▾'}</span>
            <span class="list-head-title">${esc(sectionLabel(section, sections))}</span>
            <span class="list-head-count muted">${mine.length}</span>
          </button>
          ${isCollapsed ? '' : `
            ${mine.map((c) => {
              const { stage, flags } = info.get(c.id);
              const evCount = flags.supporting + flags.against;
              return `
                <button type="button" class="claim-item ${c.id === selectedId ? 'active' : ''}" data-select="${esc(c.id)}">
                  <span class="stage-dot stage-${stage}" title="${esc(STAGES.find((s) => s.key === stage)?.label ?? '')}"></span>
                  <span class="claim-item-body">
                    <span class="claim-item-text">${flags.isQuestion ? '<span class="qmark">?</span> ' : ''}${esc(c.text)}</span>
                    <span class="claim-item-meta">${(c.topicCodes ?? []).length ? `<span class="mono">${esc((c.topicCodes ?? []).join(' '))}</span> · ` : ''}${esc(STAGES.find((s) => s.key === stage)?.label ?? '')}${evCount ? ` · 근거 ${evCount}` : ''}</span>
                  </span>
                </button>`;
            }).join('')}
            ${filtering ? '' : `<button type="button" class="claim-item add" data-add-claim="${esc(section.code)}">+ 이 절에 문장 더하기</button>`}`}
        </section>`;
    }).join('');
    return groups || '<p class="empty">거른 조건에 맞는 문장이 없습니다.</p>';
  }

  function detailHtml(claim, ctx) {
    const back = '<button type="button" class="link small detail-back" data-back>← 목록으로</button>';
    if (selectedId === 'chain') return `${back}${chainHtml(ctx)}`;
    if (editingId && String(editingId).startsWith('new:')) {
      const section = editingId.slice(4);
      return `${back}
        <div class="detail-kind small"><span class="tag">새 문장</span> <span class="muted">${esc(sectionLabel(ctx.sections.find((s) => s.code === section), ctx.sections))}에 더합니다.</span></div>
        ${claimFormHtml({ id: '', section, kind: 'claim', text: '', topicCodes: filter.topic ? [filter.topic] : [] }, { ...ctx, isNew: true })}`;
    }
    if (!claim) return `${back}${guideHtml(ctx)}`;
    return `${back}${claimDetailHtml(claim, ctx)}`;
  }

  function guideHtml({ claims, info }) {
    const total = claims.length;
    const questions = claims.filter((c) => c.kind === 'question').length;
    const unsupported = claims.filter((c) => info.get(c.id).flags.unsupported).length;
    const done = claims.filter((c) => info.get(c.id).stage === 'done').length;
    return `
      <div class="guide">
        <h2>이 화면에서 하는 일</h2>
        <p>논문의 서론과 이론적 배경은 결국 <strong>문장</strong>들로 이루어집니다. 예를 들어 "${esc(EXAMPLE_CLAIM)}"처럼요. 이런 문장 하나를 이 앱에서는 <strong>주장</strong>이라고 부릅니다. 그 문장을 뒷받침하는 논문, 반대하는 논문을 <strong>근거</strong>라고 부릅니다. 이 화면은 주장마다 받치는 논문과 반대하는 논문을 나란히 모아 두는 곳입니다. 나중에 2장을 쓸 때 여기를 보면서 문장을 옮기고 인용을 붙이면 됩니다.</p>
        <p>처음에는 주장이 없습니다. 대신 연구 청사진이 주제마다 적어 둔 <strong>"확인할 질문"</strong>이 물음표(<span class="qmark">?</span>)를 달고 들어와 있습니다. 질문은 "선행연구에서 무엇을 찾아야 하는지"를 적어 둔 것이지, 아직 논문에 들어갈 문장이 아닙니다. 읽은 뒤에 문장으로 바꿉니다.</p>
        <h3>지금 어디까지 왔나</h3>
        <p>문장 후보가 모두 <strong>${total}개</strong> 있습니다. 아직 질문인 것 <strong>${questions}개</strong>, 근거가 하나도 없는 것 <strong>${unsupported}개</strong>, 다 된 것 <strong>${done}개</strong>입니다. 위의 단계 타일을 누르면 그 단계에 있는 문장만 왼쪽에 남습니다.</p>
        <h3>하는 순서</h3>
        <ol class="guide-steps">
          <li><strong>왼쪽 목록에서 문장 하나를 고릅니다.</strong> 절(1장 1절, 2장 1절 …) 순서로 묶여 있습니다. 점 색이 그 문장의 단계입니다. 주제 하나를 골라 그 질문들부터 해 보는 것이 좋습니다(위 "주제" 고르기).</li>
          <li><strong>그 주제의 논문을 찾습니다.</strong> 고른 문장 아래 "이 질문의 바탕"에 그 주제가 논문에서 맡는 일, 본 연구와의 연결, 검색어가 적혀 있습니다. 무엇을 찾아야 하는지 모르겠으면 그것부터 읽으세요. "이 주제로 논문 찾기"를 누르면 검색어가 들어간 채 논문 찾기가 열립니다.</li>
          <li><strong>찾은 논문을 읽으며 기록을 남깁니다.</strong> 논문 화면에서 PDF를 올리고 읽기 작업대에서 읽습니다. 중요한 문장을 드래그하면 인용으로, 쪽마다 요약이나 내 생각을 메모로 남길 수 있습니다.</li>
          <li><strong>읽은 논문을 문장에 근거로 잇습니다.</strong> "근거 더하기"에서 논문과, 그 논문에서 남긴 기록(인용 문장)을 고릅니다. 읽기 작업대의 기록 탭에서 기록 옆 "주장에 잇기"를 눌러도 같은 일입니다. 반대되는 결과도 꼭 넣으세요. 엇갈린 결과를 함께 적는 것이 좋은 논의입니다.</li>
          <li><strong>질문을 "완성된 한 문장"으로 고쳐 씁니다.</strong> "문장으로 고쳐 쓰기"를 누르고, 읽은 논문이 말해 주는 것을 내 말로 적은 뒤 "주장"을 고릅니다. 물음표가 사라집니다. 문장이 떠오르지 않으면 <strong>"도우미에게 묻기"</strong>를 누르세요. 질문과 주제 설명, 모은 논문을 들고 도우미가 열리고, 보내기만 누르면 문장을 몇 가지 제안받을 수 있습니다.</li>
        </ol>
        <p class="small muted">한 번에 다 하지 않아도 됩니다. 문장을 고르면 "다음에 할 일"이 지금 할 수 있는 한 가지를 알려 줍니다. 서론의 문제 제기와 2장 끝의 "남은 질문"이 같은 말인지 보려면 위의 "사슬 점검"을 누르세요.</p>
      </div>`;
  }

  function chainHtml({ sections, claims }) {
    const [left, right] = CHAIN_PAIR.map((code) => ({ section: sections.find((s) => s.code === code), claims: claims.filter((c) => c.section === code) }));
    return `
      <div class="guide">
        <h2>사슬 점검</h2>
        <p>서론에서 "이것이 문제다"라고 말한 것(1장 1절)과, 이론적 배경 끝에서 "선행연구가 아직 답하지 못한 것"으로 정리한 것(2장 4절)은 같은 내용이어야 합니다. 둘이 다르면 독자는 연구 문제가 어디서 나왔는지 알 수 없습니다. 두 절의 문장을 나란히 놓고 견주어 보세요. 문장을 누르면 그 문장으로 갑니다.</p>
        <div class="chain-cols">
          ${[left, right].map(({ section, claims: list }) => `
            <div class="chain-col">
              <h3>${esc(sectionLabel(section, sections))}</h3>
              ${list.length ? `<ol class="chain-list">${list.map((c) => `<li class="${c.kind === 'question' ? 'is-question' : ''}"><button type="button" class="link chain-link" data-select="${esc(c.id)}">${c.kind === 'question' ? '<span class="qmark">?</span> ' : ''}${esc(c.text)}</button></li>`).join('')}</ol>` : '<p class="muted small">문장이 없습니다</p>'}
            </div>`).join('')}
        </div>
      </div>`;
  }

  function topicBasisHtml(code, claim, { topicsByCode, papers }) {
    const topic = topicsByCode.get(code);
    if (!topic) return `<p class="small muted">주제 ${esc(code)}는 찾을 수 없습니다.</p>`;
    const stats = topicStats([code], papers);
    const same = claim.text.trim() === (topic.question ?? '').trim();
    return `
      <dl class="topic-dl">
        <dt>주제</dt><dd><span class="mono">${esc(topic.code)}</span> ${esc(topic.title)}</dd>
        ${topic.role ? `<dt>논문에서 맡는 일</dt><dd>${esc(topic.role)}</dd>` : ''}
        ${topic.question && !same ? `<dt>${esc(questionLabel(topic))}</dt><dd>${esc(topic.question)}</dd>` : ''}
        ${topic.connection ? `<dt>본 연구와의 연결</dt><dd>${esc(topic.connection)}</dd>` : ''}
        ${topic.note ? `<dt>주의</dt><dd>${esc(topic.note)}</dd>` : ''}
        ${topic.keywordsKo || topic.keywordsEn ? `<dt>검색어</dt><dd>${esc(topic.keywordsKo ?? '')}${topic.keywordsKo && topic.keywordsEn ? '<br />' : ''}${esc(topic.keywordsEn ?? '')}</dd>` : ''}
        <dt>모은 논문</dt><dd>${stats.total ? `${stats.total}편, 그 가운데 전문을 읽은 것 ${stats.fulltext}편` : '아직 없음'}
          · <a href="#/papers?topic=${encodeURIComponent(code)}">논문 보기 →</a>
          · <a href="#/search?topic=${encodeURIComponent(code)}">이 주제로 논문 찾기 →</a></dd>
      </dl>`;
  }

  function claimDetailHtml(claim, ctx) {
    const { sections, papersById, notesById, evidenceByClaim, info } = ctx;
    const evidence = evidenceByClaim.get(claim.id) ?? [];
    const { flags, stage, step } = info.get(claim.id);
    const stageDef = STAGES.find((s) => s.key === stage);
    const { supporting, against } = splitEvidence(evidence);
    const editing = editingId === claim.id;
    const codes = claim.topicCodes ?? [];
    const section = sections.find((s) => s.code === claim.section);

    const evidenceItem = (e) => {
      const paper = papersById.get(e.paperId);
      const note = e.noteId ? notesById.get(e.noteId) : null;
      const status = paper ? labelOf(PAPER_STATUSES, paper.status) : '';
      const dim = !paper || paper.status !== 'fulltext';
      const stance = stanceOf(e.stance);
      const readHref = note?.locator?.fileId ? `#/read/${esc(e.paperId)}?file=${esc(note.locator.fileId)}` : '';
      return `
        <li class="ev-item ${dim ? 'dim' : ''}" data-evidence="${esc(e.id)}" ${dim ? `title="${esc(status)}: 전문을 읽은 뒤에 인용합니다"` : ''}>
          <div class="ev-head">
            ${paper ? `<a href="#/papers/${esc(paper.id)}" class="ev-cite">${esc(shortCite(paper))}</a>` : '<span class="ev-cite muted">(지워진 논문)</span>'}
            <span class="tag ${stance.side === 'for' ? 'ok' : stance.value === 'contradicts' ? 'bad' : 'warn'}">${esc(stance.label)}</span>
            ${paper ? `<span class="tag ${dim ? '' : 'ok'}">${esc(status)}</span>` : ''}
            <button type="button" class="link small muted ev-delete" data-evidence-delete="${esc(e.id)}">${armed === `evidence:${e.id}` ? '정말 지우기' : '지우기'}</button>
          </div>
          ${paper?.title ? `<div class="ev-title small muted">${esc(paper.title)}</div>` : ''}
          ${note ? `${noteFullHtml(note)}${readHref ? `<a href="${readHref}" class="small">읽기 작업대에서 이 대목 보기 →</a>` : ''}` : '<p class="small muted ev-whole">논문 전체를 근거로 삼았습니다(특정 대목을 고르지 않음).</p>'}
          ${e.note ? `<p class="ev-note"><span class="muted small">적어 둔 것</span> ${esc(e.note)}</p>` : ''}
        </li>`;
    };

    return `
      <div class="detail ${flags.unsupported ? 'is-empty' : ''}">
        <div class="detail-kind small">
          <span class="stage-dot stage-${stage}"></span><strong>${esc(stageDef?.label ?? '')}</strong>
          <span class="muted">· ${esc(sectionLabel(section, sections))}</span>
          <span class="muted">· ${flags.isQuestion ? '아직 확인할 질문입니다. 선행연구에서 찾아야 할 것을 적어 둔 것이고, 읽은 뒤 논문에 들어갈 문장으로 고쳐 씁니다.' : '논문에 들어갈 문장(주장)입니다.'}</span>
        </div>
        <h2 class="detail-text">${flags.isQuestion ? '<span class="qmark">?</span> ' : ''}${esc(claim.text)}</h2>

        <p class="claim-next ${step.ok ? 'ok' : ''}"><strong>다음에 할 일</strong> ${esc(step.text)}
          ${step.href ? ` <a href="${step.href}">${esc(step.label)}</a>` : ''}
          ${step.action === 'add-evidence' ? ` <button type="button" class="link" data-add-evidence="${esc(claim.id)}">${esc(step.label)} →</button>` : ''}
          ${step.action === 'edit' ? ` <button type="button" class="link" data-edit="${esc(claim.id)}">${esc(step.label)} →</button>` : ''}
        </p>

        <div class="claim-actions">
          <button type="button" class="small" data-edit="${esc(claim.id)}">${flags.isQuestion ? '문장으로 고쳐 쓰기' : '문장 고치기'}</button>
          <button type="button" class="small" data-add-evidence="${esc(claim.id)}">근거 더하기</button>
          <button type="button" class="small" data-ask="${esc(claim.id)}" title="질문과 주제 설명, 모은 논문을 들고 도우미가 열립니다. 보내기는 직접 누릅니다">도우미에게 묻기</button>
        </div>

        ${editing ? claimFormHtml(claim, { ...ctx, isNew: false }) : ''}
        ${addingTo === claim.id ? evidenceFormHtml({ draft: { claimId: claim.id }, fixed: { claim: true }, formId: `ev-form-${claim.id}` }) : ''}

        <div class="ev-cols">
          <div class="ev-col for">
            <h4>이 ${flags.isQuestion ? '질문' : '주장'}을 받치는 논문 <span class="muted">${supporting.length}편</span></h4>
            ${supporting.length ? `<ul class="ev-list">${supporting.map(evidenceItem).join('')}</ul>` : '<p class="muted small ev-none">아직 없습니다. 읽은 논문이 이 문장과 같은 방향의 결과를 냈다면 "근거 더하기"로 이으세요.</p>'}
          </div>
          <div class="ev-col against">
            <h4>반대하거나 조건을 다는 논문 <span class="muted">${against.length}편</span></h4>
            ${against.length ? `<ul class="ev-list">${against.map(evidenceItem).join('')}</ul>` : '<p class="muted small ev-none">아직 없습니다. 상반된 결과를 낸 연구가 있는지 찾아보세요. 엇갈린 결과를 함께 적는 것이 좋은 논의입니다.</p>'}
          </div>
        </div>

        ${codes.length
          ? `<details class="plain claim-basis" open>
              <summary class="small">${flags.isQuestion ? '이 질문의 바탕' : '이 주장의 바탕'}: 주제 ${codes.map((c) => `<span class="mono">${esc(c)}</span> ${esc(ctx.topicsByCode.get(c)?.title ?? '')}`).join(', ')} <span class="muted">(논문에서 맡는 일, 찾아야 할 것, 본 연구와의 연결, 검색어)</span></summary>
              ${codes.map((c) => topicBasisHtml(c, claim, ctx)).join('')}
            </details>`
          : '<p class="small muted">주제 번호가 없는 문장입니다. "문장 고치기"에서 주제를 고르면 그 주제의 설명과 모은 논문 수가 여기 보입니다.</p>'}
        ${section?.note ? `<p class="small muted section-note"><span class="muted">이 절(${esc(sectionLabel(section, sections))})에 대해 청사진이 적어 둔 것:</span> ${esc(section.note)}</p>` : ''}
      </div>`;
  }

  function claimFormHtml(claim, { sections, topicGroups, topicsByCode, isNew }) {
    const isQuestion = claim.kind === 'question';
    const originalQuestions = (claim.topicCodes ?? []).map((c) => topicsByCode.get(c)).filter((t) => t?.question && t.question.trim() !== claim.text.trim());
    return `
      <form class="claim-form note-form" data-claim-id="${esc(claim.id ?? '')}" data-section="${esc(claim.section)}" autocomplete="off">
        <p class="form-intro small">${isNew
          ? '주장은 논문의 본문에 그대로 들어갈 완성된 한 문장입니다. 읽은 논문이 말해 주는 것을 내 말로 적습니다. 아직 읽기 전이고 "무엇을 찾아야 하는지"만 적어 두고 싶으면 "확인할 질문"을 고르세요.'
          : isQuestion
            ? `이 질문을 논문에 들어갈 완성된 한 문장으로 고쳐 쓰세요. 읽은 논문이 이 질문에 무어라 답하는지를 내 말로 적으면 됩니다. 예: "${esc(EXAMPLE_CLAIM)}." 문장 끝의 인용(저자, 연도)은 나중에 아래 근거를 보고 붙이면 됩니다. 다 적었으면 아래에서 "주장"을 고르세요.`
            : '문장을 고칩니다. 더 정확하거나 조심스러운 표현으로 다듬거나, 절이나 주제를 바꿀 수 있습니다.'}</p>
        ${originalQuestions.length ? `<p class="small muted form-origin">원래 질문: ${originalQuestions.map((t) => `${esc(t.code)} "${esc(t.question)}"`).join(' / ')}</p>` : ''}
        <div class="field"><label>문장</label>
          <textarea name="text" rows="4" required placeholder="예: ${esc(EXAMPLE_CLAIM)}">${esc(claim.text)}</textarea></div>
        <div class="field">
          <span class="label">이 문장은 지금</span>
          <div class="kind-list" role="radiogroup">
            ${CLAIM_KINDS.map((k) => `
              <label class="kind-item">
                <input type="radio" name="kind" value="${k.value}" ${k.value === claim.kind ? 'checked' : ''} />
                <span><strong>${esc(k.label)}</strong> <span class="muted">${esc(k.hint)}</span></span>
              </label>`).join('')}
          </div>
        </div>
        <div class="field"><label>논문의 어느 절에 들어가는가</label>
          <select name="section">${sections.map((s) => `<option value="${esc(s.code)}" ${s.code === claim.section ? 'selected' : ''}>${esc(sectionLabel(s, sections))}</option>`).join('')}</select></div>
        <div class="field"><span class="label">어느 주제에서 나온 문장인가 <span class="muted">여러 개 가능. 주제를 고르면 그 주제의 설명과 논문이 이 문장 아래 보입니다</span></span>
          ${pickerHtml({ name: 'topicCodes', groups: topicGroups, selected: claim.topicCodes ?? [], addLabel: '주제 고르기', emptyText: '주제 없음' })}</div>
        <div class="form-actions compact">
          <button type="submit" class="primary">${isNew ? '문장 넣기' : '저장'} <span class="muted small">Ctrl+Enter</span></button>
          <button type="button" data-claim-cancel>취소</button>
          ${isNew ? '' : `
            <span class="move-buttons small muted">절 안 순서
              <button type="button" class="small" data-move="up" title="절 안에서 한 칸 위로">▲ 위로</button>
              <button type="button" class="small" data-move="down" title="절 안에서 한 칸 아래로">▼ 아래로</button>
            </span>
            <button type="button" class="danger-soft small" data-claim-delete="${esc(claim.id)}">${armed === `claim:${claim.id}` ? '정말 지우기 (근거도 함께)' : '이 문장 지우기'}</button>`}
          <span class="small" data-claim-message></span>
        </div>
      </form>`;
  }

  // ── 도우미에게 묻기: 질문과 바탕, 모은 논문을 담아 도우미를 연다 ───────────
  function askAboutClaim(claim) {
    const sections = store.all('sections');
    const section = sections.find((s) => s.code === claim.section);
    const papers = store.all('papers');
    const papersById = new Map(papers.map((p) => [p.id, p]));
    const isQuestion = claim.kind === 'question';
    const lines = [];
    lines.push(`"주장과 근거" 화면에서 ${sectionLabel(section, sections)}에 있는 ${isQuestion ? '확인할 질문' : '주장'} 하나를 보고 있어.`);
    lines.push(`${isQuestion ? '질문' : '문장'}: "${claim.text}"`);
    for (const code of claim.topicCodes ?? []) {
      const t = store.byId('topics', code);
      if (!t) continue;
      lines.push('', `바탕이 되는 주제 ${t.code} ${t.title}`);
      if (t.role) lines.push(`- 논문에서 맡는 일: ${t.role}`);
      if (t.question && t.question.trim() !== claim.text.trim()) lines.push(`- ${questionLabel(t)}: ${t.question}`);
      if (t.connection) lines.push(`- 본 연구와의 연결: ${t.connection}`);
    }
    const stats = topicStats(claim.topicCodes ?? [], papers);
    if (stats.total) {
      lines.push('', `이 주제에 모은 논문 ${stats.total}편(전문 읽음 ${stats.fulltext}편):`);
      for (const p of stats.papers.slice(0, 15)) lines.push(`- ${shortCite(p)} ${p.title ?? ''} [${labelOf(PAPER_STATUSES, p.status)}]${p.keyFindings ? ` 핵심 결과: ${p.keyFindings}` : ''}`);
      if (stats.papers.length > 15) lines.push(`- (그 밖에 ${stats.papers.length - 15}편)`);
    } else {
      lines.push('', '이 주제에 모은 논문은 아직 없어.');
    }
    const evidence = store.where('evidence', (e) => e.claimId === claim.id);
    if (evidence.length) {
      lines.push('', '이어 둔 근거:');
      for (const e of evidence) {
        const p = papersById.get(e.paperId);
        const n = e.noteId ? store.byId('notes', e.noteId) : null;
        lines.push(`- ${shortCite(p)} ${stanceOf(e.stance).label}${n?.originalText ? ` / 기록 원문: "${n.originalText}"` : ''}${e.note ? ` / 적어 둔 것: ${e.note}` : ''}`);
      }
    }
    lines.push('');
    lines.push(isQuestion
      ? '이 질문을 논문의 이론적 배경에 들어갈 주장 문장으로 바꾸려면 어떤 문장이 될 수 있을지 두세 가지 제안해 줘. 그리고 그 문장을 받치려면 어떤 선행연구(어떤 종류의 연구, 어떤 검색어)를 찾아 읽어야 하는지, 반대 결과가 있을 법한 곳은 어디인지도 알려 줘. 논문을 처음 쓰는 사람에게 설명하듯 차근차근.'
      : '이 주장 문장이 논문에 쓰기에 적절한지 보고, 더 정확하거나 조심스러운 표현으로 고칠 점이 있으면 알려 줘. 이어 둔 근거로 충분한지, 반대되는 결과를 낸 선행연구가 있을 법하면 무엇을 찾아봐야 할지도 알려 줘.');
    askAssistant(lines.join('\n'));
  }

  // ── 두 번 눌러 지우기. 단추의 말만 바꾼다. 다시 그리면 열린 폼의 글이 사라진다 ──
  function paintArmed() {
    for (const b of outlet.querySelectorAll('[data-claim-delete]')) {
      const on = armed === `claim:${b.dataset.claimDelete}`;
      b.textContent = on ? '정말 지우기 (근거도 함께)' : '이 문장 지우기';
      b.classList.toggle('danger', on);
    }
    for (const b of outlet.querySelectorAll('[data-evidence-delete]')) {
      b.textContent = armed === `evidence:${b.dataset.evidenceDelete}` ? '정말 지우기' : '지우기';
    }
  }
  function arm(key) {
    clearTimeout(armTimer);
    armed = key;
    paintArmed();
    armTimer = setTimeout(() => { if (armed === key) { armed = null; paintArmed(); } }, 4000);
  }

  function message(form, selector, text, cls) {
    const el = form.querySelector(selector);
    if (el) { el.textContent = text; el.className = `small ${cls}`; }
  }

  const cleanups = [() => outlet.classList.remove('fill')];

  // ── 고르기, 거르기, 접기 ─────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'click', '[data-select]', (_e, b) => {
    selectedId = b.dataset.select || null;
    editingId = null;
    addingTo = null;
    mobileView = 'detail';
    draw();
    outlet.querySelector('.claims-detail').scrollTop = 0;
  }));
  cleanups.push(delegate(outlet, 'click', '[data-back]', () => { mobileView = 'list'; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-stage]', (_e, b) => { filter.stage = b.dataset.stage; draw(); }));
  cleanups.push(delegate(outlet, 'change', '#claims-topic', (_e, select) => { filter.topic = select.value; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-collapse]', (_e, b) => {
    const code = b.dataset.collapse;
    if (expanded.has(code)) expanded.delete(code); else expanded.add(code);
    draw();
  }));

  // ── 문장 고치기 / 더하기 ─────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'click', '[data-edit]', (_e, b) => { selectedId = b.dataset.edit; editingId = b.dataset.edit; addingTo = null; mobileView = 'detail'; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-add-claim]', (_e, b) => { selectedId = null; editingId = `new:${b.dataset.addClaim}`; addingTo = null; mobileView = 'detail'; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-claim-cancel]', () => { editingId = null; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-ask]', (_e, b) => {
    const claim = store.byId('claims', b.dataset.ask);
    if (claim) askAboutClaim(claim);
  }));

  async function submitClaim(form) {
    const data = new FormData(form);
    const id = form.dataset.claimId || null;
    const existing = id ? store.byId('claims', id) : null;
    const section = String(data.get('section') ?? '');
    const { claim, errors } = validateClaim({
      ...(existing ?? {}),
      ...(id ? { id } : {}),
      text: data.get('text'),
      section,
      kind: data.get('kind'),
      topicCodes: data.getAll('topicCodes'),
    });
    if (errors.length) { message(form, '[data-claim-message]', errors.join(' '), 'tag bad'); return; }
    // 절이 바뀌었거나 새 문장이면 그 절의 맨 뒤에 놓는다.
    if (!existing || existing.section !== claim.section) claim.position = nextPosition(store.all('claims'), claim.section);
    message(form, '[data-claim-message]', '저장하는 중…', 'muted');
    try {
      const saved = await store.save('claims', claim);
      editingId = null;
      selectedId = saved.id;
      draw();
    } catch (error) {
      message(form, '[data-claim-message]', `저장하지 못했습니다: ${error.message}`, 'tag bad');
    }
  }
  cleanups.push(delegate(outlet, 'submit', '.claim-form', (e, form) => { e.preventDefault(); submitClaim(form); }));

  cleanups.push(delegate(outlet, 'click', '[data-claim-delete]', async (_e, b) => {
    const id = b.dataset.claimDelete;
    if (armed !== `claim:${id}`) { arm(`claim:${id}`); return; }
    armed = null;
    const evidence = store.where('evidence', (x) => x.claimId === id);
    for (const e of evidence) await removeEvidence(e);
    // 근거 없이 claimIds만 남은 기록도 정리한다.
    for (const n of store.where('notes', (x) => (x.claimIds ?? []).includes(id))) {
      await store.save('notes', { id: n.id, claimIds: n.claimIds.filter((c) => c !== id) });
    }
    await store.remove('claims', id);
    editingId = null;
    selectedId = null;
    draw();
  }));

  cleanups.push(delegate(outlet, 'click', '[data-move]', async (_e, b) => {
    const form = b.closest('.claim-form');
    const id = form?.dataset.claimId;
    const claim = id ? store.byId('claims', id) : null;
    if (!claim) return;
    const updates = moveClaim(store.where('claims', (c) => c.section === claim.section), id, b.dataset.move);
    if (!updates.length) return;
    await Promise.all(updates.map((u) => store.save('claims', u)));
    draw();
  }));

  // ── 근거 더하기 / 지우기 ─────────────────────────────────────────────────
  cleanups.push(delegate(outlet, 'click', '[data-add-evidence]', (_e, b) => { addingTo = b.dataset.addEvidence; editingId = null; draw(); }));
  cleanups.push(delegate(outlet, 'click', '[data-evidence-cancel]', () => { addingTo = null; draw(); }));
  cleanups.push(delegate(outlet, 'change', '[data-evidence-paper]', (_e, select) => refreshNoteSelect(select.closest('form'))));

  async function submitEvidence(form) {
    const { evidence, errors } = readEvidenceForm(form, { claimId: addingTo });
    if (errors.length) { message(form, '[data-evidence-message]', errors.join(' '), 'tag bad'); return; }
    message(form, '[data-evidence-message]', '넣는 중…', 'muted');
    try {
      await saveEvidence(evidence);
      addingTo = null;
      draw();
    } catch (error) {
      message(form, '[data-evidence-message]', `넣지 못했습니다: ${error.message}`, 'tag bad');
    }
  }
  cleanups.push(delegate(outlet, 'submit', '.evidence-form', (e, form) => { e.preventDefault(); submitEvidence(form); }));

  cleanups.push(delegate(outlet, 'click', '[data-evidence-delete]', async (_e, b) => {
    const id = b.dataset.evidenceDelete;
    if (armed !== `evidence:${id}`) { arm(`evidence:${id}`); return; }
    armed = null;
    const evidence = store.byId('evidence', id);
    if (evidence) await removeEvidence(evidence);
    draw();
  }));

  cleanups.push(delegate(outlet, 'keydown', 'form', (e, form) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (form.classList.contains('claim-form')) submitClaim(form);
      else if (form.classList.contains('evidence-form')) submitEvidence(form);
    }
  }));

  // ── 자료가 바뀌면 다시 그린다. 폼이 열려 있으면 미룬다. 폼을 닫는 모든 길이 draw()를 부른다 ──
  cleanups.push(store.subscribe(() => {
    if (editingId || addingTo) return;
    draw();
  }));

  draw();

  return () => {
    clearTimeout(armTimer);
    stopPickers?.();
    for (const fn of cleanups) {
      try { fn(); } catch (error) { console.error('주장 화면 정리 중 오류', error); }
    }
  };
}
