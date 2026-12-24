// ===== 변리사 암기카드 =====
// 과목마다 한 번 섞은 순서(order)를 기기에 저장하고, 필터는 그 순서에서 걸러 보여 준다.
// 알겠음/모르겠음 기록(marks)과 보던 위치도 과목별로 localStorage에 남는다.

const FILES = {
  '상표법': 'data/상표법_암기자료.json',
  '특허법': 'data/특허법_암기자료.json',
  '민소': 'data/민소_판례.json',
};

const APP = {
  subject: localStorage.getItem('subject') || '상표법',
  data: null,
  allCards: [],
  byKey: new Map(),
  order: [],      // 전체 카드 key의 섞인 순서
  baseCards: [],  // 과목별 필터까지 적용(알겠음/모르겠음 필터 전)
  cards: [],      // 지금 보는 카드
  idx: 0,
  marks: {},      // key -> 1(알겠음) | 0(모르겠음)

  hintShown: false,
  answerShown: false,
  revealedCount: 0,

  mode: 'all',           // 상표법: 'all' | '간략' | '두문자'
  patentCategory: 'all', // 특허법
  minsoCat: 'all',       // 민소 카테고리
  minsoRecent: 0,        // 민소: 표 맨 뒤 N개만 (0 = 전체)
  review: 'all',         // 'all' | 'dunno' | 'todo'
};

// ===== Data Loading =====
async function loadData() {
  const subj = APP.subject;
  const resp = await fetch(FILES[subj]);
  const data = await resp.json();
  if (APP.subject !== subj) return; // 받는 사이 과목을 바꿈
  APP.data = data;
  if (subj === '상표법') buildTrademarkCards();
  else if (subj === '민소') buildMinsoCards();
  else buildPatentCards();

  APP.byKey = new Map(APP.allCards.map(c => [c.key, c]));
  APP.marks = loadJSON('marks:' + subj, {});
  const st = loadJSON('state:' + subj, null);
  if (st && Array.isArray(st.order)) {
    for (const k of ['mode', 'patentCategory', 'minsoCat', 'minsoRecent', 'review']) {
      if (st[k] !== undefined) APP[k] = st[k];
    }
    if (subj === '민소' && APP.minsoCat !== 'all' && !APP.allCards.some(c => c.카테고리 === APP.minsoCat)) {
      APP.minsoCat = 'all';
    }
    APP.order = mergeOrder(st.order);
  } else {
    APP.order = shuffledOrder();
  }
  applyFilters(st && st.cur);
  render();
}

function loadJSON(k, dflt) {
  try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? dflt : v; }
  catch (e) { return dflt; }
}

function saveState() {
  if (!APP.data) return;
  const cur = APP.cards[APP.idx];
  localStorage.setItem('state:' + APP.subject, JSON.stringify({
    order: APP.order, cur: cur ? cur.key : null,
    mode: APP.mode, patentCategory: APP.patentCategory,
    minsoCat: APP.minsoCat, minsoRecent: APP.minsoRecent, review: APP.review,
  }));
}

function saveMarks() {
  localStorage.setItem('marks:' + APP.subject, JSON.stringify(APP.marks));
}

// ===== Switch subject =====
function switchSubject(subject) {
  if (APP.subject === subject) return;
  saveState();
  APP.subject = subject;
  localStorage.setItem('subject', subject);
  APP.data = null;
  APP.allCards = []; APP.cards = []; APP.baseCards = []; APP.order = [];
  APP.idx = 0;
  APP.mode = 'all'; APP.patentCategory = 'all'; APP.minsoCat = 'all'; APP.minsoRecent = 0; APP.review = 'all';
  resetReveal();
  render(); // loading
  loadData();
}

// ===== 상표법 cards =====
function buildTrademarkCards() {
  const d = APP.data;
  const cards = [];
  for (const item of d.간략) {
    const pairId = 'pair-' + item.id;
    if (item.취지) {
      cards.push({
        key: item.id + '-취지', pairId, 조문번호: item.id,
        문제유형: '의의/취지', 두문자: '', 정답: item.취지, sources: ['간략'],
      });
    }
    if (item.요건) {
      cards.push({
        key: item.id + '-요건', pairId, 조문번호: item.id,
        문제유형: '요건', 두문자: item.두문자 || '', 정답: item.요건, sources: ['간략'],
      });
    }
  }
  for (const item of d.두문자) {
    cards.push({
      key: '두문자-' + item.id, pairId: null, 조문번호: item.id,
      문제유형: '두문자', 두문자: item.두문자, 정답: item.상세, sources: ['두문자'],
    });
  }
  APP.allCards = cards;
}

// ===== 민소 cards (판례정리표.xlsx -> scripts/build_minso.py) =====
// key는 제목으로 둔다: id는 표 행 순서라 앞에 끼워 넣으면 밀려서 기록이 엉뚱한 카드에 붙는다.
function buildMinsoCards() {
  APP.allCards = APP.data.항목.map(item => ({
    key: '민소-' + item.제목, id: item.id, pairId: null, 조문번호: item.제목,
    문제유형: '', 두문자: item.두문자 || '', 정답: item.본문 ? ' ' : '',
    정답Html: item.본문, sources: ['민소'], 카테고리: item.카테고리 || '', 묶음: item.묶음 || '',
  }));
}

// ===== 특허법 cards =====
function buildPatentCards() {
  const cards = [];
  for (const item of APP.data.항목) {
    const groupId = 'patent-' + item.id;
    item.fields.forEach((field, i) => {
      cards.push({
        key: item.id + '-' + field.label, groupId, groupIndex: i,
        groupTotal: item.fields.length, 조문번호: item.id, 카테고리: item.카테고리,
        fieldLabel: field.label, fieldContent: field.content,
      });
    });
  }
  APP.allCards = cards;
}

// ===== Order (shuffle) =====
// 묶음: 민소 = 같은 카테고리, 특허법 = 같은 항목, 상표법 = 취지·요건 짝
function groupOf(c) {
  if (APP.subject === '민소') return c.카테고리 || ('solo-' + c.key);
  if (APP.subject === '특허법') return c.groupId || ('solo-' + c.key);
  return c.pairId || ('solo-' + c.key);
}

function shuffledOrder() {
  const m = new Map();
  for (const c of APP.allCards) {
    const g = groupOf(c);
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(c);
  }
  const groups = [...m.values()].map(g => APP.subject === '민소' ? minsoUnits(g) : g);
  for (const g of groups) {
    if (APP.subject === '민소') continue; // minsoUnits에서 이미 섞음
    else if (APP.subject === '특허법') g.sort((a, b) => a.groupIndex - b.groupIndex);
    else g.sort((a, b) => (b.문제유형 === '의의/취지') - (a.문제유형 === '의의/취지'));
  }
  fisherYates(groups);
  return groups.flat().map(c => c.key);
}

// 민소 카테고리 안: 순서묶음(E열)이 같은 카드는 표 순서대로 붙여 한 덩어리로, 덩어리끼리는 랜덤
function minsoUnits(g) {
  const u = new Map();
  for (const c of g) {
    const k = c.묶음 ? 'L-' + c.묶음 : c.key;
    if (!u.has(k)) u.set(k, []);
    u.get(k).push(c);
  }
  const units = [...u.values()];
  for (const x of units) x.sort((a, b) => a.id - b.id);
  fisherYates(units);
  return units.flat();
}

// 저장된 순서 + 새로 생긴 카드: 새 카드는 같은 묶음의 마지막 카드 뒤에 끼운다
function mergeOrder(saved) {
  const order = saved.filter(k => APP.byKey.has(k));
  const have = new Set(order);
  for (const c of APP.allCards) {
    if (have.has(c.key)) continue;
    const g = groupOf(c);
    let pos = -1;
    for (let i = order.length - 1; i >= 0; i--) {
      if (groupOf(APP.byKey.get(order[i])) === g) { pos = i; break; }
    }
    if (pos < 0) order.push(c.key);
    else order.splice(pos + 1, 0, c.key);
    have.add(c.key);
  }
  return order;
}

function shuffle() {
  if (!APP.data) return;
  APP.order = shuffledOrder();
  applyFilters();
  render();
}

function fisherYates(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ===== Filters =====
function applyFilters(curKey) {
  let cards = APP.order.map(k => APP.byKey.get(k));

  if (APP.subject === '상표법') {
    if (APP.mode === '간략') cards = cards.filter(c => c.sources.includes('간략'));
    else if (APP.mode === '두문자') cards = cards.filter(c => c.sources.includes('두문자'));
  } else if (APP.subject === '특허법') {
    if (APP.patentCategory !== 'all') cards = cards.filter(c => c.카테고리 === APP.patentCategory);
  } else if (APP.subject === '민소') {
    if (APP.minsoCat !== 'all') cards = cards.filter(c => c.카테고리 === APP.minsoCat);
    if (APP.minsoRecent > 0) {
      const maxId = Math.max(...APP.allCards.map(c => c.id));
      cards = cards.filter(c => c.id > maxId - APP.minsoRecent);
    }
  }
  APP.baseCards = cards;

  if (APP.review === 'dunno') cards = cards.filter(c => APP.marks[c.key] === 0);
  else if (APP.review === 'todo') cards = cards.filter(c => !(c.key in APP.marks));

  APP.cards = cards;
  const i = curKey ? cards.findIndex(c => c.key === curKey) : -1;
  APP.idx = i >= 0 ? i : 0;
  resetReveal();
}

function setFilter(k, v) {
  APP[k] = v;
  applyFilters();
  render();
}

function resetMarks() {
  if (!confirm(`${APP.subject}의 알겠음/모르겠음 기록을 모두 지울까요?`)) return;
  APP.marks = {};
  saveMarks();
  applyFilters(APP.cards[APP.idx] && APP.cards[APP.idx].key);
  render();
}

function resetReveal() {
  APP.hintShown = false;
  APP.answerShown = false;
  APP.revealedCount = 0;
}

// ===== Navigation =====
function goNext() {
  if (APP.idx < APP.cards.length - 1) {
    APP.idx++;
    resetReveal();
    render();
  }
}

function goPrev() {
  if (APP.idx > 0) {
    APP.idx--;
    resetReveal();
    render();
  }
}

function isFullyRevealed() {
  const card = APP.cards[APP.idx];
  if (!card) return false;
  if (APP.subject === '특허법') return APP.revealedCount >= 1;
  return (!card.두문자 || APP.hintShown) && (!card.정답 || APP.answerShown);
}

// 카드 탭·스페이스·→ : 힌트 → 정답 → 다음 카드
function revealNext() {
  const card = APP.cards[APP.idx];
  if (!card) return;
  if (APP.subject === '특허법') {
    if (APP.revealedCount < 1) { APP.revealedCount = 1; render(); }
    else goNext();
    return;
  }
  if (!APP.hintShown && card.두문자) { APP.hintShown = true; render(); }
  else if (!APP.answerShown && card.정답) { APP.answerShown = true; render(); }
  else goNext();
}

// 알겠음(1) / 모르겠음(0) 기록 후 다음 카드
function judge(v) {
  const card = APP.cards[APP.idx];
  if (!card) return;
  APP.marks[card.key] = v;
  saveMarks();
  if (APP.idx < APP.cards.length - 1) goNext();
  else render();
}

function jumpTo(key) {
  let i = APP.cards.findIndex(c => c.key === key);
  if (i < 0) {
    // 지금 필터에 없는 카드면 필터를 풀고 찾는다
    APP.mode = 'all'; APP.patentCategory = 'all'; APP.minsoCat = 'all'; APP.minsoRecent = 0; APP.review = 'all';
    applyFilters(key);
  } else {
    APP.idx = i;
    resetReveal();
  }
  render();
}

// ===== Render =====
function render() {
  const app = document.getElementById('app');
  if (!APP.data) {
    app.innerHTML = '<div class="loading-state"><div class="loading-spinner"></div></div>';
    return;
  }
  saveState();
  const top = `${renderSubjectTabs()}${renderHeader()}${renderFilters()}${renderReviewBar()}`;
  const card = APP.cards[APP.idx];
  if (!card) {
    const msg = APP.review === 'dunno' ? '모르겠음으로 표시한 카드가 없어요.'
      : APP.review === 'todo' ? '여기 카드는 전부 체크했어요.' : '카드가 없습니다.';
    app.innerHTML = `${top}<div class="empty-state"><p>${msg}</p></div>`;
  } else {
    app.innerHTML = `${top}
      <div class="progress-track">
        <div class="progress-fill" style="width:${((APP.idx + 1) / APP.cards.length * 100).toFixed(1)}%"></div>
      </div>
      ${APP.subject === '특허법' ? renderPatentCard(card) : renderTrademarkCard(card)}
      ${renderNav()}`;
  }
  attachEvents();
}

function statusDot(card) {
  const m = APP.marks[card.key];
  const cls = m === 1 ? 'known' : m === 0 ? 'unknown' : '';
  const t = m === 1 ? '알겠음' : m === 0 ? '모르겠음' : '아직 체크 안 함';
  return `<span class="card-status ${cls}" title="${t}"></span>`;
}

function renderTrademarkCard(card) {
  const hasHint = !!card.두문자;
  const hasAnswer = !!card.정답;
  const titleSuffix = card.문제유형 !== '두문자' && card.문제유형 ? ` — ${card.문제유형}` : '';
  const badge = card.sources.includes('민소')
    ? `<span class="type-badge mnemonic">${esc(card.카테고리 || '판례')}</span>`
    : card.sources.includes('두문자') ? '<span class="type-badge mnemonic">두문자</span>'
    : '<span class="type-badge purpose">의의/취지/요건</span>';
  return `
    <div class="card">
      <div class="card-inner" id="card-tap">
        <div class="card-counter">
          <span class="card-idx">${APP.idx + 1} / ${APP.cards.length} ${statusDot(card)}</span>
          ${badge}
        </div>
        <div class="card-title">${esc(card.조문번호)}${esc(titleSuffix)}</div>
        ${hasHint ? `
          <div class="reveal-zone hint-zone ${APP.hintShown ? 'visible' : ''}">
            <div class="zone-inner">
              <div class="zone-tag">Hint</div>
              <div class="acronym-display">${esc(card.두문자)}</div>
            </div>
          </div>` : ''}
        ${hasAnswer ? `
          <div class="reveal-zone answer-zone ${APP.answerShown ? 'visible' : ''}">
            <div class="zone-inner">
              <div class="zone-tag">Answer</div>
              <div class="answer-text${card.정답Html ? ' rich' : ''}">${card.정답Html || highlightAcronym(card.정답, card.두문자)}</div>
            </div>
          </div>` : ''}
        <div style="flex:1"></div>
      </div>
      <div class="card-actions">${renderActions(hasHint, hasAnswer)}</div>
    </div>`;
}

function renderPatentCard(card) {
  const groupCards = card.groupId ? APP.cards.filter(c => c.groupId === card.groupId) : [card];
  const currentGroupIdx = groupCards.indexOf(card);
  const isRevealed = APP.revealedCount >= 1;
  return `
    <div class="card">
      <div class="card-inner" id="card-tap">
        <div class="card-counter">
          <span class="card-idx">${APP.idx + 1} / ${APP.cards.length} ${statusDot(card)}</span>
          <span class="type-badge category-badge">${esc(card.카테고리)}</span>
        </div>
        <div class="card-title">${esc(card.조문번호)}</div>
        <div class="field-label-question">${esc(card.fieldLabel)}</div>
        <div class="reveal-zone answer-zone ${isRevealed ? 'visible' : ''}">
          <div class="zone-inner">
            <div class="zone-tag">${esc(card.fieldLabel)}</div>
            <div class="answer-text">${esc(card.fieldContent)}</div>
          </div>
        </div>
        <div class="field-progress">
          ${groupCards.map((gc, i) => {
            const isCurrent = gc === card;
            const cls = isCurrent ? (isRevealed ? 'done' : 'current') : (i < currentGroupIdx ? 'done' : '');
            return `<span class="field-dot ${cls}" title="${esc(gc.fieldLabel)}"></span>`;
          }).join('')}
        </div>
        <div style="flex:1"></div>
      </div>
      <div class="card-actions">
        ${!isRevealed ? '<button class="reveal-btn answer" data-act="reveal">정답 보기</button>' : renderJudge()}
      </div>
    </div>`;
}

function renderActions(hasHint, hasAnswer) {
  if (!APP.hintShown && hasHint) return '<button class="reveal-btn hint" data-act="hint">힌트 보기</button>';
  if (!APP.answerShown && hasAnswer) return '<button class="reveal-btn answer" data-act="answer">정답 보기</button>';
  return renderJudge();
}

function renderJudge() {
  return `
    <div class="judge-row">
      <button class="judge-btn fail" data-judge="0">모르겠음</button>
      <button class="judge-btn pass" data-judge="1">알겠음</button>
    </div>`;
}

// ===== Shared render helpers =====
function renderSubjectTabs() {
  const subjects = [['상표법', '상표법'], ['특허법', '특허법'], ['민소', '민소']];
  return `
    <div class="subject-tabs">
      ${subjects.map(([key, label]) =>
        `<button class="subject-tab ${APP.subject === key ? 'active' : ''}" data-subject="${key}">${label}</button>`
      ).join('')}
    </div>`;
}

function renderHeader() {
  return `
    <div class="header">
      <div class="header-brand">
        <h1>변리사 암기카드</h1>
        <span class="badge">2026</span>
      </div>
      <div class="header-actions">
        <button class="icon-btn" data-act="search" title="검색"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg></button>
        <button class="icon-btn" data-act="shuffle" title="다시 섞기">⟳</button>
      </div>
    </div>`;
}

function renderFilters() {
  if (APP.subject === '상표법') {
    const modes = [['all', '전체'], ['간략', '조문'], ['두문자', '두문자']];
    return `<div class="mode-tabs">${modes.map(([key, label]) =>
      `<button class="mode-tab ${APP.mode === key ? 'active' : ''}" data-mode="${key}">${label}</button>`).join('')}</div>`;
  }
  if (APP.subject === '특허법') {
    const cats = [
      ['all', '전체'], ['특허요건', '특허요건'], ['출원/이익제도', '출원/이익'],
      ['특허권&실시권', '특허권/실시권'], ['특허침해 및 구제', '침해/구제'], ['특유쟁점', '특유쟁점'],
      ['특허심판 및 심결취소소송', '심판/소송'], ['PCT 제도', 'PCT'],
    ];
    return `<div class="mode-tabs patent-cats">${cats.map(([key, label]) =>
      `<button class="mode-tab ${APP.patentCategory === key ? 'active' : ''}" data-patcat="${key}">${label}</button>`).join('')}</div>`;
  }
  // 민소: 카테고리(표 순서) + 표 맨 뒤 N개
  const counts = new Map();
  for (const c of APP.allCards) counts.set(c.카테고리, (counts.get(c.카테고리) || 0) + 1);
  const catOpts = [`<option value="all">전체 카테고리 (${APP.allCards.length})</option>`]
    .concat([...counts].map(([cat, n]) =>
      `<option value="${escAttr(cat)}" ${APP.minsoCat === cat ? 'selected' : ''}>${esc(cat || '(미분류)')} (${n})</option>`));
  const recentOpts = [[0, '전체 범위'], [10, '최근 추가 10'], [20, '최근 추가 20'], [30, '최근 추가 30'], [50, '최근 추가 50']]
    .map(([n, label]) => `<option value="${n}" ${APP.minsoRecent === n ? 'selected' : ''}>${label}</option>`);
  return `
    <div class="minso-filters">
      <select id="sel-cat" class="${APP.minsoCat !== 'all' ? 'on' : ''}">${catOpts.join('')}</select>
      <select id="sel-recent" class="recent ${APP.minsoRecent ? 'on' : ''}">${recentOpts.join('')}</select>
    </div>`;
}

function renderReviewBar() {
  const base = APP.baseCards;
  const dunno = base.filter(c => APP.marks[c.key] === 0).length;
  const known = base.filter(c => APP.marks[c.key] === 1).length;
  const todo = base.length - dunno - known;
  const chip = (v, label, cls) =>
    `<button class="filter-chip ${cls} ${APP.review === v ? 'active' : ''}" data-review="${v}">${label}</button>`;
  return `
    <div class="filter-bar">
      ${chip('all', `전체 ${base.length}`, 'all')}
      ${chip('dunno', `모르겠음 ${dunno}`, 'dunno')}
      ${chip('todo', `미체크 ${todo}`, 'todo')}
      <span class="known-count" title="알겠음">✓ ${known}</span>
      <button class="text-btn" data-act="reset-marks" title="체크 기록 지우기">기록 지우기</button>
    </div>`;
}

function renderNav() {
  const last = APP.idx >= APP.cards.length - 1;
  return `
    <div class="nav-row">
      <button class="nav-btn prev" data-act="prev" ${APP.idx === 0 ? 'disabled' : ''}>←</button>
      ${last
        ? '<button class="nav-btn next" data-act="shuffle">끝 · 다시 섞기</button>'
        : '<button class="nav-btn next" data-act="next">다음</button>'}
    </div>`;
}

// ===== Events =====
function attachEvents() {
  const app = document.getElementById('app');
  app.querySelectorAll('.subject-tab').forEach(b => b.onclick = () => switchSubject(b.dataset.subject));
  app.querySelectorAll('.mode-tab[data-mode]').forEach(b => b.onclick = () => setFilter('mode', b.dataset.mode));
  app.querySelectorAll('.mode-tab[data-patcat]').forEach(b => b.onclick = () => setFilter('patentCategory', b.dataset.patcat));
  app.querySelectorAll('[data-review]').forEach(b => b.onclick = () => setFilter('review', b.dataset.review));
  app.querySelectorAll('[data-judge]').forEach(b => b.onclick = () => judge(+b.dataset.judge));

  const selCat = document.getElementById('sel-cat');
  if (selCat) selCat.onchange = () => setFilter('minsoCat', selCat.value);
  const selRecent = document.getElementById('sel-recent');
  if (selRecent) selRecent.onchange = () => setFilter('minsoRecent', +selRecent.value);

  const acts = {
    hint: () => { APP.hintShown = true; render(); },
    answer: () => { APP.answerShown = true; render(); },
    reveal: () => { APP.revealedCount = 1; render(); },
    prev: goPrev, next: goNext, shuffle, search: openSearch, 'reset-marks': resetMarks,
  };
  app.querySelectorAll('[data-act]').forEach(b => b.onclick = acts[b.dataset.act]);

  // 카드 아무 데나 탭 → 힌트 → 정답 → 다음 (글자를 끌어서 고르는 중이면 무시)
  const tap = document.getElementById('card-tap');
  if (tap) tap.onclick = () => {
    const sel = window.getSelection();
    if (sel && sel.toString()) return;
    revealNext();
  };
}

// ===== Search =====
function plainText(card) {
  if (card._text === undefined) {
    let body = card.정답 || card.fieldContent || '';
    if (card.정답Html) {
      const div = document.createElement('div');
      div.innerHTML = card.정답Html;
      body = div.textContent;
    }
    card._text = [card.조문번호, card.두문자, card.카테고리, card.fieldLabel, body]
      .filter(Boolean).join(' ').toLowerCase();
  }
  return card._text;
}

function openSearch() {
  if (!APP.data || document.getElementById('search-overlay')) return;
  const ov = document.createElement('div');
  ov.id = 'search-overlay';
  ov.className = 'search-overlay';
  ov.innerHTML = `
    <div class="search-box">
      <input id="search-input" type="search" placeholder="제목·두문자·본문·사건번호 (${esc(APP.subject)})" autocomplete="off">
      <button class="text-btn" id="search-close">닫기</button>
    </div>
    <div class="search-results" id="search-results"></div>`;
  document.body.appendChild(ov);
  const input = document.getElementById('search-input');
  const results = document.getElementById('search-results');
  const update = () => {
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { results.innerHTML = ''; return; }
    const hits = APP.allCards.filter(c => terms.every(t => plainText(c).includes(t)));
    results.innerHTML = hits.length
      ? hits.slice(0, 60).map(c => `
          <button class="search-hit" data-key="${escAttr(c.key)}">
            <span class="hit-title">${esc(c.조문번호)}${c.fieldLabel ? ' — ' + esc(c.fieldLabel) : c.문제유형 && c.문제유형 !== '두문자' ? ' — ' + esc(c.문제유형) : ''}</span>
            <span class="hit-meta">${esc([c.카테고리, c.두문자].filter(Boolean).join(' · '))}</span>
          </button>`).join('') + (hits.length > 60 ? `<p class="hit-more">${hits.length - 60}개 더 있어요. 검색어를 늘려 보세요.</p>` : '')
      : '<p class="hit-more">찾는 카드가 없어요.</p>';
    results.querySelectorAll('.search-hit').forEach(b => b.onclick = () => { closeSearch(); jumpTo(b.dataset.key); });
  };
  input.oninput = update;
  document.getElementById('search-close').onclick = closeSearch;
  ov.onclick = e => { if (e.target === ov) closeSearch(); };
  input.focus();
}

function closeSearch() {
  const ov = document.getElementById('search-overlay');
  if (ov) ov.remove();
}

// ===== Utilities =====
function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br>');
}

function escAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function highlightAcronym(text, acronym) {
  if (!text || !acronym) return esc(text);
  const chars = acronym.replace(/[·\s·&/,()（）\d\-+\[\]]/g, '').split('');
  if (chars.length === 0) return esc(text);
  let result = '';
  let charIdx = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (charIdx < chars.length && c === chars[charIdx]) {
      result += `<mark class="hl">${esc(c)}</mark>`;
      charIdx++;
    } else if (c === '\n') {
      result += '<br>';
    } else {
      result += esc(c);
    }
  }
  return result;
}

// ===== Keyboard =====
// Space/→ 다음 단계, ← 이전, 1 모르겠음, 2 알겠음, / 검색, Esc 검색 닫기
document.addEventListener('keydown', (e) => {
  if (document.getElementById('search-overlay')) {
    if (e.key === 'Escape') closeSearch();
    return;
  }
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight' || e.key === ' ') {
    e.preventDefault();
    revealNext();
  } else if (e.key === 'ArrowLeft') {
    goPrev();
  } else if ((e.key === '1' || e.key === '2') && isFullyRevealed()) {
    judge(e.key === '2' ? 1 : 0);
  } else if (e.key === '/') {
    e.preventDefault();
    openSearch();
  }
});

// ===== Touch swipe =====
let touchStartX = 0;
let touchStartY = 0;
document.addEventListener('touchstart', e => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}, { passive: true });

document.addEventListener('touchend', e => {
  if (document.getElementById('search-overlay')) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (dx > 0) goPrev();
    else goNext();
  }
}, { passive: true });

// ===== Init =====
loadData();
