// «Тю і де світло?» — посередник Cloudflare Worker.
// Бере відкритий стан світла з кабінету мешканця OkLand і віддає його застосунку
// satilus.github.io/Home/svitlo.html (браузер не дозволяє сторінці читати OkLand напряму — немає CORS).
// Звертається лише до однієї фіксованої адреси, тож це не відкритий проксі. Ключів і паролів немає.
// Встановлення: dash.cloudflare.com → Workers & Pages → Create → Worker → назва svitlo → Deploy →
// Edit code → замінити весь код цим → Deploy. Адреса виду https://svitlo.<ваш-піддомен>.workers.dev

const API = 'https://portalbot.clientbot.space/api/light/status/';
const ORIGINS = ['https://satilus.github.io'];
const FRESH_S = 15;   // кілька натискань поспіль не смикають OkLand частіше, ніж раз на 15 с

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    const path = new URL(req.url).pathname;
    if (path !== '/' && path !== '/status') return new Response('Not found', { status: 404, headers: cors });

    const cache = caches.default, key = new Request('https://svitlo.cache/status');
    let res = await cache.match(key);
    if (!res) {
      let r;
      try { r = await fetch(API, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; tyu-i-de-svitlo)' } }); }
      catch (e) { return json({ success: false, error: 'OkLand недоступний' }, 502, cors); }
      if (!r.ok) return json({ success: false, error: 'OkLand HTTP ' + r.status }, 502, cors);
      res = new Response(await r.text(), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=' + FRESH_S } });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    out.headers.set('Cache-Control', 'no-store');
    return out;
  }
};
const json = (o, status, cors) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
