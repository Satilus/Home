// «Тю і де світло?» — Cloudflare Worker «home» (https://home.gfatalll.workers.dev).
// 1) GET /status   — живий стан світла з кабінету мешканця OkLand для svitlo.html (немає CORS у OkLand).
// 2) щохвилини (Cron Trigger) — перевіряє OkLand, веде історію змін і одразу надсилає web-push підписаним пристроям.
// 3) GET /dtek — графік відключень ДТЕК (YASNO) для черги будинку (черга визначається за адресою, кеш у KV);
//    GET /history  — історія змін усіх секцій; GET /vapid — публічний ключ для підписки;
//    POST /subscribe, POST /unsubscribe — підписка пристрою (з його секцією й порогом заряду).
// Сховище — KV «svitlo» (прив'язка SV): vapid (ключі, створюються тут же, при першому зверненні),
// state (історія й останні стани), push (підписки). Ключів і паролів у коді немає.
// 4) GET /tuya — стан домашніх пристроїв Tuya/Moes/Smart Life (лише читання; керування немає).
//    Ключі хмарного проєкту Tuya — лише в секретах Cloudflare: TUYA_ID, TUYA_SECRET (необов'язково TUYA_HOST,
//    за замовчуванням https://openapi.tuyaeu.com — дата-центр Central Europe). Назовні не віддаються id, ключі, IP.
// 5) GET /city, POST /city/subscribe, POST /city/unsubscribe — застосунок для друзів «Тю, є світло?» (ye/): лише «світло від міста є / немає / невідомо»
//    і відколи, без ключа й без жодних даних квартири; пуші друзям — після пушів квартири.
// Розгортання: Cloudflare Workers Builds з wrangler.toml у корені репозиторію — автоматично після push.

const API = 'https://portalbot.clientbot.space/api/light/status/';
const ORIGINS = ['https://satilus.github.io'];
const SUBJ = 'https://satilus.github.io/Home/';
const KEEP = 40 * 864e5;
const TRACK = 2;   // Будинок 56 · Секція 3
/* Бюджет безплатного KV — 1000 записів/добу. Витрати при поточних налаштуваннях:
   позначка «перевірено» раз на 15 хв — 96; зміни «світло є/немає» й батареї→«живлення немає» (по 1 запису) — зазвичай 10–40;
   короткі збої OkLand («немає даних») — до ~40; підписки й тестові пуші — одиниці. Разом ≈ 150–200/добу, тобто запас у 5 разів.
   Перехід grid↔charging (заряд АКБ, світло є весь час) в історію не пишемо. */
const BEAT = 15 * 60e3;   // як часто оновлювати позначку «перевірено» без змін
const GAP = 35 * 60e3;    // перевірка не запускалась довше — у даних пропуск (> BEAT з запасом)
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.googleapis\.com)$/;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Key', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const path = new URL(req.url).pathname;
    if (path === '/city' || path.startsWith('/city/')) return await cityApi(req, env, path, cors);
    try {
      /* страховка: якщо щохвилинна перевірка давно не запускалась, запустити її зараз, у фоні */
      if (req.method === 'GET' && env.SV && (path === '/status' || path === '/history')) ctx.waitUntil((async () => { const st = await getJ(env, 'st'); if (!st || !st.checked || Date.now() - st.checked > 20 * 60e3) await tick(env); })().catch(() => {}));
      if (req.method === 'GET' && (path === '/' || path === '/status')) return await liveStatus(ctx, cors);
      if (req.method === 'GET' && path === '/history') {
        const st = env.SV || env.MEM ? await getJ(env, 'st') : null;
        return json({ success: true, events: (st && st.events) || {}, checked: (st && st.checked) || null }, 200, cors);
      }
      if (req.method === 'GET' && path === '/dtekhist') { const H = env.SV ? await env.SV.get('dtekHist', { type: 'json' }) : null; return json({ success: true, days: H || {} }, 200, cors); }
      /* ?fresh (без кешу, щоразу до YASNO) — лише з ключем, щоб чужі не смикали сервер ДТЕК */
      if (req.method === 'GET' && path === '/dtek') return await dtek(env, ctx, cors, new URL(req.url).searchParams.has('fresh') && !(await auth(req, env)));
      if (req.method === 'GET' && path === '/vapid') return json({ pub: (await vapidKeys(env)).pub }, 200, cors);
      /* ESP32 біля інвертора надсилає дані батареї — лише з окремим ключем ESP_KEY (він нічого іншого не відкриває) */
      if (req.method === 'POST' && path === '/home/relay') { const no = await auth(req, env, 'ESP_KEY'); if (no) return json({ success: false, locked: true, error: no.error }, no.status, cors); return await relayPost(req, env, cors, ctx); }
      if (req.method === 'POST' && path === '/home/bat') { const no = await auth(req, env, 'ESP_KEY'); if (no) return json({ success: false, locked: true, error: no.error }, no.status, cors); return await batPost(req, env, cors, ctx); }
      /* усе про квартиру й підписки — лише з ключем CTRL_KEY (X-Key) */
      const PRIV = (req.method === 'POST' && (path === '/subscribe' || path === '/subs/name' || path === '/tuya/cmd')) || (req.method === 'GET' && (path === '/tuya' || path === '/pushlog' || path === '/subs' || path === '/home/widget')) || path === '/home/cfg';
      if (PRIV) { const no = await auth(req, env); if (no) return json({ success: false, configured: !!(env.TUYA_ID && env.TUYA_SECRET), locked: true, error: no.error }, no.status, cors); }
      if (req.method === 'POST' && path === '/subscribe') return await subscribe(req, env, cors);
      if (req.method === 'GET' && path === '/pushlog' && env.SV) { const st = (await getJ(env, 'st')) || {}; const Hh = (await getJ(env, 'H')) || {}; return json({ checked: st.checked || null, err: st.err || null, tuyaErr: Hh.err || null, log: (st.log || []).map(x => ({ ...x, lagMin: x.since ? Math.round((x.t - x.since) / 6e4) : null })) }, 200, cors); }
      if (req.method === 'GET' && path === '/home/diag') { const no = await auth(req, env, 'DIAG_KEY'); if (no) return json({ success: false, locked: true, error: no.error }, no.status, cors); const u = new URL(req.url); return u.searchParams.get('logs') ? await devLogs(env, u, cors) : await homeDiag(env, cors); }
      if (req.method === 'GET' && path === '/subs') { const devices = await pushDevices(env); return json({ count: devices.length, devices }, 200, cors); }
      if (req.method === 'POST' && path === '/subs/name') return await nameDevice(req, env, cors);
      if (req.method === 'POST' && path === '/push/ack') return await pushAck(req, env, cors);
      if (req.method === 'POST' && path === '/test') return await testPush(req, env, cors);
      if (req.method === 'GET' && path === '/tuya') return await tuyaDevices(env, ctx, cors);
      if (req.method === 'POST' && path === '/tuya/cmd') return await tuyaControl(req, env, cors);
      if (req.method === 'GET' && path === '/home/widget') return await homeWidget(env, cors);
      if (path === '/home/cfg' && (req.method === 'GET' || req.method === 'POST')) return await homeCfg(req, env, cors);
      if (req.method === 'POST' && path === '/unsubscribe') return await unsubscribe(req, env, cors);
    } catch (e) { return json({ success: false, error: String(e && e.message || e).slice(0, 200) }, 500, cors); }
    return new Response('Not found', { status: 404, headers: cors });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env));
    if (Math.floor(Date.now() / 6e4) % 3 === 0) ctx.waitUntil(homeTick(env).catch(() => {}));   // квартира раз на 3 хв: Tuya ~480 викликів/добу ≈ 15 тис./міс з ліміту 30 тис. (з реле ESP32 — раз на 15 хв); KV — лише при зміні
    if (Math.floor(Date.now() / 6e4) % 30 === 0) ctx.waitUntil(recordDtek(env).catch(() => {}));   // графік ДТЕК для «Графік проти факту»
  }
};

const json = (o, status, cors) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/* усі зовнішні запити — з тайм-аутом (з v98): завислий OkLand, YASNO, Tuya чи пуш-сервіс не тримає Cron до кінця ліміту часу */
const tfetch = (u, o = {}, ms = 10e3) => fetch(u, { ...o, signal: AbortSignal.timeout(ms) });
const getApi = () => tfetch(API, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; tyu-i-de-svitlo)' } });

async function liveStatus(ctx, cors) {
  const cache = caches.default, key = new Request('https://svitlo.cache/status');
  let res = await cache.match(key);
  if (!res) {
    let r;
    try { r = await getApi(); } catch (e) { return json({ success: false, error: 'OkLand недоступний' }, 502, cors); }
    if (!r.ok) return json({ success: false, error: 'OkLand HTTP ' + r.status }, 502, cors);
    res = new Response(await r.text(), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=15' } });
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-store');
  return out;
}

/* ---------- стан секцій (той самий формат, що й у svitlo.js) ---------- */
const ts = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };
function group(s) {
  /* як у бота OkLand (sections_on): світло є, коли секція в стані grid або charging (батареї заряджаються від мережі) */
  if (s.state === 'grid' || s.state === 'charging') return 'on';
  if (s.state === 'battery' || s.state === 'off') return 'off';
  if (s.state === 'no_data' || !s.inverters.length) return 'unk';
  return s.inverters.some(i => i.power) ? 'on' : 'unk';
}
export function normalize(j) {
  const invB = new Map(((j.inverters || {}).buildings || []).map(b => [b.building, b])), out = [];
  for (const b of j.buildings || []) {
    const ib = invB.get(b.building), isec = new Map(((ib && ib.sections) || []).map(s => [s.id, s]));
    for (const s of b.sections || []) {
      const inverters = ((isec.get(s.id) || {}).inverters || []).map(i => ({ name: String(i.name || ''), state: String(i.state || ''), power: i.has_power === true, since: ts(i.since), battery: typeof i.battery_percent === 'number' ? i.battery_percent : null, toEmpty: String(i.to_empty_text || '') }));
      const sec = { id: s.id, building: String(b.name || ''), name: String(s.name || ''), state: String(s.state || 'no_data'), inverters };
      sec.group = group(sec);
      out.push(sec);
    }
  }
  return out;
}
const fmtDur = ms => { const m = Math.max(1, Math.round(ms / 60e3)), h = Math.floor(m / 60); return h ? `${h} год${m % 60 ? ' ' + (m % 60) + ' хв' : ''}` : `${m} хв`; };

/* ---------- щохвилинна перевірка ---------- */
export async function tick(env, now = Date.now()) {
  let j, fail = null;
  try { const r = await getApi(); if (!r.ok) fail = 'OkLand HTTP ' + r.status; else j = await r.json(); } catch (e) { fail = String(e && e.message || e).slice(0, 160); }
  if (!fail && (!j || !j.success || !Array.isArray(j.buildings))) fail = 'OkLand: неочікувана відповідь';
  /* v112: збій OkLand видно в /pushlog і /home/diag (раніше err завжди був null). Пишемо лише нове повідомлення або раз на годину */
  if (fail) { const st0 = (await getJ(env, 'st')) || {}; if (!st0.err || st0.err.m !== fail || now - st0.err.t > 36e5) { st0.err = { t: now, m: fail }; await putJ(env, 'st', st0).catch(() => {}); } return { error: fail }; }
  const secs = normalize(j);
  let st = (await getJ(env, 'st')) || {};
  if (st.err) { delete st.err; st.errFixed = now; }
  const P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  /* історію ведемо лише для секцій, які хтось дивиться (2 — наша, плюс секції підписок):
     зміни в усіх секціях ЖК давали запис у KV майже щохвилини й вичерпували безплатний ліміт (1000 записів/добу) —
     після цього запис падав і пуші не надсилались до півночі UTC */
  const track = new Set([TRACK, ...P.subs.map(x => Number(x.sec))]);
  if (st.v !== 2) st = { v: 2 };
  let dirty = !!st.errFixed; delete st.errFixed;   // v2: стан секції як у бота (grid/charging = світло є)
  st.events ||= {}; st.last ||= {}; st.lastOff ||= {};
  const changed = [];
  /* перерва в перевірках (checked пишеться щонайменше раз на 5 хв): позначити її 'unk', щоб період не розтягувався через пропуск */
  const gapFrom = st.checked && now - st.checked > GAP ? st.checked + 60e3 : 0;
  for (const k of Object.keys(st.events)) if (!track.has(Number(k))) { delete st.events[k]; delete st.last[k]; delete st.lastOff[k]; dirty = true; }
  for (const s of secs) {
    if (!track.has(s.id)) continue;
    const k = String(s.id), ev = st.events[k] ||= [];
    if (gapFrom && ev.length && ev[ev.length - 1][1] !== 'unk') { ev.push([gapFrom, 'unk', 'gap']); dirty = true; }
    const last = ev[ev.length - 1];
    if (!last || last[1] !== s.group || (s.group === 'off' && last[2] !== s.state)) {   // grid↔charging — не зміна
      const since = Math.max(0, ...s.inverters.filter(i => i.state === s.state).map(i => i.since || 0));   // лише інвертори в тому ж стані
      ev.push([since && since <= now && (!last || since > last[0]) ? since : now, s.group, s.state]); dirty = true;
    }
    while (ev.length > 1 && ev[1][0] < now - KEEP) { ev.shift(); dirty = true; }
    s.since = ev[ev.length - 1][0];
    if (s.group !== 'unk') {
      const prev = st.last[k];
      if (prev && prev !== s.group) { changed.push({ s, off: st.lastOff[k] }); (st.log ||= []).push({ t: now, sec: s.id, g: s.group, since: s.since }); }
      if (s.group === 'off' && prev !== 'off') st.lastOff[k] = s.since;
      if (prev !== s.group) { st.last[k] = s.group; dirty = true; }
    }
  }
  if (st.log && st.log.length > 30) st.log = st.log.slice(-30);
  /* стан пишемо ОДИН раз за перевірку — після розсилки (разом із кодами відповіді); збій запису не зупиняє пуші */
  const save = async () => { if (dirty || changed.length || !st.checked || now - st.checked > BEAT) { st.checked = now; try { await putJ(env, 'st', st); } catch (e) {} } };
  /* з 16.12.2026 пуші — лише про світло в самій квартирі (homeTick, за реле); стан секції OkLand — довідка без пушів (старі пуші секції прибрано у v98) */
  await save();
  return { changed: changed.length };
}

/* ---------- графік ДТЕК (YASNO: регіон 25 — Київ, оператор 902 — ДТЕК Київські електромережі) ---------- */
const YA = 'https://app.yasno.ua/api/blackout-service/public/shutdowns';
const ADDR = { street: 'Повітряних Сил', streetRe: /повітрян\S*\s+сил/i, house: '56' };
const yj = async u => { const r = await tfetch(u, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; tyu-i-de-svitlo)' } }); if (!r.ok) throw new Error('YASNO HTTP ' + r.status); return r.json(); };
async function lookupGroup() {
  const streets = await yj(`${YA}/addresses/v2/streets?regionId=25&dsoId=902&query=${encodeURIComponent(ADDR.street)}`);
  const street = (streets || []).find(x => ADDR.streetRe.test(x.value));
  if (!street) throw new Error('вулицю не знайдено: ' + JSON.stringify((streets || []).slice(0, 5).map(x => x.value)));
  const houses = await yj(`${YA}/addresses/v2/houses?regionId=25&streetId=${street.id}&dsoId=902&query=${encodeURIComponent(ADDR.house)}`);
  const house = (houses || []).find(x => String(x.value).trim() === ADDR.house);
  if (!house) throw new Error('будинок не знайдено: ' + JSON.stringify((houses || []).slice(0, 8).map(x => x.value)));
  const g = await yj(`${YA}/addresses/v2/group?regionId=25&streetId=${street.id}&houseId=${house.id}&dsoId=902`);
  if (g == null || g.group == null || g.subgroup == null) throw new Error('черга невідома');
  return { group: `${g.group}.${g.subgroup}`, address: `${street.value}, ${house.value}`, at: Date.now() };
}
async function dtek(env, ctx, cors, fresh) {
  const cache = caches.default, key = new Request('https://svitlo.cache/dtek');
  if (!fresh) { const hit = await cache.match(key); if (hit) { const o = new Response(hit.body, hit); for (const [k, v] of Object.entries(cors)) o.headers.set(k, v); o.headers.set('Cache-Control', 'no-store'); return o; } }
  let g = env.SV ? await env.SV.get('dtekGroup', { type: 'json' }) : null;
  if (!g || fresh || Date.now() - g.at > 7 * 864e5) {
    try { g = await lookupGroup(); if (env.SV) ctx.waitUntil(env.SV.put('dtekGroup', JSON.stringify(g))); }
    catch (e) { if (!g) return json({ success: false, error: String(e.message || e).slice(0, 300) }, 502, cors); }
  }
  let all;
  try { all = await yj(`${YA}/regions/25/dsos/902/planned-outages`); } catch (e) { return json({ success: false, error: String(e.message || e), group: g.group, address: g.address }, 502, cors); }
  if (env.SV && all && all[g.group]) ctx.waitUntil(saveDtek(env, all[g.group]).catch(() => {}));
  const body = JSON.stringify({ success: true, group: g.group, address: g.address, source: 'YASNO / ДТЕК Київські електромережі', fetched: Date.now(), schedule: (all && all[g.group]) || null });
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=300' } })));
  return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/* ---------- підписки ---------- */
/* Історія графіків ДТЕК (YASNO дає лише сьогодні/завтра): KV 'dtekHist' = { 'YYYY-MM-DD': { st, o: [[startMin, endMin], …] } }, 40 днів.
   Пишемо лише коли графік дня змінився — кілька записів на добу. */
export async function saveDtek(env, sched) {
  const H = (await env.SV.get('dtekHist', { type: 'json' })) || {};
  let dirty = false;
  for (const k of ['today', 'tomorrow']) {
    const day = sched[k]; if (!day || !day.date) continue;
    const key = String(day.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (day.status === 'WaitingForSchedule') continue;   // ще не опубліковано — не затирати
    const o = (day.slots || []).filter(x => x.type === 'Definite').map(x => [Number(x.start), Number(x.end)]).sort((a, b) => a[0] - b[0]);
    const v = { st: String(day.status || ''), o };
    if (JSON.stringify(H[key]) !== JSON.stringify(v)) { H[key] = v; dirty = true; }
  }
  const cut = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(H)) if (k < cut) { delete H[k]; dirty = true; }
  if (dirty) await env.SV.put('dtekHist', JSON.stringify(H));
  return dirty;
}
async function recordDtek(env) {
  let g = await env.SV.get('dtekGroup', { type: 'json' });
  if (!g) { g = await lookupGroup(); await env.SV.put('dtekGroup', JSON.stringify(g)); }
  const all = await yj(`${YA}/regions/25/dsos/902/planned-outages`);
  if (all && all[g.group]) await saveDtek(env, all[g.group]);
}

/* підписка пристрою: лише https-адреси відомих пуш-сервісів і правильні ключі; null — неправильна */
function subOk(sub) {
  const ep = sub ? String(sub.endpoint || '') : '';
  let host = ''; try { const u = new URL(ep); if (u.protocol === 'https:') host = u.hostname; } catch (e) {}
  if (!host || ep.length > 1000 || !PUSH_HOSTS.test(host) || !sub.keys || !/^[\w-]{80,100}$/.test(sub.keys.p256dh || '') || !/^[\w-]{16,32}$/.test(sub.keys.auth || '')) return null;
  return { endpoint: ep, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
}
async function subscribe(req, env, cors) {
  const b = await req.json().catch(() => null);
  const sub = subOk(b && b.sub), ep = sub && sub.endpoint;
  if (!sub) return json({ success: false, error: 'неправильна підписка' }, 400, cors);
  const sec = Number(b.sec);
  if (!Number.isInteger(sec) || sec < 1 || sec > 99) return json({ success: false, error: 'неправильні налаштування' }, 400, cors);
  const P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  /* v117: назва пристрою (не надіслали — лишається попередня) і позначка, що його застосунок уже вміє підтверджувати показ пуша */
  const old = P.subs.find(x => x.endpoint === ep), name = typeof b.name === 'string' ? devName(b.name) : (old && old.name) || '';
  P.subs = P.subs.filter(x => x.endpoint !== ep).concat([{ ...sub, sec, at: Date.now(), name, ack: b.ack === true || !!(old && old.ack) }]).slice(-20);
  await env.SV.put('push', JSON.stringify(P));
  return json({ success: true, id: await devId(ep) }, 200, cors);
}
/* ---------- пристрої й підтвердження показу (v117) ----------
   Код 201 означає лише, що Apple прийняла пуш. Тому в кожному пуші є ack {d, m} (пристрій, номер пуша), і sw.js після showNotification
   повертає його на POST /push/ack. Журнал `pl` — у Mem (KV не витрачається): {id: [{m, title, code, shown|fail}]}, до PL_KEEP останніх на пристрій.
   id — уривок хешу адреси підписки: вгадати його не можна, самої адреси він не розкриває. */
export const PL_KEEP = 10;
export const devName = s => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24);
export const devId = async ep => (await sha256hex(ep)).slice(0, 16);
/* зміни журналу робить сам Mem одним кроком: два телефони можуть відповісти одночасно. Підтвердження — лише для вже записаного пуша, перше й лишається */
export function plApply(pl, op) {
  const L = { ...(pl || {}) };
  if (op.keep) for (const d of Object.keys(L)) if (!op.keep.includes(d)) delete L[d];
  for (const r of op.add || []) L[r.d] = [...(L[r.d] || []), { m: r.m, title: r.title }].slice(-PL_KEEP);
  for (const r of op.code || []) L[r.d] = (L[r.d] || []).map(x => x.m === r.m ? { ...x, code: r.code } : x);
  if (op.ack) { const { d, m, ok, t } = op.ack; if (Array.isArray(L[d]) && Object.hasOwn(L, d)) L[d] = L[d].map(x => x.m === m && !x.shown && !x.fail ? { ...x, [ok ? 'shown' : 'fail']: t } : x); }
  return L;
}
const plOp = (env, op) => memOp(env, null, [], op).catch(() => ({}));   // журнал не має заважати самим пушам
/* назвати будь-який підписаний пристрій зі списку (v118): {id, name}, з ключем */
async function nameDevice(req, env, cors) {
  const b = await req.json().catch(() => null), P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  if (!b || typeof b.id !== 'string' || typeof b.name !== 'string') return json({ success: false, error: 'неправильні дані' }, 400, cors);
  for (const s of P.subs) if (await devId(s.endpoint) === b.id) { s.name = devName(b.name); await env.SV.put('push', JSON.stringify(P)); return json({ success: true, name: s.name }, 200, cors); }
  return json({ success: false, error: 'пристрій не знайдено' }, 404, cors);
}
async function pushAck(req, env, cors) {
  if (env.KEYRL && !(await env.KEYRL.limit({ key: 'ack:' + (req.headers.get('CF-Connecting-IP') || 'none') })).success) return json({ success: false, error: 'забагато запитів' }, 429, cors);
  const b = await req.json().catch(() => null);
  if (!b || !/^[0-9a-f]{16}$/.test(b.d || '') || !Number.isSafeInteger(b.m)) return json({ success: false, error: 'неправильні дані' }, 400, cors);
  await plOp(env, { ack: { d: b.d, m: b.m, ok: b.ok === true, t: Date.now() } });
  return json({ success: true }, 200, cors);
}
/* пристрої для «Налаштувань» і диригента: без адрес підписок */
async function pushDevices(env, last = PL_KEEP) {
  const P = env.SV ? await env.SV.get('push', { type: 'json' }) : null;
  const pl = (await memOp(env, null, ['pl']).catch(() => ({}))).pl || {};
  return Promise.all(((P && P.subs) || []).map(async s => { const id = await devId(s.endpoint); return { id, name: s.name || '', at: s.at || null, ack: !!s.ack, log: (pl[id] || []).slice(-last) }; }));
}
/* надіслати пуші пристроям із записом у журнал: рядок — до надсилання (підтвердження може прийти раніше за відповідь Apple), код — після.
   Повертає коди в порядку надсилання; після 404/410 решта пушів цьому пристрою не шлеться */
async function sendLogged(env, all, subs, msgs, v, now = Date.now()) {
  const ids = await Promise.all(subs.map(s => devId(s.endpoint))), codes = [], got = [];
  await plOp(env, { keep: await Promise.all(all.map(s => devId(s.endpoint))), add: ids.flatMap(d => msgs.map((x, k) => ({ d, m: now + k, title: x.title }))) });
  for (const [i, sub] of subs.entries()) for (const [k, x] of msgs.entries()) {
    const c = await sendPush(sub, { ...x, ack: { d: ids[i], m: now + k } }, v);
    codes.push(c); got.push({ d: ids[i], m: now + k, code: c });
    if (c === 404 || c === 410) { sub.dead = true; break; }
  }
  await plOp(env, { code: got });
  return codes;
}
/* тестовий пуш — лише на пристрій, що надіслав свою адресу (її знає тільки він) */
async function testPush(req, env, cors) {
  const b = await req.json().catch(() => null), ep = b && String(b.endpoint || '');
  const P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  const sub = P.subs.find(x => x.endpoint === ep);
  if (!sub) return json({ success: false, error: 'пристрій не підписаний' }, 404, cors);
  if (sub.testAt && Date.now() - sub.testAt < 20e3) return json({ success: false, error: 'зачекай кілька секунд' }, 429, cors);
  sub.testAt = Date.now(); await env.SV.put('push', JSON.stringify(P));
  const [code] = await sendLogged(env, P.subs, [sub], [{ title: '🟢 Тю, світло є! (тест)', body: 'Мережа повернулась після 2 год 15 хв.\n♨️ Бойлер уже гріє водичку 🛁', tag: 'svitlo-test', url: 'svitlo.html', icon: 'icons/svitlo-192.png' }], await vapidKeys(env));
  if (code === 404 || code === 410) { P.subs = P.subs.filter(x => x.endpoint !== ep); await env.SV.put('push', JSON.stringify(P)); }
  return json({ success: code >= 200 && code < 300, status: code }, 200, cors);
}
async function unsubscribe(req, env, cors) {
  const b = await req.json().catch(() => null), ep = b && String(b.endpoint || '');
  const P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  const n = P.subs.length; P.subs = P.subs.filter(x => x.endpoint !== ep);
  if (P.subs.length !== n) await env.SV.put('push', JSON.stringify(P));
  return json({ success: true }, 200, cors);
}

/* ---------- web push (RFC 8291 aes128gcm + VAPID RFC 8292) на WebCrypto ---------- */
const enc = new TextEncoder();
export const b64u = buf => { let s = ''; for (const c of new Uint8Array(buf)) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const fromB64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
export let VAPID = null;   // у пам'яті ізолята, щоб не читати KV щохвилини
async function vapidKeys(env) {
  if (VAPID) return VAPID;
  let v = await env.SV.get('vapid', { type: 'json' });
  if (!v) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    v = { jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
    await env.SV.put('vapid', JSON.stringify(v));
  }
  return (VAPID = v);
}
export async function vapidHeader(endpoint, v) {
  const h = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const p = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJ })));
  const { key_ops, ext, ...jwk } = v.jwk;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(h + '.' + p));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${v.pub}`;
}
export async function encryptPayload(keys, text) {
  const ua = fromB64u(keys.p256dh), auth = fromB64u(keys.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
/* v110: тег сповіщення — щоразу новий. iOS із тим самим тегом мовчки замінює старе сповіщення в Центрі сповіщень
   (без банера й звуку): 20.12 пуш «світло зникло» (201) лягнув на місце вчорашнього «світло є» й не був помічений.
   Topic (заміна ще не доставлених на сервері пушів) лишається за типом події. */
export const showTag = (tag, t) => (tag || 'svitlo') + '-' + t.toString(36);
/* v120: Topic — 32 шістнадцяткові символи з хешу тегу. Раніше кирилицю й пробіли просто викидали: з «home-off-Підлога ванна»
   лишалося «home-off-» (9 знаків) — Apple відповідала 400 (Topic має бути коректним base64url, довжина не може бути 4k+1),
   і 25.12 пуші «Пристрій не на зв'язку» не дійшли; а кілька пристроїв ще й отримували один Topic і заміняли б один одного. */
export const pushTopic = async tag => (await sha256hex(tag || 'svitlo')).slice(0, 32);
async function sendPush(sub, msg, v) {
  try {
    const r = await tfetch(sub.endpoint, { method: 'POST', headers: { Authorization: await vapidHeader(sub.endpoint, v), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high', Topic: await pushTopic(msg.tag) }, body: await encryptPayload(sub.keys, JSON.stringify({ ...msg, tag: showTag(msg.tag, Date.now()) })) });
    return r.status;
  } catch (e) { return 0; }
}


/* ---------- Tuya Cloud (Moes / Smart Life): лише читання стану ---------- */
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256hex = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
async function hmacUpper(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg))).toUpperCase();
}
/* Підпис Tuya (HMAC-SHA256): str = client_id + access_token + t + nonce + stringToSign;
   stringToSign = METHOD \n sha256(body) \n [key:value\n заголовків підпису] \n шлях+відсортований запит */
export async function tuyaSign({ id, secret, token = '', t, nonce, method = 'GET', url, body = '', headers = '' }) {
  const [path, q] = url.split('?');
  const sorted = q ? path + '?' + q.split('&').sort().join('&') : path;
  const sts = method + '\n' + await sha256hex(body) + '\n' + headers + '\n' + sorted;
  return hmacUpper(secret, id + token + t + nonce + sts);
}
let TUYA_TOKEN = null;   // у пам'яті ізолята, копія — у KV `tuyaTok` (живе ~2 год): нові ізоляти Cron не просять токен щоразу (ліміт Tuya — 30 000 викликів/міс)
async function tuyaReq(env, url, token, method = 'GET', body = '') {
  const host = env.TUYA_HOST || 'https://openapi.tuyaeu.com';
  const t = String(Date.now()), nonce = crypto.randomUUID().replace(/-/g, '');
  const sign = await tuyaSign({ id: env.TUYA_ID, secret: env.TUYA_SECRET, token: token || '', t, nonce, method, url, body });
  const h = { client_id: env.TUYA_ID, sign, t, nonce, sign_method: 'HMAC-SHA256' };
  if (token) h.access_token = token;
  if (body) h['Content-Type'] = 'application/json';
  const r = await tfetch(host + url, { method, headers: h, body: body || undefined });
  const j = await r.json();
  if (!j.success) {
    if (token && (j.code === 1010 || j.code === 1011)) { TUYA_TOKEN = null; if (env.SV) await env.SV.delete('tuyaTok').catch(() => {}); }   // токен недійсний — взяти новий
    throw new Error('Tuya: ' + (j.msg || j.code || r.status));
  }
  return j.result;
}
async function tuyaToken(env) {
  if (TUYA_TOKEN && TUYA_TOKEN.exp > Date.now() + 60e3) return TUYA_TOKEN.tok;
  const kv = env.SV && await env.SV.get('tuyaTok', { type: 'json' }).catch(() => null);
  if (kv && kv.exp > Date.now() + 120e3) return (TUYA_TOKEN = kv).tok;
  const r = await tuyaReq(env, '/v1.0/token?grant_type=1');
  TUYA_TOKEN = { tok: r.access_token, exp: Date.now() + (r.expire_time || 7200) * 1e3 };
  if (env.SV) await env.SV.put('tuyaTok', JSON.stringify(TUYA_TOKEN), { expirationTtl: Math.max(60, Math.floor((TUYA_TOKEN.exp - Date.now()) / 1e3)) }).catch(() => {});
  return TUYA_TOKEN.tok;
}
/* Множники й одиниці з опису пристрою (Integer: value / 10^scale). Кеш у KV «tuyaSpec» за пристроєм —
   записується лише коли з'являється новий пристрій, тож ліміт записів KV не страждає. */
export function scaleOf(spec) {
  const out = {};
  for (const x of (spec && spec.status) || []) {
    let v = x.values; try { if (typeof v === 'string') v = JSON.parse(v); } catch (e) { v = {}; }
    if (x.type === 'Integer') out[x.code] = [Number(v && v.scale) || 0, String((v && v.unit) || '')];
    else if (x.type === 'Bitmap' && v && Array.isArray(v.label)) out[x.code] = ['bits', v.label.map(String)];
  }
  return out;
}
export function tuyaShape(d, sc) {
  const v = {}, u = {};
  for (const x of d.status || []) {
    const c = String(x.code); let val = x.value;
    const q = sc && sc[c];
    if (q && q[0] === 'bits' && typeof val === 'number') { const L = q[1].filter((_, i) => val & (1 << i)); v[c] = val; if (L.length) v[c + '_labels'] = L; continue; }
    if (q && typeof val === 'number') { val = q[0] ? Math.round(val / 10 ** q[0] * 1000) / 1000 : val; if (q[1]) u[c] = q[1]; }
    v[c] = val;
  }
  return { name: String(d.name || ''), cat: String(d.category || ''), product: String(d.product_name || ''), online: !!d.online, v, u };
}
/* стан усіх пристроїв (з id — лише для внутрішнього вжитку). Cron (fresh) щоразу питає Tuya й кладе знімок у пам'ять і Cache API;
   сторінка бере знімок, якщо він молодший за HOME_TTL, — тож перегляд «Дому» майже не витрачає викликів Tuya */
/* знімок пристроїв Tuya. Свіжий бере лише Cron (homeTick); сторінка й віджет (з v98) беруть знімок Cron віком до PAGE_TTL і самі в Tuya не ходять —
   так ліміт Trial (30 тис. викликів/міс) витрачає лише Cron. Коли реле квартири й мережі передає ESP32 (LOCAL), Cron оновлює Tuya лише раз на LOCAL_TTL */
/* ---------- спільна пам'ять (з v105) ----------
   Cache API на *.workers.dev нічого не зберігає (документація Cloudflare), а пам'ять ізолята в кожного запиту своя —
   тож знімки Tuya, батареї й реле ESP32 не доходили від одного запиту до іншого (Cron і /home/diag не бачили реле, Tuya викликалась зайвий раз).
   Тепер вони — в одному Durable Object «Mem» (SQLite, безплатний план: 100 тис. запитів і 100 тис. записів на добу; у нас ≈ 15–20 тис.).
   Один запит memOp і записує (set), і читає (get). Без прив'язки MEM (тести) — лише пам'ять ізолята, як раніше. */
const MEM_KEYS = new Set(['home', 'bat', 'rel', 'relSrc', 'relKick', 'H', 'st', 'pl', 'cmd']);
export class Mem {
  constructor(state) { this.state = state; this.m = new Map(); }
  async fetch(req) {
    const b = await req.json().catch(() => ({})), set = b && typeof b.set === 'object' && b.set ? b.set : {}, out = {};
    const ok = Object.fromEntries(Object.entries(set).filter(([k]) => MEM_KEYS.has(k)));
    for (const [k, v] of Object.entries(ok)) this.m.set(k, v);
    if (Object.keys(ok).length) await this.state.storage.put(ok);
    if (b && b.pl && typeof b.pl === 'object') { const cur = this.m.has('pl') ? this.m.get('pl') : await this.state.storage.get('pl'), pl = plApply(cur, b.pl); this.m.set('pl', pl); await this.state.storage.put({ pl }); }
    for (const k of (Array.isArray(b.get) ? b.get : []).filter(k => MEM_KEYS.has(k))) {
      if (!this.m.has(k)) this.m.set(k, (await this.state.storage.get(k)) ?? null);
      out[k] = this.m.get(k);
    }
    return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
  }
}
/* стан квартири (H, раніше KV «home») і стан секцій OkLand (st, раніше KV «state») — з v107 у Mem: безплатний KV дає лише 1000 записів на добу,
   а ці два ключі змінюються десятки разів на годину (19.12 — 510 записів до 19:30). Перший раз беремо з KV (перенос); без MEM — KV, як раніше */
const KVNAME = { H: 'home', st: 'state' };
export async function getJ(env, k) {
  if (env && env.MEM) { const m = await memOp(env, null, [k]).catch(() => null); if (m && m[k]) return m[k]; }
  return (env && env.SV && await env.SV.get(KVNAME[k], { type: 'json' }).catch(() => null)) || null;
}
export async function putJ(env, k, v) {
  if (env && env.MEM) { try { await memOp(env, { [k]: v }); return; } catch (e) {} }
  if (env && env.SV) await env.SV.put(KVNAME[k], JSON.stringify(v));
}
export async function memOp(env, set = null, get = [], pl) {
  if (!env || !env.MEM) return {};
  const stub = env.MEM.get(env.MEM.idFromName('main'));
  const r = await stub.fetch('https://mem/op', { method: 'POST', body: JSON.stringify({ set, get, pl }) });
  return r.ok ? r.json() : {};
}
const HOME_TTL = 4 * 6e4, PAGE_TTL = 20 * 6e4, LOCAL_TTL = 15 * 6e4;
let HOME = null;
async function getHome(env, fresh, ttl = HOME_TTL) {
  if (!fresh && HOME && Date.now() - HOME.at < ttl) return HOME;
  if (!fresh) { const c = (await memOp(env, null, ['home']).catch(() => ({}))).home; if (c && c.at && Date.now() - c.at < ttl) return HOME = c; }
  const tok = await tuyaToken(env);
  const r = await tuyaReq(env, '/v1.0/iot-01/associated-users/devices?size=50', tok);
  const list = ((r && (r.devices || r.list)) || []).slice(0, 30);
  const specs = (env.SV && await env.SV.get('tuyaSpec2', { type: 'json' }).catch(() => null)) || {};
  let added = false;
  const devs = [];
  for (const d of list) {
    if (!Array.isArray(d.status)) d.status = await tuyaReq(env, '/v1.0/devices/' + encodeURIComponent(d.id) + '/status', tok).catch(() => []);
    if (!specs[d.id]) { const sp = await tuyaReq(env, '/v1.0/devices/' + encodeURIComponent(d.id) + '/specifications', tok).catch(() => null); if (sp) { specs[d.id] = scaleOf(sp); added = true; } }
    devs.push({ id: d.id, sc: specs[d.id] || {}, ...tuyaShape(d, specs[d.id]) });
  }
  if (added && env.SV) await env.SV.put('tuyaSpec2', JSON.stringify(specs)).catch(() => {});
  HOME = { at: Date.now(), devs };
  await memOp(env, { home: HOME }).catch(() => {});
  return HOME;
}
async function tuyaDevices(env, ctx, cors) {
  if (!env.TUYA_ID || !env.TUYA_SECRET) return json({ success: false, configured: false }, 200, cors);
  try {
    const [H0, bat, rel, St, M] = await Promise.all([getHome(env, false, PAGE_TTL), getBat(env).catch(() => null), getRel(env).catch(() => null), getJ(env, 'H').catch(() => null), memOp(env, null, ['cmd']).catch(() => ({}))]);
    const now = Date.now(), loc = relFresh(rel, now);
    /* v125: радіатори (Zigbee, на батарейках) повідомляють новий стан із затримкою до хвилини — 27.12 команда «увімкнути» пройшла (Tuya: success),
       але знімок через 2 с ще показував «вимкнено», і перемикач повертався. Дві хвилини після команди знімок старший за 25 с береться свіжим */
    const lastCmd = lastCmdAt(M.cmd);
    const H = now - lastCmd < 120e3 && now - H0.at > 25e3 ? await getHome(env, true).catch(() => H0) : H0;
    return json({ success: true, configured: true, at: H.at, ctrl: !!env.CTRL_KEY, devices: applyRelay(H.devs, rel, now, bat).map(({ id, sc, ...d }) => d), battery: bat ? (({ kvAt, ...x }) => x)(bat) : null, relayAt: loc ? rel.at : null, cmdAt: lastCmd || null, eco: !!(St && St.eco), typ: typDraw(St && St.runs), src: St && St.src || null, srcAt: St && St.srcAt || null }, 200, cors);   // id і множники назовні не віддаються
  } catch (e) {
    TUYA_TOKEN = null;
    return json({ success: false, configured: true, error: String(e.message || e).slice(0, 200) }, 200, cors);
  }
}

/* ---------- квартира: тип пристрою за назвою ---------- */
export function kindOf(d) {
  const n = String(d.name || '').toLowerCase();
  if (/мереж/.test(n) && !/квартир/.test(n)) return 'net';   // «Мережа», «Реле мережа», «Лічильник Мережа»…
  if (/квартир/.test(n) && (d.cat === 'cz' || d.cat === 'dlq' || 'cur_voltage' in (d.v || {}))) return 'apt';
  if (/^бойлер/.test(n)) return 'boiler';
  if (/підлог/.test(n)) return 'floor';   // «Підлога ванна», «Тепла підлога у ванній»
  if (/батаре|радіатор|термоголов/.test(n)) return 'trv';
  return 'other';
}
/* напруга: cur_voltage (реле, автомати) або raw phase_a лічильника (zndb: base64, байти 0–1 — напруга × 10) */
export const voltOf = d => {
  const v = d && d.v || {};
  let x = v.cur_voltage;
  if (typeof x === 'number') { if (!(d.u && d.u.cur_voltage)) while (x > 400) x /= 10; return x; }
  if (typeof v.phase_a === 'string') { try { const b = atob(v.phase_a); if (b.length >= 2) return ((b.charCodeAt(0) << 8) | b.charCodeAt(1)) / 10; } catch (e) {} }
  return null;
};
/* джерело живлення квартири лише за реальними реле: grid — мережа, inv — інвертор, on — світло є, але звідки невідомо, none — світла немає, unk — реле не на зв'язку.
   Лічильник «Мережа» стоїть до АВР і живиться від міста: зник зі зв'язку, а «Квартира» живиться — отже, квартира на інверторі. */
/* «on» (звідки світло — невідомо) не перебиває вже відоме джерело: інакше збій лічильника дав би хибне «світло повернулось» */
export const steadySrc = (src, H = {}) => src === 'on' && (H.src === 'grid' || H.src === 'inv') ? H.src : src;
export function homeSrc(devs) {
  const apt = devs.find(d => kindOf(d) === 'apt'), net = devs.find(d => kindOf(d) === 'net');
  if (!apt) return null;
  if (!apt.online) return 'unk';
  const on = (voltOf(apt) || 0) > 100 && apt.v.switch_1 !== false;
  if (!on) return 'none';
  if (!net) return 'on';
  if (!net.online) return 'inv';
  const nv = voltOf(net);
  if (nv == null) return 'on';   // лічильник на зв'язку, але напруги не віддає — не вгадувати (економ-режим не спрацює помилково)
  return nv > 100 ? 'grid' : 'inv';
}

/* ---------- керування (лише з ключем CTRL_KEY із секретів Cloudflare) ---------- */
async function keyOk(req, env, name = 'CTRL_KEY') {
  const k = req.headers.get('X-Key') || '';
  if (!env[name] || !k) return false;
  const [a, b] = await Promise.all([sha256hex(k), sha256hex(env[name])]);
  return a === b;
}
/* перевірка ключа з лімітом спроб (прив'язка KEYRL у wrangler.toml, 30 одиниць за хвилину з однієї IP):
   кожен запит з ключем — 1 одиниця, неправильний ключ — ще 9, тобто вгадувати можна ≈ 3 рази на хвилину.
   null — пропустити; інакше { status, error } */
export async function auth(req, env, name = 'CTRL_KEY') {
  if (!env[name]) return { status: 403, error: 'ключ керування не налаштовано' };
  const ip = req.headers.get('CF-Connecting-IP') || 'none', rl = env.KEYRL;
  if (rl && !(await rl.limit({ key: ip })).success) return { status: 429, error: 'забагато спроб — зачекай хвилину' };
  if (!req.headers.get('X-Key')) return { status: 403, error: 'потрібен ключ керування' };
  if (await keyOk(req, env, name)) return null;
  if (rl) await rl.limit({ key: ip, delta: 9 }).catch(() => {});
  return { status: 403, error: 'неправильний ключ' };
}
const CMD = { boiler: ['switch_1'], floor: ['switch', 'temp_set'], trv: ['switch', 'temp_set'] };
async function tuyaCmd(env, dev, code, value) {
  let v = value;
  if (code === 'temp_set') { const q = dev.sc[code], sc = q && typeof q[0] === 'number' ? q[0] : 0; v = Math.round(Number(value) * 10 ** sc); }
  const tok = await tuyaToken(env);
  await tuyaReq(env, '/v1.0/devices/' + encodeURIComponent(dev.id) + '/commands', tok, 'POST', JSON.stringify({ commands: [{ code, value: v }] }));
  HOME = null; await memOp(env, { home: null }).catch(() => {});
}
/* v125: журнал команд керування (останні 15) — у /home/diag, щоб бачити, чи дійшла команда і що відповіла Tuya */
async function cmdLog(env, e) {
  try { const cur = (await memOp(env, null, ['cmd'])).cmd; await memOp(env, { cmd: [...(Array.isArray(cur) ? cur : []), e].slice(-15) }); } catch (_) {}
}
export const devBrief = d => ({ n: d.name, k: kindOf(d), on: !!d.online, sw: d.v.switch ?? d.v.switch_1 ?? null, mode: d.v.mode ?? null, set: d.v.temp_set ?? null, cur: d.v.temp_current ?? null, bp: d.v.battery_percentage ?? d.v.va_battery ?? null, fault: d.v.fault ?? null, fl: d.v.fault_labels ?? null, upd: d.upd ?? null, codes: Object.keys(d.v).slice(0, 20) });
async function tuyaControl(req, env, cors) {
  const b = await req.json().catch(() => null) || {};
  if (b.check) return json({ success: true }, 200, cors);
  const r = await tuyaControl0(b, env, cors);
  if (b.name) { let j = {}; try { j = await r.clone().json(); } catch (_) {} await cmdLog(env, { t: Date.now(), n: String(b.name).slice(0, 40), c: String(b.code || '').slice(0, 20), v: b.value, ok: !!j.success, e: j.error || null }); }
  return r;
}
async function tuyaControl0(b, env, cors) {
  try {
    const H = await getHome(env), dev = H.devs.find(d => d.name === b.name), k = dev && kindOf(dev);
    if (!dev || !CMD[k] || !CMD[k].includes(b.code)) return json({ success: false, error: 'цим не можна керувати' }, 400, cors);
    if (b.code === 'temp_set' ? !(Number(b.value) >= 5 && Number(b.value) <= 35) : typeof b.value !== 'boolean') return json({ success: false, error: 'неправильне значення' }, 400, cors);
    await tuyaCmd(env, dev, b.code, b.value);
    /* перемкнув сам під час економ-режиму — пристрій більше не повертаємо автоматично */
    if (b.code !== 'temp_set' && env.SV) { const Hs = (await getJ(env, 'H')) || {}; if ((Hs.ecoOff || []).includes(dev.name)) { Hs.ecoOff = Hs.ecoOff.filter(x => x !== dev.name); await putJ(env, 'H', Hs).catch(() => {}); } }
    return json({ success: true }, 200, cors);
  } catch (e) { TUYA_TOKEN = null; return json({ success: false, error: String(e.message || e).slice(0, 200) }, 502, cors); }
}
/* коротка зведена відповідь для віджета iPhone: світло в квартирі, бойлер, заряд домашнього акумулятора (від ESP32; null — даних немає або вони старші 10 хв).
   Бере знімок стану з кешу (getHome без fresh), тож ліміт Tuya не витрачає */
export function widgetShape(devs, H = {}, bat = null, now = Date.now()) {
  const src = steadySrc(homeSrc(devs), H), b = devs.find(d => kindOf(d) === 'boiler'), apt = devs.find(d => kindOf(d) === 'apt');
  return { success: true, src: src || 'unk', since: H.src === src ? H.srcAt || null : null, eco: !!H.eco,
    w: apt && apt.online && typeof apt.v.cur_power === 'number' ? apt.v.cur_power : null,
    boiler: b ? { online: !!b.online, on: !!b.v.switch_1, w: typeof b.v.cur_power === 'number' ? b.v.cur_power : null, eco: (H.ecoOff || []).includes(b.name), line: boilerLine(b, src, (H.ecoOff || []).includes(b.name) ? [b.name] : []) } : null,
    battery: bat && bat.soc != null && now - bat.at < BAT_OLD ? bat.soc : null };
}
async function homeWidget(env, cors) {
  if (!env.TUYA_ID || !env.TUYA_SECRET) return json({ success: false, configured: false }, 200, cors);
  try {
    const [Hm, H, bat, rel] = await Promise.all([getHome(env, false, PAGE_TTL), getJ(env, 'H'), getBat(env).catch(() => null), getRel(env).catch(() => null)]);
    return json({ ...widgetShape(applyRelay(Hm.devs, rel, Date.now(), bat), H || {}, bat), at: Hm.at }, 200, cors);
  } catch (e) { TUYA_TOKEN = null; return json({ success: false, error: String(e.message || e).slice(0, 200) }, 200, cors); }
}
async function homeCfg(req, env, cors) {
  const H = (await getJ(env, 'H')) || {};
  if (req.method === 'GET') return json({ success: true, eco: !!H.eco, ctrl: !!env.CTRL_KEY, src: H.src || null }, 200, cors);
  const b = await req.json().catch(() => null) || {};
  /* v112: вимкнули економ-режим під час відключення — те, що він уже вимкнув, однаково повернеться з мережею (ecoOff не чистимо) */
  if (typeof b.eco === 'boolean') { H.eco = b.eco; await putJ(env, 'H', H); }
  return json({ success: true, eco: !!H.eco }, 200, cors);
}

/* ---------- перевірка квартири (з Cron раз на 3 хв; запис у KV лише при зміні стану): пуші про світло в квартирі, економ-режим, стан пристроїв ---------- */
const W = x => x == null ? '' : x >= 1000 ? String(Math.round(x / 100) / 10).replace('.', ',') + ' кВт' : Math.round(x) + ' Вт';
/* речення про бойлер для пуша про світло (стиль «Тю») */
export function boilerLine(b, src, offd = [], back = []) {
  if (!b) return '';
  if (offd.includes(b.name)) return 'Бойлер відпочиває 😴';
  if (back.includes(b.name)) return 'Бойлер знову гріє водичку 🛁';
  if (src === 'none') return 'Бойлер чекає на світло 💤';
  if (!b.online) return 'Бойлер не на зв\'язку 📡';
  if (!b.v.switch_1) return 'Бойлер вимкнений';
  const p = b.v.cur_power || 0;
  return p > 50 ? (src === 'inv' ? 'Бойлер гріє від інвертора (' + W(p) + ') — батарея сяде швидше ⚠️' : 'Бойлер уже гріє водичку 🛁') : 'Водичка в бойлері вже гаряча 🛁';
}
/* увімкнути назад те, що вимкнув економ-режим; що не на зв'язку чи не вдалося — лишається в H.ecoOff */
async function ecoRestore(env, H, devs, cmd) {
  const back = [], left = [];
  for (const n of H.ecoOff) { const d = devs.find(x => x.name === n); if (!d) continue;
    if (!d.online) { left.push(n); continue; }
    try { await cmd(env, d, kindOf(d) === 'boiler' ? 'switch_1' : 'switch', true); back.push(n); } catch (e) { left.push(n); } }
  H.ecoOff = left;
  return back;
}
export const lastCmdAt = cmd => Math.max(0, ...((Array.isArray(cmd) ? cmd : []).filter(c => c && c.ok).map(c => c.t || 0)));
export function cmdRecheck(cmd, snapAt, now) { const t = lastCmdAt(cmd); return !!(t && now - t < 15 * 6e4 && (snapAt || 0) - t < 90e3 && now - (snapAt || 0) > 60e3); }
export async function homeTick(env, now = Date.now(), devsIn, cmd = tuyaCmd, batIn, relIn) {
  const rel = relIn !== undefined ? relIn : devsIn ? null : await getRel(env).catch(() => null), loc = relFresh(rel, now);
  if (!devsIn && !loc && (!env.TUYA_ID || !env.TUYA_SECRET)) return null;
  const H = (await getJ(env, 'H')) || {}, before = JSON.stringify(H), msgs = [];
  /* реле від ESP32 свіжі — Tuya лише для бойлера й підлоги (знімок до 15 хв); інакше — свіжий запит до Tuya, як раніше. Збій Tuya записуємо в H.err (видно в /pushlog) */
  let base = devsIn, baseAt = now;
  /* v120: поки економ-режим має що повернути після відключення (H.ecoOff при мережі) — завжди свіжий запит до Tuya,
     а не знімок до 15 хв: інакше 25.12 сервер бачив пристрої «не на зв'язку» зі знімка часів відключення й не вмикав бойлер */
  let needFresh = !loc || (H.src === 'grid' && (H.ecoOff || []).length > 0);
  /* v128: свіжі дані взято в першу хвилину після команди (31.12 бойлер увімкнули о 13:07:09, знімок 13:07:10 — ще 0 Вт, гріти почав о 13:08:05,
     а наступний знімок був би за 15 хв) — на наступній перевірці один раз беремо ще раз */
  if (!needFresh && !devsIn && env.MEM) { const M = await memOp(env, null, ['cmd', 'home']).catch(() => ({})); needFresh = cmdRecheck(M.cmd, M.home && M.home.at, now); }
  if (!base) {
    try { const hs = env.TUYA_ID && env.TUYA_SECRET ? await getHome(env, needFresh, LOCAL_TTL) : null; base = hs ? hs.devs : []; baseAt = hs && hs.at || now; if (H.err) delete H.err; }
    catch (e) {
      TUYA_TOKEN = null; const m = String(e && e.message || e).slice(0, 160);
      if (!H.err || H.err.m !== m || now - H.err.t > 36e5) { H.err = { t: now, m }; await putJ(env, 'H', H).catch(() => {}); }
      console.error('Tuya:', m);
      if (!loc) return { error: m };
      base = HOME ? HOME.devs : []; baseAt = HOME ? HOME.at : 0;
    }
  }
  const bat = batIn !== undefined ? batIn : await getBat(env).catch(() => null);
  const devs = applyRelay(base, rel, now, bat);
  H.off ||= {}; H.low ||= {}; H.ecoOff ||= [];
  /* світло від міста для друзів (v114): перший раз — з уже відомого джерела, без пуша */
  if (!H.city && (H.src === 'grid' || H.src === 'inv')) { H.city = H.src === 'grid' ? 'on' : 'off'; H.cityAt = (H.city === 'off' && H.lostAt) || H.srcAt || now; }
  const raw = steadySrc(homeSrc(devs), H);
  /* v126: реле «Мережа» бачить напругу, а батарея далі віддає > 5 А — квартира фактично ще на інверторі (28.12 АВР завис на ≈ 40 хв).
     Тоді економ-режим нічого не повертає, а через 2 хв — пуш, що АВР не перемкнувся */
  const stuck = !!(bat && now - bat.at < 3 * 6e4 && typeof bat.a === 'number' && bat.a < -5);
  let apt = devs.find(d => kindOf(d) === 'apt'), boil = devs.find(d => kindOf(d) === 'boiler');
  /* зміна джерела — лише після двох однакових замірів поспіль (≈ 3 хв): одне хибне значення не вимкне бойлер і не дасть пуша.
     Якщо ж свіжі дані домашньої батареї (ESP32) кажуть те саме — розряд, коли реле показують інвертор, чи заряд/спокій, коли мережу, — досить одного заміру */
  let go = false, at = now;
  if (raw && raw !== 'unk' && raw !== H.src) {
    if (!H.src) go = true;
    else if (batAgrees(raw, bat, now)) go = true;
    else if (H.pend && H.pend.src === raw) { go = true; at = H.pend.t; }
    else H.pend = { src: raw, t: now };
  }
  if (H.pend && (go || H.pend.src !== raw)) delete H.pend;
  if (go && (raw === 'grid' || raw === 'on') && !devsIn && env.TUYA_ID && env.TUYA_SECRET && now - baseAt > 60e3) {
    /* мережа повернулась, а знімок Tuya старий (поки ESP32 міряє реле, Tuya беремо раз на 15 хв) — для економ-режиму потрібен свіжий */
    try { const hs = await getHome(env, true); devs.splice(0, devs.length, ...applyRelay(hs.devs, rel, now, bat)); baseAt = hs.at || now; apt = devs.find(d => kindOf(d) === 'apt'); boil = devs.find(d => kindOf(d) === 'boiler'); } catch (e) {}
  }
  if (go) {
    const src = raw, was = H.src;
    /* v112: «після …» — від моменту, коли зникла мережа (інвертор → зовсім темно → мережа — увесь час без мережі) */
    if (src !== 'grid' && src !== 'on' && !H.lostAt) H.lostAt = at;
    const gone = src === 'grid' || src === 'on' ? (H.lostAt || H.srcAt ? fmtDur(at - (H.lostAt || H.srcAt)) : '') : '';
    if (src === 'grid' || src === 'on') delete H.lostAt;
    /* економ-режим: на інверторі вимкнути бойлер і теплу підлогу, з поверненням мережі — увімкнути те, що вимикали */
    let offd = [], back = [];
    if (H.eco && src === 'inv') {
      for (const d of devs) { const k = kindOf(d); if (!d.online) continue;
        if ((k === 'boiler' && d.v.switch_1) || (k === 'floor' && d.v.switch)) { try { await cmd(env, d, k === 'boiler' ? 'switch_1' : 'switch', false); offd.push(d.name); } catch (e) {} } }
      H.ecoOff = [...new Set([...H.ecoOff, ...offd])];   // v112: інвертор→темно→інвертор не губить те, що вимкнули на початку
    }
    if (src !== 'grid') delete H.gridOkAt;
    if (src === 'grid' && H.ecoOff.length && stuck) H.ecoTry = at;
    if (src === 'grid' && H.ecoOff.length && !stuck) {
      back = await ecoRestore(env, H, devs, cmd);
      if (H.ecoOff.length) H.ecoTry = at;   // що не ввімкнулось (ще не на зв'язку) — пробуємо на наступних перевірках
    }
    /* мережа повернулась — пристрої ще підключаються до Wi-Fi: «не на зв'язку» рахуємо від цього моменту, а не від початку відключення */
    if (src === 'grid' || src === 'on') for (const o of Object.values(H.off)) if (!o.sent) o.t = Math.max(o.t, at);
    /* пуш: кольорові кола «Світлофора» 🟢 є / 🟡 інвертор / 🔴 зовсім темно + текст «Тю» (обрано 16.12.2026), рядок «♨️ …» про бойлер + речення про бойлер і що ще вимкнув чи ввімкнув економ-режим */
    if (was) {
      const pw = W(apt && apt.v.cur_power);
      /* was 'on' — світло й так було (лише не знали, звідки): «повернулось» не пишемо (v112) */
      const head = src === 'grid' && was === 'on' ? null : src === 'grid' ? ['🟢 Тю, світло є!', (was === 'inv' ? 'Мережа повернулась' : 'Світло повернулось') + (gone ? ' після ' + gone : '') + '.']
        : src === 'inv' ? ['🟡 Тю, світло зникло', 'Тримаємось на інверторі' + (pw ? ', квартира бере ' + pw : '') + '.']
        : src === 'none' ? ['🔴 Тю, зовсім темно', 'Інвертор теж мовчить.']
        : was === 'none' ? ['🟢 Тю, світло є!', 'Світло повернулось' + (gone ? ' після ' + gone : '') + '.'] : null;
      if (head) {
        const lines = [head[1]], bl = boilerLine(boil, src, offd, back);
        if (bl) lines.push('♨️ ' + bl);
        const other = n => !boil || n !== boil.name;
        const o = offd.filter(other), bk = back.filter(other);
        if (o.length) lines.push('🌿 ' + o.join(', ') + (o.length > 1 ? ' теж відпочивають 😴' : ' теж відпочиває 😴'));
        if (bk.length) lines.push('🌿 ' + bk.join(', ') + (bk.length > 1 ? ' знову працюють' : ' знову працює'));
        msgs.push({ title: head[0], body: lines.join('\n'), tag: 'home-src' });
        if (src === 'inv' && bl && /гріє від інвертора/.test(bl)) H.boilWarn = true;   // уже сказали в цьому ж пуші
      }
    }
    H.src = src; H.srcAt = at;
    /* прогноз без того, що щойно вимкнув економ-режим (бойлер 1,9 кВт робив прогноз у рази гіршим) */
    const offW = offd.reduce((a, n) => { const d = devs.find(x => x.name === n); return a + (d && typeof d.v.cur_power === 'number' ? d.v.cur_power : 0); }, 0);
    runLog(H, was, src, at, bat, apt, offW);
  }
  /* v120: економ-режим не зміг увімкнути все одразу після відключення — пробуємо з кожною перевіркою до години, із пушем про повернене */
  if (H.src === 'grid' && !stuck && !H.gridOkAt) H.gridOkAt = now;
  /* v128: тривалість — за часом самих замірів батареї (bat.at), а не за годинником перевірки. 30.12 пуш прийшов о 01:18:41, через хвилину після того,
     як квартира вже перейшла на мережу (01:17:20): сервер дивився на старий замір розряду. Тепер пуш — лише якщо новіший замір, щонайменше через 2 хв
     після першого, досі показує розряд; «вже на мережі» — лише за свіжим заміром без розряду; без свіжих даних батареї — нічого не кажемо */
  const batOk = !!(bat && now - bat.at < 3 * 6e4 && typeof bat.a === 'number');
  if (H.src === 'grid' && stuck && !H.stuck) H.stuck = { t: bat.at };
  else if (H.stuck && (!stuck || H.src !== 'grid')) {
    if (H.stuck.sent && H.src === 'grid' && batOk) msgs.push({ title: '🟢 Тю, квартира вже на мережі', body: 'АВР перемкнувся, батарея більше не віддає.', tag: 'home-stuck' });
    delete H.stuck;
  } else if (H.stuck && !H.stuck.sent && bat.at - H.stuck.t >= 2 * 6e4) {
    msgs.push({ title: '⚠️ Тю, мережа є, а квартира на батареї', body: `Реле «Мережа» бачить напругу, а квартира вже ${fmtDur(bat.at - H.stuck.t)} бере ${W(-bat.w)} з батареї (${bat.soc} %). Схоже, АВР не перемкнувся — глянь щиток.`, tag: 'home-stuck' });
    H.stuck.sent = true;
  }
  if (!go && H.src === 'grid' && H.ecoOff.length && !stuck) {
    const back = await ecoRestore(env, H, devs, cmd);
    if (back.length) {
      const bb = boil && back.includes(boil.name), o = back.filter(n => !boil || n !== boil.name);
      msgs.push({ title: bb ? '♨️ Тю, бойлер знову працює' : '🌿 Тю, усе повернув', body: [bb ? 'Економ-режим увімкнув його, щойно бойлер вийшов на зв\'язок.' : '', o.length ? '🌿 ' + o.join(', ') + (o.length > 1 ? ' знову працюють' : ' знову працює') : ''].filter(Boolean).join('\n'), tag: 'home-eco' });
    }
    if (H.ecoOff.length && now - (H.gridOkAt || H.srcAt || now) > 60 * 6e4) { H.ecoLost = H.ecoOff; H.ecoOff = []; }   // за годину так і не з'явились — перестаємо пробувати
  }
  /* бойлер почав гріти від інвертора пізніше (без економ-режиму) — нагадати один раз */
  const src = H.src || raw;
  const heating = src === 'inv' && boil && boil.online && boil.v.switch_1 && (boil.v.cur_power || 0) > 50;
  if (heating && !H.eco && !H.boilWarn) { msgs.push({ title: '🟡 Тю, бойлер гріє від інвертора', body: 'Бере ' + W(boil.v.cur_power) + ' — батарея сяде швидше ⚠️', tag: 'home-boil' }); H.boilWarn = true; }
  if (!heating && H.boilWarn) H.boilWarn = false;
  /* пристрої не на зв'язку понад 10 хв, батарейки ≤ 20 %.
     v112: реле «Квартира» зникло, коли квартира була на інверторі, — найімовірніше, батарея сіла й інвертор вимкнувся (разом із ним — роутер і ESP32):
     один пуш «схоже, зовсім темно» замість п'яти «не на зв'язку»; поки «Квартира» не на зв'язку, про інші пристрої не пишемо (вони живляться від неї ж) */
  const aptOff = !!(apt && !apt.online);
  for (const d of devs) {
    if (d.cat === 'wg2' || kindOf(d) === 'net') continue;   // лічильник «Мережа» без міста й має бути не на зв'язку — про це пуш «світло зникло»
    const isApt = kindOf(d) === 'apt';
    if (aptOff && !isApt) continue;
    const o = H.off[d.name];
    /* v120: час «не на зв'язку» — за знімком Tuya (baseAt), а не за годинником: старий знімок не дає хибних пушів */
    if (!d.online) { if (!o) H.off[d.name] = { t: Math.min(now, baseAt), src: H.src || null }; else if (!o.sent && baseAt - o.t > 10 * 60e3) {
      const dark = isApt && (o.src || H.src) === 'inv', soc = bat && typeof bat.soc === 'number' ? bat.soc : null;
      msgs.push(dark ? { title: '🔴 Тю, схоже, зовсім темно', body: `Квартира не на зв'язку ${fmtDur(now - o.t)} — мабуть, батарея сіла й інвертор вимкнувся${soc != null ? ` (останній заряд ${soc} %)` : ''}.`, tag: 'home-src' }
        : { title: '📡 Пристрій не на зв\'язку', body: `«${d.name}» не відповідає ${fmtDur(now - o.t)}`, tag: 'home-off-' + d.name.slice(0, 20) }); o.sent = true; } }
    else if (o) delete H.off[d.name];
    const b = d.v && d.v.battery_percentage;
    if (typeof b === 'number') { if (b <= 20 && !H.low[d.name]) { msgs.push({ title: '🪫 Сідають батарейки', body: `«${d.name}» — ${b}%, час замінити`, tag: 'home-low-' + d.name.slice(0, 20) }); H.low[d.name] = true; } else if (b > 25 && H.low[d.name]) delete H.low[d.name]; }
  }
  /* місто — лише коли джерело підтверджене (останній замір збігається з H.src) */
  const city = raw && raw === H.src ? citySrc(devs, raw) : null, cityNew = !!(city && H.city && city !== H.city);
  if (city && city !== H.city) { H.city = city; H.cityAt = go ? at : now; }
  const codes = await pushAll(env, msgs);
  /* журнал змін джерела для щоденного «диригента» (/home/diag): чи дійшов пуш — коди відповіді пуш-сервісів; пишеться разом зі зміною, без зайвих записів у KV */
  if (go && H.src) H.ev = [...(H.ev || []), { t: at, src: H.src, push: msgs.some(m => m.tag === 'home-src') ? codes : null }].slice(-30);
  if (JSON.stringify(H) !== before) await putJ(env, 'H', H).catch(() => {});
  if (cityNew) await cityPush(env, city, now).catch(() => {});   // друзям — після пушів квартири й запису стану
  return { src, msgs, city: cityNew ? city : null };
}
/* розіслати пуші квартири всім підпискам; мертві підписки (404/410) прибрати */
async function pushAll(env, msgs) {
  if (!msgs.length) return [];
  const P = (await env.SV.get('push', { type: 'json' })) || { subs: [] };
  if (!P.subs.length) return [];
  const codes = await sendLogged(env, P.subs, P.subs, msgs.map(m => ({ ...m, url: 'svitlo.html', icon: 'icons/svitlo-192.png' })), await vapidKeys(env));
  if (P.subs.some(x => x.dead)) { P.subs = P.subs.filter(x => !x.dead); await env.SV.put('push', JSON.stringify(P)).catch(() => {}); }
  return codes;
}

/* ---------- застосунок для друзів «Тю, є світло?» (v114, сторінка ye/) ----------
   Назовні — лише { s: on|off|unk, since, at }: чи є світло від міста, відколи й коли востаннє перевірено. Ні батареї, ні споживання, ні приладів.
   Tuya не викликається: беремо вже збережене (один запит до Mem). Підписки друзів — окремий ключ KV «friends», не більше FRIENDS_MAX. */
export const FRIENDS_MAX = 5;
const CITY_ON = ['Став чайник, поки дають!', 'Холодильник каже «дякую».', 'Заряджай усе, що заряджається.', 'Кіт милується лампочкою.', 'Пральна машина вже скучила.', 'Ліфт знову твій друг.'];
const CITY_OFF = ['Кіт усе бачить, а ти ні.', 'Тю, знову вечеря при свічках.', 'Чайник просив не турбувати.', 'Холодильник не відкривай, хай спить.', 'Саме час згадати, де ліхтарик.', 'Світло вийшло, ключів не взяло.'];
/* чи є світло від міста: у квартирі темно (none) — дивимось на лічильник «Мережа» (квартиру могли вимкнути вдома, а місто світить); on — звідки світло, невідомо */
export function citySrc(devs, src) {
  if (src === 'grid') return 'on';
  if (src === 'inv') return 'off';
  if (src !== 'none') return null;
  const net = devs.find(d => kindOf(d) === 'net'); if (!net) return null;
  if (!net.online) return 'off';
  const v = voltOf(net); return v == null ? null : v > 100 ? 'on' : 'off';
}
/* дані живі, якщо реле ESP32 свіжі або «Квартира» на зв'язку в свіжому знімку Tuya; інакше — «невідомо», а не старий стан */
export function cityShape(H, home, rel, now = Date.now()) {
  const apt = home && (home.devs || []).find(d => kindOf(d) === 'apt');
  const at = Math.max(rel && rel.at || 0, apt && apt.online ? home.at || 0 : 0) || null;
  const live = relFresh(rel, now) || !!(apt && apt.online && now - home.at < PAGE_TTL);
  const ok = live && H && (H.city === 'on' || H.city === 'off');
  return { success: true, s: ok ? H.city : 'unk', since: ok ? H.cityAt || null : null, at };
}
async function cityApi(req, env, path, cors) {
  try {
    /* 30 одиниць за хвилину з IP, окремо від ключа керування: стан — 1, підписка — 6 (≈ 5 за хвилину) */
    const post = req.method === 'POST', key = 'city:' + (post ? 'w:' : '') + (req.headers.get('CF-Connecting-IP') || 'none');
    if (env.KEYRL && !(await env.KEYRL.limit({ key })).success) return json({ success: false, error: 'забагато запитів' }, 429, cors);
    if (post && env.KEYRL) await env.KEYRL.limit({ key, delta: 5 }).catch(() => {});
    if (req.method === 'GET' && path === '/city') {
      const m = await memOp(env, null, ['H', 'home', 'rel']);
      return json(cityShape(m.H, m.home, m.rel), 200, cors);
    }
    if (post && path === '/city/subscribe') return await citySub(req, env, cors);
    if (post && path === '/city/unsubscribe') {
      const b = await req.json().catch(() => null), ep = String(b && b.endpoint || ''), F = await getFriends(env), n = F.subs.length;
      F.subs = F.subs.filter(x => x.endpoint !== ep);
      if (F.subs.length !== n) await env.SV.put('friends', JSON.stringify(F));
      return json({ success: true }, 200, cors);
    }
  } catch (e) { console.error('city:', String(e && e.message || e)); return json({ success: false, error: 'помилка сервера' }, 500, cors); }   // подробиць помилки назовні не віддаємо
  return json({ success: false, error: 'немає такої адреси' }, 404, cors);
}
async function getFriends(env) { const F = await env.SV.get('friends', { type: 'json' }); return F && Array.isArray(F.subs) ? F : { subs: [] }; }
async function citySub(req, env, cors) {
  const b = await req.json().catch(() => null), sub = subOk(b && b.sub);
  if (!sub) return json({ success: false, error: 'неправильна підписка' }, 400, cors);
  const F = await getFriends(env), old = F.subs.find(x => x.endpoint === sub.endpoint);
  if (old && old.keys.p256dh === sub.keys.p256dh && old.keys.auth === sub.keys.auth) return json({ success: true }, 200, cors);
  if (!old && F.subs.length >= FRIENDS_MAX) return json({ success: false, full: true, error: 'усі місця зайняті' }, 409, cors);
  /* вітальний пуш заодно перевіряє адресу: вигадана підписка не займе місце */
  const code = await sendPush(sub, { title: '👋 Тю, домовились!', body: 'Тюкнемо, коли світло зникне чи з\'явиться.', tag: 'city-hi', url: './', icon: 'icon-192.png' }, await vapidKeys(env));
  if (code < 200 || code >= 300) return json({ success: false, error: 'пуш не дійшов' }, 502, cors);
  F.subs = F.subs.filter(x => x.endpoint !== sub.endpoint).concat([{ ...sub, at: Date.now() }]);
  await env.SV.put('friends', JSON.stringify(F));
  return json({ success: true }, 200, cors);
}
export function cityMsg(city, now = Date.now()) {
  const L = city === 'on' ? CITY_ON : CITY_OFF;
  return { title: city === 'on' ? '🟢 Тю, світло є!' : '🔴 Тю, світла немає', body: L[Math.floor(now / 6e4) % L.length], tag: 'city', url: './', icon: 'icon-192.png' };
}
async function cityPush(env, city, now) {
  const F = await getFriends(env); if (!F.subs.length) return;
  const v = await vapidKeys(env), msg = cityMsg(city, now);
  const codes = await Promise.all(F.subs.slice(0, FRIENDS_MAX).map(s => sendPush(s, msg, v)));
  /* журнал кодів (для «пуш не прийшов») і мертві підписки — одним записом; список перечитуємо, щоб не загубити щойно додану */
  const dead = new Set(F.subs.filter((s, i) => codes[i] === 404 || codes[i] === 410).map(s => s.endpoint)), G = await getFriends(env);
  G.subs = G.subs.filter(s => !dead.has(s.endpoint)); G.log = [...(G.log || []), { t: now, s: city, codes }].slice(-10);
  await env.SV.put('friends', JSON.stringify(G));
}

/* ---------- щоденний «диригент» (з v104): GET /home/diag з окремим ключем лише для читання DIAG_KEY (нічим не керує).
   Одним запитом — усе, що треба для перевірки: свіжість OkLand, збій Tuya, джерело квартири й журнал змін із кодами пушів,
   батарея (знімок + крива заряду за добу), реле ESP32, кількість підписок і відключення з прогнозом часу роботи від батареї. */
/* v126: журнал звітів пристрою з хмари Tuya (лише читання, з DIAG_KEY): /home/diag?logs=<назва>&from=<мс>&to=<мс> — щоб розібрати, що робило реле
   (28.12 після повернення мережі АВР лишився на інверторі; чи був замкнений контакт «Мережа»). Один-два виклики Tuya на запит */
async function devLogs(env, url, cors) {
  try {
    const H = await getHome(env, false, PAGE_TTL), name = url.searchParams.get('logs'), dev = H.devs.find(d => d.name === name);
    if (!dev) return json({ success: false, error: 'немає пристрою' }, 404, cors);
    const to = Number(url.searchParams.get('to')) || Date.now(), from = Number(url.searchParams.get('from')) || to - 3 * 36e5;
    const codes = (url.searchParams.get('codes') || 'switch_1,cur_power,cur_voltage,cur_current,relay_status,fault').replace(/[^\w,]/g, '');
    const tok = await tuyaToken(env);
    const r = await tuyaReq(env, `/v2.0/cloud/thing/${encodeURIComponent(dev.id)}/report-logs?codes=${codes}&start_time=${from}&end_time=${to}&size=100`, tok);
    const logs = ((r && (r.logs || r.list)) || []).map(x => ({ t: x.event_time || x.time, c: x.code, v: x.value }));
    return json({ success: true, name, from, to, logs }, 200, cors);
  } catch (e) { TUYA_TOKEN = null; return json({ success: false, error: String(e.message || e).slice(0, 200) }, 502, cors); }
}
async function homeDiag(env, cors) {
  if (!env.SV) return json({ success: false, error: 'немає KV' }, 500, cors);
  const [st, H, devs, bat, rel, F, M] = await Promise.all([getJ(env, 'st'), getJ(env, 'H'), pushDevices(env, 5), getBat(env).catch(() => null), getRel(env).catch(() => null), getFriends(env), memOp(env, null, ['home', 'cmd']).catch(() => ({}))]);
  const s = st || {}, h = H || {};
  return json({ success: true, now: Date.now(),
    okland: { checked: s.checked || null, err: s.err || null, log: (s.log || []).slice(-10) },
    home: { src: h.src || null, srcAt: h.srcAt || null, pend: h.pend || null, err: h.err || null, eco: !!h.eco, ecoOff: h.ecoOff || [], off: h.off || {}, batLow: h.batLow || [], ev: h.ev || [], run: h.run || null, runs: h.runs || [] },
    bat: bat ? { at: bat.at, soc: bat.soc, v: bat.v, a: bat.a, w: bat.w, rem: bat.rem, full: bat.full, warn: bat.warn, soc24: bat.soc24 || [] } : null,
    relay: rel || null, subs: devs.length, devs, tuya: M.home && M.home.devs ? { at: M.home.at, devs: M.home.devs.map(devBrief) } : null, cmd: M.cmd || [], city: { s: h.city || null, at: h.cityAt || null, subs: F.subs.length, log: F.log || [] } }, 200, cors);
}

/* ---------- точність прогнозу «вистачить ≈ …» (з v104): на початку роботи від інвертора запам'ятовуємо заряд і прогноз тією ж формулою, що й картка
   (залишок А·год × напруга ÷ batDraw: споживання квартири ÷ ККД + власні потреби інвертора, а без реле — розряд), наприкінці — фактичний заряд. Останні 20 відключень — у H.runs,
   їх читає щоденний «диригент» через /home/diag і порівнює прогноз із фактичним падінням заряду. Дані батареї — лише свіжі (до 10 хв). */
/* v113: «зазвичай» — середня витрата батареї за минулі відключення (А·год за годину), з H.runs: лише відключення ≥ 30 хв
   зі знімками заряду на початку й наприкінці; до 10 останніх. Прогноз за поточним споживанням хибить, коли воно на старті
   нетипове (20.12: 1,9 кВт → занизив; 21.12: 89 Вт → 19,3 год замість ≈ 8,4). */
export function typDraw(runs) {
  const ok = (runs || []).filter(r => r && r.s0 && r.s1 && r.t1 - r.t0 >= 30 * 6e4 && r.s0.rem - r.s1.rem >= 1).slice(-10);
  if (!ok.length) return null;
  const ah = ok.reduce((a, r) => a + r.s0.rem - r.s1.rem, 0), h = ok.reduce((a, r) => a + (r.t1 - r.t0) / 36e5, 0);
  return { ah: Math.round(ah / h * 10) / 10, n: ok.length };
}
export function runLog(H, was, src, at, bat, apt, minus = 0) {
  const b = bat && bat.at && Math.abs(at - bat.at) < BAT_OLD ? bat : null;
  const snap = b ? { soc: b.soc, rem: b.rem, v: b.v, a: b.a } : null;
  if (src === 'inv' && was !== 'inv') {
    const load = apt && apt.v && typeof apt.v.cur_power === 'number' ? Math.max(0, Math.round(apt.v.cur_power - minus)) : null;
    const draw = b ? batDraw(load || 0, b.w) : 0;
    H.run = { t0: at, s0: snap, load, predH: b && draw > 20 ? Math.round(b.rem * b.v / draw * 100) / 100 : null };
  } else if (was === 'inv' && src !== 'inv' && H.run) {
    H.runs = [...(H.runs || []), { ...H.run, t1: at, s1: snap, to: src }].slice(-20);
    delete H.run;
  }
}

/* ---------- домашня батарея MUST LP16-24100: ESP32 біля інвертора читає BMS (RS485, PYLON) і раз на хвилину шле POST /home/bat ----------
   Останній знімок — у спільній пам'яті Mem; у KV «bat» — лише запасна копія раз на годину (з v107; бюджет KV 1000 записів/добу),
   разом із кривою заряду за добу (точка раз на 15 хв). Дані старші за 10 хв сторінка й віджет вважають застарілими. */
const BAT_KV = 60 * 6e4, BAT_STEP = 15 * 6e4, BAT_OLD = 10 * 6e4;
let BAT = null;
const num = (x, lo, hi) => typeof x === 'number' && isFinite(x) && x >= lo && x <= hi ? x : null;
/* перевірка й нормалізація того, що надіслав ESP32; null — дані непридатні */
export function batShape(b, now = Date.now()) {
  if (!b || typeof b !== 'object') return null;
  const v = num(b.v, 10, 40), a = num(b.a, -300, 300), rem = num(b.rem, 0, 400), full = num(b.full, 1, 400);
  if (v == null || a == null || rem == null || full == null) return null;
  const cells = (Array.isArray(b.cells) ? b.cells : []).slice(0, 16).map(x => num(x, 1, 5)).filter(x => x != null);
  const temps = (Array.isArray(b.t) ? b.t : []).slice(0, 8).map(x => num(x, -40, 100)).filter(x => x != null);
  const st = typeof b.st === 'string' && /^[0-9A-F]{0,120}$/i.test(b.st) ? b.st.toUpperCase() : '';
  return { at: now, v: Math.round(v * 1000) / 1000, a: Math.round(a * 100) / 100, w: Math.round(v * a), soc: Math.max(0, Math.min(100, Math.round(rem / full * 100))),
    rem: Math.round(rem * 100) / 100, full: Math.round(full * 100) / 100, cyc: num(b.cyc, 0, 1e5), cells, temps, st, warn: batWarn(st) };
}
/* попередження з відповіді BMS на «стан» (PYLON 0x44): байт для кожної комірки й датчика температури (0 — норма, 1 — нижче межі, 2 — вище межі).
   Решту прапорців MUST поки не розшифровано — їх видно сирими (st). */
export function batWarn(st) {
  const B = (st.match(/../g) || []).map(h => parseInt(h, 16)), out = [];
  if (B.length < 4) return out;
  const nc = B[2], lim = x => x === 1 ? 'нижче норми' : x === 2 ? 'вище норми' : 'помилка';
  for (let i = 0; i < nc && 3 + i < B.length; i++) if (B[3 + i]) out.push(`Комірка ${i + 1}: напруга ${lim(B[3 + i])}`);
  const nt = B[3 + nc];
  for (let i = 0; i < (nt || 0) && 4 + nc + i < B.length; i++) if (B[4 + nc + i]) out.push(`Датчик температури ${i + 1}: ${lim(B[4 + nc + i])}`);
  return out;
}
async function batPost(req, env, cors, ctx, now = Date.now()) {
  const b = batShape(await req.json().catch(() => null), now);
  if (!b) return json({ success: false, error: 'неправильні дані' }, 400, cors);
  const prev = await getBat(env).catch(() => null) || BAT || {};
  let soc24 = (prev.soc24 || []).filter(p => now - p[0] < 864e5);
  if (!soc24.length || now - soc24[soc24.length - 1][0] >= BAT_STEP) soc24 = [...soc24, [now, b.soc]];
  BAT = { ...b, soc24, kvAt: prev.kvAt || 0 };
  if (batFlip(prev, b) && now - KICK > 6e4 && Math.floor(now / 6e4) % 3 !== 0 && env.SV && ctx) { KICK = now; ctx.waitUntil((async () => {
    await homeTick(env, Date.now(), undefined, tuyaCmd, BAT).catch(() => {});
    await new Promise(r => setTimeout(r, 20e3));   // реле в хмарі Tuya могло ще не оновитись — ще одна спроба за 20 с
    await homeTick(env, Date.now(), undefined, tuyaCmd, BAT).catch(() => {});
  })()); }
  if (env.SV && ctx) ctx.waitUntil(batLow(env, BAT, now).catch(() => {}));
  if (env.SV && now - BAT.kvAt >= BAT_KV) { BAT.kvAt = now; await env.SV.put('bat', JSON.stringify(BAT)).catch(() => { BAT.kvAt = prev.kvAt || 0; }); }
  await memOp(env, { bat: BAT }).catch(() => {});
  return json({ success: true }, 200, cors);
}
/* найсвіжіший знімок: пам'ять → Cache API → KV */
export async function getBat(env) {
  const c = (await memOp(env, null, ['bat']).catch(() => ({}))).bat || null;
  const k = !c && env.SV ? await env.SV.get('bat', { type: 'json' }).catch(() => null) : null;
  const best = [BAT, c, k].filter(Boolean).sort((x, y) => y.at - x.at)[0] || null;
  if (best && (!BAT || best.at > BAT.at)) BAT = best;
  return best;
}

/* друга думка для зміни джерела: батарея розряджається (> 1 А) — квартира на інверторі; не розряджається — мережа є. Лише дані за останні 3 хв */
export function batAgrees(src, bat, now = Date.now()) {
  if (!bat || typeof bat.a !== 'number' || !bat.at || now - bat.at > 3 * 6e4 || now - bat.at < -6e4) return false;
  return src === 'inv' ? bat.a < -1 : src === 'grid' ? bat.a > -0.5 : false;
}
/* батарея перейшла із заряду на розряд чи навпаки — позачергова перевірка реле (не частіше разу на хвилину й не в хвилину планової перевірки) */
export const batFlip = (prev, b) => !!(prev && typeof prev.a === 'number' && b.at - prev.at < 5 * 6e4 && ((prev.a > -0.5 && b.a < -1) || (prev.a < -1 && b.a > -0.5)));
let KICK = 0;

/* ---------- пуш «батарея сідає» (з v98): під час відключення, коли заряд домашньої батареї опускається до 30 % і до 20 %, — по одному пушу на поріг,
   з прогнозом, на скільки вистачить за поточного розряду. Поріг «знімається», коли заряд піднявся на 5 % вище нього або повернулась мережа. */
export const LOW_LEVELS = [30, 20];
/* скільки ват бере інвертор з батареї (з v103): споживання квартири за реле ÷ ККД 0,93 + власні потреби інвертора ≈ 40 Вт
   (підібрано за даними 19.12: 74 Вт квартири ↔ ≈ 120 Вт з батареї, 182 ↔ ≈ 220); без реле — за розрядом батареї */
export const INV_EFF = 0.93, INV_IDLE = 40;
export function batDraw(load, batW) { return load > 20 ? load / INV_EFF + INV_IDLE : batW < 0 ? -batW : 0; }
export function batLowMsg(bat, H = {}, load = 0) {
  const sent = H.batLow || [], out = { sent: [...sent], msg: null };
  const discharging = typeof bat.a === 'number' && bat.a < -1, off = H.src === 'inv' || discharging;
  /* v126: поріг знімається, лише коли заряд піднявся на 5 % або батарея справді заряджається від мережі (> 1 А). 28.12 АВР не повернувся на мережу:
     струм коливався біля −1 А, поріг знімався й ставився знову — по 2 пуші «майже сіла» і «сідає», останній уже під час заряду */
  for (const lv of LOW_LEVELS) if (out.sent.includes(lv) && (bat.soc > lv + 5 || (H.src === 'grid' && typeof bat.a === 'number' && bat.a > 1))) out.sent = out.sent.filter(x => x !== lv);
  if (!off || bat.soc == null) return out;
  const hit = LOW_LEVELS.filter(lv => bat.soc <= lv && !out.sent.includes(lv));
  if (!hit.length) return out;
  const lv = Math.min(...hit), w = load > 20 ? load : discharging ? -bat.w : 0, draw = batDraw(load, discharging ? bat.w : 0);
  out.sent = [...new Set([...out.sent, ...LOW_LEVELS.filter(x => bat.soc <= x)])];
  const left = draw > 20 ? fmtDur(bat.rem * bat.v / draw * 36e5) : '';
  out.msg = { title: lv <= 20 ? '🔴 Тю, батарея майже сіла' : '🪫 Тю, батарея сідає',
    body: `Лишилось ${bat.soc} %${left ? ` — вистачить ≈ ${left} при ${W(w)}` : ''}.` + (lv <= 20 ? '\nВарто вимкнути все зайве 🙏' : ''), tag: 'home-batlow' };
  return out;
}
async function batLow(env, bat, now) {
  const H = (await getJ(env, 'H')) || {};
  const rel = await getRel(env).catch(() => null), load = rel && relFresh(rel, now) && rel.apt && rel.apt.w || 0;
  const r = batLowMsg(bat, H, load);
  if (JSON.stringify(r.sent) === JSON.stringify(H.batLow || [])) return;
  H.batLow = r.sent;
  await putJ(env, 'H', H).catch(() => {});
  if (r.msg) await pushAll(env, [r.msg]);
}

/* ---------- реле без хмари (з v98): ESP32 вдома сам міряє мережу (до АВР) і квартиру (після АВР) й шле POST /home/relay з ключем ESP_KEY:
   {"net": {"v": 229.5}, "apt": {"v": 228.1, "w": 340}} — напруга, В (0 — немає), потужність квартири, Вт (необов'язково); будь-яку частину можна пропустити.
   Свіжі (до 2 хв) дані замінюють у розрахунках реле Tuya «Мережа»/«Квартира» (applyRelay), Tuya лишається запасною.
   Якщо джерело за ними змінилось — homeTick одразу (не частіше разу на 5 с), тож пуш приходить за секунди. Знімок — у пам'яті й Cache API, у KV не пишемо. */
const RELAY_OLD = 2 * 6e4;
let REL = null, REL_SRC = null, REL_KICK = 0;
export function relShape(b, now = Date.now()) {
  if (!b || typeof b !== 'object') return null;
  const part = (x, w) => { if (!x || typeof x !== 'object') return null; const v = num(x.v, 0, 400); if (v == null) return null; const o = { v: Math.round(v * 10) / 10 }; if (w) { const p = num(x.w, 0, 3e4); if (p != null) o.w = Math.round(p); } return o; };
  const net = part(b.net, false), apt = part(b.apt, true);
  return net || apt ? { at: now, net, apt } : null;
}
export const relFresh = (rel, now = Date.now()) => !!(rel && rel.at && now - rel.at < RELAY_OLD && now - rel.at > -6e4);
/* підставити виміри ESP32 замість реле Tuya; якщо пристрою в Tuya немає (хмара впала) — додати замінник із тією самою назвою */
/* друга думка, коли мережа невідома: енергобаланс домашньої батареї (дані до 3 хв). Заряд — мережа є (true);
   розряд, що покриває ≥ 60 % споживання квартири, — інвертор (false); інакше (малий розряд при більшому споживанні — решту дає мережа) — невідомо (null) */
export function cityGuess(bat, load, now = Date.now()) {
  if (!bat || typeof bat.a !== 'number' || !bat.at || now - bat.at > 3 * 6e4) return null;
  if (bat.a > 0.3) return true;
  if (bat.a < -0.3 && -(bat.w || 0) >= 0.6 * Math.max(load || 0, 30)) return false;
  return null;
}
export function applyRelay(devs, rel, now = Date.now(), bat = null) {
  if (!relFresh(rel, now)) return devs;
  const out = devs.map(d => ({ ...d }));
  const put = (kind, part, name, cat) => {
    if (!part) return;
    let d = out.find(x => kindOf(x) === kind);
    if (!d) { d = { id: 'esp-' + kind, sc: {}, name, cat, product: 'ESP32', online: true, v: {}, u: {} }; out.push(d); }
    d.online = true; d.local = true; d.v = { ...d.v, cur_voltage: part.v }; delete d.v.phase_a; d.u = { ...d.u, cur_voltage: 'V' };
    if (kind === 'apt') { if (part.v > 100) d.v.switch_1 = true; if (part.w != null) { d.v.cur_power = part.w; d.u.cur_power = 'W'; } }
  };
  put('apt', rel.apt, 'Квартира', 'cz'); put('net', rel.net, 'Мережа', 'zndb');
  /* ESP32 шле net.v = 0 лише коли реле «Мережа» мовчить І батарея розряджається; мовчить без розряду — net пропускає.
     Отже, відсутність net — «невідомо», а не відключення: реле «Мережа», що в Tuya не на зв'язку, не рахуємо як «інвертор» (→ on, steadySrc тримає попереднє джерело) */
  if (!rel.net && rel.apt) { const n = out.find(x => kindOf(x) === 'net'); if (n && !n.online && cityGuess(bat, rel.apt.w, now) !== false) { n.online = true; n.v = { ...n.v }; delete n.v.cur_voltage; delete n.v.phase_a; } }
  return out;
}
async function relayPost(req, env, cors, ctx, now = Date.now()) {
  const r = relShape(await req.json().catch(() => null), now);
  if (!r) return json({ success: false, error: 'неправильні дані' }, 400, cors);
  REL = r;
  /* один запит до спільної пам'яті: записати реле й узяти знімок Tuya, батарею й останнє відоме джерело */
  const m = await memOp(env, { rel: r }, ['home', 'bat', 'relSrc', 'relKick']).catch(() => ({}));
  const home = m.home || HOME, bat = m.bat || BAT, last = m.relSrc !== undefined ? m.relSrc : REL_SRC, kick = m.relKick !== undefined ? m.relKick || 0 : REL_KICK;
  const src = steadySrc(homeSrc(applyRelay(home ? home.devs : [], r, now, bat)), { src: last });
  if (env.SV && ctx && src && src !== 'unk' && src !== last && now - kick > 5e3) {
    REL_KICK = now;
    ctx.waitUntil((async () => {
      await memOp(env, { relKick: now }).catch(() => {});
      const x = await homeTick(env, now, undefined, tuyaCmd, undefined, r).catch(() => null);
      if (x && x.src) { REL_SRC = x.src; await memOp(env, { relSrc: x.src }).catch(() => {}); }
    })());
  }
  return json({ success: true, src }, 200, cors);
}
export async function getRel(env) {
  const c = (await memOp(env, null, ['rel']).catch(() => ({}))).rel || null;
  if (c && (!REL || c.at > REL.at)) REL = c;
  return REL;
}
