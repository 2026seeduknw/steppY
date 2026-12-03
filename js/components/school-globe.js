/**
 * 학교 찾기 — 지구본 보기. 파견교 로고를 실제 위치(학교 좌표)에 올려 "어디에 어느 학교가 있는지" 한눈에 보게 한다.
 *
 * 그리는 방법
 *   세계 지도 한 장(assets/globe/earth-equirect.webp, 랜딩 지구본과 같은 그림)을 정사영으로 구면에 입힌다.
 *   화면 픽셀마다 "그 자리가 지구의 어느 위도·경도인지"를 거꾸로 구해 지도에서 색을 가져온다.
 *   끌 때만 다시 그린다(가만히 있으면 아무 계산도 하지 않는다).
 *
 * 로고
 *   캔버스 위에 DOM 버튼으로 얹는다 — 누를 수 있어야 하고, 글자(약어)도 선명해야 해서.
 *   QS 순위가 높은 학교부터 자리를 잡고, 이미 잡힌 로고와 겹치면 그 로고에 "+N"으로 묶는다.
 *   묶음을 누르면 그 자리로 확대한다. 끝까지 확대해도 겹치는(같은 도시) 학교들은 목록으로 보여준다.
 *
 * 경계선
 *   나라 사이 경계와 미국 주 경계를 지도 위에 선으로 긋는다(assets/globe/borders.json,
 *   tools/build-globe-borders.py 로 Natural Earth 공개 자료에서 만든 것). 해안선은 지도 그림에 이미 있다.
 *
 * 이름표
 *   지도만 보면 어느 나라인지 모르겠다는 의견이 있어 글자를 얹었다(로고 아래 층, 누를 수 없음).
 *   기본 크기에서는 대륙 이름(유럽·북미…)과 학교가 많은 나라부터, 확대하면 나라 이름을 모두,
 *   더 확대하면 도시 이름까지. 로고나 다른 이름표와 겹치면 그 이름표는 빼고 그린다.
 *
 * 쓰는 법: SchoolGlobe.mount(el, { onOpen(id) }) → SchoolGlobe.update(schools)
 */
const SchoolGlobe = (function () {
  const D2R = Math.PI / 180;
  const LOGO = 30;          // 로고 지름(css px)
  const MIN_GAP = 26;       // 로고 중심끼리 이보다 가까우면 묶는다
  const ZOOMS = [1, 1.8, 3.2, 5.5];

  let host = null, canvas = null, ctx = null, layer = null, labelLayer = null, pop = null, opts = {};
  let tex = null, texW = 0, texH = 0;          // 지도 픽셀(Uint32)
  let size = 0, res = 0;                        // css 크기, 그리는 해상도
  let lon0 = 10, lat0 = 30, zi = 0;             // 화면 가운데의 경도·위도, 확대 단계(목표)
  let zoom = 1;                                 // 지금 배율 — 단계 사이를 부드럽게 옮겨 간다(setZoom)
  let schools = [];
  let dirty = false, raf = 0;

  /* ------------------------------------------------------------ 준비 */
  function mount(el, o) {
    host = el; opts = o || {};
    host.classList.add('sglobe');
    host.innerHTML = `
      <div class="sglobe__stage">
        <canvas class="sglobe__earth" aria-hidden="true"></canvas>
        <div class="sglobe__labels" aria-hidden="true"></div>
        <div class="sglobe__logos" role="list" aria-label="지구본 위 학교 로고"></div>
      </div>
      <div class="sglobe__pop" hidden></div>
      <div class="sglobe__bar">
        <p class="sglobe__hint">끌어서 돌리고, 로고를 누르면 학교 정보가 열려요.<br><b>+숫자</b>는 그 근처에 학교가 그만큼 더 있다는 뜻이에요.<br>누르면 확대돼요.</p>
        <div class="sglobe__zoom">
          <button type="button" data-zoom="-1" aria-label="축소">−</button>
          <button type="button" data-zoom="1" aria-label="확대">+</button>
        </div>
      </div>`;
    canvas = host.querySelector('.sglobe__earth');
    ctx = canvas.getContext('2d');
    layer = host.querySelector('.sglobe__logos');
    labelLayer = host.querySelector('.sglobe__labels');
    pop = host.querySelector('.sglobe__pop');
    host.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => setZoom(zi + Number(b.dataset.zoom))));
    wireDrag();
    layer.addEventListener('click', onLogoClick);
    pop.addEventListener('click', onPopClick);
    loadTexture();
    loadBorders();
    new ResizeObserver(() => { measure(); request(); }).observe(host);
    measure();
  }

  function measure() {
    const w = host.querySelector('.sglobe__stage').clientWidth;
    if (!w || w === size) return;
    size = w;
    // 가만히 있을 때는 휴대폰 화면 밀도(3배)까지 선명하게, 최대 900px. 끄는 동안은 drawEarth가 절반으로 낮춘다
    res = Math.min(900, Math.round(size * Math.min(3, window.devicePixelRatio || 1)));
    canvas.width = canvas.height = res;
  }

  function loadTexture() {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = texW = img.naturalWidth; c.height = texH = img.naturalHeight;
      const cx = c.getContext('2d');
      cx.drawImage(img, 0, 0);
      tex = new Uint32Array(cx.getImageData(0, 0, texW, texH).data.buffer);
      buildMask(tex);
      request();
    };
    img.src = 'assets/globe/earth-equirect.webp';
  }

  /**
   * 사진 같은 지구 대신 일러스트 — 땅·바다 두 가지 색에 얇은 해안선과 옅은 위·경선만.
   * 지도 사진에서는 "땅인지 바다인지"(0~1)만 뽑아 살짝 흐린다. 그릴 때 이 값을 이웃 네 칸에서
   * 섞어(쌍선형) 0.5 자리를 해안선으로 삼으니, 확대해도 계단처럼 깨지지 않고 매끈하다.
   */
  let mask = null;
  function buildMask(px) {
    const raw = new Float32Array(texW * texH);
    for (let i = 0; i < px.length; i++) {
      const c = px[i], r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
      const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      raw[i] = (b > r * 1.1 && b >= g * 0.95 && lum < 0.6) ? 0 : 1;   // 파랗고 어두우면 바다
    }
    // 3×3 평균으로 한 번 흐려 해안선이 계단이 되지 않게
    mask = new Float32Array(texW * texH);
    for (let y = 0; y < texH; y++) for (let x = 0; x < texW; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= texH) continue;
        for (let dx = -1; dx <= 1; dx++) { const xx = (x + dx + texW) % texW; sum += raw[yy * texW + xx]; n++; } }
      mask[y * texW + x] = sum / n;
    }
  }
  function maskAt(u, v) {      // u,v: 0~1, 쌍선형
    const fx = u * texW - 0.5, fy = Math.max(0, Math.min(texH - 1.001, v * texH - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const xa = (x0 + texW) % texW, xb = (x0 + 1) % texW, y1 = y0 + 1;
    const a = mask[y0 * texW + xa], b = mask[y0 * texW + xb], c = mask[y1 * texW + xa], d = mask[y1 * texW + xb];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  /* 색 — 연한 파스텔 바다 + 아이보리 땅(2026-11-26 정함).
     땅은 예전 아이보리 [246,240,224]보다 하얗고 노란기를 뺀 값. 예전 바다는 [205,227,236] */
  const PAL = {
    ocean: [218, 234, 245], grid: [230, 242, 249], land: [249, 247, 241], coast: [176, 202, 194],
    state: 'rgba(110, 132, 122, 0.30)',     // 미국 주 경계
    country: 'rgba(96, 120, 110, 0.50)'     // 나라 경계
  };
  const OCEAN = PAL.ocean, GRID = PAL.grid, LAND = PAL.land, COAST = PAL.coast;

  let borders = null;   // { countries: [[lon,lat,…]×100], usStates: [...] }
  function loadBorders() {
    fetch('assets/globe/borders.json').then(r => r.json()).then(d => {
      const k = 1 / (d.scale || 100);
      const conv = (lines) => lines.map(l => { const a = new Float32Array(l.length); for (let i = 0; i < l.length; i++) a[i] = l[i] * k; return a; });
      borders = { countries: conv(d.countries || []), usStates: conv(d.usStates || []) };
      request();
    }).catch(() => { /* 경계선이 없어도 지구본은 그대로 쓸 수 있다 */ });
  }

  /** 선을 긋는다 — 앞면에 있는 점끼리만 잇는다(뒤로 넘어가는 자리에서 끊는다) */
  function strokeLines(lines, scale, color, width) {
    const R = radius() * scale, c = canvas.width / 2;
    const φ0 = lat0 * D2R, sφ0 = Math.sin(φ0), cφ0 = Math.cos(φ0);
    ctx.beginPath();
    for (const l of lines) {
      let pen = false;
      for (let i = 0; i < l.length; i += 2) {
        const φ = l[i + 1] * D2R, λ = (l[i] - lon0) * D2R;
        const cφ = Math.cos(φ), sφ = Math.sin(φ), cλ = Math.cos(λ);
        const cosc = sφ0 * sφ + cφ0 * cφ * cλ;
        if (cosc < 0) { pen = false; continue; }
        const x = c + R * cφ * Math.sin(λ), y = c - R * (cφ0 * sφ - sφ0 * cφ * cλ);
        if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  function drawBorders() {
    if (!borders) return;
    const scale = canvas.width / size;
    // 미국 주 경계는 나라 경계보다 옅고 가늘게 — 나라 경계가 위에 오도록 먼저 긋는다
    strokeLines(borders.usStates, scale, PAL.state, zoom >= 1.8 ? 0.7 : 0.5);
    strokeLines(borders.countries, scale, PAL.country, zoom >= 1.8 ? 1 : 0.8);
  }

  /* ------------------------------------------------------------ 투영 */
  const radius = () => (size / 2 - 6) * zoom;

  /** 위도·경도 → 화면 좌표(css px). 뒤편이면 null */
  function project(lat, lon) {
    const φ = lat * D2R, λ = (lon - lon0) * D2R, φ0 = lat0 * D2R;
    const cosc = Math.sin(φ0) * Math.sin(φ) + Math.cos(φ0) * Math.cos(φ) * Math.cos(λ);
    if (cosc < 0.05) return null;
    const R = radius();
    const x = R * Math.cos(φ) * Math.sin(λ);
    const y = R * (Math.cos(φ0) * Math.sin(φ) - Math.sin(φ0) * Math.cos(φ) * Math.cos(λ));
    const px = size / 2 + x, py = size / 2 - y;
    if (px < -LOGO || py < -LOGO || px > size + LOGO || py > size + LOGO) return null;
    return { x: px, y: py, depth: cosc };
  }

  /** Math.atan2 근사 — 최대 오차 약 0.0015 rad */
  function atan2f(y, x) {
    const ax = Math.abs(x), ay = Math.abs(y);
    const mx = ax > ay ? ax : ay;
    if (mx === 0) return 0;
    const a = (ax < ay ? ax : ay) / mx, s = a * a;
    let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
    if (ay > ax) r = 1.57079637 - r;
    if (x < 0) r = 3.14159274 - r;
    return y < 0 ? -r : r;
  }
  let imgBuf = null, outBuf = null;

  function drawEarth() {
    if (!mask || !res) return;
    // 끄는 동안에는 절반 해상도로 빠르게, 손을 떼면 원래 해상도로 다시 그린다(움직일 때 끊기지 않게)
    const want = isMoving() ? Math.min(400, Math.round(res / 2)) : res;
    if (canvas.width !== want) canvas.width = canvas.height = want;
    const res_ = want;
    if (!imgBuf || imgBuf.width !== res_) { imgBuf = ctx.createImageData(res_, res_); outBuf = new Uint32Array(imgBuf.data.buffer); }
    const img = imgBuf, out = outBuf;
    out.fill(0);
    const scale = res_ / size;
    const R = radius() * scale, c = res_ / 2;
    const φ0 = lat0 * D2R, sφ0 = Math.sin(φ0), cφ0 = Math.cos(φ0);
    const λ0 = lon0 * D2R;
    const r2 = R * R;
    for (let py = 0; py < res_; py++) {
      const Y = (c - py - 0.5);
      if (Y * Y > r2) continue;
      for (let px = 0; px < res_; px++) {
        const X = (px + 0.5 - c);
        const d2 = X * X + Y * Y;
        if (d2 > r2) continue;
        const nx = X / R, ny = Y / R, nz = Math.sqrt(1 - d2 / r2);
        // 화면 한 점 → 위도·경도. asin·atan2가 이 반복의 대부분이라 근사식으로(오차 0.1°, 지도 한 칸 0.35°보다 작다)
        const sz = nz * sφ0 + ny * cφ0;
        const lat = atan2f(sz, Math.sqrt(Math.max(0, 1 - sz * sz)));
        let lon = λ0 + atan2f(nx, nz * cφ0 - ny * sφ0);
        let u = ((lon / (2 * Math.PI)) + 0.5) % 1; if (u < 0) u += 1;
        const v = 0.5 - lat / Math.PI;
        const m = maskAt(u, v);
        // 땅/바다 섞기(0.5 근처만 부드럽게), 해안선은 0.5 부근 얇은 띠 — 화면 픽셀 기준 두께라 확대해도 같은 굵기
        const edge = Math.abs(m - 0.5);
        const t = Math.max(0, Math.min(1, (m - 0.42) / 0.16));
        let r = OCEAN[0] + (LAND[0] - OCEAN[0]) * t, g = OCEAN[1] + (LAND[1] - OCEAN[1]) * t, b = OCEAN[2] + (LAND[2] - OCEAN[2]) * t;
        if (t < 0.5) {
          // 바다에 30°마다 옅은 위·경선
          const latD = lat / D2R, lonD = lon / D2R;
          const dl = Math.abs(latD - Math.round(latD / 30) * 30) * D2R * R;
          const dn = Math.abs(lonD - Math.round(lonD / 30) * 30) * D2R * R * Math.cos(lat);
          if (Math.min(dl, dn) < 0.7) { r = GRID[0]; g = GRID[1]; b = GRID[2]; }
        }
        const cw = 0.06 / Math.max(1, zoom * 0.6);
        if (edge < cw) { const k = 1 - edge / cw; r += (COAST[0] - r) * k; g += (COAST[1] - g) * k; b += (COAST[2] - b) * k; }
        const shade = 0.94 + 0.06 * nz;   // 가장자리만 아주 살짝
        out[py * res_ + px] = (255 << 24) | (((b * shade) & 255) << 16) | (((g * shade) & 255) << 8) | ((r * shade) & 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    drawBorders();
  }

  /* ------------------------------------------------------------ 로고 */
  function initials(name) {
    return String(name || '?').replace(/\(.*?\)/g, '').split(/\s+/).filter(w => /^[A-Z]/.test(w)).slice(0, 3).map(w => w[0]).join('') || String(name || '?')[0];
  }
  function logoInner(s) {
    const file = typeof SCHOOL_LOGOS !== 'undefined' && SCHOOL_LOGOS[s.id];
    return file ? `<img src="assets/school-logos/${file}" alt="" draggable="false">` : `<span>${initials(s.name)}</span>`;
  }

  let groups = [];   // [{ x, y, depth, list: [school] }]
  function placeLogos() {
    const seen = schools
      .filter(s => typeof s.lat === 'number' && typeof s.lng === 'number')
      .map(s => ({ s, p: project(s.lat, s.lng) }))
      .filter(o => o.p)
      .sort((a, b) => (a.s.qsRank || 9999) - (b.s.qsRank || 9999));
    groups = [];
    seen.forEach(({ s, p }) => {
      const near = groups.find(g => Math.hypot(g.x - p.x, g.y - p.y) < MIN_GAP);
      if (near) near.list.push(s);
      else groups.push({ x: p.x, y: p.y, depth: p.depth, list: [s] });
    });
    // 로고 버튼은 학교마다 한 번만 만들고, 끌 때는 자리(transform)만 옮긴다.
    // 예전에는 프레임마다 전부 새로 만들어 이미지가 다시 디코딩되며 끊겼다.
    const keep = new Set();
    groups.forEach((g, i) => {
      const s = g.list[0], more = g.list.length - 1;
      let b = logoNodes.get(s.id);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'sglobe__logo';
        b.setAttribute('role', 'listitem');
        b.innerHTML = logoInner(s);
        b._more = 0;
        const img = b.querySelector('img');
        // 흰 글자 로고는 흰 동그라미 위에서 안 보인다 — 진한 바탕으로(logo-fit.js isLightLogo)
        if (img) {
          const check = () => { if (typeof isLightLogo === 'function' && isLightLogo(img)) b.classList.add('is-light'); };
          if (img.complete && img.naturalWidth) check(); else img.addEventListener('load', check, { once: true });
        }
        layer.appendChild(b);
        logoNodes.set(s.id, b);
      }
      if (b._more !== more) {
        b._more = more;
        b.classList.toggle('has-more', more > 0);
        const tag = b.querySelector('.sglobe__more');
        if (more && !tag) b.insertAdjacentHTML('beforeend', `<b class="sglobe__more">+${more}</b>`);
        else if (more) tag.textContent = `+${more}`;
        else if (tag) tag.remove();
        b.setAttribute('aria-label', `${s.name}${more ? ` 외 ${more}곳` : ''}`);
      }
      b.dataset.g = i;
      const sc = 0.75 + 0.25 * g.depth;
      b.style.transform = `translate(${(g.x - LOGO / 2).toFixed(1)}px,${(g.y - LOGO / 2).toFixed(1)}px) scale(${sc.toFixed(2)})`;
      b.style.zIndex = Math.round(g.depth * 100);
      keep.add(s.id);
    });
    for (const [id, b] of logoNodes) if (!keep.has(id)) { b.remove(); logoNodes.delete(id); }
  }
  const logoNodes = new Map();   // 학교 id → 로고 버튼

  /* ------------------------------------------------------------ 이름표(대륙 · 나라 · 도시) */
  // 대륙 이름 자리 — 학교 좌표 평균은 '아시아/오세아니아'처럼 넓은 묶음에서 바다 한가운데로 가서 고정해 둔다
  const CONTINENTS = [
    { name: '유럽', lat: 50, lon: 30 },
    { name: '북미', lat: 50, lon: -100 },
    { name: '중남미', lat: -12, lon: -62 },
    { name: '아시아', lat: 42, lon: 100 },
    { name: '오세아니아', lat: -27, lon: 134 },
    { name: '아프리카', lat: 4, lon: 20 }
  ];
  /** 학교 묶음 → [{ name, lat, lon, n }] (좌표는 학교 위치 평균, 경도는 단위 벡터 평균) */
  function centroids(keyOf) {
    const m = new Map();
    schools.forEach(sc => {
      if (typeof sc.lat !== 'number' || typeof sc.lng !== 'number') return;
      const k = keyOf(sc);
      if (!k) return;
      const o = m.get(k) || { name: k, la: 0, x: 0, y: 0, n: 0 };
      o.la += sc.lat; o.x += Math.cos(sc.lng * D2R); o.y += Math.sin(sc.lng * D2R); o.n++;
      m.set(k, o);
    });
    // 평균 자리는 나라 밖일 수 있다(캐나다 학교들 평균 → 미국 중부). 평균에 가장 가까운 '그 나라 학교' 자리에 붙인다
    return [...m.values()].map(o => {
      const lat = o.la / o.n, lon = Math.atan2(o.y, o.x) / D2R;
      let best = null, bd = Infinity;
      schools.forEach(sc => {
        if (keyOf(sc) !== o.name || typeof sc.lat !== 'number') return;
        const d = (sc.lat - lat) ** 2 + ((((sc.lng - lon + 540) % 360) - 180) * Math.cos(lat * D2R)) ** 2;
        if (d < bd) { bd = d; best = sc; }
      });
      return { name: o.name, lat: best ? best.lat : lat, lon: best ? best.lng : lon, n: o.n };
    });
  }
  function nearestContinent(sc) {
    let best = null, bd = Infinity;
    CONTINENTS.forEach(c => {
      const d = Math.acos(Math.min(1, Math.sin(sc.lat * D2R) * Math.sin(c.lat * D2R) + Math.cos(sc.lat * D2R) * Math.cos(c.lat * D2R) * Math.cos((sc.lng - c.lon) * D2R)));
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }
  let labelCache = null;
  function placeLabels() {
    if (!labelLayer) return;
    // 이미 차지한 자리 — 로고(지름 LOGO)부터 넣어 두고, 이름표를 하나씩 넣으며 겹치면 건너뛴다
    const taken = groups.map(g => ({ l: g.x - LOGO / 2, t: g.y - LOGO / 2, r: g.x + LOGO / 2, b: g.y + LOGO / 2 }));
    const hit = (a) => taken.some(o => a.l < o.r && a.r > o.l && a.t < o.b && a.b > o.t);
    const out = [];
    const tryPlace = (text, lat, lon, kind, fs) => {
      const p = project(lat, lon);
      if (!p) return;
      const w = [...text].reduce((a, ch) => a + (/[\u3131-\uD79D]/.test(ch) ? fs * 1.02 : fs * 0.6), 0) + 6;
      const h = fs + 6;
      // 로고 바로 아래 → 위 → 오른쪽 → 왼쪽 → 제자리 순서로 빈자리를 찾는다
      const tries = [[0, LOGO / 2 + h / 2 + 1], [0, -(LOGO / 2 + h / 2 + 1)], [LOGO / 2 + w / 2 + 2, 0], [-(LOGO / 2 + w / 2 + 2), 0], [0, 0]];
      for (const [dx, dy] of tries) {
        const cx = p.x + dx, cy = p.y + dy;
        const box = { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2 };
        if (box.l < 2 || box.t < 2 || box.r > size - 2 || box.b > size - 2) continue;
        // 지구 가장자리 밖으로 삐져나가지 않게
        const R = radius(), mx = size / 2, my = size / 2;
        if (Math.hypot(Math.max(Math.abs(box.l - mx), Math.abs(box.r - mx)), Math.max(Math.abs(box.t - my), Math.abs(box.b - my))) > R * 1.02 && zoom === 1) continue;
        if (hit(box)) continue;
        taken.push(box);
        out.push(`<span class="sglobe__label sglobe__label--${kind}" style="transform:translate(${(cx - w / 2).toFixed(1)}px,${(cy - h / 2).toFixed(1)}px);font-size:${fs}px;opacity:${(0.55 + 0.45 * p.depth).toFixed(2)}">${text}</span>`);
        return;
      }
    };
    const z = ZOOMS[zi];
    // 이름표 자리(학교 평균 위치)는 학교 목록이 바뀔 때만 다시 구한다 — 끄는 동안 프레임마다 구하면 무겁다
    if (!labelCache) {
      const used = new Set(schools.filter(sc => typeof sc.lat === 'number').map(sc => nearestContinent(sc).name));
      labelCache = {
        continents: CONTINENTS.filter(c => used.has(c.name)),
        countries: centroids(sc => sc.country).sort((a, b) => b.n - a.n),
        cities: null
      };
    }
    // 대륙 — 지금 목록에 학교가 있는 대륙만
    if (zi === 0) labelCache.continents.forEach(c => tryPlace(c.name, c.lat, c.lon, 'continent', 13));
    // 나라 — 학교가 많은 나라부터 자리를 준다
    labelCache.countries.forEach(c => tryPlace(c.name, c.lat, c.lon, 'country', z >= 3 ? 11.5 : 10.5));
    // 도시 — 많이 확대했을 때만
    if (z >= 3) {
      if (!labelCache.cities) labelCache.cities = centroids(sc => sc.city).sort((a, b) => b.n - a.n);
      labelCache.cities.forEach(c => tryPlace(c.name, c.lat, c.lon, 'city', 9.5));
    }
    labelLayer.innerHTML = out.join('');
  }

  function render(now) {
    raf = 0;
    if (!dirty) return;
    dirty = false;
    now = now || performance.now();
    stepZoom(now);
    stepInertia(now);
    measure();
    drawEarth();
    placeLogos();
    placeLabels();
  }
  function request() { dirty = true; if (!raf) raf = requestAnimationFrame(render); }

  /* ------------------------------------------------------------ 조작 */
  /* 확대·축소는 단계 사이를 0.32초에 걸쳐 옮겨 간다(배율과 가운데를 함께). 예전에는 한 번에 뛰어 어디로 갔는지 놓쳤다 */
  let zoomAnim = null, inertia = null;
  const isMoving = () => !!((drag && moved) || zoomAnim || inertia);
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  function stepZoom(now) {
    if (!zoomAnim) return;
    const a = zoomAnim, t = Math.min(1, (now - a.t0) / 320), k = ease(t);
    zoom = a.z0 + (a.z1 - a.z0) * k;
    lat0 = a.lat0 + (a.lat1 - a.lat0) * k;
    lon0 = a.lon0 + a.dlon * k;
    if (t >= 1) zoomAnim = null;
    dirty = true;   // 다음 프레임도 그린다(끝난 프레임은 원래 해상도로 한 번 더)
    if (!raf) raf = requestAnimationFrame(render);
  }
  /* 손을 떼면 끌던 속도로 조금 더 돌다가 멈춘다 */
  function stepInertia(now) {
    if (!inertia) return;
    const dt = Math.min(48, now - inertia.t);
    inertia.t = now;
    lon0 += inertia.vx * dt;
    lat0 = Math.max(-80, Math.min(80, lat0 + inertia.vy * dt));
    const decay = Math.exp(-dt / 280);
    inertia.vx *= decay; inertia.vy *= decay;
    if (Math.hypot(inertia.vx, inertia.vy) < 0.0015) inertia = null;
    dirty = true;
    if (!raf) raf = requestAnimationFrame(render);
  }

  function setZoom(next, focus) {
    zi = Math.max(0, Math.min(ZOOMS.length - 1, next));
    inertia = null;
    const lat1 = focus ? Math.max(-80, Math.min(80, focus.lat)) : lat0;
    const dlon = focus ? ((((focus.lon - lon0) % 360) + 540) % 360) - 180 : 0;   // 짧은 쪽으로 돈다
    zoomAnim = { t0: performance.now(), z0: zoom, z1: ZOOMS[zi], lat0, lat1, lon0, dlon };
    host.querySelector('[data-zoom="-1"]').disabled = zi === 0;
    host.querySelector('[data-zoom="1"]').disabled = zi === ZOOMS.length - 1;
    closePop();
    request();
  }

  let drag = null, moved = false;
  function wireDrag() {
    const stage = host.querySelector('.sglobe__stage');
    stage.addEventListener('pointerdown', (e) => {
      inertia = null;
      drag = { x: e.clientX, y: e.clientY, lon: lon0, lat: lat0, hist: [] };
      moved = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) { moved = true; closePop(); }
      e.preventDefault();
      const k = 180 / Math.PI / radius();
      lon0 = drag.lon - dx * k;
      lat0 = Math.max(-80, Math.min(80, drag.lat + dy * k));
      // 최근 0.1초의 움직임으로 손을 뗄 때 속도를 잰다
      const t = performance.now();
      drag.hist.push({ t, lon: lon0, lat: lat0 });
      while (drag.hist.length > 2 && t - drag.hist[0].t > 100) drag.hist.shift();
      request();
    }, { passive: false });
    const end = () => {
      if (!drag) return;
      const wasMoving = moved, h = drag.hist;
      drag = null;
      if (!wasMoving) return;
      const a = h[0], b = h[h.length - 1];
      const dt = b && a ? b.t - a.t : 0;
      // 마지막 움직임이 최근이고 충분히 빠를 때만 미끄러진다(멈췄다 떼면 그 자리에)
      if (dt > 10 && performance.now() - b.t < 60) {
        const vx = (b.lon - a.lon) / dt, vy = (b.lat - a.lat) / dt;
        if (Math.hypot(vx, vy) > 0.01) inertia = { vx, vy, t: performance.now() };
      }
      request();   // 손을 떼면 선명하게 다시
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    // 데스크톱 휠로 확대·축소
    // 트랙패드는 한 번 쓸어도 휠 이벤트가 수십 개 온다 — 모아서 0.35초에 한 단계만
    let wheelAcc = 0, wheelAt = 0;
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      wheelAcc += e.deltaY;
      const now = performance.now();
      if (Math.abs(wheelAcc) < 40 || now - wheelAt < 350) return;
      setZoom(zi + (wheelAcc < 0 ? 1 : -1));
      wheelAcc = 0; wheelAt = now;
    }, { passive: false });
  }

  function onLogoClick(e) {
    if (moved) { moved = false; return; }
    const b = e.target.closest('[data-g]');
    if (!b) return;
    const g = groups[Number(b.dataset.g)];
    if (!g) return;
    if (g.list.length === 1) { closePop(); if (opts.onOpen) opts.onOpen(g.list[0].id); return; }
    // 묶음 — 더 확대할 수 있으면 그 자리로 확대, 끝까지 확대했으면 목록
    if (zi < ZOOMS.length - 1) {
      const lat = g.list.reduce((a, s) => a + s.lat, 0) / g.list.length;
      const lon = g.list.reduce((a, s) => a + s.lng, 0) / g.list.length;
      setZoom(zi + 1, { lat, lon });
      return;
    }
    openPop(g);
  }

  function openPop(g) {
    pop.innerHTML = `<p class="sglobe__pop-title">${g.list[0].city || g.list[0].countryEn || ''} · ${g.list.length}곳</p>
      <ul>${g.list.map(s => `<li><button type="button" data-open="${s.id}"><span class="sglobe__pop-logo">${logoInner(s)}</span>${s.name}</button></li>`).join('')}</ul>`;
    pop.hidden = false;
    // 바깥(지구본 밖·다른 화면)을 누르거나 페이지를 굴리면 닫는다 — 예전에는 그대로 남아 시트 위에까지 떠 있었다
    setTimeout(() => {
      document.addEventListener('pointerdown', outsidePop, true);
      window.addEventListener('scroll', closePop, { passive: true, once: true });
    }, 0);
    const left = Math.max(8, Math.min(size - 228, g.x - 110));
    const top = g.y + LOGO / 2 + 6 + 200 > size ? Math.max(8, g.y - LOGO / 2 - 6 - Math.min(200, pop.offsetHeight)) : g.y + LOGO / 2 + 6;
    // 목록은 지구본(원 모양으로 잘림) 밖에 둔다 — 지구본 자리만큼 옮겨 놓는다
    const st = host.querySelector('.sglobe__stage');
    pop.style.left = (st.offsetLeft + left) + 'px'; pop.style.top = (st.offsetTop + top) + 'px';
  }
  function closePop() {
    if (pop) pop.hidden = true;
    document.removeEventListener('pointerdown', outsidePop, true);
    window.removeEventListener('scroll', closePop);
  }
  function outsidePop(e) { if (pop && !pop.contains(e.target)) closePop(); }
  function onPopClick(e) {
    const b = e.target.closest('[data-open]');
    if (b && opts.onOpen) { closePop(); opts.onOpen(b.dataset.open); }
  }

  /* ------------------------------------------------------------ 바깥에서 */
  /** 보여줄 학교를 바꾼다(필터 결과). 처음이면 학교들이 모인 쪽으로 돌려 둔다 */
  function update(list, { recenter } = {}) {
    schools = list || [];
    labelCache = null;
    if (recenter) {
      const pts = schools.filter(s => typeof s.lat === 'number');
      if (pts.length) {
        // 경도는 평균 대신 단위 벡터 평균 — 날짜변경선을 넘는 묶음(미주+아시아)에서 엉뚱한 바다로 가지 않게
        let x = 0, y = 0, la = 0;
        pts.forEach(s => { x += Math.cos(s.lng * D2R); y += Math.sin(s.lng * D2R); la += s.lat; });
        lon0 = Math.atan2(y, x) / D2R;
        lat0 = Math.max(-60, Math.min(60, la / pts.length));
      }
    }
    closePop();
    request();
  }

  return { mount, update };
})();
