/**
 * 최소한의 모달 열기/닫기 헬퍼. scrim 클릭 · ESC · 닫기 버튼으로 닫힘.
 */
function openModal(scrimEl) {
  if (!scrimEl.classList.contains('is-open')) {
    lockPageScroll();
    // 같은 시트를 다시 열 때 지난번에 내려 둔 스크롤이 남지 않게 맨 위부터 보여준다
    scrimEl.querySelectorAll('.modal-panel').forEach(p => { p.scrollTop = 0; });
  }
  scrimEl.classList.add('is-open');
}

function closeModal(scrimEl) {
  if (scrimEl.classList.contains('is-open')) unlockPageScroll();
  scrimEl.classList.remove('is-open');
  const panel = scrimEl.querySelector('.modal-panel');
  if (panel) { panel.style.transition = ''; panel.style.transform = ''; }
}

/* 모달이 떠 있는 동안 뒤 화면이 같이 스크롤되지 않게 한다.
   body overflow:hidden 만으로는 아이폰(WKWebView)에서 뒤가 계속 밀렸다 —
   문서 루트도 막고, 시트 밖(어두운 배경)을 미는 손가락은 아예 받지 않는다.
   모달이 겹쳐 열릴 수 있어 몇 개가 열려 있는지 센다. */
let _scrollLocks = 0;
function lockPageScroll() {
  if (_scrollLocks++ > 0) return;
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  document.addEventListener('touchmove', _blockOutsideScroll, { passive: false });
}
function unlockPageScroll() {
  if (_scrollLocks === 0 || --_scrollLocks > 0) return;
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  document.removeEventListener('touchmove', _blockOutsideScroll);
}
function _blockOutsideScroll(e) {
  // 시트·필터 시트처럼 스스로 스크롤하는 판 안이면 그대로 둔다
  if (e.target.closest && e.target.closest('.modal-panel, .app-sheet__panel, [data-scroll-ok]')) return;
  if (e.cancelable) e.preventDefault();
}

/* 아래에서 올라온 시트를 위쪽을 잡고 끌어내려 닫는다.
   시트 내용이 맨 위까지 올라가 있을 때만 시작한다 — 중간에서 아래로 쓸면 그냥 내용 스크롤이다.
   scrim 에 한 번만 걸어 두면 안의 시트를 다시 그려도(innerHTML) 계속 된다. */
function wireSheetDrag(scrimEl) {
  let panel = null, startY = 0, startT = 0, dy = 0, dragging = false, armed = false;
  scrimEl.addEventListener('touchstart', (e) => {
    panel = e.target.closest('.modal-panel');
    if (!panel || !scrimEl.classList.contains('is-open') || e.touches.length !== 1) { armed = false; return; }
    armed = panel.scrollTop <= 0;
    dragging = false; dy = 0;
    startY = e.touches[0].clientY; startT = Date.now();
  }, { passive: true });
  scrimEl.addEventListener('touchmove', (e) => {
    if (!armed) return;
    const d = e.touches[0].clientY - startY;
    if (!dragging) {
      // 위로 밀면 평소처럼 내용 스크롤
      if (d < 0 || panel.scrollTop > 0) { armed = false; return; }
      if (d < 6) return;
      dragging = true;
      panel.style.transition = 'none';
    }
    dy = Math.max(0, d);
    panel.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!armed) return;
    armed = false;
    if (!dragging) return;
    dragging = false;
    const fast = dy > 40 && dy / Math.max(1, Date.now() - startT) > 0.6;
    panel.style.transition = '';
    if (dy > panel.offsetHeight * 0.22 || fast) {
      closeModal(scrimEl);
    } else {
      panel.style.transform = '';
    }
  };
  scrimEl.addEventListener('touchend', end);
  scrimEl.addEventListener('touchcancel', end);
}

function wireModalDismiss(scrimEl) {
  scrimEl.addEventListener('click', (e) => {
    if (e.target === scrimEl) closeModal(scrimEl);
  });
  wireModalCloseButtons(scrimEl);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && scrimEl.classList.contains('is-open')) closeModal(scrimEl);
  });
}

/** scrim의 innerHTML을 다시 그린 뒤(close 버튼이 새 노드가 된 경우) 다시 호출 */
function wireModalCloseButtons(scrimEl) {
  scrimEl.querySelectorAll('[data-modal-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(scrimEl));
  });
}

function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

/**
 * 긴 설명 글에 줄바꿈을 넣는다(app_ui.md: 문장·절이 이어지면 줄을 바꾼다).
 * 데이터에서 온 긴 문장은 " · ", "; ", ") (" 로 이어 붙어 있는 경우가 많아 그 자리에서 끊는다.
 * HTML이 들어 있지 않은 평문에만 쓴다.
 */
function readableText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\s+·\s+/g, '<br>')
    .replace(/;\s+/g, ';<br>')
    .replace(/\)\s+\(/g, ')<br>(')
    .replace(/(?<=[가-힣])\.\s+/g, '.<br>');   // 한국어 문장 끝만(Univ. of 같은 약어는 그대로)
}

/**
 * iOS 키보드에 입력칸이 가리지 않게 — 화면 전체를 덮는 고정 레이어(Talky 질문 상세, 바텀시트)는
 * 키보드가 올라와도 높이가 그대로라 맨 아래 입력칸(답변 쓰기 등)이 키보드 뒤로 숨는다.
 * 키보드가 열리면 보이는 영역(visualViewport)의 높이·위치를 CSS 변수로 넘기고
 * <html>에 is-kb-open을 붙인다. 레이어는 그 값으로 줄어든다(app.css · consult.css).
 */
(function trackKeyboardViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  // 앱에서는 키보드 플러그인이 웹뷰 자체를 줄인다(아래 trackNativeKeyboard). 여기까지 같이 움직이면
  // 웹뷰가 줄어드는 동안 innerHeight·visualViewport 값이 잠깐 어긋나 is-kb-open이 켜졌다 꺼지고,
  // 질문 상세·팝업 높이가 두 번 바뀌며 화면이 깨지고 버벅였다(2026-12-07). 웹(사파리)에서만 쓴다.
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) return;
  const root = document.documentElement;
  let raf = 0;
  const update = () => {
    raf = 0;
    const open = window.innerHeight - vv.height > 120;
    root.classList.toggle('is-kb-open', open);
    if (open) {
      root.style.setProperty('--kb-vh', `${Math.round(vv.height)}px`);
      root.style.setProperty('--kb-top', `${Math.round(vv.offsetTop)}px`);
    } else {
      root.style.removeProperty('--kb-vh');
      root.style.removeProperty('--kb-top');
    }
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
})();

/**
 * 앱(iOS): @capacitor/keyboard가 키보드 높이만큼 웹뷰를 줄인다(capacitor.config.json resize: native).
 * 웹뷰가 줄면 화면 아래 고정 탭바가 키보드 바로 위로 올라오니, 키보드가 떠 있는 동안 <html>에 kb-up을 붙여 숨긴다.
 */
(function trackNativeKeyboard() {
  const K = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Keyboard;
  if (!K || !K.addListener) return;
  const root = document.documentElement;
  K.addListener('keyboardWillShow', () => root.classList.add('kb-up'));
  K.addListener('keyboardWillHide', () => root.classList.remove('kb-up'));
})();

/* 다른 화면으로 넘어가면 맨 위에서 시작한다 — 뒤로 가기로 돌아와도 예전 스크롤 자리를 되살리지 않는다 */
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('pageshow', () => { if (!location.hash) window.scrollTo(0, 0); });
