/**
 * Talky(옛 이름 Mentor's Step) — 공개 질문·답변 게시판.
 *
 * 질문·답변은 누구나(비로그인 포함) 읽을 수 있고, 올리려면 로그인이 필요하다.
 * 이름·이메일은 어디에도 표시하지 않는다 — 소수 인원만 가는 학교의 질문이면
 * "이 질문 = 누구"로 짐작될 수 있어서, 학교 태그(선택)와 별개로 작성자 표시
 * 자체를 아예 없앴다(질문·답변 둘 다).
 *
 * 크레딧이 걸린 두 동작(질문 등록 -10 / 답변 등록 +10)은 클라이언트에서 계산하지
 * 않는다 — supabase/mentor_step.sql의 ask_question/submit_answer RPC가 서버에서
 * 원자적으로 처리하고, js/state.js(AppState.askQuestion/submitAnswer)가 그 결과를
 * 받아서만 화면을 바꾼다.
 *
 * 학교별 "관련 후기"는 예전 챗봇(키워드 매칭, js/review-topics.js)의 로직을 그대로
 * 재사용해 질문 상세 보조 패널로 보여준다 — 학교를 지정한 질문에서만 뜬다.
 */
(function () {
  AppState.load();


  const state = { region: null, country: '', onlyFavorite: false };

  const listEl = document.getElementById('mentorList');
  const countryFilterMount = document.getElementById('mentorCountryFilter');
  const favToggle = document.getElementById('mentorFavToggle');
  const creditWrap = document.getElementById('mentorCredit');
  const creditNum = document.getElementById('mentorCreditNum');
  const askOpenBtn = document.getElementById('askOpenBtn');
  const pinsEl = document.getElementById('mentorPins');
  const panelEl = document.getElementById('mentorQaPanel');
  const ledeEl = document.getElementById('mentorLede');

  /**
   * 비로그인은 게시판을 통째로 잠근다 — 질문·답변·고정 글 모두 로그인해야 보인다.
   * 세션 확인은 비동기(Auth.init)라서, 끝나기 전에는 화면을 가려 둔다. 안 그러면
   * 로그인한 사람에게도 잠금 화면이 잠깐 번쩍인다. (서버 쪽 잠금은
   * supabase/mentor_lock_guests.sql — 화면만 가리면 API로는 여전히 읽힌다.)
   */
  function showGuestLock() {
    // 블러 뒤에 깔리는 건 진짜 글이 아니라 모양만 같은 예시다 — 서버를 잠가도 같은 화면이 나온다.
    const row = (flag, country, title, count, meta) => questionCardHtml({ flag, country, title, count, meta });
    panelEl.innerHTML = `
      <div class="mentor-preview">
        <div class="mentor-preview__blur" aria-hidden="true" inert>
          <div class="m2-ask"><span class="m2-ask__in">궁금한 걸 물어보세요</span><span class="m2-ask__btn">✎ 질문</span></div>
          <div class="m2-sec"><h2>질문 · 답변</h2><span>최신순</span></div>
          <div class="mentor-list">
          </div>
        </div>
        <section class="mentor-preview__lock card card-pad">
          <div class="mentor-locked__icon" aria-hidden="true">🔒</div>
          <h2 class="mentor-locked__title">로그인하면 볼 수 있어요</h2>
          <a class="btn btn--primary btn--block" href="auth.html">로그인 · 회원가입</a>
        </section>
      </div>`;
  }

  // 예시 글(목업)은 없앴다 — 서버에 글이 없으면 빈 화면 안내가 보인다
  const isSampleMode = () => false;
  const allQuestions = () => MOCK.mentorQuestions;

  // 상단 고정 글 — 운영자가 mentor_pins 테이블(supabase/mentor_pins.sql)에 직접 넣는다.
  // 테이블이 없거나 읽지 못하면 조용히 비워 둔다(게시판은 그대로 보인다).
  const PIN_KIND = { notice: '공지', report: '선배 기록', column: '칼럼' };
  let pins = [];

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : str;
    return div.innerHTML;
  }

  function timeAgo(iso) {
    const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (diffMin < 1) return '방금 전';
    if (diffMin < 60) return `${diffMin}분 전`;
    const hr = Math.floor(diffMin / 60);
    if (hr < 24) return `${hr}시간 전`;
    const day = Math.floor(hr / 24);
    if (day < 30) return `${day}일 전`;
    return `${Math.floor(day / 30)}개월 전`;
  }

  function schoolName(id) {
    const s = MOCK.schools.find(x => x.id === id);
    return s ? s.name : null;
  }

  /**
   * 학교 찾기와 같은 대륙 묶음을 쓴다(예전 국가별 후기 화면은 지웠다) —
   * 국가 고르는 카드 자리를 새로 만들 때마다 대륙 분류가 어긋나지 않도록.
   */
  const REGION_ICON = { '미주': '🌎', '유럽': '🌍', '아시아/오세아니아': '🌏', '기타': '🌐' };
  const REGION_LABEL_EN = { '미주': 'Americas', '유럽': 'Europe', '아시아/오세아니아': 'Asia/Oceania', '기타': 'Other' };

  function buildCountryRegions() {
    const countryMap = new Map();
    (MOCK.schools || []).forEach(school => {
      const key = school.country;
      if (!key) return;
      if (!countryMap.has(key)) countryMap.set(key, { country: key, countryEn: school.countryEn, region: school.region || '기타', schoolCount: 0 });
      countryMap.get(key).schoolCount += 1;
    });
    const countries = [...countryMap.values()].sort((a, b) => (a.countryEn || a.country).localeCompare(b.countryEn || b.country));
    const regionMap = new Map();
    countries.forEach(c => {
      if (!regionMap.has(c.region)) regionMap.set(c.region, { region: c.region, countries: [], schoolCount: 0 });
      const r = regionMap.get(c.region);
      r.countries.push(c);
      r.schoolCount += c.schoolCount;
    });
    return [...regionMap.values()].sort((a, b) => b.schoolCount - a.schoolCount);
  }

  /* ---------------------------------------------------------------- 목록 */

  function renderCreditBadge() {
    // 크레딧을 없앴다 — 배지는 늘 숨긴다
    if (creditWrap) creditWrap.hidden = true;
    return;
    // eslint-disable-next-line no-unreachable
    creditNum.textContent = AppState.getCredits();
  }

  /**
   * 국가 필터 — 목록 위 칩 한 줄, 가로 스크롤. 예전 국가별 후기(js/reviews.js)와
   * 같은 순서로 고른다: 먼저 대륙 칩, 그중 하나를 누르면 그 대륙의 국가 칩으로
   * 바뀐다("← 대륙" 칩으로 되돌아갈 수 있다) — 32개국을 한 줄에 다 늘어놓지
   * 않고 먼저 좁힌 뒤 고르게 한다. 실제로 목록을 거르는 건 국가를 골랐을 때뿐이고,
   * 대륙을 누르면 거르지 않고 그 대륙 글을 맨 앞으로 올린다(filteredQuestions).
   */
  function renderCountryFilter() {
    if (!countryFilterMount) return;
    const regions = buildCountryRegions();

    // 별표한 국가는 대륙을 거치지 않고 맨 앞에서 바로 고른다
    const allCountries = regions.flatMap(r => r.countries);
    const favs = AppState.getFavoriteCountries()
      .map(name => allCountries.find(c => c.country === name))
      .filter(Boolean);

    if (!state.region) {
      countryFilterMount.innerHTML = `
        <button type="button" class="chip${state.country === '' ? ' is-selected' : ''}" data-region="">전체</button>
        ${favs.map(c => `
          <button type="button" class="chip chip--fav${state.country === c.country ? ' is-selected' : ''}" data-country="${escapeHtml(c.country)}">
            <span class="chip__star" aria-hidden="true">★</span>${countryFlag(c.countryEn) || '🌍'} ${escapeHtml(c.country)}
          </button>`).join('')}
        ${regions.map(r => `
          <button type="button" class="chip" data-region="${r.region}">${REGION_LABEL_EN[r.region] || r.region}</button>
        `).join('')}`;
    } else {
      const region = regions.find(r => r.region === state.region);
      // 국가 칩마다 오른쪽에 별 — 한 알약 안에 "고르기"와 "별표" 버튼 두 개를 나란히 둔다
      countryFilterMount.innerHTML = `
        <button type="button" class="chip" data-region-back>← ${REGION_LABEL_EN[state.region] || state.region}</button>
        ${(region ? region.countries : []).map(c => {
          const fav = AppState.isCountryFavorite(c.country);
          return `
          <span class="chip country-chip${state.country === c.country ? ' is-selected' : ''}">
            <button type="button" class="country-chip__pick" data-country="${escapeHtml(c.country)}">
              ${countryFlag(c.countryEn) || '🌍'} ${escapeHtml(c.country)}
            </button>
            <button type="button" class="country-chip__star${fav ? ' is-on' : ''}" data-country-fav="${escapeHtml(c.country)}"
                    aria-pressed="${fav}" aria-label="${escapeHtml(c.country)} 즐겨찾기">${fav ? '★' : '☆'}</button>
          </span>`;
        }).join('')}`;
    }

    countryFilterMount.querySelectorAll('[data-country-fav]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!AppState.isAuthed) { location.href = 'auth.html'; return; }
        const on = AppState.toggleCountryFavorite(btn.dataset.countryFav);
        btn.classList.toggle('is-on', on);
        btn.textContent = on ? '★' : '☆';
        btn.setAttribute('aria-pressed', String(on));
        if (typeof showToast === 'function') showToast(on ? '즐겨찾기한 국가는 맨 앞에서 바로 고를 수 있어요' : '국가 즐겨찾기를 뺐어요');
      });
    });

    countryFilterMount.querySelectorAll('[data-region]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.region = btn.dataset.region || null;
        state.country = '';
        renderCountryFilter();
        renderList();
      });
    });
    countryFilterMount.querySelectorAll('[data-region-back]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.region = null;
        state.country = '';
        renderCountryFilter();
        renderList();
      });
    });
    countryFilterMount.querySelectorAll('[data-country]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.country = btn.dataset.country;
        renderCountryFilter();
        renderList();
      });
    });
  }

  /** 질문의 나라(한글) → 대륙. 학교 데이터의 country·region 으로 만든다 */
  function regionOfCountry(country) {
    const sc = (MOCK.schools || []).find(x => x.country === country);
    return (sc && sc.region) || '기타';
  }

  /**
   * 신고 · 숨기기 · 작성자 차단 — App Store 심사 가이드라인 1.2(사용자 콘텐츠).
   *
   * 신고는 content_reports(supabase/friends.sql + talky_reports.sql)에 쌓이고 운영자가
   * 대시보드에서 보고 지운다. 로그인해야 신고할 수 있다(쓰기 정책이 authenticated).
   * 숨기기·차단은 이 기기에만 저장한다 — Talky는 작성자를 드러내지 않아서
   * "누구를" 막는지 보여 줄 수 없고, 글에 붙은 author_id로만 거른다.
   * 신고한 글은 신고한 사람에게 바로 숨긴다.
   */
  const Talkguard = (function () {
    // 계정마다 따로 둔다 — 한 기기에서 계정을 바꿔 쓰면 다른 계정이 숨긴 글까지 안 보이던 문제(2026-12-07)
    const KEY = 'steppy.talky.hidden';
    const keyFor = () => `${KEY}:${(typeof Auth !== 'undefined' && Auth.userId) || 'guest'}`;
    let loadedKey = null;
    const sets = { q: new Set(), a: new Set(), u: new Set() };   // 숨긴 질문 / 숨긴 답변 / 차단한 작성자
    const cur = () => {
      const k = keyFor();
      if (k !== loadedKey) {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { saved = {}; }
        sets.q = new Set(saved.q || []); sets.a = new Set(saved.a || []); sets.u = new Set(saved.u || []);
        loadedKey = k;
      }
      return sets;
    };
    const save = () => {
      try { localStorage.setItem(keyFor(), JSON.stringify({ q: [...sets.q], a: [...sets.a], u: [...sets.u] })); } catch (e) { /* 무시 */ }
    };
    const REASONS = [
      ['abuse', '욕설·혐오·괴롭힘'],
      ['sexual', '성적인 내용'],
      ['spam', '스팸·광고'],
      ['privacy', '개인정보 노출'],
      ['false', '잘못된 정보'],
      ['other', '기타']
    ];
    const toast = (m) => { if (typeof showToast === 'function') showToast(m); };

    async function report(kind, item, reason) {
      if (typeof supabaseClient === 'undefined' || !supabaseClient) return false;
      const { error } = await supabaseClient.from('content_reports').insert({
        kind, target_id: item.id, target_user: item.authorId || null, reason
      });
      if (error) { console.warn('[talky report]', error.message); return false; }
      if (typeof trackEvent === 'function') trackEvent('talky_report', { kind, reason });
      return true;
    }

    /** ⋯ 시트 — kind: 'question' | 'answer'. onChange는 숨김·차단 뒤 화면을 다시 그린다 */
    function open(kind, item, onChange) {
      const what = kind === 'question' ? '질문' : '답변';
      const scrim = document.createElement('div');
      scrim.className = 'modal-scrim talky-guard';
      const menu = () => `
        <div class="modal-panel modal-panel--sm talky-guard__panel">
          <h2 class="talky-guard__title">이 ${what}</h2>
          <button type="button" class="talky-guard__row is-danger" data-step="report">신고하기</button>
          <button type="button" class="talky-guard__row" data-hide>이 ${what} 숨기기</button>
          ${item.authorId ? '<button type="button" class="talky-guard__row" data-block>이 작성자의 글 모두 숨기기</button>' : ''}
          <button type="button" class="talky-guard__row is-cancel" data-modal-close>취소</button>
        </div>`;
      const reasons = () => `
        <div class="modal-panel modal-panel--sm talky-guard__panel">
          <h2 class="talky-guard__title">${what} 신고</h2>
          <p class="talky-guard__lead">어떤 문제인가요? 운영자가 확인하고 조치해요.<br>신고한 ${what}은 바로 안 보이게 돼요.</p>
          <div class="talky-guard__reasons" role="radiogroup">
            ${REASONS.map(([k, label], i) => `
              <label class="talky-guard__reason"><input type="radio" name="tgReason" value="${k}"${i === 0 ? ' checked' : ''}><span>${label}</span></label>`).join('')}
          </div>
          <div class="talky-guard__actions">
            <button type="button" class="btn btn--ghost" data-modal-close>취소</button>
            <button type="button" class="btn btn--primary" data-send>신고하기</button>
          </div>
        </div>`;
      scrim.innerHTML = menu();
      document.body.appendChild(scrim);
      wireModalDismiss(scrim);
      requestAnimationFrame(() => openModal(scrim));
      const done = (msg) => {
        closeModal(scrim);
        setTimeout(() => scrim.remove(), 300);
        if (msg) toast(msg);
      };
      const hideItem = () => { cur(); sets[kind === 'question' ? 'q' : 'a'].add(item.id); save(); };

      scrim.addEventListener('click', async (e) => {
        if (e.target.closest('[data-step="report"]')) {
          if (!AppState.isAuthed) { done('로그인하면 신고할 수 있어요. 숨기기는 지금 바로 할 수 있어요.'); return; }
          scrim.innerHTML = reasons();
          wireModalCloseButtons(scrim);
          return;
        }
        if (e.target.closest('[data-hide]')) {
          hideItem();
          done(`${what}을 숨겼어요`);
          onChange();
          return;
        }
        if (e.target.closest('[data-block]')) {
          if (!window.confirm(`이 작성자가 쓴 질문과 답변이 모두 안 보이게 돼요.\n계속할까요?`)) return;
          cur().u.add(item.authorId); save();
          done('이 작성자의 글을 숨겼어요');
          onChange();
          return;
        }
        const send = e.target.closest('[data-send]');
        if (send) {
          send.disabled = true;
          const reason = scrim.querySelector('input[name=tgReason]:checked').value;
          const ok = await report(kind, item, reason);
          if (!ok) { send.disabled = false; toast('신고하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
          hideItem();
          done('신고했어요. 확인 후 조치할게요.');
          onChange();
        }
      });
    }

    return {
      open,
      hiddenQuestion: (q) => { const s = cur(); return !q.sample && (s.q.has(q.id) || (q.authorId && s.u.has(q.authorId))); },
      visibleAnswers: (q) => { const s = cur(); return q.answers.filter(a => !s.a.has(a.id) && !(a.authorId && s.u.has(a.authorId))); }
    };
  })();

  function filteredQuestions() {
    const list = allQuestions().filter(q => {
      if (Talkguard.hiddenQuestion(q)) return false;
      if (state.country && q.country !== state.country) return false;
      if (state.onlyFavorite && (q.sample || !AppState.isQuestionFavorite(q.id))) return false;
      return true;
    });
    // 대륙만 골랐으면(나라는 아직) 거르지 않고 그 대륙 글을 앞으로 — 안에서는 원래 순서(최신순) 그대로
    if (state.region && !state.country) {
      const inRegion = list.filter(q => regionOfCountry(q.country) === state.region);
      const rest = list.filter(q => regionOfCountry(q.country) !== state.region);
      return inRegion.concat(rest);
    }
    return list;
  }

  /**
   * 카드 대신 네이버 카페식 게시글 목록 — 한 줄에 제목 + 답변 수, 그 아래 한
   * 줄에 국가/학교·시간·즐겨찾기만 작게. 게시글이 많아질수록(271개교 x 여러
   * 질문) 카드보다 이 밀도가 스크롤 없이 더 많이 훑어볼 수 있다.
   */
  /** 질문 카드 — 나라 · 제목 · 고정 보조 줄(학교 · 시간) + 답변 수 배지. 답변이 없으면 노란 '답변 기다리는 중' */
  function questionCardHtml({ flag, country, title, meta, count, fav, id }) {
    return `
      <${id ? 'button type="button"' : 'div'} class="m2-q"${id ? ` data-open-question="${id}"` : ''}>
        <span class="m2-q__top">
          <span>${flag ? flag + ' ' : ''}${escapeHtml(country)}</span>
          <span class="m2-q__star${fav ? ' is-on' : ''}"${id ? ` data-fav-toggle-q="${id}" role="button" aria-label="즐겨찾기" aria-pressed="${fav}"` : ''}>★</span>
        </span>
        <span class="m2-q__t">${escapeHtml(title)}</span>
        <span class="m2-q__foot">
          <span>${meta}</span>
          <span class="m2-ans${count ? '' : ' is-wait'}">${count ? `답변 ${count}` : '답변 기다리는 중'}</span>
        </span>
      </${id ? 'button' : 'div'}>`;
  }
  function questionRowTemplate(q) {
    const sName = q.schoolName || (q.schoolId ? schoolName(q.schoolId) : null);
    // 질문에는 한글 나라 이름만 있어서, 같은 나라 학교의 영문 이름으로 국기를 찾는다
    const en = ((MOCK.schools || []).find(sc => sc.country === q.country) || {}).countryEn;
    const flag = en && typeof countryFlag === 'function' ? countryFlag(en) : '';
    return questionCardHtml({
      id: q.id, flag, country: q.country, title: q.title, count: Talkguard.visibleAnswers(q).length,
      fav: !q.sample && AppState.isQuestionFavorite(q.id),
      meta: `${q.authorName ? `${escapeHtml(q.authorName)} · ` : ''}${sName ? `${escapeHtml(sName)} · ` : ''}${timeAgo(q.createdAt)}`
    });
  }

  function openAskSheet() {
    if (!AppState.isAuthed) { location.href = 'auth.html'; return; }
    openAskSheetImpl();
  }

  /** 선배의 기록 — 고정 글을 홈 바로가기처럼 색 상자로 옆으로 넘긴다(교환보고서 · 칼럼 · 공지) */
  const PIN_TONE = { report: 'sand', column: 'sky', notice: 'plum' };
  /**
   * FAQ 고정 글 본문을 주제 → 질문 → 답변으로 나눈다.
   * 형식(supabase/talky_uc_faq.sql): 안내 문장, [주제], Q. 질문, A. 답변, (근거 · 날짜)
   * 형식이 맞지 않으면 null — 일반 칼럼처럼 본문을 그대로 보여준다.
   */
  function parseFaqBody(body) {
    const intro = [], topics = [];
    let topic = null, item = null;
    String(body || '').split('\n').forEach(raw => {
      const line = raw.trim();
      if (!line) return;
      const head = line.match(/^\[(.+)\]$/);
      if (head) { topic = { name: head[1], items: [] }; topics.push(topic); item = null; return; }
      if (!topic) { intro.push(line); return; }
      if (line.startsWith('Q. ')) { item = { q: line.slice(3), a: '', meta: '' }; topic.items.push(item); return; }
      if (!item) return;
      if (line.startsWith('A. ')) item.a = line.slice(3);
      else if (/^\(.+\)$/.test(line)) item.meta = line.slice(1, -1);
      else item.a += (item.a ? ' ' : '') + line;
    });
    const ok = topics.length && topics.every(t => t.items.length && t.items.every(i => i.a));
    return ok ? { intro, topics } : null;
  }
  const isFaqPin = (p) => p.kind === 'column' && /FAQ$/.test(p.title || '') && !!parseFaqBody(p.body);
  const pinLabel = (p) => (isFaqPin(p) ? 'FAQ' : (PIN_KIND[p.kind] || '공지'));

  function faqHtml(faq) {
    const intro = faq.intro.length
      ? `<p class="mentor-faq__intro">${faq.intro.map(escapeHtml).join('<br>')}</p>` : '';
    const topics = faq.topics.map(t => `
      <details class="mentor-faq__topic">
        <summary><span>${escapeHtml(t.name)}</span><small>${t.items.length}</small></summary>
        <div class="mentor-faq__list">
          ${t.items.map(i => `
            <details class="mentor-faq__item">
              <summary><span>${escapeHtml(i.q)}</span></summary>
              <div class="mentor-faq__answer">
                <p>${escapeHtml(i.a)}</p>
                ${i.meta ? `<small>${escapeHtml(i.meta)}</small>` : ''}
              </div>
            </details>`).join('')}
        </div>
      </details>`).join('');
    return `${intro}<div class="mentor-faq">${topics}</div>`;
  }

  function pinCardHtml({ kind, title, meta, id, image, label }) {
    const tag = id ? 'button type="button"' : 'div';
    const photo = image ? ` style="background-image:url('${escapeHtml(image)}')"` : '';
    return `
      <${tag} class="m2-col m2-col--${PIN_TONE[kind] || 'plum'}${image ? ' has-photo' : ''}"${id ? ` data-open-pin="${escapeHtml(id)}"` : ''}${photo}>
        <span class="m2-col__top">
          <span class="m2-col__k">${label || PIN_KIND[kind] || '공지'}</span>
          <small class="m2-col__meta">${meta}</small>
        </span>
        <span class="m2-col__t">${escapeHtml(title).replace(/\n/g, '<br>')}</span>
      </${id ? 'button' : 'div'}>`;
  }
  function pinRowTemplate(p) {
    // 사진(image_url)이 있는 글은 카드 바탕을 사진으로 — 칼럼에 사진을 붙일 수 있게
    return pinCardHtml({ id: p.id, kind: p.kind, label: pinLabel(p), title: p.title, image: p.image_url || p.image || '', meta: escapeHtml(p.author_label || '운영진') });
  }

  function renderPins() {
    // 선배의 기록(FAQ·칼럼 고정 글)은 화면에서 뺐다 — 선배 기능이 없어져서. 글 데이터·코드는 남겨 둔다
    if (!SHOW_PINS || !pins.length || state.onlyFavorite) { pinsEl.hidden = true; pinsEl.innerHTML = ''; return; }
    pinsEl.hidden = false;
    // 예시 글이면 실제 선배 글로 오해하지 않게 질문·답변과 같은 자리에 '예시 글'을 붙인다
    const sampleNote = pins.every(p => p.sample) ? '<span>예시 글</span>' : '';
    // 카드가 옆으로 넘어가서 뒤쪽 글이 안 보인다 — 두 개 이상이면 한눈에 보는 화면을 연다
    const allBtn = pins.length > 1 ? '<button type="button" class="m2-sec__all" data-pins-all>전체보기</button>' : '';
    pinsEl.innerHTML = `<div class="m2-sec"><h2>선배의 기록</h2>${sampleNote}${allBtn}</div><div class="m2-cols">${pins.map(pinRowTemplate).join('')}</div>`;
    pinsEl.querySelectorAll('[data-open-pin]').forEach(el => {
      el.addEventListener('click', () => openPinPage(el.dataset.openPin));
    });
    const all = pinsEl.querySelector('[data-pins-all]');
    if (all) all.addEventListener('click', openPinsPage);
  }

  /** 선배의 기록 전체 — 종류별 섹션의 한 줄 목록. 제목과 본문(FAQ 질문·답변 포함)을 검색한다. */
  function openPinsPage() {
    const SECTIONS = ['FAQ', '칼럼', '선배 기록', '공지'];
    const norm = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
    const page = document.createElement('div');
    page.className = 'mentor-page';
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-modal', 'true');
    page.setAttribute('aria-label', '선배의 기록 전체');
    page.innerHTML = `
      <div class="mentor-page__head">
        <button type="button" class="mentor-page__back" data-page-close>← 뒤로</button>
      </div>
      <div class="mentor-page__body">
        <h2 class="mentor-pins-all__title">선배의 기록</h2>
        <input class="mentor-pins-all__search" type="search" placeholder="제목이나 내용으로 검색" aria-label="선배의 기록 검색" autocomplete="off">
        <div class="mentor-pins-all" aria-live="polite"></div>
      </div>`;
    const list = page.querySelector('.mentor-pins-all');
    const renderRows = (query) => {
      const q = norm(query);
      const found = q ? pins.filter(p => norm(`${p.title} ${p.body}`).includes(q)) : pins;
      const labels = [...SECTIONS, ...new Set(found.map(pinLabel).filter(l => !SECTIONS.includes(l)))];
      list.innerHTML = labels.map(label => {
        const rows = found.filter(p => pinLabel(p) === label);
        if (!rows.length) return '';
        return `
          <section class="mentor-pins-all__sec">
            <h3>${escapeHtml(label)}<small>${rows.length}</small></h3>
            ${rows.map(p => `
              <button type="button" class="mentor-pins-all__row" data-open-pin="${escapeHtml(p.id)}">
                <span>${escapeHtml(p.title)}</span>
                <small>${escapeHtml(p.author_label || '운영진')}</small>
              </button>`).join('')}
          </section>`;
      }).join('') || '<p class="mentor-pins-all__empty">검색 결과가 없어요.</p>';
    };
    renderRows('');
    page.querySelector('.mentor-pins-all__search').addEventListener('input', (e) => renderRows(e.target.value));
    document.body.appendChild(page);
    document.body.classList.add('is-sheet-open');
    requestAnimationFrame(() => page.classList.add('is-open'));
    page.addEventListener('click', (e) => {
      const row = e.target.closest('[data-open-pin]');
      if (row) { openPinPage(row.dataset.openPin); return; }
      if (!e.target.closest('[data-page-close]')) return;
      page.classList.remove('is-open');
      document.body.classList.remove('is-sheet-open');
      setTimeout(() => page.remove(), 300);
    });
  }

  const SHOW_PINS = false;

  async function loadPins() {
    if (!SHOW_PINS) { pins = []; renderPins(); return; }
    // mentor_pins.sql을 안 돌린 서버면 테이블이 없다(PGRST205) — 하루 동안은 다시 묻지 않는다
    const MISSING_KEY = 'steppy_mentor_pins_missing';
    let missing = false;
    try { missing = Date.now() - Number(localStorage.getItem(MISSING_KEY) || 0) < 864e5; } catch (e) { /* 무시 */ }
    pins = [];
    if (!missing) {
      try {
        const res = await supabaseClient.from('mentor_pins')
          .select('*')   // image_url 열이 생기면 그대로 받는다
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });
        if (res.error && res.error.code === 'PGRST205') { try { localStorage.setItem(MISSING_KEY, String(Date.now())); } catch (e) { /* 무시 */ } }
        pins = res.error ? [] : (res.data || []);
      } catch (e) { pins = []; }
    }
    renderPins();
  }

  function renderList() {
    renderCreditBadge();
    renderPins();
    const items = filteredQuestions();
    const secNote = document.getElementById('mentorListNote');
    if (secNote) secNote.textContent = isSampleMode() ? '예시 글'
      : (state.region && !state.country) ? `${REGION_LABEL_EN[state.region] || state.region} 먼저 · 최신순` : '최신순';
    if (!items.length) {
      listEl.innerHTML = `
        <div class="m2-empty">
          <p>아직 질문이 없어요.<br>첫 질문을 남겨보세요.</p>
          <button type="button" class="m2-ask__btn" id="mentorEmptyAsk">✎ 질문하기</button>
        </div>`;
      const btn = document.getElementById('mentorEmptyAsk');
      if (btn) btn.addEventListener('click', openAskSheet);
      return;
    }
    listEl.innerHTML = items.map(questionRowTemplate).join('');
    listEl.querySelectorAll('[data-open-question]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-fav-toggle-q]')) return;
        openQuestionSheet(el.dataset.openQuestion);
      });
    });
    listEl.querySelectorAll('[data-fav-toggle-q]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!AppState.isAuthed) { location.href = 'auth.html'; return; }
        if (String(btn.dataset.favToggleQ).startsWith('sample-')) { if (typeof showToast === 'function') showToast('예시 질문은 즐겨찾기할 수 없어요'); return; }
        const active = AppState.toggleQuestionFavorite(btn.dataset.favToggleQ);
        btn.classList.toggle('is-on', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    });
  }

  favToggle.addEventListener('click', () => {
    if (!AppState.isAuthed) { location.href = 'auth.html'; return; }
    state.onlyFavorite = !state.onlyFavorite;
    favToggle.classList.toggle('is-selected', state.onlyFavorite);
    favToggle.setAttribute('aria-pressed', String(state.onlyFavorite));
    renderList();
  });
  askOpenBtn.addEventListener('click', openAskSheet);
  document.getElementById('askOpenField').addEventListener('click', openAskSheet);

  /* ---------------------------------------------------------- 바텀시트 공통 */

  function openSheet(html, { onOpen } = {}) {
    document.querySelectorAll('.app-sheet--mentor').forEach(el => el.remove());
    const sheet = document.createElement('div');
    sheet.className = 'app-sheet app-sheet--mentor';
    sheet.innerHTML = html;
    document.body.appendChild(sheet);
    requestAnimationFrame(() => sheet.classList.add('is-open'));
    document.body.classList.add('is-sheet-open');
    const close = () => {
      sheet.classList.remove('is-open');
      document.body.classList.remove('is-sheet-open');
      setTimeout(() => sheet.remove(), 300);
    };
    sheet.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    if (onOpen) onOpen(sheet, close);
    return { sheet, close };
  }

  /* ------------------------------------------------- 작성자 표시(익명 / 이름) */

  // 마지막에 고른 값을 기억한다(기본은 익명). 이름은 서버가 프로필에서 읽어 넣는다(talky_show_name.sql).
  const IDENTITY_KEY = 'steppy.talky.showName';
  const myTalkyName = () => ((AppState.profile && AppState.profile.name) || '').trim();
  const lastShowName = () => { try { return localStorage.getItem(IDENTITY_KEY) === '1'; } catch (e) { return false; } };
  function identityChipsHtml(scope) {
    const name = myTalkyName();
    const on = lastShowName() && !!name;
    return `
      <div class="talky-id" role="radiogroup" data-identity="${scope}">
        <button type="button" class="chip${on ? '' : ' is-selected'}" role="radio" aria-checked="${!on}" data-show-name="0">익명</button>
        <button type="button" class="chip${on ? ' is-selected' : ''}" role="radio" aria-checked="${on}" data-show-name="1"${name ? '' : ' disabled'}>${name ? `이름 표시 · ${escapeHtml(name)}` : '이름 표시'}</button>
      </div>`;
  }
  function wireIdentity(root) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-show-name]');
      if (!btn || btn.disabled) return;
      const group = btn.closest('[data-identity]');
      group.querySelectorAll('[data-show-name]').forEach(b => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  }
  function readIdentity(root, scope) {
    const sel = root.querySelector(`[data-identity="${scope}"] .is-selected`);
    const on = !!sel && sel.dataset.showName === '1';
    try { localStorage.setItem(IDENTITY_KEY, on ? '1' : '0'); } catch (e) { /* 무시 */ }
    return on;
  }

  /* ------------------------------------------------------------- 질문하기 */

  function openAskSheetImpl() {
    const html = `
      <div class="app-sheet__scrim" data-close></div>
      <div class="app-sheet__panel" role="dialog" aria-modal="true" aria-label="질문하기">
        <div class="app-sheet__grip" data-close></div>
        <div class="app-sheet__head"><h2>질문하기</h2><button type="button" class="app-sheet__done" data-close>닫기</button></div>
        <div class="app-sheet__body">
          <form class="mentor-form" id="askForm">
            <div class="mentor-form__field">
              <span class="mentor-form__label">국가</span>
              <button type="button" class="mentor-select-trigger" id="askCountryTrigger">
                <span id="askCountryTriggerLabel" class="is-placeholder">국가를 선택하세요</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>
            <div class="mentor-form__field">
              <span class="mentor-form__label">학교 (선택)</span>
              <div id="askSchoolPicker"></div>
            </div>
            <label class="mentor-form__field">
              <span class="mentor-form__label">제목</span>
              <input type="text" name="title" maxlength="60" required placeholder="예: 기숙사 계약 언제부터 해요?">
            </label>
            <label class="mentor-form__field">
              <span class="mentor-form__label">내용</span>
              <textarea name="body" required placeholder="상황을 자세히 적어주면 상세한 답변을 받기 쉬워져요"></textarea>
            </label>
            <div class="mentor-form__field">
              <span class="mentor-form__label">작성자 표시</span>
              ${identityChipsHtml('ask')}
            </div>
            <!-- 민감정보 공개 가능성 안내(개인정보 보호법 제23조 제3항) — Talky 글은 비공개로 할 수 없다 -->
            <p class="mentor-form__note">질문은 모든 회원에게 보여요. 익명이면 이름이 나오지 않아요.<br>연락처, 건강·종교처럼 민감한 내용은 쓰지 말아 주세요.</p>
            <button type="submit" class="btn btn--accent btn--block" id="askSubmitBtn">질문 등록</button>
          </form>
        </div>
      </div>`;
    openSheet(html, {
      onOpen: (sheet, close) => {
        wireIdentity(sheet);
        let selectedSchool = null;
        let selectedCountry = '';

        const pickerMount = sheet.querySelector('#askSchoolPicker');
        const items = MOCK.schools.map(s => ({ value: s.id, label: s.name, group: s.country }));
        const select = createSearchableSelect({
          items, selected: null, multiple: false,
          placeholder: '학교를 검색해서 선택하세요 (선택)',
          onChange: (value) => { selectedSchool = value || null; }
        });
        pickerMount.appendChild(select.el);

        const countryTrigger = sheet.querySelector('#askCountryTrigger');
        const countryLabel = sheet.querySelector('#askCountryTriggerLabel');
        countryTrigger.addEventListener('click', () => {
          openCountryPickerSheet((country) => {
            selectedCountry = country;
            countryLabel.textContent = country;
            countryLabel.classList.remove('is-placeholder');
          });
        });

        const form = sheet.querySelector('#askForm');
        const submitBtn = sheet.querySelector('#askSubmitBtn');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = (new FormData(form).get('title') || '').trim();
          const body = (new FormData(form).get('body') || '').trim();
          if (!selectedCountry) {
            if (typeof showToast === 'function') showToast('국가를 선택해 주세요');
            return;
          }
          if (!title || !body) return;
          submitBtn.disabled = true;
          submitBtn.textContent = '등록 중…';
          const showName = readIdentity(sheet, 'ask');
          const res = await AppState.askQuestion({ country: selectedCountry, schoolId: selectedSchool, title, body, showName });
          if (!res.ok) {
            submitBtn.disabled = false;
            submitBtn.textContent = '질문 등록';
            if (typeof showToast === 'function') showToast('질문을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.');
            return;
          }
          if (typeof trackEvent === 'function') trackEvent('mentor_question_asked', { country: selectedCountry });
          close();
          renderList();
          if (typeof showToast === 'function') showToast('질문을 등록했어요');
        });
      }
    });
  }

  /**
   * 국가 선택 — 예전 국가별 후기(js/reviews.js)에 있던 대륙 → 국가 카드 방식을
   * 그대로 가져오되, 바텀시트 안이라 한 단 작게(3열) 줄였다. 질문하기 시트
   * 위에 한 장 더 쌓이는 자리라 body의 is-sheet-open은 건드리지 않는다 —
   * 이미 질문하기 시트가 잠가 둔 걸 여기서 풀면 뒤 시트 스크롤이 풀려버린다.
   */
  function openCountryPickerSheet(onPick) {
    const regions = buildCountryRegions();
    let activeRegion = null;

    function bodyHtml() {
      if (!activeRegion) {
        return `
          <div class="mentor-country-grid">
            ${regions.map(r => `
              <button type="button" class="mentor-country-card" data-region="${r.region}">
                <span class="mentor-country-card__flag">${REGION_ICON[r.region] || '🌐'}</span>
                <span class="mentor-country-card__name">${REGION_LABEL_EN[r.region] || r.region}</span>
                <span class="mentor-country-card__meta">${r.countries.length}개국</span>
              </button>`).join('')}
          </div>`;
      }
      const region = regions.find(r => r.region === activeRegion);
      return `
        <button type="button" class="mentor-back" data-back>← 대륙 전체</button>
        <div class="mentor-country-grid">
          ${region.countries.map(c => `
            <button type="button" class="mentor-country-card" data-country="${escapeHtml(c.country)}">
              <span class="mentor-country-card__flag">${countryFlag(c.countryEn) || '🌍'}</span>
              <span class="mentor-country-card__name">${escapeHtml(c.country)}</span>
              <span class="mentor-country-card__meta">${c.schoolCount}개 학교</span>
            </button>`).join('')}
        </div>`;
    }

    const sheet = document.createElement('div');
    sheet.className = 'app-sheet app-sheet--mentor-picker';
    sheet.innerHTML = `
      <div class="app-sheet__scrim" data-close></div>
      <div class="app-sheet__panel" role="dialog" aria-modal="true" aria-label="국가 선택">
        <div class="app-sheet__grip" data-close></div>
        <div class="app-sheet__head"><h2>국가 선택</h2><button type="button" class="app-sheet__done" data-close>닫기</button></div>
        <div class="app-sheet__body" id="countryPickerBody"></div>
      </div>`;
    document.body.appendChild(sheet);
    requestAnimationFrame(() => sheet.classList.add('is-open'));

    const close = () => {
      sheet.classList.remove('is-open');
      setTimeout(() => sheet.remove(), 300);
    };
    sheet.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });

    const bodyEl = sheet.querySelector('#countryPickerBody');
    function wire() {
      bodyEl.querySelectorAll('[data-region]').forEach(btn => {
        btn.addEventListener('click', () => { activeRegion = btn.dataset.region; bodyEl.innerHTML = bodyHtml(); wire(); });
      });
      bodyEl.querySelectorAll('[data-back]').forEach(btn => {
        btn.addEventListener('click', () => { activeRegion = null; bodyEl.innerHTML = bodyHtml(); wire(); });
      });
      bodyEl.querySelectorAll('[data-country]').forEach(btn => {
        btn.addEventListener('click', () => { onPick(btn.dataset.country); close(); });
      });
    }
    bodyEl.innerHTML = bodyHtml();
    wire();
  }

  /* --------------------------------------------------------- 질문 상세 */

  function relatedReviewsHtml(q) {
    if (!q.schoolId) return '';
    const all = MOCK.schoolReviews[q.schoolId] || [];
    if (!all.length) return '';
    const topics = matchReviewTopics(`${q.title} ${q.body}`);
    const hits = topics.length ? all.filter(r => topics.includes(r.tag)) : [];
    if (!hits.length) return '';
    return `
      <div class="mentor-related">
        <h3 class="mentor-section-title">관련 후기</h3>
        ${hits.slice(0, 3).map(r => `
          <div class="chat-message__quote">
            <div class="chat-message__quote-meta">${r.tag ? `#${escapeHtml(r.tag)} · ` : ''}${escapeHtml(r.author || '선배 후기')}</div>
            <div class="chat-message__quote-text">${escapeHtml(r.text)}</div>
          </div>`).join('')}
      </div>`;
  }

  /** 답변 카드 — 익명이면 순서대로 A, B, C…, 이름 표시를 고른 답변이면 그 이름. 내 답변이면 지울 수 있다 */
  function answerItemTemplate(a, i) {
    const letter = String.fromCharCode(65 + (i % 26));
    const mine = AppState.isAuthed && typeof Auth !== 'undefined' && a.authorId && a.authorId === Auth.userId;
    const av = a.authorName ? escapeHtml(Array.from(a.authorName)[0]) : letter;
    const who = a.authorName ? escapeHtml(a.authorName) : `답변 ${letter}`;
    return `
      <div class="m2d-a">
        <div class="m2d-a__who"><span class="m2d-a__av${i ? ' is-alt' : ''}">${av}</span>${who}${mine ? ' · 내 답변' : ''}</div>
        <p class="m2d-a__body">${escapeHtml(a.body).replace(/\n/g, '<br>')}</p>
        <div class="m2d-a__foot">${timeAgo(a.createdAt)}${mine ? `<button type="button" class="m2d-del" data-del-answer="${escapeHtml(a.id)}">삭제</button>`
          : a.sample ? '' : `<button type="button" class="m2d-del" data-guard-answer="${escapeHtml(a.id)}">신고</button>`}</div>
      </div>`;
  }

  /** 학교 국가(한글) 기준으로 국기를 찾는다 — 질문에는 country만 있고
   *  countryEn은 없어서, 그 나라 학교 아무거나 하나 찾아 countryEn을 빌린다. */
  function countryFlagFor(countryKo) {
    const school = MOCK.schools.find(s => s.country === countryKo);
    return school ? countryFlag(school.countryEn) : '';
  }

  /**
   * 질문 상세는 바텀시트도, 모달도 아니라 진짜 새 창(전체 화면)처럼 뜨게 한다 —
   * 모달(.modal-scrim/.modal-panel)은 94vh라도 위쪽에 뒷화면이 살짝 비치고
   * 아래서 올라오는 느낌이 남아서, 아예 뷰포트 전체를 덮는 별도 레이어로
   * 바꿨다. 뒤로가기는 아이콘 하나가 아니라 "← 뒤로" 글자로 분명하게 뒀다.
   */
  function openQuestionSheet(id) {
    const q = allQuestions().find(x => x.id === id);
    if (!q) return;
    const sName = q.schoolName || (q.schoolId ? schoolName(q.schoolId) : null);
    const flag = countryFlagFor(q.country) || '🌍';
    const isOwn = AppState.isAuthed && typeof Auth !== 'undefined' && q.authorId === Auth.userId;
    // 숨긴 답변·차단한 작성자의 답변은 빼고 그린다
    const answersHtml = () => {
      const list = Talkguard.visibleAnswers(q);
      return list.length ? list.map(answerItemTemplate).join('') : '<p class="m2d-empty">아직 답변이 없어요.</p>';
    };
    const redrawAnswers = () => {
      const list = page.querySelector('#mentorAnswerList');
      list.innerHTML = answersHtml();
      const head = list.previousElementSibling && list.previousElementSibling.querySelector('h2');
      if (head) head.textContent = `답변 ${Talkguard.visibleAnswers(q).length}`;
    };

    const page = document.createElement('div');
    page.className = 'mentor-page';
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-modal', 'true');
    page.setAttribute('aria-label', '질문 상세');
    page.classList.add('m2d-page');
    page.innerHTML = `
      <div class="m2d-top">
        <button type="button" class="m2d-back" data-page-close aria-label="뒤로">‹</button>
        <span class="m2d-top__t"><b>질문</b><small>Talky</small></span>
        ${q.sample ? '<span></span>' : isOwn ? '<button type="button" class="m2d-del m2d-del--top" data-del-question>삭제</button>'
          : '<button type="button" class="m2d-more" data-guard-question aria-label="신고·숨기기">⋯</button>'}
      </div>
      <div class="mentor-page__body m2d">
        <p class="m2d-country">${flag} ${escapeHtml(q.country)}${sName ? ` · ${escapeHtml(sName)}` : ''}</p>
        <h1 class="m2d-title">${escapeHtml(q.title)}</h1>
        <p class="m2d-body">${escapeHtml(q.body).replace(/\n/g, '<br>')}</p>
        <div class="m2d-meta">${q.authorName ? escapeHtml(q.authorName) : '익명'} · ${timeAgo(q.createdAt)}</div>
        ${relatedReviewsHtml(q)}
        <div class="m2-sec"><h2>답변 ${Talkguard.visibleAnswers(q).length}</h2></div>
        <div id="mentorAnswerList">${answersHtml()}</div>
      </div>
      ${q.sample ? `
      <div class="m2d-bar"><span class="m2d-bar__in">예시 질문에는 답변할 수 없어요</span></div>` : isOwn ? '' : `
      <form class="m2d-bar" id="answerForm">
        <button type="button" class="m2d-bar__id" id="answerIdentity" aria-pressed="${lastShowName() && !!myTalkyName()}" aria-label="작성자 표시 바꾸기">${lastShowName() && myTalkyName() ? '이름' : '익명'}</button>
        <textarea class="m2d-bar__in" name="body" rows="1" required placeholder="알고 계신 범위에서 답변해 주세요."></textarea>
        <button type="submit" class="m2d-bar__btn" id="answerSubmitBtn">등록</button>
      </form>`}`;
    // 예시 질문의 답변에는 신고 버튼을 두지 않는다
    if (q.sample) page.querySelectorAll('[data-guard-answer]').forEach(b => b.remove());
    document.body.appendChild(page);
    document.body.classList.add('is-sheet-open');
    requestAnimationFrame(() => page.classList.add('is-open'));
    // 다 덮은 뒤에는 뒤 화면(목록·탭바)을 그리지 않는다 — 키보드가 뜰 때 웹뷰가 줄면
    // 뒤 화면까지 다시 배치·그리느라 버벅였다. 닫기 시작할 때 되돌린다.
    const coverTimer = setTimeout(() => document.body.classList.add('m2d-covered'), 320);

    const close = () => {
      clearTimeout(coverTimer);
      document.body.classList.remove('m2d-covered');
      page.classList.remove('is-open');
      document.body.classList.remove('is-sheet-open');
      setTimeout(() => page.remove(), 300);
    };
    page.addEventListener('click', async (e) => {
      if (e.target.closest('[data-page-close]')) { close(); return; }
      if (e.target.closest('[data-guard-question]')) {
        Talkguard.open('question', q, () => { close(); renderList(); });
        return;
      }
      const guardA = e.target.closest('[data-guard-answer]');
      if (guardA) {
        const a = q.answers.find(x => x.id === guardA.dataset.guardAnswer);
        if (a) Talkguard.open('answer', a, () => { redrawAnswers(); renderList(); });
        return;
      }
      // 내 글 삭제 — 탈퇴해도 Talky 글은 남으므로(이용약관 제18조) 지우려면 여기서 지운다
      if (e.target.closest('[data-del-question]')) {
        const msg = q.answers.length
          ? `이 질문을 삭제할까요?\n달린 답변 ${q.answers.length}개도 함께 지워지고 되돌릴 수 없어요.`
          : '이 질문을 삭제할까요?\n되돌릴 수 없어요.';
        if (!window.confirm(msg)) return;
        const res = await AppState.deleteQuestion(q.id);
        if (!res.ok) { if (typeof showToast === 'function') showToast('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
        close();
        renderList();
        if (typeof showToast === 'function') showToast('질문을 삭제했어요');
        return;
      }
      const delA = e.target.closest('[data-del-answer]');
      if (delA) {
        if (!window.confirm('이 답변을 삭제할까요?\n되돌릴 수 없어요.')) return;
        const res = await AppState.deleteAnswer(q.id, delA.dataset.delAnswer);
        if (!res.ok) { if (typeof showToast === 'function') showToast('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
        redrawAnswers();
        renderList();
        if (typeof showToast === 'function') showToast('답변을 삭제했어요');
      }
    });

    const form = page.querySelector('#answerForm');
    if (form) {
      // 입력창은 한 줄로 시작해서 쓰는 만큼 늘어난다(최대 5줄쯤)
      const ta = form.querySelector('textarea');
      // 익명 ↔ 이름 — 프로필 이름이 없으면 익명만 된다
      const idBtn = form.querySelector('#answerIdentity');
      idBtn.addEventListener('click', () => {
        if (!myTalkyName()) { if (typeof showToast === 'function') showToast('프로필에 이름을 넣으면 이름으로 답할 수 있어요'); return; }
        const on = idBtn.getAttribute('aria-pressed') !== 'true';
        idBtn.setAttribute('aria-pressed', String(on));
        idBtn.textContent = on ? '이름' : '익명';
        if (typeof showToast === 'function') showToast(on ? `${myTalkyName()} 이름으로 답변해요` : '익명으로 답변해요');
      });
      // 글자마다 높이를 다시 재면 레이아웃을 매번 새로 해서 타자가 끊긴다 — 한 프레임에 한 번만
      let sizeRaf = 0;
      ta.addEventListener('input', () => {
        if (sizeRaf) return;
        sizeRaf = requestAnimationFrame(() => {
          sizeRaf = 0;
          ta.style.height = 'auto';
          ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
        });
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!AppState.isAuthed) { location.href = 'auth.html'; return; }
        const fd = new FormData(form);
        const body = (fd.get('body') || '').trim();
        if (!body) return;
        const submitBtn = page.querySelector('#answerSubmitBtn');
        submitBtn.disabled = true;
        submitBtn.textContent = '등록 중…';
        const showName = idBtn.getAttribute('aria-pressed') === 'true';
        try { localStorage.setItem(IDENTITY_KEY, showName ? '1' : '0'); } catch (e2) { /* 무시 */ }
        const res = await AppState.submitAnswer({ questionId: q.id, body, showName });
        if (!res.ok) {
          submitBtn.disabled = false;
          submitBtn.textContent = '등록';
          if (typeof showToast === 'function') showToast('답변을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.');
          return;
        }
        if (typeof trackEvent === 'function') trackEvent('mentor_answer_submitted', { questionId: q.id });
        close();
        renderList();
        if (typeof showToast === 'function') showToast('답변을 등록했어요');
      });
    }
  }

  /** 고정 글 상세 — 질문 상세와 같은 전체 화면 레이어. 답변 입력은 없다. */
  function openPinPage(id) {
    const p = pins.find(x => x.id === id);
    if (!p) return;
    const page = document.createElement('div');
    page.className = 'mentor-page';
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-modal', 'true');
    const faq = isFaqPin(p) ? parseFaqBody(p.body) : null;
    page.setAttribute('aria-label', pinLabel(p));
    page.innerHTML = `
      <div class="mentor-page__head">
        <button type="button" class="mentor-page__back" data-page-close>← 뒤로</button>
      </div>
      <div class="mentor-page__body">
        <div class="mentor-detail">
          <div class="mentor-detail__tags">
            <span class="mentor-pin__badge mentor-pin__badge--${escapeHtml(p.kind)}">${pinLabel(p)}</span>
          </div>
          <h3 class="mentor-detail__title">${escapeHtml(p.title)}</h3>
          ${faq ? faqHtml(faq) : `<p class="mentor-detail__body">${escapeHtml(p.body)}</p>`}
          <div class="mentor-detail__meta">${escapeHtml(p.author_label || '운영진')} · ${timeAgo(p.created_at)}</div>
        </div>
      </div>`;
    document.body.appendChild(page);
    document.body.classList.add('is-sheet-open');
    requestAnimationFrame(() => page.classList.add('is-open'));
    const close = () => {
      page.classList.remove('is-open');
      // 전체보기 위에서 열었으면 아래 화면이 남아 있으니 스크롤 잠금을 풀지 않는다
      if (!document.querySelector('.mentor-page.is-open')) document.body.classList.remove('is-sheet-open');
      setTimeout(() => page.remove(), 300);
    };
    page.addEventListener('click', (e) => { if (e.target.closest('[data-page-close]')) close(); });
    if (typeof trackEvent === 'function') trackEvent('mentor_pin_open', { kind: p.kind });
  }

  renderCountryFilter();
  renderList();

  document.body.classList.add('mentor-gating');
  Auth.init().then(() => {
    document.body.classList.remove('mentor-gating');
    if (!AppState.isAuthed) { showGuestLock(); return; }
    loadPins();
  });

  document.addEventListener('MOCK:updated', () => {
    renderCountryFilter();
    renderList();
  });
})();
