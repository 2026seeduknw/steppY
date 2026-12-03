/**
 * 작은 정지 지구본 — 기록하기 첫 화면 "my steps !" 카드에 다닌 도시마다 발자국을 찍어 보여 준다.
 * 사진이 아직 없어도 발자국 몇 걸음이 걸어가고 있다.
 *
 * 학교 찾기 지구본(js/components/school-globe.js)과 같은 지도 그림·색(연한 바다, 아이보리 땅)을 쓰지만
 * 끌기·확대·로고가 없다. 한 번 그리고 끝이라 가볍다.
 *
 *   MiniGlobe.draw(canvas, [[lat, lon], …], { size: 260, shiftLon: 27, shiftLat: -20 })
 *   점 순서 = 다닌 순서. 마지막 점이 지금 있는 곳(진하고 조금 크게).
 */
const MiniGlobe = (function () {
  const D2R = Math.PI / 180;
  const OCEAN = [218, 234, 245], LAND = [249, 247, 241], COAST = [176, 202, 194], GRID = [230, 242, 249];
  const INK = '#24344D';
  let maskP = null;

  /** 지도 사진 → 땅(1)/바다(0) 표. 학교 찾기 지구본과 같은 규칙 */
  function loadMask() {
    if (maskP) return maskP;
    maskP = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const cx = c.getContext('2d');
        cx.drawImage(img, 0, 0);
        const px = new Uint32Array(cx.getImageData(0, 0, w, h).data.buffer);
        const m = new Float32Array(w * h);
        for (let i = 0; i < px.length; i++) {
          const v = px[i], r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255;
          const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
          m[i] = (b > r * 1.1 && b >= g * 0.95 && lum < 0.6) ? 0 : 1;
        }
        resolve({ m, w, h });
      };
      img.onerror = reject;
      img.src = 'assets/globe/earth-equirect.webp';
    });
    return maskP;
  }
  function sample(M, u, v) {   // 쌍선형
    const fx = u * M.w - 0.5, fy = Math.max(0, Math.min(M.h - 1.001, v * M.h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const xa = (x0 + M.w) % M.w, xb = (x0 + 1) % M.w;
    const a = M.m[y0 * M.w + xa], b = M.m[y0 * M.w + xb], c = M.m[(y0 + 1) * M.w + xa], d = M.m[(y0 + 1) * M.w + xb];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  /** 여러 점의 가운데(구면 평균) */
  function centerOf(pts) {
    let x = 0, y = 0, z = 0;
    pts.forEach(([la, lo]) => { const φ = la * D2R, λ = lo * D2R; x += Math.cos(φ) * Math.cos(λ); y += Math.cos(φ) * Math.sin(λ); z += Math.sin(φ); });
    return [Math.atan2(z, Math.hypot(x, y)) / D2R, Math.atan2(y, x) / D2R];
  }

  function kmBetween([la1, lo1], [la2, lo2]) {
    const φ1 = la1 * D2R, φ2 = la2 * D2R, dφ = φ2 - φ1, dλ = (lo2 - lo1) * D2R;
    const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }

  async function draw(canvas, pts, o = {}) {
    const size = o.size || 260;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const res = Math.round(size * dpr);
    canvas.width = canvas.height = res;
    canvas.style.width = canvas.style.height = size + 'px';
    let M;
    try { M = await loadMask(); } catch (e) { return; }
    const ctx = canvas.getContext('2d');
    // 마지막 도시 근처(3,000km 안)의 가운데를 바라본다 — 서울처럼 먼 출발지까지 넣으면 가운데가 엉뚱한 바다가 되고
    // 교환 간 지역 도시들이 한 점으로 뭉친다. 먼 곳으로 가는 길은 지구 뒤로 넘어가는 점선으로 남는다.
    // 카드에서 보이는 쪽(지구본 왼쪽 위)에 오도록 살짝 비껴 돌린다
    const near = pts.length ? pts.filter(p => kmBetween(p, pts[pts.length - 1]) < 3000) : [];
    const [cLat, cLon] = near.length ? centerOf(near) : [37.5, 127];   // 아직 없으면 서울
    const lat0 = cLat + (o.shiftLat ?? -20), lon0 = cLon + (o.shiftLon ?? 27);
    const φ0 = lat0 * D2R, sφ0 = Math.sin(φ0), cφ0 = Math.cos(φ0), λ0 = lon0 * D2R;
    const R = res / 2 - dpr, c = res / 2, r2 = R * R;

    const img = ctx.createImageData(res, res), out = new Uint32Array(img.data.buffer);
    for (let py = 0; py < res; py++) {
      const Y = c - py - 0.5;
      if (Y * Y > r2) continue;
      for (let px = 0; px < res; px++) {
        const X = px + 0.5 - c, d2 = X * X + Y * Y;
        if (d2 > r2) continue;
        const nx = X / R, ny = Y / R, nz = Math.sqrt(1 - d2 / r2);
        const sz = nz * sφ0 + ny * cφ0;
        const lat = Math.asin(sz);
        const lon = λ0 + Math.atan2(nx, nz * cφ0 - ny * sφ0);
        let u = (lon / (2 * Math.PI) + 0.5) % 1; if (u < 0) u += 1;
        const m = sample(M, u, 0.5 - lat / Math.PI);
        const t = Math.max(0, Math.min(1, (m - 0.42) / 0.16));
        let r = OCEAN[0] + (LAND[0] - OCEAN[0]) * t, g = OCEAN[1] + (LAND[1] - OCEAN[1]) * t, b = OCEAN[2] + (LAND[2] - OCEAN[2]) * t;
        if (t < 0.5) {
          const latD = lat / D2R, lonD = lon / D2R;
          const dl = Math.abs(latD - Math.round(latD / 30) * 30) * D2R * R;
          const dn = Math.abs(lonD - Math.round(lonD / 30) * 30) * D2R * R * Math.cos(lat);
          if (Math.min(dl, dn) < 0.6 * dpr) { r = GRID[0]; g = GRID[1]; b = GRID[2]; }
        }
        const edge = Math.abs(m - 0.5);
        if (edge < 0.08) { const k = 1 - edge / 0.08; r += (COAST[0] - r) * k; g += (COAST[1] - g) * k; b += (COAST[2] - b) * k; }
        const shade = 0.93 + 0.07 * nz;
        out[py * res + px] = (255 << 24) | (((b * shade) & 255) << 16) | (((g * shade) & 255) << 8) | ((r * shade) & 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    // 가장자리 한 줄
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(36, 52, 77, 0.10)'; ctx.lineWidth = dpr; ctx.stroke();

    const project = (la, lo) => {
      const φ = la * D2R, λ = lo * D2R - λ0;
      const cosc = sφ0 * Math.sin(φ) + cφ0 * Math.cos(φ) * Math.cos(λ);
      if (cosc < 0) return null;
      return [c + R * Math.cos(φ) * Math.sin(λ), c - R * (cφ0 * Math.sin(φ) - sφ0 * Math.cos(φ) * Math.cos(λ))];
    };
    if (o.feet === false) return;
    // 다닌 도시마다 발자국 하나 — 다음 도시 쪽을 보고, 왼발·오른발을 번갈아. 마지막(지금 있는 곳)만 진하게.
    // 화면에서 너무 가까운 도시는 하나로 친다(같은 자리에 발자국이 겹쳐 뭉개지지 않게)
    const seen = [];
    const marks = [];
    pts.forEach((p, i) => {
      const q = project(p[0], p[1]); if (!q) return;
      if (seen.some(s => Math.hypot(s[0] - q[0], s[1] - q[1]) < 12 * dpr)) return;
      seen.push(q);
      const nx = pts[i + 1] && project(pts[i + 1][0], pts[i + 1][1]), pv = marks.length ? marks[marks.length - 1] : null;
      const ang = nx && Math.hypot(nx[0] - q[0], nx[1] - q[1]) > 2 ? Math.atan2(nx[1] - q[1], nx[0] - q[0])
        : pv ? Math.atan2(q[1] - pv.y, q[0] - pv.x) : -Math.PI / 4;
      marks.push({ x: q[0], y: q[1], ang, last: i === pts.length - 1 });
    });
    if (!marks.length) {
      // 사진이 아직 없어도 발자국이 걷고 있게 — 보이는 쪽(왼쪽 위)을 비스듬히 가로지르는 다섯 걸음
      for (let k = 0; k < 5; k++) marks.push({ x: c - R * 0.62 + k * R * 0.17, y: c - R * 0.12 - k * R * 0.13, ang: -0.65, last: k === 4, trail: true });
    }
    marks.forEach((m, k) => foot(ctx, m.x, m.y, m.ang, k % 2 ? 1 : -1, dpr * (m.last ? 1.45 : 1.2), m.last ? 1 : (m.trail ? 0.35 + k * 0.12 : 0.6)));
  }

  /** 발자국 하나 — (x,y)가 발바닥 가운데, ang 쪽으로 걷는다. side -1 왼발 / 1 오른발 */
  function foot(ctx, x, y, ang, side, k, alpha) {
    ctx.save();
    // 걷는 방향의 옆으로 조금 비껴 디딘다
    ctx.translate(x + Math.cos(ang + Math.PI / 2) * side * 2.6 * k, y + Math.sin(ang + Math.PI / 2) * side * 2.6 * k);
    ctx.rotate(ang + Math.PI / 2);   // 그림의 '위'가 걷는 방향
    ctx.globalAlpha = alpha;
    ctx.fillStyle = INK; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.2 * k;
    const blob = (draw) => { ctx.beginPath(); draw(); ctx.stroke(); ctx.fill(); };
    // 발바닥(앞이 넓은 달걀꼴)
    blob(() => ctx.ellipse(0, 0.6 * k, 2.7 * k, 4.2 * k, 0, 0, Math.PI * 2));
    // 발가락 넷 — 엄지가 안쪽(side 반대편)
    const toes = [[-2.4, -4.9, 1.15], [-0.7, -5.9, 0.95], [0.9, -5.7, 0.85], [2.3, -4.8, 0.75]];
    toes.forEach(([tx, ty, r]) => blob(() => ctx.arc(-side * tx * k, ty * k, r * k, 0, Math.PI * 2)));
    ctx.restore();
  }

  return { draw };
})();
