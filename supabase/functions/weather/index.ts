/**
 * weather — 기록에 붙일 "그 도시·그 날"의 날씨를 대신 조회하는 서버 함수.
 *
 * 왜 서버를 거치나
 *   휴대폰에서 Open-Meteo를 바로 부르면 사용자 IP 주소가 해외(Open-Meteo) 로그에 최대 90일 남는다.
 *   여기서 대신 부르면 Open-Meteo에는 이 서버의 주소와 "도시 중심 좌표·날짜·시"만 간다 —
 *   누구의 요청인지 알 수 있는 정보(IP·계정·이메일)는 넘어가지 않는다(개인정보처리방침 7항).
 *
 * 누가 부르나
 *   로그인한 회원만(verify_jwt). 기록 쓰기 화면의 js/song.js fetchWeatherAt().
 *
 * 요청  POST { lat, lng, date: 'YYYY-MM-DD', hour: 0~23 }
 *   lat·lng 는 앱이 찾은 "도시 중심" 좌표다. 그래도 소수 둘째 자리(약 1km)로 한 번 더 자른다.
 * 응답  { code, temp, at } 또는 { weather: null }
 *   예보 API와 기록 API(archive) 중 값이 있는 쪽을 쓴다(아래 order).
 *   날짜가 없거나 이상하면 조회하지 않는다 — 지금 날씨를 그때 날씨처럼 붙이지 않는다.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json(400, { error: 'invalid_json' }); }

  const lat = Number(input.lat), lng = Number(input.lng), hour = Number(input.hour);
  const date = typeof input.date === 'string' ? input.date : '';
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json(400, { error: 'bad_coords' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return json(200, { weather: null });
  const h = Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 12;

  const la = Math.round(lat * 100) / 100, lo = Math.round(lng * 100) / 100;
  const query = `?latitude=${la}&longitude=${lo}&hourly=temperature_2m,weather_code&timezone=auto&start_date=${date}&end_date=${date}`;
  const FORECAST = 'https://api.open-meteo.com/v1/forecast', ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
  // 예보 API는 지난 날을 두 달쯤까지만 채워 준다(그보다 오래면 값이 null). 기록 API는 최근 며칠이 아직 비어 있다.
  // 그래서 최근 30일은 예보 → 기록, 그보다 오래면 기록 → 예보 순으로 물어 값이 있는 쪽을 쓴다.
  const recent = Date.now() - Date.parse(`${date}T00:00:00Z`) < 30 * 864e5;
  const order = recent ? [FORECAST, ARCHIVE] : [ARCHIVE, FORECAST];
  const key = `${date}T${String(h).padStart(2, '0')}:00`;

  for (const base of order) {
    try {
      const res = await fetch(base + query);
      if (!res.ok) continue;
      const hourly = (await res.json()).hourly;
      if (!hourly || !hourly.time) continue;
      const i = Math.max(0, hourly.time.indexOf(key));
      const code = hourly.weather_code && hourly.weather_code[i];
      const temp = hourly.temperature_2m && hourly.temperature_2m[i];
      if (typeof code !== 'number') continue;
      return json(200, { code, temp: typeof temp === 'number' ? temp : null, at: hourly.time[i] });
    } catch { /* 다음 API로 */ }
  }
  return json(200, { weather: null });
});
