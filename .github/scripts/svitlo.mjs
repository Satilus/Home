// «Тю і Шо глянемо» — Світло: стан живлення секцій ЖК Окланд.
// Запускається GitHub Actions (~кожні 5 хв). Бере відкритий стан з кабінету мешканця OkLand
// (той самий, що показує міні-застосунок @okland_portal_bot), веде власну історію змін
// і надсилає web-push, коли у вибраній секції зникає або з'являється світло.
// Дані: out/status.json і out/history.json → гілка svitlo-data. Попередня історія — prev/history.json.
// Секрет: GIST_TOKEN (той самий, що для сповіщень про серії) — з Gist беруться підписки й вибрана секція.
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://portalbot.clientbot.space/api/light/status/';
const SITE = 'https://satilus.github.io/Home/';
const OUT = process.env.OUT || 'out', PREV = process.env.PREV || 'prev';
const TOKEN = process.env.GIST_TOKEN;
const NOW = Number(process.env.NOW_MS || Date.now());
const DEF = { sec: 2, push: true, low: 20 };          // Будинок 56 · Секція 3
const KEEP_EVENTS = 40 * 864e5, KEEP_SAMPLES = 2 * 864e5, SAMPLE_EVERY = 30 * 60e3;
const fetchFn = globalThis.__fetch || fetch;
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getApi() {
  if (process.env.API_FILE) return JSON.parse(fs.readFileSync(process.env.API_FILE, 'utf8'));
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetchFn(API, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; svitlo-monitor)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!j || !j.success || !Array.isArray(j.buildings)) throw new Error('неочікувана відповідь');
      return j;
    } catch (e) { err = e; await sleep(3000 * (i + 1)); }
  }
  throw err;
}

/* стан секції → група: on (світло від міста), off (батареї / вимкнено), unk (немає даних) */
function group(s) {
  /* як у бота OkLand (sections_on): світло є, коли секція в стані grid або charging (батареї заряджаються від мережі) */
  if (s.state === 'grid' || s.state === 'charging') return 'on';
  if (s.state === 'battery' || s.state === 'off') return 'off';
  if (s.state === 'no_data' || !s.inverters.length) return 'unk';
  return s.inverters.some(i => i.power) ? 'on' : 'unk';
}
const ts = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };

function normalize(j) {
  const invB = new Map(((j.inverters || {}).buildings || []).map(b => [b.building, b]));
  const out = [];
  for (const b of j.buildings) {
    const ib = invB.get(b.building);
    const isec = new Map(((ib && ib.sections) || []).map(s => [s.id, s]));
    for (const s of b.sections || []) {
      const inverters = ((isec.get(s.id) || {}).inverters || []).map(i => ({
        name: String(i.name || ''), state: String(i.state || ''), power: i.has_power === true,
        since: ts(i.since), battery: typeof i.battery_percent === 'number' ? i.battery_percent : null,
        load: String(i.power_text || ''), toEmpty: String(i.to_empty_text || ''), toFull: String(i.to_full_text || '')
      }));
      const sec = { id: s.id, building: String(b.name || ''), name: String(s.name || ''), state: String(s.state || 'no_data'), inverters };
      sec.group = group(sec);
      const bats = inverters.map(i => i.battery).filter(x => x != null);
      sec.battery = bats.length ? Math.min(...bats) : null;
      out.push(sec);
    }
  }
  return out;
}

/* ---- Gist: підписки (lists.push) і налаштування (lists.svitlo) ---- */
async function loadGist() {
  if (!TOKEN) return null;
  const gh = async p => {
    const r = await fetchFn('https://api.github.com' + p, { headers: { Authorization: 'Bearer ' + TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'tyuisho-svitlo' } });
    if (!r.ok) throw new Error(`GitHub ${r.status} ${p}`);
    return r.json();
  };
  let gist = null;
  for (let page = 1; page <= 5 && !gist; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    gist = list.find(g => g.files && g.files['tyuisho.json']);
    if (list.length < 100) break;
  }
  if (!gist) return null;
  const f = (await gh('/gists/' + gist.id)).files['tyuisho.json'];
  const snap = JSON.parse(f.truncated ? await (await fetchFn(f.raw_url)).text() : f.content);
  const parse = k => { try { return JSON.parse(snap.data[k] || 'null'); } catch { return null; } };
  return { push: parse('lists.push') || {}, cfg: { ...DEF, ...(parse('lists.svitlo') || {}) } };
}

const fmtDur = ms => { const m = Math.max(1, Math.round(ms / 60e3)), h = Math.floor(m / 60); return h ? `${h} год${m % 60 ? ' ' + (m % 60) + ' хв' : ''}` : `${m} хв`; };

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const prevStatus = readJSON(path.join(PREV, 'status.json'), null);
  const hist = readJSON(path.join(PREV, 'history.json'), null) || {};
  hist.v = 1; hist.events ||= {}; hist.samples ||= {}; hist.notify ||= {}; hist.low ||= {}; hist.dead ||= [];

  let api;
  try { api = await getApi(); } catch (e) {
    console.log('Не вдалося отримати стан:', e.message);
    const st = prevStatus || { sections: [] };
    st.error = String(e.message || e).slice(0, 200); st.errorAt = NOW;
    fs.writeFileSync(path.join(OUT, 'status.json'), JSON.stringify(st));
    fs.writeFileSync(path.join(OUT, 'history.json'), JSON.stringify(hist));
    return;
  }

  const secs = normalize(api);
  for (const s of secs) {
    const ev = hist.events[s.id] ||= [];
    const last = ev[ev.length - 1];
    if (!last || last[1] !== s.group || last[2] !== s.state) {
      // час зміни: з інвертора (точніше за наш опит), якщо він новіший за попередню подію
      const since = Math.max(0, ...s.inverters.filter(i => i.state === s.state).map(i => i.since || 0));   // лише інвертори в тому ж стані
      const t = since && since <= NOW && (!last || since > last[0]) ? since : NOW;
      ev.push([t, s.group, s.state]);
    }
    const cut = NOW - KEEP_EVENTS; while (ev.length > 1 && ev[1][0] < cut) ev.shift();
    s.since = ev[ev.length - 1][0];
    // попередній інтервал іншої групи — для «не було світла N год»
    const prevOther = [...ev].reverse().find(e => e[1] !== s.group && e[1] !== 'unk');
    s.prevSince = prevOther ? prevOther[0] : null;
    if (s.battery != null) {
      const sm = hist.samples[s.id] ||= [];
      const ls = sm[sm.length - 1];
      if (!ls || ls[1] !== s.battery || NOW - ls[0] >= SAMPLE_EVERY) sm.push([NOW, s.battery]);
      while (sm.length && sm[0][0] < NOW - KEEP_SAMPLES) sm.shift();
    }
  }

  const status = { fetched: NOW, api: ts(api.updated_at), on: api.sections_on ?? null, total: api.sections_total ?? null, sections: secs };
  fs.writeFileSync(path.join(OUT, 'status.json'), JSON.stringify(status));

  /* ---- сповіщення ---- */
  let g = null;
  try { g = await loadGist(); } catch (e) { console.log('Gist недоступний:', e.message); }
  const cfg = g ? g.cfg : DEF;
  const s = secs.find(x => x.id === Number(cfg.sec)) || secs.find(x => x.id === DEF.sec);
  const msgs = [];
  if (s) {
    const key = String(s.id), prev = hist.notify[key], place = `${s.building} · ${s.name}`;
    hist.lastOff ||= {};
    if (s.group !== 'unk') {
      if (prev && prev !== s.group) {
        if (s.group === 'on') {
          const off = hist.lastOff[key];
          msgs.push({ title: '💡 Світло з\'явилося', body: place + (off && s.since > off ? ' · не було ' + fmtDur(s.since - off) : ''), tag: 'svitlo-' + key });
        } else {
          const main = s.inverters.find(i => /опален|вода/i.test(i.name)) || s.inverters[0];
          const left = main && main.toEmpty, mb = main && main.battery != null ? main.battery : s.battery;
          const how = s.state === 'battery' ? 'на батареях' + (mb != null ? ' ' + mb + '%' : '') + (left ? ', вистачить ≈ ' + left : '') : 'живлення немає';
          msgs.push({ title: '🔋 Світло зникло', body: `${place} · ${how}`, tag: 'svitlo-' + key });
        }
      }
      if (s.group === 'off' && prev !== 'off') hist.lastOff[key] = s.since;
      hist.notify[key] = s.group;
    }
    const low = Number(cfg.low) || 0;
    if (s.group === 'off' && low && s.battery != null && s.battery <= low && !hist.low[key]) {
      msgs.push({ title: '🪫 Батареї сідають', body: `${place} · заряд ${s.battery}%`, tag: 'svitlo-low-' + key }); hist.low[key] = true;
    }
    if (s.group === 'on' || (s.battery != null && s.battery > low + 5)) delete hist.low[key];
  }
  fs.writeFileSync(path.join(OUT, 'history.json'), JSON.stringify(hist));

  // Пуші про світло тепер надсилає Cloudflare Worker (cloudflare/svitlo-worker.js) щохвилини — тут лише історія.
  if (!msgs.length || process.env.SVITLO_PUSH !== '1') return;
  console.log('Події:', msgs.map(m => m.title + ' — ' + m.body).join(' | '));
  if (!g || cfg.push === false || !g.push.vapid || !(g.push.subs || []).length) { console.log('Немає підписаних пристроїв або сповіщення про світло вимкнені.'); return; }
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails(SITE, g.push.vapid.pub, g.push.vapid.d);
  for (const m of msgs) {
    const payload = JSON.stringify({ ...m, url: 'svitlo.html' });
    for (const sub of g.push.subs.filter(x => !hist.dead.includes(x.endpoint))) {
      try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 3600, urgency: 'high' }); }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) hist.dead.push(sub.endpoint); console.log('Помилка надсилання:', e.statusCode || e.message); }
    }
  }
  fs.writeFileSync(path.join(OUT, 'history.json'), JSON.stringify(hist));
}

await main();
