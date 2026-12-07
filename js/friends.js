/**
 * 기록하기 — 친구 · 타임라인 · 좋아요 · 댓글 · 신고/차단.
 *
 * 서버는 supabase/friends.sql. 이 파일이 하는 일은 셋이다.
 *   1) 친구 관리 시트 — 내 초대 코드 공유, 코드로 요청, 받은/보낸 요청, 친구·차단 목록
 *   2) 타임라인 — 내 기록과 친구에게 공개된 기록을 최신순으로 한 줄에 (사진·위치·날씨·노래 포함)
 *   3) 좋아요·댓글, 그리고 모든 남의 글·댓글에 붙는 신고 / 사용자 차단
 *
 * 친구 관계·차단·신고는 테이블에 직접 쓰지 않고 RPC로만 바꾼다(서버가 위조를 막는다).
 * 신고·차단과 첫 사용 때의 이용 안내는 App Store 심사 가이드라인 1.2(사용자 콘텐츠) 때문에 있다.
 */
const Friends = (function () {
  const PAGE = 15;
  const SUPPORT_EMAIL = '2026.seed.uknw@gmail.com';

  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const me = () => (typeof Auth !== 'undefined' ? Auth.userId : null);
  const toast = (m) => { if (typeof showToast === 'function') showToast(m); };

  /* ------------------------------------------------------------ 서버 호출 */

  /*
   * supabase/friends.sql을 아직 안 돌린 서버에는 친구 RPC가 없다(404, PGRST202).
   * 그러면 기록하기 화면을 열 때마다 같은 실패 요청이 여러 번 나갔다 — 한 번 확인하면
   * 하루 동안은 묻지 않고 바로 '없음'으로 돌려준다(SQL을 돌리면 다음 날부터 다시 붙는다).
   */
  const MISSING_KEY = 'steppy_friends_rpc_missing';
  const rpcMissing = () => { try { return Date.now() - Number(localStorage.getItem(MISSING_KEY) || 0) < 864e5; } catch (e) { return false; } };
  async function rpc(name, args) {
    if (rpcMissing()) return { ok: false, error: { code: 'PGRST202', message: 'friends.sql not applied' } };
    const res = await supabaseClient.rpc(name, args);
    if (res.error) {
      if (res.error.code === 'PGRST202') { try { localStorage.setItem(MISSING_KEY, String(Date.now())); } catch (e) { /* 무시 */ } }
      console.warn('[friends]', name, res.error.message);
      return { ok: false, error: res.error };
    }
    return { ok: true, data: res.data };
  }

  const api = {
    inviteCode: () => rpc('my_invite_code'),
    request: (code) => rpc('send_friend_request', { code }),
    respond: (fid, accept) => rpc('respond_friend_request', { fid, accept }),
    remove: (fid) => rpc('remove_friend', { fid }),
    block: (target) => rpc('block_user', { target }),
    unblock: (target) => rpc('unblock_user', { target }),
    list: () => rpc('list_friends'),
    blocked: () => rpc('list_blocked'),
    async report({ kind, targetId, targetUser, reason }) {
      const res = await supabaseClient.from('content_reports')
        .insert({ kind, target_id: targetId, target_user: targetUser || null, reason: reason || null });
      return { ok: !res.error };
    }
  };

  /* ------------------------------------------------------- 이용 안내(첫 사용) */

  const termsKey = () => `steppy_friends_terms_${me()}`;
  function termsAccepted() { try { return localStorage.getItem(termsKey()) === '1'; } catch (e) { return false; } }

  /** 친구 기능을 처음 쓸 때 한 번 — 동의해야 이어진다. 거절하면 false. */
  function ensureTerms() {
    if (termsAccepted()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const scrim = makeScrim('friendsTermsScrim');
      scrim.innerHTML = `
        <div class="modal-panel modal-panel--sm ft-panel">
          <h2 class="ft-title">친구 기능 이용 안내</h2>
          <p class="ft-lead">친구에게 공개한 기록은 친구 목록에 있는 분들만 볼 수 있어요.<br>기록마다 공개 여부를 고를 수 있어요.</p>
          <ul class="ft-rules">
            <li>친구에게는 내 <b>이름·프로필 사진·파견 학교</b>와 친구 공개 기록(직접 넣은 도시 포함)이 보여요.</li>
            <li>욕설·혐오·성적인 내용, 타인을 괴롭히거나 사칭하는 글은 올릴 수 없어요</li>
            <li>불쾌한 글이나 댓글은 <b>신고</b>하고, 사용자는 <b>차단</b>할 수 있어요.<br>차단하면 서로의 기록이 보이지 않아요.</li>
            <li>steppY는 이런 글과 사용자를 용납하지 않아요.<br>신고되면 운영자가 24시간 안에 확인해 지우고, 어긴 사용자는 이용을 제한해요.</li>
            <li>문의 <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></li>
          </ul>
          <div class="ft-actions">
            <button type="button" class="btn btn--ghost" data-no>취소</button>
            <button type="button" class="btn btn--primary" data-yes>동의하고 시작</button>
          </div>
        </div>`;
      openModal(scrim);
      const done = (ok) => { closeModal(scrim); scrim.remove(); resolve(ok); };
      scrim.querySelector('[data-yes]').addEventListener('click', () => {
        try { localStorage.setItem(termsKey(), '1'); } catch (e) { /* 저장이 안 되면 다음에 또 묻는다 */ }
        done(true);
      });
      scrim.querySelector('[data-no]').addEventListener('click', () => done(false));
      scrim.addEventListener('click', (e) => { if (e.target === scrim) done(false); });
    });
  }

  /**
   * 초대 링크 문구. 링크를 누르면(invite.html) 앱이 있는 사람은 앱이 열려 바로 친구가 되고,
   * 없는 사람은 App Store로 간다. 코드만 알려 주는 것보다 한 번 눌러서 끝나서 훨씬 덜 번거롭다.
   */
  function inviteMessage(code) {
    return `함께 교환학생을 준비하고, 서로의 교환 생활도 나눠요! steppY에서 친구가 되어요 👉 ${AppLinks.inviteUrl(code)}`;
  }
  /** 홈의 "친구 초대하기" — 공유 시트(없으면 복사)로 초대 링크를 건넨다 */
  async function shareInvite() {
    if (!AppState.isAuthed) { askLogin(); return; }
    if (!(await ensureTerms())) return;
    const res = await api.inviteCode();
    if (!res.ok) { toast('초대 링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    const text = inviteMessage(res.data);
    if (navigator.share) {
      try { await navigator.share({ title: 'steppY 친구 초대', text }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('초대 링크를 복사했어요'); }
    catch (e) { toast('공유하지 못했어요'); }
  }

  function makeScrim(id) {
    let scrim = document.getElementById(id);
    if (scrim) scrim.remove();   // 다시 열 때마다 새로 — 이전 리스너가 남지 않게
    scrim = document.createElement('div');
    scrim.id = id;
    scrim.className = 'modal-scrim';
    document.body.appendChild(scrim);
    return scrim;
  }

  /* ---------------------------------------------------------- 친구 관리 시트 */

  let managerScrim = null;

  async function openManager() {
    if (!AppState.isAuthed) { askLogin(); return; }
    if (!(await ensureTerms())) return;
    managerScrim = makeScrim('friendsScrim');
    managerScrim.innerHTML = `
      <div class="modal-panel modal-panel--sm ft-panel">
        <button class="modal-close" data-modal-close aria-label="닫기">✕</button>
        <h2 class="ft-title">Friends</h2>
        <div id="ftManagerBody"><p class="ft-muted">불러오는 중…</p></div>
      </div>`;
    wireModalDismiss(managerScrim);
    openModal(managerScrim);
    renderManager();
  }

  async function renderManager() {
    const body = managerScrim && managerScrim.querySelector('#ftManagerBody');
    if (!body) return;
    const [codeRes, listRes, blockedRes] = await Promise.all([api.inviteCode(), api.list(), api.blocked()]);
    if (!managerScrim || !managerScrim.isConnected) return;
    if (!listRes.ok || !codeRes.ok) {
      body.innerHTML = `<p class="ft-muted">친구 정보를 불러오지 못했어요.<br>잠시 후 다시 시도해 주세요.</p>`;
      return;
    }
    const rows = listRes.data || [];
    const friends = rows.filter(r => r.direction === 'friend');
    const incoming = rows.filter(r => r.direction === 'incoming');
    const outgoing = rows.filter(r => r.direction === 'outgoing');
    const blocked = blockedRes.ok ? (blockedRes.data || []) : [];
    const code = codeRes.data;
    const myAvatar = await loadMyAvatarPath();
    const av = await AppState.signPhotoPaths([myAvatar, ...rows.map(r => r.avatar_path)]);
    if (!managerScrim || !managerScrim.isConnected) return;

    const myName = (AppState.profile && AppState.profile.name) || '나';
    const friendRow = (r) => `
          <li class="ft-row">
            ${avatarHtml(r.name, av[r.avatar_path])}
            <span class="ft-row__name">${esc(r.name)}${schoolLine(r) ? `<small>${esc(schoolLine(r))}</small>` : ''}</span>
            <button type="button" class="ft-link" data-remove="${esc(r.friendship_id)}" data-name="${esc(r.name)}">삭제</button>
            <button type="button" class="ft-link ft-link--danger" data-block="${esc(r.user_id)}" data-name="${esc(r.name)}">차단</button>
          </li>`;

    body.innerHTML = `
      <section class="ft-me" aria-label="내 프로필">
        <label class="ft-me__avatar" aria-label="${myAvatar ? '프로필 사진 바꾸기' : '프로필 사진 넣기'}">
          ${avatarHtml(myName, av[myAvatar], 'ft-avatar--lg is-me')}
          <span class="ft-me__cam" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></span>
          <input type="file" accept="image/*" data-avatar-input hidden>
        </label>
        <div class="ft-me__info">
          <strong class="ft-me__name">${esc(myName)}</strong>
          <span class="ft-me__code">초대 코드 <b id="ftCode">${esc(code)}</b></span>
          ${myAvatar ? '<button type="button" class="ft-link ft-me__clear" data-avatar-clear>사진 지우기</button>' : ''}
        </div>
        <div class="ft-me__actions">
          <button type="button" class="btn btn--primary btn--sm" data-share>초대하기</button>
          <button type="button" class="ft-link" data-copy>코드 복사</button>
        </div>
      </section>

      <form class="ft-add" id="ftAddForm">
        <input type="text" id="ftAddInput" class="ft-input" placeholder="친구 코드 8자리 입력" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="친구 코드">
        <button type="submit" class="btn btn--ghost btn--sm">요청</button>
      </form>
      <p class="ft-muted ft-hint">초대 링크를 누르면 바로 친구가 되고, 코드를 입력하면 요청이 가요.</p>

      ${incoming.length ? `
      <section class="ft-sec">
        <p class="ft-label">받은 요청 <span class="ft-count">${incoming.length}</span></p>
        <ul class="ft-list">
        ${incoming.map(r => `
          <li class="ft-row">
            ${avatarHtml(r.name, av[r.avatar_path])}
            <span class="ft-row__name">${esc(r.name)}${schoolLine(r) ? `<small>${esc(schoolLine(r))}</small>` : ''}</span>
            <button type="button" class="ft-link" data-reject="${esc(r.friendship_id)}">거절</button>
            <button type="button" class="btn btn--primary btn--sm" data-accept="${esc(r.friendship_id)}">수락</button>
          </li>`).join('')}
        </ul>
      </section>` : ''}

      <section class="ft-sec">
        <p class="ft-label">내 친구 <span class="ft-count">${friends.length}</span></p>
        ${friends.length || outgoing.length ? `
        <ul class="ft-list">
          ${friends.map(friendRow).join('')}
          ${outgoing.map(r => `
          <li class="ft-row ft-row--pending">
            ${avatarHtml(r.name, av[r.avatar_path])}
            <span class="ft-row__name">${esc(r.name)}<small>수락 대기 중</small></span>
            <button type="button" class="ft-link" data-remove="${esc(r.friendship_id)}" data-name="${esc(r.name)}">취소</button>
          </li>`).join('')}
        </ul>` : `<p class="ft-muted ft-empty-note">아직 친구가 없어요.<br>위 ‘초대하기’로 링크를 보내 보세요.</p>`}
      </section>

      <p class="ft-muted ft-foot">코드는 친구에게만 알려 주세요.<br>불쾌한 기록은 Friends Today 카드의 ⋯에서 신고할 수 있어요.<br>문의 <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>

      <details class="ft-blocked">
        <summary>차단한 친구 관리${blocked.length ? ` ${blocked.length}` : ''}</summary>
        ${blocked.length ? `<ul class="ft-blocked__list">${blocked.map(r => `
          <li class="ft-row">
            <span class="ft-row__name">${esc(r.name)}</span>
            <button type="button" class="ft-link" data-unblock="${esc(r.user_id)}" data-name="${esc(r.name)}">차단 해제</button>
          </li>`).join('')}</ul>
        <p class="ft-muted ft-blocked__note">차단을 풀어도 친구 관계는 돌아오지 않아요.<br>다시 친구가 되려면 초대 코드로 요청해 주세요.</p>`
        : `<p class="ft-muted ft-blocked__note">차단한 친구가 없어요.</p>`}
      </details>`;
    wireManager(body, code);
  }

  /** "학교 · 국가 도시" 한 줄. 학교를 아직 안 정했으면 빈 문자열. */
  function schoolLine(r) {
    if (!r || !r.school_name) return '';
    const place = [r.school_country, r.school_city].filter(Boolean).join(' ');
    return place ? `${r.school_name} · ${place}` : r.school_name;
  }

  function initial(name) { return (String(name || '?').trim()[0] || '?').toUpperCase(); }

  /** 프로필 사진이 있으면 사진, 없으면 이름 첫 글자 */
  function avatarHtml(name, url, extra = '') {
    return `<span class="ft-avatar${extra ? ' ' + extra : ''}" aria-hidden="true">${url
      ? `<img src="${esc(url)}" alt="" loading="lazy" draggable="false">` : esc(initial(name))}</span>`;
  }

  /* ---------------------------------------------------------------- 프로필 사진
   * diary-photos/<내 id>/avatar-<uuid>.jpg 에 올리고 profiles.avatar_path 에 경로를 둔다(supabase/profile_avatar.sql).
   * 정사각형 가운데를 잘라 320px JPEG로 줄인다. 바꾸면 예전 파일은 지운다.
   */
  async function loadMyAvatarPath() {
    const res = await supabaseClient.from('profiles').select('avatar_path').eq('id', me()).maybeSingle();
    return res.error || !res.data ? null : res.data.avatar_path || null;   // SQL 적용 전(열 없음)이면 null
  }

  function squareJpeg(file, size = 320) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = c.height = size;
        c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  async function setAvatar(file) {
    const old = await loadMyAvatarPath();
    let path = null;
    if (file) {
      const src = window.HeicFix ? await HeicFix.prepare(file) : file;   // 아이폰 HEIC → JPEG(필요할 때만)
      const blob = await squareJpeg(src);
      path = `${me()}/avatar-${crypto.randomUUID()}.jpg`;
      const up = await supabaseClient.storage.from('diary-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) throw up.error;
    }
    const res = await supabaseClient.from('profiles').update({ avatar_path: path }).eq('id', me());
    if (res.error) {
      if (path) await supabaseClient.storage.from('diary-photos').remove([path]);
      throw res.error;
    }
    if (old && old !== path) await supabaseClient.storage.from('diary-photos').remove([old]);
  }

  function wireManager(body, code) {
    const refresh = () => { renderManager(); refreshBadges(); };

    const avatarInput = body.querySelector('[data-avatar-input]');
    if (avatarInput) avatarInput.addEventListener('change', async () => {
      const file = avatarInput.files && avatarInput.files[0];
      if (!file) return;
      toast('사진을 올리는 중…');
      try { await setAvatar(file); toast('프로필 사진을 바꿨어요'); renderManager(); }
      catch (e) { console.warn('[avatar]', e && e.message); toast('사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    });
    const avatarClear = body.querySelector('[data-avatar-clear]');
    if (avatarClear) avatarClear.addEventListener('click', async () => {
      if (!window.confirm('프로필 사진을 지울까요?')) return;
      try { await setAvatar(null); toast('프로필 사진을 지웠어요'); renderManager(); }
      catch (e) { toast('지우지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    });
    const text = inviteMessage(code);

    body.querySelector('[data-copy]').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code); toast('코드를 복사했어요'); }
      catch (e) { toast('복사하지 못했어요. 코드를 직접 눌러 선택해 주세요.'); }
    });
    body.querySelector('[data-share]').addEventListener('click', async () => {
      if (navigator.share) {
        try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(text); toast('초대 문구를 복사했어요'); }
      catch (e) { toast('공유하지 못했어요'); }
    });

    body.querySelector('#ftAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = body.querySelector('#ftAddInput');
      const value = input.value.trim();
      if (!value) return;
      const res = await api.request(value);
      if (!res.ok) { toast('요청하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
      const msg = {
        sent: '친구 요청을 보냈어요',
        accepted: '친구가 됐어요!',
        already_friends: '이미 친구예요',
        pending: '이미 요청을 보냈어요',
        invalid_code: '코드를 찾을 수 없어요. 다시 확인해 주세요.',
        self: '내 코드예요'
      }[res.data] || '요청을 처리했어요';
      toast(msg);
      if (res.data === 'sent' || res.data === 'accepted') { input.value = ''; refresh(); }
    });

    body.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.accept) { await api.respond(t.dataset.accept, true); toast('친구가 됐어요!'); refresh(); }
      else if (t.dataset.reject) { await api.respond(t.dataset.reject, false); refresh(); }
      else if (t.dataset.remove) {
        if (!window.confirm(`${t.dataset.name}님을 친구에서 삭제할까요?`)) return;
        await api.remove(t.dataset.remove); refresh();
      } else if (t.dataset.block) {
        if (!window.confirm(`${t.dataset.name}님을 차단할까요? 친구 관계가 끊기고, 서로의 기록과 댓글이 보이지 않아요.`)) return;
        await api.block(t.dataset.block); toast('차단했어요'); refresh();
      } else if (t.dataset.unblock) {
        if (!window.confirm(`${t.dataset.name || '이 사용자'}님의 차단을 풀까요?`)) return;
        const res = await api.unblock(t.dataset.unblock);
        if (res && res.ok === false) { toast('차단을 풀지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
        toast('차단을 풀었어요'); refresh();
      }
    });
  }

  /** 친구 버튼에 달 "받은 요청 수" 배지 */
  async function refreshBadges() {
    const els = document.querySelectorAll('[data-friends-badge]');
    if (!els.length) return;
    let n = 0;
    if (AppState.isAuthed) {
      const res = await api.list();
      if (res.ok) n = (res.data || []).filter(r => r.direction === 'incoming').length;
    }
    els.forEach(el => { el.textContent = n; el.hidden = n === 0; });
  }

  /* ------------------------------------------------------------- 신고 · 차단 */

  const REPORT_REASONS = [
    ['abuse', '욕설·혐오·괴롭힘'],
    ['sexual', '성적인 내용'],
    ['spam', '스팸·광고'],
    ['privacy', '개인정보 노출'],
    ['other', '기타']
  ];

  /* 신고한 친구 기록은 이 기기에서 바로 숨긴다(Talky와 같은 방식) — Friends Today가 거른다 */
  // 신고해 숨긴 친구 기록 — 계정마다 따로 둔다(한 기기에서 계정을 바꿔 써도 섞이지 않게)
  const hiddenKey = () => `steppy_hidden_entries:${me() || 'guest'}`;
  function hiddenEntries() { try { return new Set(JSON.parse(localStorage.getItem(hiddenKey()) || '[]')); } catch (e) { return new Set(); } }
  function hideEntry(id) { const s = hiddenEntries(); s.add(id); try { localStorage.setItem(hiddenKey(), JSON.stringify([...s])); } catch (e) { /* 무시 */ } }

  function openReport({ kind, targetId, targetUser, name, onDone }) {
    const scrim = makeScrim('friendsReportScrim');
    scrim.innerHTML = `
      <div class="modal-panel modal-panel--sm ft-panel">
        <button class="modal-close" data-modal-close aria-label="닫기">✕</button>
        <h2 class="ft-title">${kind === 'comment' ? '댓글' : '기록'} 신고</h2>
        <p class="ft-lead">어떤 문제인가요? 운영자가 확인하고 조치해 드려요.</p>
        <div class="ft-reasons" role="radiogroup">
          ${REPORT_REASONS.map(([k, label], i) => `
            <label class="ft-reason"><input type="radio" name="ftReason" value="${k}"${i === 0 ? ' checked' : ''}><span>${label}</span></label>`).join('')}
        </div>
        <div class="ft-actions">
          <button type="button" class="btn btn--ghost" data-modal-close>취소</button>
          <button type="button" class="btn btn--primary" data-send>신고하기</button>
        </div>
      </div>`;
    wireModalDismiss(scrim);
    openModal(scrim);
    scrim.querySelector('[data-send]').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      const reason = scrim.querySelector('input[name=ftReason]:checked').value;
      const res = await api.report({ kind, targetId, targetUser, reason });
      closeModal(scrim);
      if (!res.ok) { toast('신고하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
      if (kind === 'entry') hideEntry(targetId);
      toast('신고했어요. 확인 후 조치할게요.');
      if (targetUser && window.confirm(`${name || '이 사용자'}님을 차단할까요? 서로의 기록과 댓글이 보이지 않아요.`)) {
        await api.block(targetUser);
        toast('차단했어요');
        reloadTimeline();
      }
      if (typeof onDone === 'function') onDone();
    });
  }

  /* ------------------------------------------------------------- 타임라인 */

  const tl = {
    mount: null, entries: [], names: {}, schools: {}, likes: {}, commentCounts: {}, urls: {},
    cursor: null, hasMore: false, loading: false, openComments: new Set()
  };

  const ENTRY_COLS = 'id, user_id, entry_date, title, body, photos, tags, location, song, now_playing, weather, visibility, created_at';

  function ago(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return '방금';
    if (s < 3600) return `${Math.floor(s / 60)}분 전`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
    if (s < 604800) return `${Math.floor(s / 86400)}일 전`;
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  }

  function mountTimeline(mount) {
    tl.mount = mount;
    mount.addEventListener('click', onTimelineClick);
    mount.addEventListener('submit', onCommentSubmit);
    return reloadTimeline();
  }

  const LOGIN_PROMPT = '로그인하면 친구와 기록을 함께 볼 수 있어요. 로그인 화면으로 갈까요?';
  function askLogin() { if (window.confirm(LOGIN_PROMPT)) location.href = 'auth.html'; }

  async function reloadTimeline() {
    if (!tl.mount) return;
    if (!AppState.isAuthed) {
      tl.guest = true;
      tl.mount.innerHTML = `
        <section class="card card-pad"><div class="guest-cta">
          <p class="guest-cta__text">로그인하면 <strong>친구와 기록을 함께</strong> 볼 수 있어요</p>
          <a class="btn btn--primary btn--block" href="auth.html">로그인</a>
        </div></section>`;
      return;
    }
    tl.guest = false;
    tl.entries = []; tl.cursor = null; tl.hasMore = false; tl.openComments.clear();
    tl.mount.innerHTML = `<p class="ft-muted ft-center">불러오는 중…</p>`;
    const listRes = await api.list();
    tl.names = {}; tl.schools = {};
    if (listRes.ok) (listRes.data || []).filter(r => r.direction === 'friend').forEach(r => { tl.names[r.user_id] = r.name; tl.schools[r.user_id] = schoolLine(r); });
    await loadPage();
    refreshBadges();
  }

  async function loadPage() {
    if (tl.loading) return;
    tl.loading = true;
    // 친구 기록은 journal_feed() 로만 읽는다 — 친구 기록의 위치(도시·국가)는 null 로 온다(supabase/journal_feed_hide_location.sql)
    let q = supabaseClient.rpc('journal_feed').select(ENTRY_COLS)
      .order('created_at', { ascending: false }).limit(PAGE + 1);
    if (tl.cursor) q = q.lt('created_at', tl.cursor);
    const res = await q;
    tl.loading = false;
    if (res.error) {
      tl.mount.innerHTML = `<p class="ft-muted ft-center">타임라인을 불러오지 못했어요.<br>잠시 후 다시 시도해 주세요.</p>`;
      return;
    }
    const rows = res.data || [];
    tl.hasMore = rows.length > PAGE;
    const page = rows.slice(0, PAGE);
    if (page.length) tl.cursor = page[page.length - 1].created_at;

    const ids = page.map(r => r.id);
    if (ids.length) {
      const [likes, comments] = await Promise.all([
        supabaseClient.from('journal_likes').select('entry_id, user_id').in('entry_id', ids),
        supabaseClient.from('journal_comments').select('entry_id').in('entry_id', ids)
      ]);
      ids.forEach(id => { tl.likes[id] = []; tl.commentCounts[id] = 0; });
      (likes.data || []).forEach(l => tl.likes[l.entry_id].push(l.user_id));
      (comments.data || []).forEach(c => { tl.commentCounts[c.entry_id] += 1; });
    }
    tl.entries = tl.entries.concat(page);
    renderTimeline();
    signPhotos(page);
  }

  async function signPhotos(page) {
    const paths = page.flatMap(e => e.photos || []).filter(p => !tl.urls[p]);
    if (!paths.length) return;
    const map = await AppState.signPhotoPaths(paths);
    Object.assign(tl.urls, map);
    renderTimeline();
  }

  /** 내 카드에도 같은 형식으로 — 내가 확정한 학교는 이 기기 상태에서 바로 읽는다. */
  function mySchoolLine() {
    const id = AppState.load().confirmedSchoolId;
    const s = id && typeof MOCK !== 'undefined' ? (MOCK.schools || []).find(x => x.id === id) : null;
    if (!s) return '';
    return schoolLine({ school_name: s.nameKo || s.name, school_country: s.country, school_city: s.city });
  }

  function weatherText(w) {
    if (!w || typeof w.code !== 'number' || typeof SongEngine === 'undefined') return '';
    const l = SongEngine.weatherLabel(w.code);
    return l ? `${l.emoji} ${l.ko}${typeof w.temp === 'number' ? ` ${Math.round(w.temp)}°` : ''}` : '';
  }

  function tagText(id) {
    const t = typeof EVERYDAY_MAP !== 'undefined' ? EVERYDAY_MAP[id] : null;
    return t ? `${t.emoji} ${t.ko}` : '';
  }

  function cardHtml(e) {
    const mine = e.user_id === me();
    const name = mine ? ((AppState.profile && AppState.profile.name) || '나') : (tl.names[e.user_id] || '친구');
    const school = mine ? mySchoolLine() : (tl.schools[e.user_id] || '');
    const urls = (e.photos || []).map(p => tl.urls[p]).filter(Boolean);
    const loadingPhotos = (e.photos || []).length > 0 && !urls.length;
    const loc = e.location && (e.location.city || e.location.country);
    const meta = [loc ? `📍 ${esc(loc)}` : '', esc(weatherText(e.weather)), ...(e.tags || []).map(tagText).filter(Boolean).slice(0, 3).map(esc)].filter(Boolean);
    const track = e.now_playing || e.song;   // 직접 고른 노래가 먼저
    const likes = tl.likes[e.id] || [];
    const liked = likes.includes(me());
    const cc = tl.commentCounts[e.id] || 0;
    const open = tl.openComments.has(e.id);
    const dateNote = e.entry_date && e.created_at && e.entry_date !== e.created_at.slice(0, 10)
      ? ` · ${Number(e.entry_date.slice(5, 7))}월 ${Number(e.entry_date.slice(8, 10))}일 기록` : '';

    return `
      <article class="ft-card" data-entry="${esc(e.id)}">
        <header class="ft-card__head">
          <span class="ft-avatar${mine ? ' is-me' : ''}" aria-hidden="true">${esc(initial(name))}</span>
          <div class="ft-card__who">
            <strong>${esc(name)}${mine ? ' <em>나</em>' : ''}</strong>
            ${school ? `<span class="ft-card__school">🎓 ${esc(school)}</span>` : ''}
            <span>${esc(ago(e.created_at))}${esc(dateNote)}${mine && e.visibility !== 'friends' ? ' · 🔒 나만 보기' : ''}</span>
          </div>
          ${mine ? '' : `<button type="button" class="ft-more" data-report-entry="${esc(e.id)}" data-user="${esc(e.user_id)}" data-name="${esc(name)}" aria-label="신고">⋯</button>`}
        </header>
        ${loadingPhotos ? `<div class="ft-photos ft-photos--skeleton"></div>`
          : urls.length ? `<div class="ft-photos${urls.length > 1 ? ' is-multi' : ''}">${urls.map((u, i) =>
              `<img src="${esc(u)}" alt="${esc(e.title || `${name}의 사진`)} ${i + 1}/${urls.length}" loading="lazy" draggable="false">`).join('')}
              ${urls.length > 1 ? `<span class="ft-photos__count">1 / ${urls.length}</span>` : ''}</div>` : ''}
        ${e.title ? `<h3 class="ft-card__title">${esc(e.title)}</h3>` : ''}
        ${e.body ? `<p class="ft-card__body">${esc(e.body)}</p>` : ''}
        ${meta.length ? `<p class="ft-card__meta">${meta.join(' · ')}</p>` : ''}
        ${track ? `<p class="ft-card__song">🎵 ${esc(track.name)} · ${esc(track.artist)}</p>` : ''}
        <footer class="ft-card__actions">
          <button type="button" class="ft-act${liked ? ' is-on' : ''}" data-like="${esc(e.id)}" aria-pressed="${liked}">${liked ? '♥' : '♡'} <span>${likes.length || ''}</span></button>
          <button type="button" class="ft-act" data-comments="${esc(e.id)}" aria-expanded="${open}">💬 <span>${cc || ''}</span></button>
        </footer>
        <div class="ft-comments" data-comments-box="${esc(e.id)}"${open ? '' : ' hidden'}></div>
      </article>`;
  }

  function renderTimeline() {
    if (!tl.mount) return;
    if (!tl.entries.length) {
      tl.mount.innerHTML = `
        <section class="card card-pad ft-empty">
          <p class="ft-empty__title">아직 보여줄 기록이 없어요</p>
          <p class="ft-muted">기록을 남기고, 친구를 추가하면 이곳에서 함께 볼 수 있어요.</p>
          <button type="button" class="btn btn--primary" data-open-friends>친구 추가하기</button>
        </section>`;
      return;
    }
    // 열어 둔 댓글창·입력 중이던 글을 지키려고 카드만 다시 그리되 열린 상태는 유지한다
    const keepScroll = window.scrollY;
    tl.mount.innerHTML = tl.entries.map(cardHtml).join('')
      + (tl.hasMore ? `<button type="button" class="btn btn--ghost btn--block ft-more-btn" data-load-more>더 보기</button>` : '');
    tl.openComments.forEach(id => renderComments(id, { keepInput: true }));
    window.scrollTo(0, keepScroll);
  }

  /* ----------------------------------------------------------- 좋아요 · 댓글 */

  const commentCache = {};   // entry_id → [{id,user_id,author_name,body,created_at}]

  async function toggleLike(id) {
    const likes = tl.likes[id] || (tl.likes[id] = []);
    const i = likes.indexOf(me());
    const was = i >= 0;
    if (was) likes.splice(i, 1); else likes.push(me());
    updateActions(id);
    const res = was
      ? await supabaseClient.from('journal_likes').delete().eq('entry_id', id).eq('user_id', me())
      : await supabaseClient.from('journal_likes').insert({ entry_id: id });
    if (res.error) {
      // 서버가 거절하면(친구가 아니게 됨 등) 화면을 원래대로
      const j = likes.indexOf(me());
      if (was && j < 0) likes.push(me()); else if (!was && j >= 0) likes.splice(j, 1);
      updateActions(id);
      toast('좋아요를 반영하지 못했어요');
    }
  }

  function updateActions(id) {
    const card = tl.mount.querySelector(`[data-entry="${CSS.escape(id)}"]`);
    if (!card) return;
    const likes = tl.likes[id] || [];
    const liked = likes.includes(me());
    const btn = card.querySelector('[data-like]');
    btn.classList.toggle('is-on', liked);
    btn.setAttribute('aria-pressed', String(liked));
    btn.innerHTML = `${liked ? '♥' : '♡'} <span>${likes.length || ''}</span>`;
    const cc = tl.commentCounts[id] || 0;
    card.querySelector('[data-comments] span').textContent = cc || '';
  }

  async function renderComments(id, { keepInput } = {}) {
    const box = tl.mount.querySelector(`[data-comments-box="${CSS.escape(id)}"]`);
    if (!box) return;
    const entry = tl.entries.find(e => e.id === id);
    const prevText = keepInput ? ((box.querySelector('input[name=body]') || {}).value || '') : '';
    if (!commentCache[id]) {
      box.innerHTML = `<p class="ft-muted">불러오는 중…</p>`;
      const res = await supabaseClient.from('journal_comments')
        .select('id, user_id, author_name, body, created_at').eq('entry_id', id).order('created_at');
      if (res.error) { box.innerHTML = `<p class="ft-muted">댓글을 불러오지 못했어요.</p>`; return; }
      commentCache[id] = res.data || [];
      tl.commentCounts[id] = commentCache[id].length;
      updateActions(id);
    }
    const isOwner = entry && entry.user_id === me();
    box.innerHTML = `
      <ul class="ft-clist">
        ${commentCache[id].map(c => {
          const mineC = c.user_id === me();
          return `
          <li class="ft-comment" data-cid="${esc(c.id)}">
            <div class="ft-comment__top">
              <strong>${esc(c.author_name || '이름 없음')}</strong>
              <span>${esc(ago(c.created_at))}</span>
              ${mineC || isOwner ? `<button type="button" class="ft-link" data-del-comment="${esc(c.id)}" data-entry="${esc(id)}">삭제</button>` : ''}
              ${mineC ? '' : `<button type="button" class="ft-link" data-report-comment="${esc(c.id)}" data-user="${esc(c.user_id)}" data-name="${esc(c.author_name || '')}">신고</button>`}
            </div>
            <p>${esc(c.body)}</p>
          </li>`;
        }).join('') || '<li class="ft-muted">첫 댓글을 남겨 보세요</li>'}
      </ul>
      <form class="ft-cform" data-cform="${esc(id)}">
        <input type="text" name="body" class="ft-input" placeholder="댓글 달기" maxlength="500" autocomplete="off" value="${esc(prevText)}">
        <button type="submit" class="btn btn--primary btn--sm">등록</button>
      </form>`;
  }

  async function onCommentSubmit(e) {
    const form = e.target.closest('[data-cform]');
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.cform;
    const input = form.querySelector('input[name=body]');
    const body = input.value.trim();
    if (!body) return;
    const btn = form.querySelector('button');
    btn.disabled = true;
    const res = await supabaseClient.from('journal_comments')
      .insert({ entry_id: id, body })
      .select('id, user_id, author_name, body, created_at').single();
    btn.disabled = false;
    if (res.error) { toast('댓글을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    (commentCache[id] || (commentCache[id] = [])).push(res.data);
    tl.commentCounts[id] = commentCache[id].length;
    input.value = '';
    renderComments(id);
    updateActions(id);
  }

  async function onTimelineClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    // 미리보기에서는 무엇을 눌러도 로그인 안내로 이어진다
    if (tl.guest) { askLogin(); return; }
    if (t.dataset.like) { toggleLike(t.dataset.like); return; }
    if (t.dataset.comments !== undefined) {
      const id = t.dataset.comments;
      const box = tl.mount.querySelector(`[data-comments-box="${CSS.escape(id)}"]`);
      const open = box.hidden;
      box.hidden = !open;
      t.setAttribute('aria-expanded', String(open));
      if (open) { tl.openComments.add(id); renderComments(id); } else tl.openComments.delete(id);
      return;
    }
    if (t.dataset.delComment) {
      if (!window.confirm('이 댓글을 삭제할까요?')) return;
      const id = t.dataset.entry;
      const res = await supabaseClient.from('journal_comments').delete().eq('id', t.dataset.delComment);
      if (res.error) { toast('삭제하지 못했어요'); return; }
      commentCache[id] = (commentCache[id] || []).filter(c => c.id !== t.dataset.delComment);
      tl.commentCounts[id] = commentCache[id].length;
      renderComments(id); updateActions(id);
      return;
    }
    if (t.dataset.reportEntry) {
      openReport({ kind: 'entry', targetId: t.dataset.reportEntry, targetUser: t.dataset.user, name: t.dataset.name });
      return;
    }
    if (t.dataset.reportComment) {
      openReport({ kind: 'comment', targetId: t.dataset.reportComment, targetUser: t.dataset.user, name: t.dataset.name });
      return;
    }
    if (t.dataset.loadMore !== undefined) { t.disabled = true; await loadPage(); return; }
    if (t.dataset.openFriends !== undefined) openManager();
  }

  /**
   * 홈의 "친구들" 줄 — 친구가 공개한 최근 기록 중 사진이 있는 것. RLS가 친구의 공개 기록만 돌려주므로
   * 내 것(user_id = 나)만 빼면 된다. 이름·학교는 list_friends RPC로, 사진 주소는 서명 URL로 받는다.
   * 결과: { posts: [{ who, school, city, cap, url, info }] } — info는 확대 화면에 그대로 쓴다.
   */
  async function recentPosts(limit = 12) {
    if (!AppState.isAuthed || !me()) return { posts: [] };
    const [listRes, res] = await Promise.all([
      api.list(),
      supabaseClient.rpc('journal_feed')
        .select('id, user_id, entry_date, title, body, photos, location, song, now_playing, weather, created_at')
        .neq('user_id', me()).order('created_at', { ascending: false }).limit(limit)
    ]);
    if (res.error) return { posts: [] };
    const friends = {};
    if (listRes.ok) (listRes.data || []).filter(r => r.direction === 'friend').forEach(r => { friends[r.user_id] = r; });
    const rows = (res.data || []).filter(r => Array.isArray(r.photos) && r.photos.length && friends[r.user_id]);
    const urls = await AppState.signPhotoPaths(rows.map(r => r.photos[0]));
    const posts = rows.filter(r => urls[r.photos[0]]).map(r => {
      const f = friends[r.user_id];
      const entry = { date: r.entry_date, createdAt: r.created_at, title: r.title || '', body: r.body || '', location: r.location, weather: r.weather, song: r.song, nowPlaying: r.now_playing };
      const info = typeof DiaryArchive !== 'undefined' ? DiaryArchive.infoOf(entry) : { cap: entry.title, date: entry.date, place: null, weather: null, song: null };
      const school = f.school_name ? [f.school_name, f.school_city || f.school_country].filter(Boolean).join(' · ') : '';
      info.who = f.name; info.school = school;
      const loc = r.location || {};
      return { who: f.name, school, city: loc.city || loc.country || '', cap: entry.title || entry.body, url: urls[r.photos[0]], info };
    });
    return { posts };
  }

  /**
   * 기록하기 첫 화면의 "Friends Today" — 친구들이 오늘 올린 기록(사진·글) 전부, 최근 것부터.
   * 결과: { hasFriends, posts: [{ who, school, city, time, title, body, url, info }] }
   */
  async function todayFeed(limit = 30) {
    if (!AppState.isAuthed || !me()) return { hasFriends: false, posts: [] };
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const [listRes, res] = await Promise.all([
      api.list(),
      supabaseClient.rpc('journal_feed')
        .select('id, user_id, entry_date, title, body, photos, location, song, now_playing, weather, created_at')
        // 기록 날짜(entry_date)가 오늘인 글 — created_at 은 사진을 찍은 시각이라(옛 사진이면 몇 년 전) 오늘 올린 글도 빠졌다
        .neq('user_id', me()).eq('entry_date', `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`)
        .order('created_at', { ascending: false }).limit(limit)
    ]);
    const friends = {};
    if (listRes.ok) (listRes.data || []).filter(r => r.direction === 'friend').forEach(r => { friends[r.user_id] = r; });
    const hasFriends = Object.keys(friends).length > 0;
    if (res.error || !hasFriends) return { hasFriends, posts: [] };
    const hidden = hiddenEntries();
    const rows = (res.data || []).filter(r => friends[r.user_id] && !hidden.has(r.id));
    const urls = await AppState.signPhotoPaths([
      ...rows.filter(r => (r.photos || []).length).map(r => r.photos[0]),
      ...rows.map(r => friends[r.user_id].avatar_path)
    ]);
    const posts = rows.map(r => {
      const f = friends[r.user_id];
      const entry = { date: r.entry_date, createdAt: r.created_at, title: r.title || '', body: r.body || '', location: r.location, weather: r.weather, song: r.song, nowPlaying: r.now_playing };
      const info = typeof DiaryArchive !== 'undefined' ? DiaryArchive.infoOf(entry) : { cap: entry.title, date: entry.date };
      const school = f.school_name ? [f.school_name, f.school_city || f.school_country].filter(Boolean).join(' · ') : '';
      info.who = f.name; info.school = school;
      const loc = typeof placeEn === 'function' ? placeEn(r.location) : (r.location || {});
      return { id: r.id, userId: r.user_id, who: f.name, avatar: urls[f.avatar_path] || '', school, city: loc.city || loc.country || '', time: r.created_at, title: entry.title, body: entry.body,
        url: (r.photos || []).length ? (urls[r.photos[0]] || '') : '', info };
    });
    return { hasFriends, posts };
  }

  return { openManager, mountTimeline, reloadTimeline, refreshBadges, recentPosts, todayFeed, shareInvite, ensureTerms, report: openReport };
})();
