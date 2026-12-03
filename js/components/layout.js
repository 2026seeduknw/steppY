/**
 * 앱 셸 렌더러 — 상단 앱바 + 하단 탭바.
 *
 * 웹 버전(App/responsive)의 상단 가로 내비게이션 대신, 이 브랜치는 네이티브 앱
 * 관습을 따른다: 화면 전환은 하단 탭바가 담당하고, 상단은 현재 화면의 제목과
 * 프로필만 얹는 얇은 바가 된다.
 *
 * 기존 페이지 HTML을 고치지 않기 위해 마운트 지점을 그대로 재사용한다.
 *   #app-nav      → 상단 앱바
 *   #mentor-float → 하단 탭바 (웹 버전의 플로팅 멘토 버튼 자리. 멘토가 탭이 됐다 —
 *   국가별 후기는 별도 탭이 아니라 멘토 화면 안의 세그먼티드 토글로 합쳐졌다)
 * 덕분에 각 페이지 컨트롤러(js/home.js 등)와 렌더 타깃 ID는 전혀 건드리지 않는다.
 */

const TAB_ICONS = {
  home: '<path d="M3 10.6 12 3.2l9 7.4V20a1 1 0 0 1-1 1h-4.6v-5.8H8.6V21H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="6.6"/><path d="m20.4 20.4-4.1-4.1"/>',
  credits: '<path d="M6.2 2.8h8l4 4v14.4h-12z"/><path d="m9.3 13.2 1.9 1.9 3.8-3.8"/>',
  saved: '<path d="M6.6 3.6h10.8a1 1 0 0 1 1 1v16l-6.4-4.2-6.400 4.200v-16a1 1 0 0 1 1-1z"/>',
  journal: '<path d="M5.4 3.4h9.2l4 4v13.2H5.4z"/><path d="M8.7 11.4h6.6M8.7 15.1h4.4"/>',
  consult: '<path d="M4 5.2h16v10.4H9.4L4 19.8z"/>'
};

// 웹 버전은 상단 4개 + 플로팅 멘토였다. 앱에서는 멘토를 탭으로 끌어올렸다.
// (캘린더는 제거 — 할 일 추가는 홈/준비하기의 "오늘의 할 일" 카드로 옮겼다)
const APP_TABS = [
  { key: 'home', label: '홈', href: 'home.html' },
  { key: 'search', label: '학교 찾기', href: 'search.html' },
  { key: 'credits', label: '학점 인정', href: 'credits.html' },
  // 내 저장 — 찜한 학교 비교표와 D-Day 체크리스트. 학교를 고르는 동안에도, 확정한 뒤에도 쓴다.
  { key: 'saved', label: '내 저장', href: 'saved.html' },
  { key: 'journal', label: '기록하기', href: 'journal.html' },
  { key: 'consult', label: '멘토', href: 'consult.html' }
];

const PAGE_TITLES = {
  home: '홈',
  search: '학교 찾기',
  prepare: '교환 준비하기',
  credits: '학점 인정',
  saved: '내 저장',
  journal: '기록하기',
  consult: 'Talky'
};

/**
 * 지금 어느 단계인가에 따라 하단 탭 네 개가 통째로 바뀐다.
 *
 *   exploring — 학교를 아직 확정하지 않았다(로그인 전 포함). 고르는 데 필요한 화면.
 *   confirmed — 갈 학교를 정했고 아직 출국 전. 학교 찾기는 끝났고 기록이 시작된다.
 *   abroad    — 출국일이 지났다. 기록이 첫 자리로 오고, 준비하기(홈) 탭은 빠진다.
 *   returned  — 귀국일이 지났다. 귀국신고 → 경험보고서 → 성적표 → 학점인정이 남아 있어서
 *               학점 인정 탭이 첫 자리로 온다(그 화면 맨 위에 귀국 후 할 일이 뜬다).
 *
 * 내 저장은 멘토 앞에 둔다. (교환보고서·국가별 후기·옛 전공 매칭 화면은 2026-12-03에 지웠다)
 * (departure.js가 layout.js보다 먼저 실려 있다. 혹시 없으면 출국 전으로 본다)
 */
const TABS_BY_STAGE = {
  // 내 저장(PICKS) — 지망·찜한 학교를 나란히 견주는 화면. 멘토 바로 앞에 둔다
  exploring: ['home', 'search', 'credits', 'saved', 'consult'],
  // 학교를 확정한 뒤에는 지망 비교(PICKS)가 필요 없어서 그 자리에 기록하기를 둔다
  confirmed: ['home', 'credits', 'journal', 'consult'],
  abroad: ['journal', 'saved', 'consult', 'credits'],
  returned: ['credits', 'journal', 'saved', 'consult']
};

function journeyStage() {
  if (!AppState.getConfirmedSchool()) return 'exploring';
  if (typeof hasReturned === 'function' && hasReturned()) return 'returned';
  return (typeof hasDeparted === 'function' && hasDeparted()) ? 'abroad' : 'confirmed';
}

/**
 * 예상 출국일 입력 창.
 *
 * 학교를 확정했는데 출국일이 없으면 화면을 덮고 이것부터 받는다 — 탭 구성도, 기록의
 * Day 수도, 준비 일정도 이 날짜를 기준으로 갈린다. 가볍게 받으려고 출국일 하나만 묻고
 * 귀국일은 학기 기준으로 채운다. 이때는 닫을 수 없다(바깥을 눌러도, ESC도).
 * 계정 시트의 '출국일 변경'으로 다시 열면 닫을 수 있고 귀국일까지 고칠 수 있다.
 */
function openDepartureGate({ dismissible = false } = {}) {
  if (document.getElementById('departureGate')) return;
  const range = AppState.getProgramRange();
  const guess = guessProgramRange();
  const school = AppState.getConfirmedSchool();
  const name = school ? (school.nameKo || school.name) : '';

  const gate = document.createElement('div');
  gate.id = 'departureGate';
  gate.className = 'departure-gate';
  gate.innerHTML = `
    <div class="departure-gate__panel" role="dialog" aria-modal="true" aria-label="예상 출국일">
      ${dismissible ? '<button type="button" class="modal-close" data-gate-close aria-label="닫기">✕</button>' : ''}
      <h2 class="departure-gate__title">${dismissible ? '출국일 변경' : '언제쯤 출국하세요?'}</h2>
      <p class="departure-gate__desc">${dismissible
        ? '날짜를 바꾸면 남은 날과 탭 구성이 그 날짜에 맞춰 바뀌어요.'
        : `${name ? `${name} ` : ''}${OIA.beforePlacement(AppState.profile) ? '기준으로 미리 준비해봐요!' : '배정을 축하해요!'}<br>예상 출국일만 알려주세요.<br>정확하지 않아도 되고, 나중에 바꿀 수 있어요.`}</p>
      <label class="departure-gate__field">예상 출국일
        <input type="date" id="gateStart" value="${range ? range.start : guess.start}">
      </label>
      ${dismissible ? `
      <label class="departure-gate__field">귀국일
        <input type="date" id="gateEnd" value="${range ? range.end : guess.end}">
      </label>` : ''}
      <button type="button" class="btn btn--accent btn--block" id="gateSave">저장</button>
    </div>`;
  document.body.appendChild(gate);
  document.body.classList.add('is-sheet-open');

  const close = () => { gate.remove(); document.body.classList.remove('is-sheet-open'); };
  if (dismissible) {
    gate.addEventListener('click', e => { if (e.target === gate || e.target.closest('[data-gate-close]')) close(); });
  }
  gate.querySelector('#gateSave').addEventListener('click', () => {
    const start = gate.querySelector('#gateStart').value;
    if (!start) { showToast('출국일을 골라 주세요'); return; }
    const endInput = gate.querySelector('#gateEnd');
    let end = endInput ? endInput.value : (guess.end > start ? guess.end : '');
    if (!end) {
      // 학기 기준 귀국일이 출국일보다 앞서면 한 학기(약 16주)를 더해 둔다
      const d = new Date(`${start}T00:00:00`); d.setDate(d.getDate() + 112);
      end = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (start > end) { showToast('출국일이 귀국일보다 늦을 수 없어요'); return; }
    AppState.setProgramRange(start, end);
    close();
    // 탭 구성·남은 날·기록 화면이 모두 이 날짜를 본다 — 한꺼번에 다시 그리게 한다
    document.dispatchEvent(new CustomEvent('MOCK:updated'));
  });
}

/** 확정했는데 출국일이 없으면 입력 창을 띄운다. 서버 상태가 오기 전에는 판단하지 않는다. */
function ensureDepartureDate() {
  if (!AppState._hydrated || typeof guessProgramRange !== 'function') return;
  if (AppState.getConfirmedSchool() && !AppState.getProgramRange()) openDepartureGate();
}

/** 학교를 확정하면 "홈" 탭의 라벨·목적지가 교환 준비하기로 통째로 바뀐다. */
function homeSlot() {
  const confirmed = !!AppState.getConfirmedSchool();
  return {
    href: confirmed ? 'prepare.html' : 'home.html',
    label: confirmed ? '준비하기' : '홈'
  };
}

/**
 * 약관·방침 변경 공지 — 이용약관 제3조: 바뀌는 날 7일 전부터 서비스 안에 알린다.
 * 앱바 바로 아래에 한 줄로 띄우고, 닫으면 이 버전 공지는 다시 띄우지 않는다(기기 저장소).
 * SHOW_UNTIL 이 지나면 저절로 사라진다. 다음 개정 때는 VERSION·문구·날짜만 바꾸면 된다.
 */
const LEGAL_NOTICE = {
  VERSION: '1.2',
  SHOW_UNTIL: '2026-12-31',
  TEXT: '이용약관·개인정보처리방침이 12월 10일부터 바뀌어요 — 광고 없음, 기록의 도시는 나만 보기, 날씨는 서버를 거쳐 조회',
  KEY: 'steppy:legal-notice-seen'
};
function showLegalNotice(mount) {
  if (!mount || document.getElementById('legalNotice')) return;
  const today = new Date().toISOString().slice(0, 10);
  if (today > LEGAL_NOTICE.SHOW_UNTIL) return;
  try { if (localStorage.getItem(LEGAL_NOTICE.KEY) === LEGAL_NOTICE.VERSION) return; } catch (e) { /* 사생활 모드 — 그냥 보여준다 */ }
  const bar = document.createElement('div');
  bar.id = 'legalNotice';
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'display:flex;align-items:center;gap:8px;margin:8px 0 4px;padding:8px 10px 8px 12px;border-radius:var(--radius-md,10px);background:rgba(30,42,58,0.06);color:var(--ink-700,#3D4A5C);font-size:12px;line-height:1.45;';
  bar.innerHTML = `<span style="flex:1">${LEGAL_NOTICE.TEXT} · <a href="terms.html" style="color:inherit;text-decoration:underline">약관</a> · <a href="privacy.html" style="color:inherit;text-decoration:underline">방침</a></span>
    <button type="button" aria-label="공지 닫기" style="border:0;background:none;color:inherit;font-size:16px;line-height:1;padding:2px 4px;cursor:pointer">×</button>`;
  bar.querySelector('button').addEventListener('click', () => {
    try { localStorage.setItem(LEGAL_NOTICE.KEY, LEGAL_NOTICE.VERSION); } catch (e) { /* 사생활 모드 */ }
    bar.remove();
  });
  // 앱바는 페이지 위에 떠 있어서(sticky) 바로 뒤에 두면 가려진다 — 본문(.page-shell) 맨 위에 넣는다
  const shell = document.querySelector('.page-shell');
  if (shell) shell.insertAdjacentElement('afterbegin', bar); else mount.insertAdjacentElement('afterend', bar);
}

function renderAppBar(activeKey) {
  const mount = document.getElementById('app-nav');
  if (!mount) return;
  const authed = typeof Auth !== 'undefined' && Auth.isAuthed;
  // 로그인 전후 같은 사람 아이콘을 쓴다. 이니셜은 이름이 두 글자를 넘거나 영문이면
  // 원 안에서 깨지고, 어차피 자기 계정이라 누구인지 글자로 알려줄 필요가 없다.
  const personIcon = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="8.4" r="3.6"/><path d="M4.8 20.2a7.2 7.2 0 0 1 14.4 0"/>
    </svg>`;

  // 좌 · 중앙 · 우 세 칸. 좌우 칸의 폭이 같아야 가운데 제목이 실제로 가운데 온다.
  // 오른쪽은 비어 있지만 자리를 남겨둔다 — 없애면 제목이 오른쪽으로 밀린다.
  // 큰 영어 제목(CREDITS 등)은 이 줄 아래 페이지 안에 왼쪽 정렬로 둔다(.v2-head)
  mount.innerHTML = `
    <div class="appbar__slot">
      ${authed
        ? `<button type="button" class="appbar__avatar" id="appbarAccount" aria-haspopup="dialog" aria-label="계정">${personIcon}</button>`
        : `<a class="appbar__avatar appbar__avatar--guest" href="auth.html" aria-label="로그인">${personIcon}</a>`}
    </div>

    <div class="appbar__center">
      <h1 class="appbar__title">${PAGE_TITLES[activeKey] || 'steppY'}</h1>
      <a class="appbar__brand" href="index.html" aria-label="steppY 소개 화면으로">steppY</a>
    </div>

    <!-- 오른쪽 칸 — 예전 크레딧·요금제 자리. 크레딧을 없애서 비워 두되, 제목이 가운데에 오도록 칸은 남긴다 -->
    <div class="appbar__slot"></div>
  `;
  showLegalNotice(mount);

  const account = document.getElementById('appbarAccount');
  if (account) account.addEventListener('click', openAccountSheet);

  // 오른쪽 칸 — 내 크레딧과 요금제. 예전에는 홈에서만 보였다(home.js 가 꽂았다).
  // 어느 화면에서든 남은 크레딧이 보여야 해서 앱바가 직접 그린다. 누르면 결제창.
  const wallet = document.getElementById('appbarWallet');
  if (wallet) wallet.addEventListener('click', () => {
    if (typeof openPaywall === 'function') openPaywall({ reason: 'menu' });
  });
  updateAppBarWallet();
}

function updateAppBarWallet() {
  const btn = document.getElementById('appbarWallet');
  if (!btn || typeof AppState === 'undefined') return;
  document.getElementById('appbarWalletCredits').textContent = AppState.getCredits().toLocaleString('ko-KR');
  const premium = AppState.isPremium();
  btn.classList.toggle('is-premium', premium);
  document.getElementById('appbarWalletPlan').textContent = premium ? '프리미엄' : '일반';
}
// 크레딧을 쓰거나 충전하면, 그리고 프로필·데이터가 뒤늦게 도착하면 숫자를 다시 읽는다.
['credits:changed', 'profile:updated', 'MOCK:updated'].forEach((ev) => document.addEventListener(ev, updateAppBarWallet));

/**
 * 계정 시트 — 로그인한 이메일 확인, 로그아웃, 회원 탈퇴.
 * 로그아웃하면 AppState가 'auth:changed'를 받아 게스트 상태로 다시 읽는다.
 *
 * 탈퇴가 왜 여기 있나
 *   App Store 심사 가이드라인 5.1.1(v) — 앱에서 계정을 만들 수 있으면 앱에서
 *   지울 수도 있어야 한다. 웹으로 보내거나 메일로 요청하게 하면 리젝이다.
 *   계정을 관리하는 화면이 이 시트뿐이라 로그아웃 바로 아래에 둔다.
 */
function openAccountSheet() {
  document.querySelectorAll('.app-sheet--account').forEach(el => el.remove());

  const sheet = document.createElement('div');
  sheet.className = 'app-sheet app-sheet--account';
  sheet.innerHTML = `
    <div class="app-sheet__scrim" data-close></div>
    <div class="app-sheet__panel" role="dialog" aria-modal="true" aria-label="계정">
      <div class="app-sheet__grip" data-close></div>
      <div class="app-sheet__body">
        <div class="account-sheet">
          <p class="account-sheet__label">로그인 계정</p>
          <p class="account-sheet__email">${Auth.email || ''}</p>
          <section class="card card-pad account-sheet__profile" id="accountProfileCard"></section>
          ${AppState.getConfirmedSchool() && typeof guessProgramRange === 'function' ? `
          <button type="button" class="btn btn--ghost btn--block account-sheet__departure" id="changeDepartureBtn">출국일 변경</button>` : ''}
          <button type="button" class="btn btn--ghost btn--block" id="signOutBtn">로그아웃</button>

          <!-- 선택 동의 — 언제든 바꿀 수 있어야 한다(위치정보법 제24조, 개인정보 보호법 제37조) -->
          <div class="account-sheet__loc">
            <span>위치정보 이용 동의 <b data-consent-state="location"></b></span>
            <button type="button" class="btn btn--text" data-consent-toggle="location"></button>
          </div>

          <p class="account-sheet__legal"><a href="terms.html">이용약관</a> · <a href="privacy.html">개인정보처리방침</a></p>

          <div class="account-danger">
            <button type="button" class="btn btn--text account-danger__open" id="deleteAccountOpen">회원 탈퇴</button>

            <div class="account-danger__panel" id="deleteAccountPanel" hidden>
              <p class="account-danger__title">계정을 지우면 되돌릴 수 없어요</p>
              <ul class="account-danger__list">
                <li>남긴 기록과 사진</li>
                <li>희망대학표 · 배정(준비 중인) 학교 · 즐겨찾기</li>
                <li>학점·어학 성적, 교환 시기 같은 기본 정보</li>
                <li>준비 체크리스트에서 직접 추가한 할 일</li>
              </ul>
              <p class="account-danger__note"><strong>Talky에 쓴 질문·답변은 지워지지 않고 이름 없이 남아요.</strong><br>지우고 싶으면 탈퇴 전에 각 글에서 직접 삭제해 주세요.</p>
              <p class="account-danger__note">같은 메일로 다시 가입할 수는 있지만, 기록은 다시 복구할 수 없어요.</p>
              <div class="account-danger__actions">
                <button type="button" class="btn btn--ghost btn--sm" id="deleteAccountCancel">그만두기</button>
                <button type="button" class="btn btn--danger btn--sm" id="deleteAccountConfirm">네, 계정을 지울게요</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(sheet);

  // 기본 정보(GPA·어학·교환시기·학과) 수정은 여기서 한다. 홈 화면에서 뺐다.
  // 프로필 카드 컴포넌트를 안 불러온 화면에서는 조용히 건너뛴다.
  if (typeof renderProfileCard === 'function') {
    renderProfileCard(sheet.querySelector('#accountProfileCard'));
  } else {
    sheet.querySelector('#accountProfileCard').remove();
  }
  // 삽입 직후 바로 is-open을 주면 transition 시작 상태가 없어 슬라이드가 생략된다
  requestAnimationFrame(() => sheet.classList.add('is-open'));
  document.body.classList.add('is-sheet-open');

  const close = () => {
    sheet.classList.remove('is-open');
    document.body.classList.remove('is-sheet-open');
    setTimeout(() => sheet.remove(), 300);
  };
  sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  const walletBtn = sheet.querySelector('#accountWalletBtn');
  if (walletBtn) walletBtn.addEventListener('click', () => { close(); openPaywall({ reason: 'menu' }); });
  const departureBtn = sheet.querySelector('#changeDepartureBtn');
  if (departureBtn) departureBtn.addEventListener('click', () => { close(); openDepartureGate({ dismissible: true }); });
  const CONSENT = {
    location: { get: () => AppState.locationConsent(), set: (v) => AppState.setLocationConsent(v),
      off: '위치정보 이용 동의를 철회했어요. 기록에 붙은 도시·나라도 지웠어요.', on: '위치정보 이용에 동의했어요' }
  };
  const drawConsent = (kind) => {
    const on = CONSENT[kind].get() === 'yes';
    sheet.querySelector(`[data-consent-state="${kind}"]`).textContent = on ? '동의함' : '동의 안 함';
    sheet.querySelector(`[data-consent-toggle="${kind}"]`).textContent = on ? '철회' : '동의';
  };
  Object.keys(CONSENT).forEach(kind => {
    drawConsent(kind);
    sheet.querySelector(`[data-consent-toggle="${kind}"]`).addEventListener('click', () => {
      const on = CONSENT[kind].get() === 'yes';
      CONSENT[kind].set(on ? 'no' : 'yes');
      drawConsent(kind);
      showToast(on ? CONSENT[kind].off : CONSENT[kind].on);
    });
  });

  sheet.querySelector('#signOutBtn').addEventListener('click', async () => {
    await Auth.signOut();
    close();
    location.replace('home.html');
  });

  // 탈퇴는 두 번 눌러야 실행된다. 무엇이 사라지는지 먼저 보여주고, 그 화면에서
  // 다시 한 번 눌러야 한다 — 로그아웃 옆에서 한 번에 지워지면 안 되는 동작이다.
  const openBtn = sheet.querySelector('#deleteAccountOpen');
  const panel = sheet.querySelector('#deleteAccountPanel');
  const confirmBtn = sheet.querySelector('#deleteAccountConfirm');

  openBtn.addEventListener('click', () => {
    panel.hidden = false;
    openBtn.hidden = true;
    confirmBtn.focus();
  });
  sheet.querySelector('#deleteAccountCancel').addEventListener('click', () => {
    panel.hidden = true;
    openBtn.hidden = false;
  });
  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = '지우는 중…';
    try {
      await Auth.deleteAccount();
    } catch (err) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = '네, 계정을 지울게요';
      showToast('계정을 지우지 못했어요. 잠시 후 다시 시도해 주세요.');
      return;
    }
    close();
    // 로컬 상태까지 확실히 비우려면 되돌아가기가 아니라 새로 여는 편이 안전하다.
    location.replace('index.html');
  });
}

function renderTabBar(activeKey) {
  const mount = document.getElementById('mentor-float');
  if (!mount) return;
  const slot = homeSlot();
  // 서버 상태가 오기 전에는 게스트 기준으로 탭 구성이 다르게 계산돼서 눈에 띄게 바뀐다.
  // 자리는 잡아두되 하이드레이션이 끝나기 전에는 숨긴다.
  const pending = !AppState._hydrated;
  const order = TABS_BY_STAGE[journeyStage()];
  const tabs = order
    // 후기·질문 데이터가 준비되지 않은 출시 빌드에서는 멘토 탭을 뺀다(js/release-flags.js)
    .filter(key => key !== 'consult' || RELEASE.mentorStep)
    .map(key => APP_TABS.find(tab => tab.key === key));
  mount.innerHTML = `
    <nav class="tabbar${pending ? ' tabbar--pending' : ''}" role="navigation" aria-label="주요 화면">
      ${tabs.map(tab => {
        const isHomeSlot = tab.key === 'home';
        const href = isHomeSlot ? slot.href : tab.href;
        const label = isHomeSlot ? slot.label : tab.label;
        // 교환 준비하기는 홈 탭 자리에서 열린다
        const isActive = activeKey === tab.key
          || (isHomeSlot && activeKey === 'prepare');
        // 라벨은 화면에 쓰지 않는다(아이콘만). 이름은 aria-label로만 남겨
        // 스크린리더와 접근성 검사에서는 계속 읽히게 한다.
        return `
          <a class="tabbar__item${isActive ? ' is-active' : ''}" href="${href}"
             aria-label="${label}"${isActive ? ' aria-current="page"' : ''}>
            <svg class="tabbar__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${TAB_ICONS[tab.key]}
            </svg>
          </a>`;
      }).join('')}
    </nav>
  `;
}

/**
 * 학교 찾기 화면의 필터 사이드바를 바텀시트로 옮긴다.
 *
 * 필터 그룹의 컨테이너 id(countryFilters 등)는 그대로 둔 채 .filter-panel 엘리먼트만
 * 통째로 이동시키므로, js/search.js는 자기 렌더 타깃이 옮겨진 걸 알 필요가 없다.
 */
function mountFilterSheet() {
  const panel = document.querySelector('.filter-panel');
  const toolbar = document.querySelector('.search-toolbar');
  if (!panel || !toolbar) return;

  const sheet = document.createElement('div');
  sheet.className = 'app-sheet';
  sheet.innerHTML = `
    <div class="app-sheet__scrim" data-close></div>
    <div class="app-sheet__panel" role="dialog" aria-modal="true" aria-label="검색 필터">
      <div class="app-sheet__grip" data-close></div>
      <div class="app-sheet__head">
        <h2>필터</h2>
        <button type="button" class="app-sheet__done" data-close>완료</button>
      </div>
      <div class="app-sheet__body"></div>
    </div>
  `;
  sheet.querySelector('.app-sheet__body').appendChild(panel);
  // '초기화'는 시트 머리(필터 제목 옆)로 옮긴다 — 필터 목록 위에 한 줄을 따로 쓰지 않게.
  // 요소를 그대로 옮기므로 search.js 가 단 클릭 처리도 그대로 따라온다.
  const reset = panel.querySelector('#resetFilters');
  if (reset) {
    const titleRow = panel.querySelector('.section-title');
    sheet.querySelector('.app-sheet__head h2').insertAdjacentElement('afterend', reset);
    if (titleRow) titleRow.remove();
  }
  document.body.appendChild(sheet);

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'filter-trigger';
  trigger.innerHTML = `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
         stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <path d="M4 6h16M7 12h10M10 18h4"/>
    </svg>
    <span>필터</span>`;
  toolbar.appendChild(trigger);

  const open = () => { sheet.classList.add('is-open'); document.body.classList.add('is-sheet-open'); };
  const close = () => { sheet.classList.remove('is-open'); document.body.classList.remove('is-sheet-open'); };
  trigger.addEventListener('click', open);
  sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (!page) return;
  // OAuth 실패는 redirectTo로 지정한 화면(home.html)으로 돌아온다. 그냥 두면
  // 아무 안내 없이 비로그인 상태의 홈이 떠서 사용자가 이유를 알 수 없다.
  Auth.init().then(() => {
    if (Auth.redirectError) {
      if (typeof showToast === 'function') showToast(Auth.message({ message: Auth.redirectError }));
      Auth.redirectError = null;
    }
  });
  renderAppBar(page);
  renderTabBar(page);
  if (page === 'search') mountFilterSheet();
});

/**
 * 홈(home.html)으로 들어왔을 때 보여줄 첫 화면을 기억해 둔다 — home.html <head>가 이 값을 읽고
 * 홈을 그리기 전에 바로 넘긴다(js/home.js redirectIfConfirmed 와 같은 판단).
 * 서버 값을 받은 뒤(_hydrated)에만 적는다. 학교 확정 취소·로그아웃 때는 지운다.
 */
const ENTRY_ROUTE_KEY = 'steppy_entry_route';
function rememberEntryRoute() {
  if (!AppState._hydrated) return;
  let route = '';
  if (AppState.isAuthed && AppState.load().confirmedSchoolId) {
    route = (typeof hasReturned === 'function' && hasReturned()) ? 'credits'
      : (typeof hasDeparted === 'function' && hasDeparted()) ? 'journal' : 'prepare';
  }
  try {
    if (route) localStorage.setItem(ENTRY_ROUTE_KEY, JSON.stringify({ uid: Auth.userId, route }));
    else localStorage.removeItem(ENTRY_ROUTE_KEY);
  } catch (e) { /* 사생활 모드 */ }
}

// Supabase 응답이 도착해야 getConfirmedSchool()이 정확해진다 — 홈 탭의 목적지가
// prepare.html로 바뀌어야 하는 경우가 있어 데이터 갱신 후 탭바만 다시 그린다.
document.addEventListener('MOCK:updated', () => {
  const page = document.body.dataset.page;
  if (!page) return;

  // 첫 로그인이면 기본 정보(학과·학점·이수 학기·지원 전형·백분위)부터 받는다.
  // 학교 찾기에 있던 "내 지원 자격" 카드를 없앤 대신이다. "나중에"를 눌러도
  // onboarded_at이 찍히므로 다시 튕기지 않는다. 이미 학과·학점을 넣은 옛 가입자는 보내지 않는다.
  if (AppState.isAuthed && AppState._hydrated && !['onboarding', 'auth', 'privacy', 'invite'].includes(page)) {
    const prof = AppState.profile || {};
    if (!AppState.load().onboardedAt && !(prof.major && prof.gpa)) {
      location.replace('onboarding.html');
      return;
    }
  }

  rememberEntryRoute();

  // 프로필 이름(아바타 이니셜)과 확정 여부(홈 탭 목적지)가 하이드레이션 후에
  // 확정되므로 앱바와 탭바를 함께 다시 그린다.
  renderAppBar(page);
  renderTabBar(page);
  ensureDepartureDate();
});

// 로그인/로그아웃 직후에는 아직 서버 상태를 못 받았어도 앱바 표시는 즉시 바꾼다.
document.addEventListener('auth:changed', () => {
  const page = document.body.dataset.page;
  if (page) renderAppBar(page);
});
