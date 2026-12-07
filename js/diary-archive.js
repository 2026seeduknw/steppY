/**
 * 기록하기 — 아카이브 홈: 주제별 폴더 + 친구들 최근 기록 + 사진 확대(위치·날씨·노래).
 *
 * _mock/journal-archive.html 프로토타입을 앱 구조에 맞춰 옮긴 것.
 *   - 폴더는 맥 폴더 아이콘 모양. 안에 뭐가 들었는지는 겉으로 보이지 않고, 열면 사진이 가로로 쭉 나열된다.
 *   - 폴더 안에 폴더를 만들 수 있고, 이름·색·패턴·스티커를 직접 꾸민다. Monthly는 날짜로 YYYY.MM 폴더를 자동으로 만든다.
 *   - 사진을 누르면 살짝 커지고 뒤는 블러, 빈 자리에 위치·날씨·노래가 나온다.
 *
 * 폴더 구조와 꾸밈은 localStorage 에 두고, js/diary-sync.js 가 서버(user_diary_docs)와 맞춘다.
 * 폴더에 "담는" 단위는 기록(user_journal 행)이고, 폴더 안에서는 그 기록의 사진들이 펼쳐진다.
 *
 * diary-view.js가 render(root, ctx)로 불러준다. ctx = { entries(), photoUrl(path), needLogin() }.
 */
(function (global) {
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad = (n) => String(n).padStart(2, '0');

  /* ------------------------------------------------------------ 꾸밈 팔레트 */
  const COLORS = {
    cream:    { back: '#e2d9c0', f1: '#fffcf3', f2: '#f8f2e2', dot: '#8a7a55', sw: '#f6efdc' },   // 아이보리(크림) — In Korea 기본색
    beige:    { back: '#cdc2b3', f1: '#e8e0d4', f2: '#ddd3c5', dot: '#8a7a68', sw: '#e3d9cb' },
    sand:     { back: '#d8c29a', f1: '#f3e7cf', f2: '#e9d7b6', dot: '#7d6538', sw: '#ead9b8' },
    pink:     { back: '#ecc0c8', f1: '#fde7eb', f2: '#f7d4db', dot: '#5a1f1f', sw: '#f7d4db' },
    lavender: { back: '#c7c1df', f1: '#e9e5f6', f2: '#dad4ee', dot: '#5b4f86', sw: '#dad4ee' },
    mint:     { back: '#b6d6c6', f1: '#e2f3ea', f2: '#d0e9dd', dot: '#2f6b55', sw: '#d0e9dd' },
    sky:      { back: '#b3cde2', f1: '#deecf8', f2: '#cbdff0', dot: '#3b6285', sw: '#cbdff0' },
    butter:   { back: '#ead798', f1: '#fbf2cf', f2: '#f4e5b0', dot: '#7a6420', sw: '#f4e5b0' },
    peach:    { back: '#efc2a6', f1: '#fee6d6', f2: '#f9d5bd', dot: '#8a4a2a', sw: '#f9d5bd' },
    graphite: { back: '#a7a6a3', f1: '#d2d1ce', f2: '#c0bfbc', dot: '#3b3a38', sw: '#bfbebb' }
  };
  const PATTERNS = { none: '없음', dots: '물방울', stripes: '줄무늬', grid: '격자', checks: '체크' };
  const EMOJIS = ['', '📸', '☕', '🍽️', '✈️', '🏫', '👭', '📄', '🎵', '🌿', '⭐', '🛍️', '🌆', '💌', '🎞️'];

  // 처음 폴더는 둘 — Monthly(파란색, 날짜별 자동)와 In Korea(크림색, 직접 담기). 나머지는 사용자가 만든다(2026-12-03).
  // In Korea 의 id 는 'inkorea' — 예전 기본 폴더 'korea'(아래 OLD_DEFAULTS)는 비어 있으면 지워지므로 겹치지 않게 다른 id 를 쓴다
  const defaults = () => [
    { id: 'monthly', name: 'Monthly', color: 'sky', pattern: 'none', emoji: '', type: 'monthly', entryIds: [], children: [] },
    { id: 'inkorea', name: 'In Korea', color: 'cream', pattern: 'none', emoji: '', type: 'manual', entryIds: [], children: [] }
  ];
  // 예전 기본 폴더 다섯 개(Daily·Trip·Campus·Friends·In Korea). 사진을 담지도, 꾸미지도 않은 채 그대로면 지운다
  const OLD_DEFAULTS = { daily: 'Daily', trip: 'Trip', campus: 'Campus', friends: 'Friends', korea: 'In Korea' };
  function migrate(list) {
    let changed = false;
    const out = list.filter(f => {
      const untouched = OLD_DEFAULTS[f.id] === f.name && !(f.entryIds || []).length && !(f.children || []).length && !f.emoji;
      if (untouched) changed = true;
      return !untouched;
    });
    const m = out.find(f => f.type === 'monthly');
    if (m && m.id === 'monthly' && m.color === 'lavender' && m.pattern === 'none' && !m.emoji) { m.color = 'sky'; changed = true; }
    if (!m) { out.push(defaults()[0]); changed = true; }
    return { out, changed };
  }

  /* ------------------------------------------------------------ 상태 / 저장 */
  let ctx = null, root = null;
  let FOLDERS = [];
  let stack = [];          // 열려 있는 폴더 경로. 비어 있으면 홈.
  let editing = false;
  let page = null;         // 폴더 페이지(전체 화면 레이어)

  const storeKey = () => `steppy_archive_v1_${(typeof Auth !== 'undefined' && Auth.userId) || 'guest'}`;
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey()) || 'null');
      if (Array.isArray(saved) && saved.length) {
        const { out, changed } = migrate(saved);
        FOLDERS = out;
        if (changed) { try { localStorage.setItem(storeKey(), JSON.stringify(FOLDERS)); } catch (e) { /* 무시 */ } }
        return;
      }
    } catch (e) { /* 저장소를 못 읽으면 기본값 */ }
    FOLDERS = defaults();
  }
  function save() {
    try { localStorage.setItem(storeKey(), JSON.stringify(FOLDERS)); if (typeof DiarySync !== 'undefined') DiarySync.touch(); } catch (e) { /* 무시 */ }
    document.dispatchEvent(new CustomEvent('archive:changed'));
  }

  // 방금 만든 기록의 id는 서버 uuid가 도착하면 바뀐다(state.js) — 폴더에 담아 둔 id도 같이 바꾼다
  document.addEventListener('journal:idchanged', (ev) => {
    const { from, to } = ev.detail || {};
    if (!from || !to) return;
    let changed = false;
    (function walk(list) {
      list.forEach(f => {
        const i = (f.entryIds || []).indexOf(from);
        if (i >= 0) { f.entryIds[i] = to; changed = true; }
        walk(f.children || []);
      });
    })(FOLDERS);
    if (changed) save();
  });

  /* ------------------------------------------------------------ 데이터 → 화면용 */
  const allEntries = () => (ctx ? ctx.entries() : []);
  const withPhotos = (e) => (e.photos || []).some(p => ctx.photoUrl(p));

  function entriesOfNode(node) {
    const all = allEntries().filter(withPhotos);
    if (node.type === 'monthly') return all;
    const ids = new Set(node.entryIds || []);
    return all.filter(e => ids.has(e.id) || (e.tempId && ids.has(e.tempId)));
  }
  /** 폴더 안의 사진들 — 기록마다 사진이 여러 장이면 모두 펼친다 */
  function itemsOf(node) {
    return entriesOfNode(node).flatMap(e => (e.photos || []).map(p => ({ entry: e, url: ctx.photoUrl(p) })).filter(x => x.url));
  }
  /** Monthly 폴더의 하위 폴더 — 기록 날짜로 YYYY.MM 을 자동으로 만든다(저장하지 않는 가상 폴더) */
  function monthNodes(node) {
    const groups = {};
    entriesOfNode(node).forEach(e => { const m = e.date.slice(0, 7).replace('-', '.'); (groups[m] = groups[m] || []).push(e.id); });
    return Object.keys(groups).sort().reverse().map(m => ({ id: `m-${node.id}-${m}`, name: m, color: 'beige', pattern: 'none', emoji: '', type: 'manual', entryIds: groups[m], children: [], virtual: true }));
  }
  const kidsOf = (node) => (node.type === 'monthly' ? monthNodes(node) : (node.children || []));
  function findNode(id, list = FOLDERS, parent = null) {
    for (const f of list) {
      if (f.id === id) return { node: f, list, parent };
      const r = findNode(id, kidsOf(f), f);
      if (r) return r;
    }
    return null;
  }

  /* ------------------------------------------------------------ 폴더 아이콘(SVG) */
  const BACK = 'M8 28 C8 15 16 8 30 8 H70 C80 8 86 12 92 20 C97 27 103 31 114 31 H178 C190 31 196 39 196 52 V136 C196 149 190 155 178 155 H26 C13 155 8 149 8 136 Z';
  function patternDef(kind, uid, dot) {
    const id = `arc-p-${uid}`;
    if (kind === 'dots')    return `<pattern id="${id}" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="5.5" cy="5.5" r="2.1" fill="${dot}"/><circle cx="16.5" cy="16.5" r="2.1" fill="${dot}"/></pattern>`;
    if (kind === 'stripes') return `<pattern id="${id}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="14" fill="${dot}" opacity=".28"/></pattern>`;
    if (kind === 'grid')    return `<pattern id="${id}" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="${dot}" stroke-opacity=".3" stroke-width="1.2"/></pattern>`;
    if (kind === 'checks')  return `<pattern id="${id}" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="${dot}" opacity=".16"/><rect x="12" y="12" width="12" height="12" fill="${dot}" opacity=".16"/></pattern>`;
    return '';
  }
  /** 뒤판(탭) 위에 살짝 내려앉은 앞판. id가 겹치면 그림이 서로 바뀌어 보여서 쓰는 곳마다 uid를 다르게 준다. */
  function folderIcon(f, uid) {
    const c = COLORS[f.color] || COLORS.beige;
    const pat = patternDef(f.pattern, uid, c.dot);
    return `
      <div class="arc-icon">
        <svg viewBox="0 0 204 168" aria-hidden="true">
          <defs>
            <linearGradient id="arc-g-${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.f1}"/><stop offset="1" stop-color="${c.f2}"/></linearGradient>
            <filter id="arc-s-${uid}" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity=".28"/></filter>
            ${pat}
          </defs>
          <g filter="url(#arc-s-${uid})">
            <path d="${BACK}" fill="${c.back}"/>
            <rect x="4" y="46" width="188" height="109" rx="16" fill="url(#arc-g-${uid})"/>
            ${pat ? `<rect x="4" y="46" width="188" height="109" rx="16" fill="url(#arc-p-${uid})"/>` : ''}
            <rect x="4.6" y="46.6" width="186.8" height="107.8" rx="15.4" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.2"/>
            <rect x="4" y="140" width="188" height="15" rx="9" fill="#000" opacity=".035"/>
          </g>
        </svg>
        ${f.emoji ? `<span class="arc-icon__emoji">${f.emoji}</span>` : ''}
      </div>`;
  }

  function folderCard(f, scope) {
    const n = kidsOf(f).length;
    const photos = itemsOf(f).length;
    const meta = f.type === 'monthly' ? `${n} months` : `${photos}장${n ? ` · ${n}` : ''}`;
    return `
      <button type="button" class="arc-folder${f.virtual ? ' is-virtual' : ''}" data-id="${esc(f.id)}" aria-label="${esc(f.name)} 폴더">
        ${folderIcon(f, `${scope}-${f.id}`)}
        <span class="arc-folder__pen" aria-hidden="true">✎</span>
        <span class="arc-folder__name">${esc(f.name)}</span>
        <span class="arc-folder__meta">${meta}</span>
      </button>`;
  }
  const newTile = () => `
    <button type="button" class="arc-folder arc-folder--new" data-new aria-label="새 폴더 만들기">
      <div class="arc-icon">＋</div>
      <span class="arc-folder__name">New folder</span>
    </button>`;

  /* ------------------------------------------------------------ 홈: 폴더 / 친구들 */
  let friendsLoadedFor = null;

  function render(rootEl, c) {
    ctx = c; root = rootEl;
    if (!FOLDERS.length || render._uid !== storeKey()) { render._uid = storeKey(); load(); }
    const grid = root.querySelector('#archiveFolders');
    if (grid) {
      grid.innerHTML = FOLDERS.map(f => folderCard(f, 'h')).join('') + newTile();
      if (!grid._wired) { grid._wired = true; grid.addEventListener('click', onFolderClick); }
    }
    const edit = root.querySelector('#archiveEdit');
    if (edit && !edit._wired) {
      edit._wired = true;
      edit.addEventListener('click', () => { editing = !editing; root.classList.toggle('is-arc-edit', editing); edit.textContent = editing ? '완료' : '꾸미기'; });
    }
    renderFriends();
    if (page) renderPage();
  }

  function onFolderClick(e) {
    if (e.target.closest('[data-new]')) { createFolder(stack.length ? stack[stack.length - 1].children : FOLDERS); return; }
    const b = e.target.closest('[data-id]');
    if (!b) return;
    const hit = findNode(b.dataset.id);
    if (!hit) return;
    if (editing && !hit.node.virtual && !page) openSheet(hit.node, hit.list, false);
    else openFolder(hit.node);
  }

  /* ---- 친구들 ---- */
  async function renderFriends() {
    const slot = root && root.querySelector('#archiveFriends');
    if (!slot) return;
    const uid = (typeof Auth !== 'undefined' && Auth.userId) || null;
    if (!uid || typeof Friends === 'undefined' || !Friends.todayFeed) {
      slot.innerHTML = friendsEmpty();
      return;
    }
    if (friendsLoadedFor === uid && slot._posts) { drawFriends(slot, slot._posts, slot._hasFriends); return; }
    slot.innerHTML = `<p class="arc-note">불러오는 중…</p>`;
    const res = await Friends.todayFeed(30);
    friendsLoadedFor = uid;
    slot._posts = res.posts || [];
    slot._hasFriends = !!res.hasFriends;
    drawFriends(slot, slot._posts, slot._hasFriends);
  }
  const friendsEmpty = () => `
    <div class="arc-friends-empty">
      <p><b>함께 교환학생 간 친구를 초대해 보세요</b><br>친구와 함께 서로의 기록을 나눌 수 있어요.</p>
      <div class="arc-friends-empty__actions">
        <button type="button" class="arc-btn arc-btn--sm" data-invite-share>친구 초대하기</button>
        <button type="button" class="arc-link" data-open-friends>코드로 추가하기</button>
      </div>
    </div>`;
  const clock = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  /** 친구들이 오늘 올린 기록을 시간 순 타임라인으로 — 사진이 있으면 사진, 없으면 글만 */
  function drawFriends(slot, posts, hasFriends) {
    if (!hasFriends) { slot.innerHTML = friendsEmpty(); return; }
    if (!posts.length) { slot.innerHTML = `<p class="ftl-empty">오늘은 아직 친구들의 기록이 없어요.</p>`; return; }
    let k = 0;
    const caret = (i) => `<button type="button" class="ftl__toggle" data-ftl-toggle="${i}" aria-expanded="false" aria-label="내용 보기"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>`;
    slot.innerHTML = `<ol class="ftl">${posts.map((p, i) => `
      <li class="ftl__item">
        <article class="ftl__card">
          <div class="ftl__who"><span class="ftl__av">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" draggable="false">` : esc(p.who[0] || '?')}</span><b>${esc(p.who)}</b>${p.school ? `<span class="ftl__school">${esc(p.school)}</span>` : ''}<span class="ftl__time">${clock(p.time)}</span><button type="button" class="ftl__more" data-ftl-report="${i}" aria-label="신고·차단">⋯</button></div>
          ${p.url ? `
          <div class="ftl__photo">
            <img class="ftl__img" data-k="${k++}" src="${esc(p.url)}" alt="${esc(p.title || p.who + '의 사진')}" loading="lazy" draggable="false">
            ${p.title ? `<p class="ftl__title">${esc(p.title)}</p>` : ''}
            ${p.body ? caret(i) : ''}
          </div>` : `
          <div class="ftl__head">
            <p class="ftl__title">${esc(p.title || '오늘의 기록')}</p>
            ${p.body ? caret(i) : ''}
          </div>`}
          ${p.body ? `<p class="ftl__body" data-ftl-body="${i}" hidden>${esc(p.body).replace(/\n/g, '<br>')}</p>` : ''}
        </article>
      </li>`).join('')}</ol>`;
  }
  document.addEventListener('click', (e) => {
    const share = e.target.closest('#archiveFriends [data-invite-share]');
    if (share) { if (ctx && ctx.needLogin && ctx.needLogin()) return; if (typeof Friends !== 'undefined') Friends.shareInvite(); return; }
    const open = e.target.closest('#archiveFriends [data-open-friends]');
    if (open) { if (ctx && ctx.needLogin && ctx.needLogin()) return; if (typeof Friends !== 'undefined') Friends.openManager(); return; }
    const tg = e.target.closest('#archiveFriends [data-ftl-toggle]');
    if (tg) {
      const body = tg.closest('.ftl__card').querySelector('[data-ftl-body]');
      const open = tg.getAttribute('aria-expanded') !== 'true';
      if (body) body.hidden = !open;
      tg.setAttribute('aria-expanded', String(open));
      tg.setAttribute('aria-label', open ? '내용 접기' : '내용 보기');
      return;
    }
    // 친구 기록 신고 → 이어서 차단을 묻는다(가이드라인 1.2). 신고한 기록은 바로 사라진다
    const rep = e.target.closest('#archiveFriends [data-ftl-report]');
    if (rep) {
      const p = ((rep.closest('#archiveFriends') || {})._posts || [])[Number(rep.dataset.ftlReport)];
      if (p && typeof Friends !== 'undefined' && Friends.report) {
        Friends.report({ kind: 'entry', targetId: p.id, targetUser: p.userId, name: p.who, onDone: reloadFriends });
      }
      return;
    }
    const img = e.target.closest('#archiveFriends .ftl__img');
    if (img) {
      const slot = img.closest('#archiveFriends');
      const shots = (slot._posts || []).filter(p => p.url);
      openLightbox(shots.map(p => ({ url: p.url, info: p.info })), Number(img.dataset.k), [...slot.querySelectorAll('.ftl__img')]);
    }
  });

  /* ------------------------------------------------------------ 폴더 페이지(전체 화면) */
  function openFolder(node) {
    stack.push(node);
    if (!page) {
      page = document.createElement('div');
      page.className = 'arc-page';
      page.setAttribute('role', 'dialog');
      page.setAttribute('aria-modal', 'true');
      page.addEventListener('click', onPageClick);
      document.body.appendChild(page);
      document.body.classList.add('is-sheet-open');
      requestAnimationFrame(() => page && page.classList.add('is-open'));
      setTimeout(() => page && page.classList.add('is-open'), 30);
    }
    renderPage();
  }
  function closePage() {
    if (!page) return;
    const p = page; page = null; stack = [];
    p.classList.remove('is-open');
    document.body.classList.remove('is-sheet-open');
    setTimeout(() => p.remove(), 300);
  }
  function renderPage() {
    if (!page) return;
    const node = stack[stack.length - 1];
    if (!node) { closePage(); return; }
    const parent = stack[stack.length - 2];
    const items = itemsOf(node);
    page.setAttribute('aria-label', node.name);
    page.innerHTML = `
      <div class="arc-page__head">
        <button type="button" class="arc-back" data-back>‹ ${esc(parent ? parent.name : 'Folders')}</button>
        ${node.virtual ? '' : `<button type="button" class="arc-edit" data-edit-self>꾸미기</button>`}
      </div>
      <div class="arc-page__body">
        ${stack.length > 1 ? `<div class="arc-crumbs">${stack.map((n, i) => i === stack.length - 1 ? `<b>${esc(n.name)}</b>` : esc(n.name)).join(' / ')}</div>` : ''}
        <h2 class="arc-page__title">${node.emoji ? esc(node.emoji) + ' ' : ''}${esc(node.name)}</h2>
        <div class="arc-subfolders">${kidsOf(node).map(f => folderCard(f, 'p')).join('')}${node.type === 'monthly' || node.virtual ? '' : newTile()}</div>
        <div class="arc-sec">
          <span class="arc-sec__label">Photos <span>${items.length}</span></span>
          ${node.type === 'monthly' || node.virtual ? '' : `<button type="button" class="arc-btn arc-btn--ghost arc-btn--sm" data-pick>＋ 사진 담기</button>`}
        </div>
        ${items.length
          ? `<div class="arc-strip" id="arcStrip">${items.map((it, k) => `
              <figure class="arc-shot">
                <img class="arc-shot__img" src="${esc(it.url)}" alt="${esc(it.entry.title || '')}" data-k="${k}" draggable="false">
                <figcaption><i>/${pad(k + 1)}</i><span>${esc(it.entry.title || it.entry.body || '')}</span></figcaption>
              </figure>`).join('')}</div>
             <p class="arc-hint">옆으로 밀어서 보고, 사진을 누르면 크게 볼 수 있어요.</p>`
          : `<div class="arc-empty">아직 사진이 없어요<br>${node.type === 'monthly' || node.virtual ? '기록을 남기면 날짜별로 자동으로 모여요.' : '‘사진 담기’로 기록을 이 폴더에 담아 보세요.'}</div>`}
      </div>`;
  }
  function onPageClick(e) {
    if (e.target.closest('[data-back]')) { stack.pop(); stack.length ? renderPage() : closePage(); return; }
    if (e.target.closest('[data-edit-self]')) {
      const node = stack[stack.length - 1];
      const hit = findNode(node.id);
      if (hit) openSheet(hit.node, hit.list, false);
      return;
    }
    if (e.target.closest('[data-new]')) { createFolder(stack[stack.length - 1].children); return; }
    if (e.target.closest('[data-pick]')) { openPicker(stack[stack.length - 1]); return; }
    const img = e.target.closest('.arc-shot__img');
    if (img) {
      const items = itemsOf(stack[stack.length - 1]);
      openLightbox(items.map(it => ({ url: it.url, info: infoOf(it.entry) })), Number(img.dataset.k), [...page.querySelectorAll('.arc-shot__img')]);
      return;
    }
    const b = e.target.closest('[data-id]');
    if (b) { const hit = findNode(b.dataset.id); if (hit) openFolder(hit.node); }
  }

  /* ------------------------------------------------------------ 폴더 만들기 / 꾸미기 시트 */
  let draft = null, draftTarget = null, draftList = null, isNew = false;
  let sheet = null;
  function ensureSheet() {
    if (sheet) return sheet;
    sheet = document.createElement('div');
    sheet.className = 'arc-sheet';
    sheet.hidden = true;
    sheet.innerHTML = `
      <div class="arc-sheet__scrim" data-cancel></div>
      <div class="arc-sheet__panel rec-fsheet" role="dialog" aria-label="폴더 꾸미기">
        <div class="arc-sheet__grip"></div>
        <h3 class="rec-fsheet__title" id="arcSheetTitle">폴더 꾸미기</h3>
        <div class="rec-fsheet__name">
          <div class="rec-fsheet__preview" id="arcPreview"></div>
          <input class="rec-fsheet__input" id="arcName" maxlength="14" autocomplete="off" aria-label="폴더 이름" placeholder="폴더 이름">
        </div>
        <p class="rec-fsheet__lab">색</p>
        <div class="rec-fsheet__colors" id="arcColors"></div>
        <p class="rec-fsheet__lab">무늬</p>
        <div class="rec-fsheet__pats">
          <div class="rec-fsheet__patlist" id="arcPats"></div>
          <button type="button" class="rec-fsheet__sticker" id="arcStickerToggle">+ 스티커</button>
        </div>
        <div class="rec-fsheet__emojis" id="arcEmojis" hidden></div>
        <button type="button" class="rec-fsheet__save" id="arcSave">저장</button>
        <button type="button" class="rec-fsheet__delete" id="arcDelete">폴더 삭제</button>
        <div class="rec-fsheet__ask" id="arcAsk" hidden role="alertdialog" aria-labelledby="arcAskMsg">
          <p id="arcAskMsg"></p>
          <div><button type="button" class="rec-fsheet__askno" data-ask-no>취소</button><button type="button" class="rec-fsheet__askyes" data-ask-yes>삭제</button></div>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) { closeSheet(true); return; }
      const c = e.target.closest('[data-color]'); if (c) { draft.color = c.dataset.color; syncSheet(); return; }
      const p = e.target.closest('[data-pat]'); if (p) { draft.pattern = p.dataset.pat; syncSheet(); return; }
      const m = e.target.closest('[data-emo]'); if (m) { draft.emoji = m.dataset.emo; syncSheet(); return; }
      if (e.target.closest('#arcStickerToggle')) { const box = sheet.querySelector('#arcEmojis'); box.hidden = !box.hidden; return; }
      if (e.target.closest('#arcSave')) {
        Object.assign(draftTarget, { name: (draft.name || '').trim() || 'Untitled', color: draft.color, pattern: draft.pattern, emoji: draft.emoji, type: draft.type });
        save(); closeSheet(false); refresh(); return;
      }
      // 삭제는 시트 안에서 한 번 더 묻는다 — window.confirm 은 앱 안 브라우저(미리보기 등)에서 창이 안 뜨고 바로 '취소'가 되어
      // 눌러도 아무 일이 없는 것처럼 보였다
      const ask = sheet.querySelector('#arcAsk');
      if (e.target.closest('#arcDelete')) {
        const extra = (draftTarget.children || []).length ? ' 안의 폴더도 함께 사라져요.' : '';
        sheet.querySelector('#arcAskMsg').textContent = `'${draftTarget.name}' 폴더를 삭제할까요?${extra} 사진(기록)은 지워지지 않아요.`;
        ask.hidden = false; sheet.querySelector('#arcDelete').hidden = true;
        return;
      }
      if (e.target.closest('[data-ask-no]')) { ask.hidden = true; sheet.querySelector('#arcDelete').hidden = false; return; }
      if (e.target.closest('[data-ask-yes]')) {
        const i = draftList.indexOf(draftTarget); if (i >= 0) draftList.splice(i, 1);
        // 지운 폴더를 보고 있었다면 경로에서도 뺀다
        const si = stack.indexOf(draftTarget); if (si >= 0) stack.length = si;
        save(); closeSheet(false); refresh();
        if (typeof showToast === 'function') showToast('폴더를 삭제했어요.');
      }
    });
    sheet.querySelector('#arcName').addEventListener('input', (e) => { draft.name = e.target.value; syncSheet(); });
    return sheet;
  }
  const TYPE_NOTE = { manual: '기록을 직접 골라 담고, 폴더 안에 폴더를 만들 수 있어요.', monthly: '기록을 날짜 기준으로 YYYY.MM 폴더에 자동으로 정리해요.' };
  function patThumb(k, color) {
    const d = color || '#8a7a68';
    const svg = {
      dots: `<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><circle cx='4' cy='4' r='1.6' fill='${d}'/><circle cx='12' cy='12' r='1.6' fill='${d}'/></svg>`,
      stripes: `<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><path d='M-1 9L9 -1M3 11L11 3' stroke='${d}' stroke-opacity='.5' stroke-width='2'/></svg>`,
      grid: `<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12'><path d='M12 0H0V12' fill='none' stroke='${d}' stroke-opacity='.5'/></svg>`,
      checks: `<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><rect width='8' height='8' fill='${d}' opacity='.3'/><rect x='8' y='8' width='8' height='8' fill='${d}' opacity='.3'/></svg>`
    }[k];
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }
  function syncSheet() {
    const s = ensureSheet();
    s.querySelector('#arcPreview').innerHTML = folderIcon(draft, 'pv');
    s.querySelectorAll('#arcColors [data-color]').forEach(b => b.classList.toggle('is-sel', b.dataset.color === draft.color));
    // 무늬 칸은 지금 고른 색으로 미리 보여준다 — 폴더에 입혔을 때 모습 그대로
    const c = COLORS[draft.color] || COLORS.beige;
    s.querySelectorAll('#arcPats [data-pat]').forEach(b => {
      b.classList.toggle('is-sel', b.dataset.pat === draft.pattern);
      b.style.backgroundColor = c.f2;
      b.style.backgroundImage = b.dataset.pat === 'none' ? 'none' : patThumb(b.dataset.pat, c.dot);
    });
    s.querySelectorAll('#arcEmojis [data-emo]').forEach(b => b.classList.toggle('is-sel', b.dataset.emo === draft.emoji));
    const st = s.querySelector('#arcStickerToggle');
    st.textContent = draft.emoji ? `${draft.emoji} 스티커` : '+ 스티커';
  }
  // 시안(Figma 기록하기/저장소)의 여섯 색 + 베이지 두 톤(피드백: 베이지 추가). 옛 폴더가 쓰던 peach·graphite도 그대로 그려진다
  const SHEET_COLORS = ['cream', 'beige', 'sand', 'sky', 'mint', 'lavender', 'pink', 'butter', 'peach'];
  const SHEET_PATS = ['none', 'stripes', 'checks', 'dots', 'grid'];
  function openSheet(node, list, fresh) {
    const s = ensureSheet();
    draftTarget = node; draftList = list; isNew = fresh;
    draft = { ...node, type: node.type || 'manual' };
    s.querySelector('#arcSheetTitle').textContent = fresh ? '새 폴더' : '폴더 꾸미기';
    s.querySelector('#arcName').value = fresh ? '' : draft.name;
    if (fresh) draft.name = '';
    s.querySelector('#arcColors').innerHTML = SHEET_COLORS.map(k => `<button type="button" class="rec-fsheet__color" data-color="${k}" style="background:${COLORS[k].sw}" aria-label="${k}"></button>`).join('');
    s.querySelector('#arcPats').innerHTML = SHEET_PATS.map(k => `<button type="button" class="rec-fsheet__pat" data-pat="${k}" aria-label="${PATTERNS[k]}" title="${PATTERNS[k]}"></button>`).join('');
    s.querySelector('#arcEmojis').innerHTML = EMOJIS.map(e => `<button type="button" class="rec-fsheet__emo" data-emo="${e}" aria-label="${e || '스티커 없음'}">${e || '없음'}</button>`).join('');
    s.querySelector('#arcEmojis').hidden = true;
    s.querySelector('#arcDelete').hidden = fresh || node.type === 'monthly';   // Monthly는 날짜별 자동 폴더라 지우지 않는다
    s.querySelector('#arcAsk').hidden = true;
    s.querySelector('#arcSave').textContent = fresh ? '만들기' : '저장';
    syncSheet();
    s.hidden = false;
    void s.offsetWidth;
    setTimeout(() => s.classList.add('is-on'), 20);
  }
  function closeSheet(discardNew) {
    if (!sheet) return;
    sheet.classList.remove('is-on');
    if (discardNew && isNew) { const i = draftList.indexOf(draftTarget); if (i >= 0) draftList.splice(i, 1); }
    isNew = false;
    setTimeout(() => { if (sheet) sheet.hidden = true; }, 340);
    refresh();
  }
  function createFolder(list) {
    if (ctx && ctx.needLogin && ctx.needLogin()) return;
    list = list || FOLDERS;
    const f = { id: 'f' + Date.now(), name: 'New folder', color: 'beige', pattern: 'none', emoji: '', type: 'manual', entryIds: [], children: [] };
    list.push(f);
    openSheet(f, list, true);
  }
  function refresh() { if (root && ctx) render(root, ctx); document.dispatchEvent(new CustomEvent('archive:changed')); }

  /* ------------------------------------------------------------ 사진 담기(기록 고르기) */
  let picker = null;
  function openPicker(node) {
    const entries = allEntries().filter(withPhotos).slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
    const chosen = new Set(node.entryIds || []);
    picker = document.createElement('div');
    picker.className = 'arc-sheet is-on';
    picker.innerHTML = `
      <div class="arc-sheet__scrim" data-close></div>
      <div class="arc-sheet__panel" role="dialog" aria-label="사진 담기">
        <div class="arc-sheet__grip"></div>
        <h3 class="arc-sheet__title">‘${esc(node.name)}’에 담을 기록</h3>
        ${entries.length ? `<div class="arc-pick">${entries.map(e => {
          const url = ctx.photoUrl((e.photos || []).find(p => ctx.photoUrl(p)));
          const on = chosen.has(e.id) || (e.tempId && chosen.has(e.tempId));
          return `<button type="button" class="arc-pick__item${on ? ' is-on' : ''}" data-eid="${esc(e.id)}"><img src="${esc(url)}" alt="" draggable="false"><i>${esc(e.date.slice(5).replace('-', '.'))}</i><b aria-hidden="true">✓</b></button>`;
        }).join('')}</div>` : `<p class="arc-note">아직 사진이 있는 기록이 없어요.</p>`}
        <div class="arc-sheet__actions"><button type="button" class="arc-btn" data-close>완료</button></div>
      </div>`;
    document.body.appendChild(picker);
    picker.addEventListener('click', (e) => {
      const it = e.target.closest('[data-eid]');
      if (it) {
        const id = it.dataset.eid;
        const list = node.entryIds = node.entryIds || [];
        const i = list.indexOf(id);
        if (i >= 0) list.splice(i, 1); else list.push(id);
        it.classList.toggle('is-on', i < 0);
        save();
        return;
      }
      if (e.target.closest('[data-close]')) { picker.remove(); picker = null; refresh(); }
    });
  }

  /* ------------------------------------------------------------ 위치는 영어로
   * 새 기록은 지명을 영어로 받는다(diary-view.js reverse geocode). 예전에 한국어로 저장된 기록도
   * 나라는 countryCode → 영어 이름으로 바꿔 보여준다. 도시는 좌표를 저장하지 않아 다시 찾을 수 없으니
   * 아래 표로 바꾸고, 표에 없는 비라틴 문자 도시는 한글이 보이지 않게 비워 나라 이름만 남긴다. */
  const regionEn = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { return null; } })();
  const CITY_KO_EN = {
    서울: 'Seoul', 부산: 'Busan', 인천: 'Incheon', 대구: 'Daegu', 대전: 'Daejeon', 광주: 'Gwangju', 울산: 'Ulsan', 제주: 'Jeju', 수원: 'Suwon', 원주: 'Wonju',
    도쿄: 'Tokyo', 오사카: 'Osaka', 교토: 'Kyoto', 후쿠오카: 'Fukuoka', 삿포로: 'Sapporo', 나고야: 'Nagoya', 요코하마: 'Yokohama', 고베: 'Kobe', 나라: 'Nara', 오키나와: 'Okinawa',
    베이징: 'Beijing', 상하이: 'Shanghai', 광저우: 'Guangzhou', 선전: 'Shenzhen', 항저우: 'Hangzhou', 난징: 'Nanjing', 청두: 'Chengdu', 홍콩: 'Hong Kong', 마카오: 'Macau', 타이베이: 'Taipei', 타이페이: 'Taipei', 가오슝: 'Kaohsiung',
    싱가포르: 'Singapore', 방콕: 'Bangkok', 치앙마이: 'Chiang Mai', 하노이: 'Hanoi', 호치민: 'Ho Chi Minh City', 다낭: 'Da Nang', 마닐라: 'Manila', 세부: 'Cebu', 자카르타: 'Jakarta', 발리: 'Bali', 쿠알라룸푸르: 'Kuala Lumpur', 델리: 'Delhi', 뭄바이: 'Mumbai', 두바이: 'Dubai', 이스탄불: 'Istanbul', 앙카라: 'Ankara', 카이로: 'Cairo',
    뉴욕: 'New York', 보스턴: 'Boston', 워싱턴: 'Washington D.C.', '워싱턴 D.C.': 'Washington D.C.', 필라델피아: 'Philadelphia', 시카고: 'Chicago', 로스앤젤레스: 'Los Angeles', 엘에이: 'Los Angeles', 샌프란시스코: 'San Francisco', 샌디에이고: 'San Diego', 새너제이: 'San Jose', 산호세: 'San Jose', 시애틀: 'Seattle', 포틀랜드: 'Portland', 라스베이거스: 'Las Vegas', 덴버: 'Denver', 오스틴: 'Austin', 댈러스: 'Dallas', 휴스턴: 'Houston', 애틀랜타: 'Atlanta', 마이애미: 'Miami', 올랜도: 'Orlando', 호놀룰루: 'Honolulu', 하와이: 'Hawaii',
    토론토: 'Toronto', 밴쿠버: 'Vancouver', 몬트리올: 'Montreal', 오타와: 'Ottawa', 퀘벡: 'Quebec City', 캘거리: 'Calgary', 멕시코시티: 'Mexico City', 칸쿤: 'Cancun', 상파울루: 'São Paulo', 리우데자네이루: 'Rio de Janeiro', 부에노스아이레스: 'Buenos Aires', 산티아고: 'Santiago', 리마: 'Lima',
    런던: 'London', 맨체스터: 'Manchester', 리버풀: 'Liverpool', 옥스퍼드: 'Oxford', 케임브리지: 'Cambridge', 에든버러: 'Edinburgh', 글래스고: 'Glasgow', 더블린: 'Dublin',
    파리: 'Paris', 리옹: 'Lyon', 마르세유: 'Marseille', 니스: 'Nice', 보르도: 'Bordeaux', 스트라스부르: 'Strasbourg', 툴루즈: 'Toulouse', 릴: 'Lille',
    베를린: 'Berlin', 뮌헨: 'Munich', 함부르크: 'Hamburg', 프랑크푸르트: 'Frankfurt', 쾰른: 'Cologne', 하이델베르크: 'Heidelberg', 슈투트가르트: 'Stuttgart', 드레스덴: 'Dresden', 라이프치히: 'Leipzig',
    로마: 'Rome', 밀라노: 'Milan', 베네치아: 'Venice', 베니스: 'Venice', 피렌체: 'Florence', 나폴리: 'Naples', 볼로냐: 'Bologna', 토리노: 'Turin',
    마드리드: 'Madrid', 바르셀로나: 'Barcelona', 세비야: 'Seville', 그라나다: 'Granada', 발렌시아: 'Valencia', 리스본: 'Lisbon', 포르투: 'Porto',
    암스테르담: 'Amsterdam', 로테르담: 'Rotterdam', 브뤼셀: 'Brussels', 취리히: 'Zurich', 제네바: 'Geneva', 베른: 'Bern', 인터라켄: 'Interlaken', 빈: 'Vienna', 비엔나: 'Vienna', 잘츠부르크: 'Salzburg', 프라하: 'Prague', 부다페스트: 'Budapest', 바르샤바: 'Warsaw', 크라쿠프: 'Krakow', 아테네: 'Athens', 산토리니: 'Santorini', 두브로브니크: 'Dubrovnik', 자그레브: 'Zagreb',
    코펜하겐: 'Copenhagen', 스톡홀름: 'Stockholm', 오슬로: 'Oslo', 헬싱키: 'Helsinki', 레이캬비크: 'Reykjavik', 모스크바: 'Moscow',
    시드니: 'Sydney', 멜버른: 'Melbourne', 브리즈번: 'Brisbane', 퍼스: 'Perth', 애들레이드: 'Adelaide', 캔버라: 'Canberra', 오클랜드: 'Auckland', 웰링턴: 'Wellington', 퀸스타운: 'Queenstown'
  };
  /** 도시 이름을 영어(라틴 문자)로 돌려준다. 바꿀 수 없으면 null — 저장과 표시가 모두 이 함수를 거친다 */
  function cityEn(name) {
    const s = String(name || '').trim();
    if (!s) return null;
    if (!/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Zs}]/u.test(s)) return s;
    return CITY_KO_EN[s] || CITY_KO_EN[s.replace(/(특별자치시|특별시|광역시|시)$/, '')] || null;
  }
  global.cityEn = cityEn;
  function placeEn(loc) {
    if (!loc) return { city: null, country: null };
    let country = loc.country || null;
    if (loc.countryCode && regionEn) { try { country = regionEn.of(String(loc.countryCode).toUpperCase()) || country; } catch (e) { /* 그대로 */ } }
    else if (country && typeof MOCK !== 'undefined') {
      const sc = (MOCK.schools || []).find(x => x.country === country);
      if (sc && sc.countryEn) country = sc.countryEn;
    }
    return { city: cityEn(loc.city || loc.place || loc.name), country };
  }
  global.placeEn = placeEn;

  /* ------------------------------------------------------------ 확대: 사진 + 위치·날씨·노래 */
  function infoOf(e) {
    const loc = placeEn(e.location);
    const place = loc.city || loc.country ? [loc.city || loc.country, loc.city && loc.country ? loc.country : ''] : null;
    let weather = null;
    if (e.weather && typeof e.weather.code === 'number' && typeof SongEngine !== 'undefined') {
      const w = SongEngine.weatherLabel(e.weather.code);
      if (w) weather = { emoji: w.emoji, label: w.ko, temp: typeof e.weather.temp === 'number' ? Math.round(e.weather.temp) : null };
    }
    // 직접 고른 노래(그때 듣던 노래)가 먼저, 없을 때만 추천 노래
    const song = e.nowPlaying || e.song || null;
    const songRecommended = !e.nowPlaying && !!e.song;   // 직접 고른 게 아니면 '추천' 표시
    const t = e.createdAt ? new Date(e.createdAt) : null;
    const date = `${e.date.replace(/-/g, '.')}${t && !isNaN(t) ? ` · ${pad(t.getHours())}:${pad(t.getMinutes())}` : ''}`;
    return { cap: e.title || e.body || '', title: e.title || '', body: e.body || '', date, place, weather, song, songRecommended, entryId: e.id };
  }

  /*
   * 확대 화면 — 가운데 사진이 살짝 커지고, 이전·다음 사진이 양옆에 어둡게 비친다(누르거나 쓸어서 넘긴다).
   * 사진마다 <img>를 하나씩 두고 위치(left/top/width/height)만 바꿔서 넘길 때 미끄러지듯 움직이게 한다.
   * 같은 날 사진은 먼저 찍은 것이 왼쪽 — shots 순서가 곧 왼쪽→오른쪽이다.
   */
  let lb = null, lbCtx = { shots: [], thumbs: [] }, lbIndex = 0, lbThumb = null;
  const lbImgs = new Map();   // 사진 번호 → <img>
  function ensureLb() {
    if (lb) return lb;
    lb = document.createElement('div');
    lb.className = 'arc-lb';
    lb.hidden = true;
    lb.innerHTML = `
      <div class="arc-lb__bg"></div>
      <button type="button" class="arc-lb__close" aria-label="닫기">✕</button>
      <div class="arc-lb__acts" hidden>
        <button type="button" class="arc-lb__act arc-lb__edit" aria-label="제목·노래 수정">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>
          수정
        </button>
        <button type="button" class="arc-lb__act arc-lb__del" aria-label="사진 삭제">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
          삭제
        </button>
      </div>
      <div class="arc-lb__ask" hidden role="alertdialog" aria-label="사진 삭제 확인">
        <p>이 사진을 삭제할까요? 되돌릴 수 없어요.</p>
        <div><button type="button" class="arc-lb__act" data-ask-no>취소</button><button type="button" class="arc-lb__act arc-lb__act--danger" data-ask-yes>삭제</button></div>
      </div>
      <button type="button" class="arc-lb__nav arc-lb__nav--prev" aria-label="이전 사진">‹</button>
      <button type="button" class="arc-lb__nav arc-lb__nav--next" aria-label="다음 사진">›</button>
      <div class="arc-lb__info arc-lb__info--1"></div>
      <div class="arc-lb__info arc-lb__info--2"></div>
      <div class="arc-lb__info arc-lb__info--3"></div>`;
    document.body.appendChild(lb);
    lb.querySelector('.arc-lb__bg').addEventListener('click', closeLightbox);
    lb.querySelector('.arc-lb__close').addEventListener('click', closeLightbox);
    // 수정 — 확대 화면을 닫고 그 기록의 쓰기 창(제목·캡션·그때 듣던 노래)을 수정으로 연다
    lb.querySelector('.arc-lb__edit').addEventListener('click', () => {
      const own = ownPhoto(lbIndex);
      if (!own || typeof global.diaryEditEntry !== 'function') return;
      closeLightbox();
      setTimeout(() => global.diaryEditEntry(own.entry.id), 200);
    });
    // 확인은 화면 안에서 묻는다 — 브라우저 기본 확인창(confirm)은 앱 웹뷰·일부 브라우저에서 뜨지 않고 바로 '취소'가 됐다
    const ask = lb.querySelector('.arc-lb__ask');
    const setAsking = (on) => { ask.hidden = !on; lb.querySelector('.arc-lb__acts').style.visibility = on ? 'hidden' : ''; };
    lb.querySelector('.arc-lb__del').addEventListener('click', () => { if (ownPhoto(lbIndex)) setAsking(true); });
    ask.querySelector('[data-ask-no]').addEventListener('click', () => setAsking(false));
    ask.querySelector('[data-ask-yes]').addEventListener('click', () => {
      const own = ownPhoto(lbIndex);
      setAsking(false);
      if (!own) return;
      closeLightbox();
      AppState.removeJournalPhoto(own.entry.id, own.path);
      if (typeof showToast === 'function') showToast('사진을 삭제했어요.');
    });
    lb.querySelector('.arc-lb__nav--prev').addEventListener('click', () => goTo(lbIndex - 1));
    lb.querySelector('.arc-lb__nav--next').addEventListener('click', () => goTo(lbIndex + 1));
    // 옆에 비친 사진을 누르면 그 사진으로 / 좌우로 쓸어도 넘어간다
    let sx = 0, sy = 0;
    lb.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; });
    lb.addEventListener('pointerup', (e) => {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { goTo(lbIndex + (dx < 0 ? 1 : -1)); return; }
      const side = e.target.closest && e.target.closest('.arc-lb__img.is-side');
      if (side && Math.abs(dx) < 8 && Math.abs(dy) < 8) goTo(Number(side.dataset.i));
    });
    document.addEventListener('keydown', (e) => {
      if (!lb || lb.hidden) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') goTo(lbIndex - 1);
      if (e.key === 'ArrowRight') goTo(lbIndex + 1);
    });
    return lb;
  }
  const q = (sel) => lb.querySelector(sel);
  function fitSize(nw, nh) {
    const maxW = Math.min(innerWidth * 0.8, 360), maxH = innerHeight * 0.46;
    const r = nw / nh;
    let w = maxW, h = w / r;
    if (h > maxH) { h = maxH; w = h * r; }
    return { w, h };
  }
  const natural = (i) => {
    const t = lbCtx.thumbs[i];
    const r = t.getBoundingClientRect();
    return { nw: t.naturalWidth || r.width || 1, nh: t.naturalHeight || r.height || 1 };
  };
  /** 가운데 사진의 자리와, 양옆 사진(조금 작게, 가운데 높이에 맞춰)의 자리 */
  function layout(c) {
    const { nw, nh } = natural(c);
    const { w, h } = fitSize(nw, nh);
    const left = (innerWidth - w) / 2, top = (innerHeight - h) / 2 - 8;
    const out = { [c]: { left, top, width: w, height: h } };
    const gap = 12;
    [[c - 1, -1], [c + 1, 1]].forEach(([i, dir]) => {
      if (i < 0 || i >= lbCtx.shots.length) return;
      const d = natural(i);
      const sh = h * 0.86, sw = Math.min(sh * (d.nw / d.nh), innerWidth * 0.8);
      out[i] = { left: dir < 0 ? left - gap - sw : left + w + gap, top: top + (h - sh) / 2, width: sw, height: sh };
    });
    return out;
  }
  const px = (r) => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  function makeImg(i, rect, role) {
    const img = document.createElement('img');
    img.className = `arc-lb__img is-${role}`;
    img.dataset.i = i;
    img.alt = '';
    img.draggable = false;
    img.src = lbCtx.shots[i].url;
    Object.assign(img.style, px(rect));
    lb.insertBefore(img, q('.arc-lb__info--1'));
    lbImgs.set(i, img);
    return img;
  }
  /** c번을 가운데로 — 이미 있는 사진은 미끄러져 움직이고, 새로 필요한 사진은 그 자리에서 나타난다 */
  function show(c, fromRect) {
    const rects = layout(c);
    lbIndex = c;
    [...lbImgs.keys()].forEach(i => {
      if (!(i in rects)) { const el = lbImgs.get(i); lbImgs.delete(i); el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }
    });
    Object.keys(rects).map(Number).forEach(i => {
      const role = i === c ? 'center' : 'side';
      let el = lbImgs.get(i);
      if (!el) {
        el = makeImg(i, i === c && fromRect ? fromRect : rects[i], role);
        if (!(i === c && fromRect)) { el.style.opacity = '0'; void el.offsetWidth; }
      }
      el.className = `arc-lb__img is-${role}`;
      void el.offsetWidth;
      Object.assign(el.style, px(rects[i]));
      el.style.opacity = '';
    });
    placeInfo(rects[c]);
    syncNav();
    return rects[c];
  }
  function fillInfo(info) {
    const place = info && info.place;
    q('.arc-lb__info--1').innerHTML = info
      ? `${info.who ? `<span class="arc-lb__who">🎓 ${esc(info.who)}${info.school ? ' · ' + esc(info.school) : ''}</span>` : ''}
         ${info.title
           // 제목이 있으면 제목을 크게, 장소는 날짜와 함께 작은 줄로
           ? `<div class="arc-lb__place">${esc(info.title)}<small>${place ? esc(place.filter(Boolean).join(', ')) + ' · ' : ''}${esc(info.date)}</small></div>`
           : `<div class="arc-lb__place">${place ? esc(place[0]) : esc(info.cap || '')}<small>${place && place[1] ? esc(place[1]) + ' · ' : ''}${esc(info.date)}</small></div>`}` : '';
    q('.arc-lb__info--2').innerHTML = info && info.weather
      ? `<span class="arc-pill"><span>${info.weather.emoji}</span><b>${esc(info.weather.label)}</b>${info.weather.temp != null ? `<small>${info.weather.temp}°</small>` : ''}</span>` : '';
    const s = info && info.song;
    // 캡션(본문)은 노래 위에 — 제목이 없어서 위에 이미 본문을 썼으면 다시 쓰지 않는다
    const capHtml = info && info.body && (info.title || place) ? `<p class="arc-lb__cap">${esc(info.body)}</p>` : '';
    q('.arc-lb__info--3').innerHTML = capHtml + (s
      ? `<div class="arc-song">${s.art ? `<img class="arc-song__art" src="${esc(s.art)}" alt="">` : `<span class="arc-song__art arc-song__art--empty">🎵</span>`}
         <span class="arc-song__txt"><b>${esc(s.name)}</b><small>${esc(s.artist)}</small>${info.songRecommended ? '<em class="arc-song__rec">날씨·위치 기반 추천 노래</em>' : ''}</span></div>` : '');
  }
  function placeInfo(rect) {
    const els = [q('.arc-lb__info--1'), q('.arc-lb__info--2'), q('.arc-lb__info--3')];
    els.forEach(el => { el.style.left = rect.left + 'px'; el.style.width = rect.width + 'px'; });
    els[0].style.top = Math.max(60, rect.top - els[0].offsetHeight - 16) + 'px';
    els[1].style.top = (rect.top + rect.height + 18) + 'px';
    els[2].style.top = (rect.top + rect.height + 18 + els[1].offsetHeight + (els[1].offsetHeight ? 14 : 0)) + 'px';
  }
  function openLightbox(shots, k, thumbs) {
    ensureLb();
    lbCtx = { shots, thumbs };
    lbThumb = thumbs[k];
    lbImgs.forEach(el => el.remove()); lbImgs.clear();
    lb.hidden = false;
    fillInfo(shots[k].info);
    lbThumb.style.visibility = 'hidden';
    const r = lbThumb.getBoundingClientRect();
    void lb.offsetWidth;   // 시작 위치를 먼저 확정한 뒤 목표로 옮겨야 전환이 걸린다
    setTimeout(() => { show(k, { left: r.left, top: r.top, width: r.width, height: r.height }); lb.classList.add('is-on'); }, 30);
    // show()가 시작 위치에서 목표로 옮기려면 시작 위치로 만들어진 뒤여야 해서, 한 번 더 만들어 둔다
    makeStart(k, r);
  }
  /** 눌린 사진의 자리에서 시작하는 가운데 사진을 미리 만들어 둔다(show가 이걸 목표 위치로 옮긴다) */
  function makeStart(k, r) {
    const img = makeImg(k, { left: r.left, top: r.top, width: r.width, height: r.height }, 'center');
    img.style.transition = 'none';
    void img.offsetWidth;
    img.style.transition = '';
  }
  function closeLightbox() {
    if (!lb || lb.hidden) return;
    const th = lbThumb;
    // 화면에 없는 사진(그날의 다른 사진을 넘겨 본 경우)은 돌아갈 자리가 없어 제자리에서 사라진다
    const onScreen = th.isConnected;
    const r = th.getBoundingClientRect();
    lb.classList.remove('is-on');
    lbImgs.forEach((el, i) => {
      if (i === lbIndex && onScreen) Object.assign(el.style, px(r));
      else el.style.opacity = '0';
    });
    setTimeout(() => { lb.hidden = true; th.style.visibility = ''; lbImgs.forEach(el => el.remove()); lbImgs.clear(); }, 430);
  }
  function goTo(n) {
    if (n < 0 || n >= lbCtx.shots.length || n === lbIndex) return;
    lbThumb.style.visibility = '';
    lbThumb = lbCtx.thumbs[n];
    lbThumb.style.visibility = 'hidden';
    if (lbThumb.isConnected && lbThumb.scrollIntoView) lbThumb.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
    // 정보는 잠깐 사라졌다가 새 사진의 것으로 다시 나타난다
    const infoEls = lb.querySelectorAll('.arc-lb__info');
    infoEls.forEach(el => { el.style.transition = 'opacity 140ms ease'; el.style.opacity = '0'; });
    const rect = show(n);
    setTimeout(() => {
      fillInfo(lbCtx.shots[n].info);
      placeInfo(rect);
      infoEls.forEach(el => { el.style.opacity = ''; el.style.transition = ''; });
    }, 160);
  }
  /** 지금 사진이 내 기록의 사진이면 { entry, path } — 친구 사진·둘러보기 예시는 지울 수 없다 */
  function ownPhoto(i) {
    const sh = lbCtx && lbCtx.shots[i];
    const id = sh && sh.info && sh.info.entryId;
    if (!id || typeof AppState === 'undefined' || !AppState.isAuthed) return null;
    const entry = AppState.load().journal.find(e => e.id === id);
    // 화면의 주소는 서명된 URL 이라 저장 경로(사용자id/파일)를 품고 있다
    const path = entry && (entry.photos || []).find(p => sh.url === p || sh.url.includes(p) || sh.url.includes(encodeURI(p)));
    return path ? { entry, path } : null;
  }
  function syncNav() {
    const own = !!ownPhoto(lbIndex);
    q('.arc-lb__ask').hidden = true; q('.arc-lb__acts').style.visibility = '';
    q('.arc-lb__acts').hidden = !own;
    q('.arc-lb__edit').hidden = !(own && typeof global.diaryEditEntry === 'function');
    q('.arc-lb__nav--prev').disabled = lbIndex <= 0;
    q('.arc-lb__nav--next').disabled = lbIndex >= lbCtx.shots.length - 1;
  }

  /** 다른 화면(최근 사진 캐러셀·날짜 팝업)에서 같은 확대 화면을 쓴다. shots = [{ url, info }], thumbs = 눌린 사진 요소들 */
  /** 친구가 새로 생겼을 때(초대 링크 등) 친구들 줄을 다시 읽는다 */
  function reloadFriends() { friendsLoadedFor = null; const slot = root && root.querySelector('#archiveFriends'); if (slot) slot._posts = null; renderFriends(); }
  /** 새 기록하기 화면(js/record-v2.js)이 쓰는 것들 — 폴더 데이터와 아이콘, 꾸미기 시트 */
  function ensureLoaded() { if (!FOLDERS.length || render._uid !== storeKey()) { render._uid = storeKey(); load(); } return FOLDERS; }
  function editFolder(node) { const hit = findNode(node.id); if (hit && !hit.node.virtual) openSheet(hit.node, hit.list, false); }
  function addEntries(node, ids) {
    const list = node.entryIds = node.entryIds || [];
    let added = 0;
    ids.forEach(id => { if (!list.includes(id)) { list.push(id); added++; } });
    save();
    return added;
  }
  global.DiaryArchive = {
    render, refresh, reloadFriends, infoOf, openPhotos: (shots, k, thumbs) => openLightbox(shots, k, thumbs),
    reload: () => { render._uid = storeKey(); load(); }, folders: ensureLoaded, folderIcon, itemsOf, entriesOfNode, kidsOf, findNode,
    editFolder, createFolder: () => { ensureLoaded(); createFolder(FOLDERS); }, openPicker, addEntries, save,
    // 기록 쓰기 창에서 이름만으로 폴더를 바로 만든다 — 색은 베이지(길게 눌러 바꿀 수 있다)
    addFolder(name) {
      ensureLoaded();
      const f = { id: 'f' + Date.now(), name, color: 'beige', pattern: 'none', emoji: '', type: 'manual', entryIds: [], children: [] };
      const mi = FOLDERS.findIndex(x => x.type === 'monthly');
      if (mi >= 0) FOLDERS.splice(mi, 0, f); else FOLDERS.push(f);
      save();
      refresh();
      return f;
    }
  };
})(window);
