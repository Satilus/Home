/* «Тю і де світло?» — чи є світло в секції ЖК Окланд.
   Поточний стан — наживо з OkLand через посередника Cloudflare Worker (LIVE) щоразу при відкритті й натисканні «Оновити дані».
   Пуші й щохвилинну історію веде той самий посередник (Cron). Якщо посередник недоступний — показуємо збережене на пристрої
   (запасний status.json зі старого збирача GitHub прибрано у v98). Налаштування — lists.svitlo (синхронізується). */
'use strict';
const SC = window.SvitloCore;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const LIVE = 'https://home.gfatalll.workers.dev';   // Cloudflare Worker «home» (cloudflare/svitlo-worker.js, розгортається з wrangler.toml)
const DEF = { sec: 2, push: true };   // Будинок 56 · Секція 3
const cfg = () => { try { return { ...DEF, ...(JSON.parse(localStorage.getItem('lists.svitlo') || 'null') || {}) }; } catch (e) { return { ...DEF }; } };
const setCfg = p => localStorage.setItem('lists.svitlo', JSON.stringify({ ...cfg(), ...p }));
const cache = { get(k) { try { return JSON.parse(localStorage.getItem('svitlo.' + k) || 'null'); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('svitlo.' + k, JSON.stringify(v)); } catch (e) {} } };

const G = {
  on: { c: 'var(--on)', ct: 'var(--onT)', t: 'Світло є', ic: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>' },
  battery: { c: 'var(--bat)', ct: 'var(--batT)', t: 'Світла немає', ic: '<rect x="3" y="7" width="16" height="10" rx="2.5"/><path d="M22 11v2"/><path d="m11.5 8.5-2 3.5h3l-2 3.5"/>' },
  off: { c: 'var(--off)', ct: 'var(--offT)', t: 'Живлення немає', ic: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/><path d="M3 3l18 18"/>' },
  unk: { c: 'var(--unk)', ct: 'var(--muted)', t: 'Немає даних', ic: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01"/>' }
};
const kind = (group, state) => group === 'on' ? 'on' : group === 'off' ? (state === 'off' ? 'off' : 'battery') : 'unk';
/* призначення інвертора за назвою: «опалення + вода» — підпис «Вода та опалення» (так просив користувач); «Інвертор N.N» — ліфт і відеоспостереження */
const role = i => /опален|вода/i.test(i.name) ? { n: 1, t: 'Вода та опалення' } : /інвертор\s*\d/i.test(i.name) ? { n: 2, t: 'Ліфт і камери' } : { n: 3, t: i.name };
const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

const pad = n => String(n).padStart(2, '0');
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const DAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const when = t => { const ds = dayStart(Date.now()), d = dayStart(t); return (d === ds ? 'сьогодні' : d === ds - 864e5 ? 'вчора' : DAYS[new Date(t).getDay()] + ' ' + new Date(t).getDate() + '.' + pad(new Date(t).getMonth() + 1)) + ' ' + hm(t); };
const clock = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60; return (h ? h + ':' + pad(m) : m) + ':' + pad(x); };
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many; };
const dur = ms => { const m = Math.max(0, Math.round(ms / 60e3)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d} д${h % 24 ? ' ' + (h % 24) + ' год' : ''}` : h ? `${h} год${m % 60 ? ' ' + (m % 60) + ' хв' : ''}` : `${m} хв`; };
const hrU = ms => ms > 0 && ms < 36e5 ? Math.max(1, Math.round(ms / 60e3)) + ' хв' : ms > 0 ? hrs(ms) + ' год' : '0 хв';   // менше години — у хвилинах (v115)
const hrs = ms => { const h = ms / 36e5; return h < 10 ? h.toFixed(1).replace('.', ',') : String(Math.round(h)); };

let status = cache.get('status'), hist = cache.get('history'), range = 1, tick = null;
let dday = 'today', prevTab = 'now';
let dhist = cache.get('dtekhist'), dhistAt = 0;   // збережені графіки ДТЕК минулих днів (для «Графік проти факту»)
async function loadDhist() {
  if (Date.now() - dhistAt < 10 * 60e3) return; dhistAt = Date.now();
  try { const r = await fetch(LIVE + '/dtekhist', { cache: 'no-store' }); const j = await r.json(); if (j && j.success) { dhist = j.days || {}; cache.set('dtekhist', dhist); if (tab === 'now') render(); } } catch (e) {}
}
/* графіки → абсолютні проміжки: planned (відключення, суміжні через північ склеєно), covered (дні з чинним графіком; екстрені — ні) */
function planOf() {
  const planned = [], covered = []; let first = null;
  for (const [k, v] of Object.entries(dhist || {}).sort()) {
    const d0 = new Date(k + 'T00:00:00').getTime(); if (!Number.isFinite(d0)) continue;
    first = first == null ? d0 : Math.min(first, d0);
    if (v.st === 'EmergencyShutdowns') continue;
    covered.push({ s: d0, e: d0 + 864e5 });
    for (const [a, b] of v.o || []) { const x = { s: d0 + a * 60e3, e: d0 + b * 60e3 }, l = planned[planned.length - 1]; if (l && x.s <= l.e) l.e = Math.max(l.e, x.e); else planned.push(x); }
  }
  return { planned, covered, first };
}
const shiftTxt = m => m == null ? '—' : m === 0 ? 'вчасно' : (m > 0 ? '+' : '−') + Math.abs(m) + ' хв';
let tab = (() => { try { const t = sessionStorage.getItem('svitlo.tab'); return t === 'hist' ? 'now' : t || 'home'; } catch (e) { return 'home'; } })(), dtekData = cache.get('dtek');

/* відповідь OkLand → формат сторінки */
const grpOf = (g, st) => st === 'grid' || st === 'charging' ? 'on' : st === 'battery' || st === 'off' ? 'off' : g;
const tsOf = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };
function groupOf(s) {
  /* як у бота OkLand (sections_on): світло є, коли секція в стані grid або charging (батареї заряджаються від мережі) */
  if (s.state === 'grid' || s.state === 'charging') return 'on';
  if (s.state === 'battery' || s.state === 'off') return 'off';
  if (s.state === 'no_data' || !s.inverters.length) return 'unk';
  return s.inverters.some(i => i.power) ? 'on' : 'unk';
}
function fromLive(j) {
  const invB = new Map(((j.inverters || {}).buildings || []).map(b => [b.building, b])), out = [];
  for (const b of j.buildings || []) {
    const ib = invB.get(b.building), isec = new Map(((ib && ib.sections) || []).map(x => [x.id, x]));
    for (const x of b.sections || []) {
      const inverters = ((isec.get(x.id) || {}).inverters || []).map(i => ({ name: String(i.name || ''), state: String(i.state || ''), power: i.has_power === true, since: tsOf(i.since), battery: typeof i.battery_percent === 'number' ? i.battery_percent : null, load: String(i.power_text || ''), toEmpty: String(i.to_empty_text || ''), toFull: String(i.to_full_text || '') }));
      const sec = { id: Number(x.id) || 0, building: String(b.name || ''), name: String(x.name || ''), state: String(x.state || 'no_data'), inverters };
      sec.group = groupOf(sec);
      const bats = inverters.map(i => i.battery).filter(v => v != null); sec.battery = bats.length ? Math.min(...bats) : null;
      /* час зміни стану від OkLand — лише з інверторів у тому самому стані (порожній, якщо OkLand його не дав) */
      const same = inverters.filter(i => i.state === sec.state && i.since);
      sec.since = same.length ? Math.max(...same.map(i => i.since)) : null;
      out.push(sec);
    }
  }
  return { fetched: Date.now(), api: tsOf(j.updated_at), on: j.sections_on ?? null, total: j.sections_total ?? null, sections: out, live: true };
}

/* квартира з Tuya / Smart Life (Worker кешує 60 с) */
let tuya = cache.get('tuya'), tuyaFail = false;
async function loadTuya() {
  try {
    /* дані квартири — лише з ключем керування (Worker без ключа відповідає locked) */
    if (!ctrlKey()) { tuya = { success: false, configured: true, locked: true }; cache.set('tuya', null); if (tab === 'home') render(); return; }
    const r = await fetch(LIVE + '/tuya?t=' + Math.floor(Date.now() / 30e3), { cache: 'no-store', headers: keyHdr() });
    const j = await r.json().catch(() => null);
    tuyaFail = !j;
    if (j && j.locked) { tuya = j; cache.set('tuya', null); }
    else if (j && (j.success || !tuya || !tuya.success)) { tuya = j; if (j.success) cache.set('tuya', j); }
  } catch (e) { tuyaFail = true; }
  if (tab === 'home') render();
}

async function load(force) {
  const btn = $('#refreshBig') || { classList: { add() {}, remove() {} } }; btn.classList.add('spin');
  /* історія — лише з посередника: він пише її щохвилини й позначає пропуски ('unk').
     Дані старого збирача на GitHub більше не використовуються: він запускався епізодично, без позначок пропусків. */
  const hp = LIVE ? fetch(LIVE + '/history?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(l => l && l.success ? { events: l.events || {} } : null).catch(() => null) : Promise.resolve(null);
  let ok = false;
  if (LIVE) {
    try {
      const r = await fetch(LIVE + '/status?t=' + Date.now(), { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (j && j.success && Array.isArray(j.buildings)) { const h = await hp; if (h) { hist = h; cache.set('history', hist); } status = fromLive(j); cache.set('status', status); ok = true; }
    } catch (e) {}
  }
  if (!ok) {
    const h = await hp; if (h) { hist = h; cache.set('history', hist); }
    if (!status && tab === 'home') { btn.classList.remove('spin'); render(); return false; }
    if (!status) { $('#app').innerHTML = `<div class="box muted" style="text-align:center">Не вдалося зв\'язатися з сервером. Перевір інтернет і спробуй ще раз — дані підтягнуться самі, щойно зв\'язок з\'явиться.</div>`; btn.classList.remove('spin'); return false; }
    toast('Немає зв\'язку — показано збережене');
  }
  btn.classList.remove('spin');
  render();
  return ok && !!(status && status.live);
}

/* події секції з історії + поточний живий стан, якщо історія ще не встигла його записати */
function eventsOf(sec) {
  const ev = SC.clean(((hist && hist.events) || {})[sec] || []);
  const cur = status && (status.sections || []).find(x => x.id === Number(sec));
  const last = ev[ev.length - 1];
  if (cur && (!last || last[1] !== cur.group || (cur.group === 'off' && last[2] !== cur.state))) {   // grid↔charging історія не пише
    /* історія ще не встигла записати зміну: час від OkLand, інакше — момент перевірки (не «зараз», щоб не скидався) */
    const t = cur.since && (!last || cur.since > last[0]) ? cur.since : Math.max(last ? last[0] + 1 : 0, status.fetched || 0);
    if (t) ev.push([t, cur.group, cur.state]);
  }
  return ev;
}
/* поточний період «світло є / немає» (ядро svitlo-core.js); exact = false — «щонайменше з» */
function runStart(sec) { const p = SC.current(eventsOf(sec)); return p ? { t: p.s, exact: p.exact } : null; }
function segments(sec, from, to) { return SC.segments(eventsOf(sec), from, to); }

const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60e3)); return m < 1 ? 'щойно' : m < 60 ? m + ' хв тому' : dur(Date.now() - t) + ' тому'; };
const updText = () => status && status.fetched ? `${status.live ? 'Оновлено' : 'Остання перевірка'} ${ago(status.fetched)} · ${hm(status.fetched)}` : 'Ще не перевірялося';
/* ---------- головний індикатор: плаский об'ємний прямокутник ----------
   мережа — суцільна зелена смуга з вилкою, пульсує; від інвертора — форма батареї з жовтою заливкою за зарядом
   аварійного інвертора (< 20 % — червона); живлення немає — порожня батарея з червоною рамкою; немає даних — сіра смуга */
function indicator(k, s) {
  const m = s.inverters.find(i => /опален|вода/i.test(i.name)) || s.inverters.filter(i => i.battery != null).sort((a, b) => a.battery - b.battery)[0];
  const pct = k === 'battery' && m && m.battery != null ? m.battery : null;
  return SvitloHome.ind(k, pct, G[k].t);
}

/* ---------- «Останні зміни»: вертикальна стрічка часу ---------- */
const CH = { on: 'Світло з\'явилося', battery: 'Світло зникло', off: 'Живлення зникло', unk: 'Немає даних' };
function dayLabel(t) { const ds = dayStart(Date.now()), d = dayStart(t); return d === ds ? 'Сьогодні' : d === ds - 864e5 ? 'Вчора' : DAYS[new Date(t).getDay()] + ', ' + new Date(t).getDate() + '.' + pad(new Date(t).getMonth() + 1); }
/* «Останні зміни»: поточна доба відкрита, попередні дні згорнуті в <details id="tlvOld"> (стан розгортання зберігається між оновленнями) */
let oldOpen = false, allOpen = false;
if (typeof document !== 'undefined') document.addEventListener('toggle', e => { if (e.target && e.target.id === 'tlvOld') oldOpen = e.target.open; if (e.target && e.target.id === 'tlvAll') allOpen = e.target.open; }, true);
const zm = n => plural(n, 'зміна', 'зміни', 'змін');
function changesHtml(list, now) {
  const len = p => (p.e == null ? now : p.e) - p.s;
  const max = Math.max(36e5, ...list.map(len));
  const t0 = dayStart(now), isNow = p => p.e == null || p.e > t0;   // період, що триває або закінчився сьогодні
  const items = arr => { let day = '', h = '';
    for (const p of arr) {
      const dl = dayLabel(p.s);
      if (dl !== day) { day = dl; h += `<div class="tlv-day">${dl}</div>`; }
      const live = p.e == null, d = len(p), g = G[p.kind];
      h += `<div class="tlv-item${live ? ' live' : ''}" style="--c:${g.c};--ct:${g.ct}">
      <div class="tlv-time">${hm(p.s)}</div>
      <div class="tlv-rail"><span class="tlv-dot">${svg(g.ic)}</span></div>
      <div class="tlv-body">
        <div class="tlv-top"><b>${CH[p.kind]}</b><span class="tlv-dur"${live ? ' id="liveDur"' : ''}>${p.exact || p.kind === 'unk' ? '' : '≥ '}${dur(d)}</span></div>
        <div class="tlv-bar"><i style="width:${Math.max(3, d / max * 100)}%"></i></div>
        <small>${hm(p.s)} → ${live ? 'зараз' : (dayStart(p.e) !== dayStart(p.s) ? dayLabel(p.e).toLowerCase() + ' ' : '') + hm(p.e)}</small>
      </div></div>`;
    }
    return h; };
  const cur = list.filter(isNow), old = list.filter(p => !isNow(p));
  let h = `<div class="tlv">${cur.length ? items(cur) : '<div class="muted" style="font-size:var(--f15)">Сьогодні змін не було</div>'}</div>`;
  if (old.length) h += `<details class="tlv-old" id="tlvOld"${oldOpen ? ' open' : ''}><summary>Попередні дні <span>${old.length} ${zm(old.length)}</span></summary><div class="tlv">${items(old)}</div></details>`;
  return h;
}

/* ---------- екран «Налаштування» (⚙ у заголовку) ---------- */
const syncOn = () => { try { return !!(JSON.parse(localStorage.getItem('sync.cfg') || '{}') || {}).token; } catch (_) { return false; } };
const THEMES = [['classic', 'Класична', 'Як завжди'], ['xmas', 'Різдвяна', 'Гірлянда, сніг і бантики 🎄'], ['easter', 'Великодня', 'Пастель, крашанки й квіти 🐣']];
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.thopt'); if (!b) return;
  const t = b.dataset.th; setCfg({ theme: t }); if (window.SvitloTheme) window.SvitloTheme(t);
  document.querySelectorAll('.thopt').forEach(x => x.setAttribute('aria-checked', String(x === b)));
  if (window.TyuSound) TyuSound.play('click');
});
function renderSettings() {
  const c = cfg(), secs = (status && status.sections) || [], s = secs.find(x => x.id === Number(c.sec));
  let h = `<h2 class="sec" style="margin-top:8px">Сповіщення</h2><div class="box" id="pushBox">
    <div class="opt"><div><b>Пуш про світло в квартирі</b><small id="pushHint">Перевіряю…</small></div><button class="sw" id="pushSw" role="switch" aria-checked="false" aria-label="Сповіщення про світло" disabled></button></div>
    <div class="opt" id="testRow" hidden><div><b>Перевірити сповіщення</b><small>Надішле тестовий пуш на цей пристрій</small></div><button class="testbtn" id="testPush">Надіслати</button></div>
    <div class="opt" id="nameRow" hidden><input id="devInp" class="devinp" type="text" maxlength="24" autocomplete="off" placeholder="Назва, напр. Дмитро" aria-label="Назва цього пристрою"><button class="testbtn" id="devSave">Зберегти</button></div>
  </div>
  <div id="devBox"></div>
  <p class="note">Пуші — лише про світло в самій квартирі: світло зникло / повернулось (мережа ↔ інвертор), зовсім темно, домашня батарея сідає (30 % і 20 %), бойлер гріє від інвертора, пристрій не на зв'язку, сідають батарейки в датчиках. Стан секції в OkLand — довідка, без пушів.</p>
  <h2 class="sec">Керування квартирою</h2><div class="box">
    <div class="opt"><div><b>Ключ керування</b><small>${ctrlKey() ? 'Збережено на цьому пристрої' : 'Той самий, що в секреті CTRL_KEY у Cloudflare. Без нього дані квартири й сповіщення недоступні'}</small></div>${ctrlKey() ? '<button class="testbtn" id="ctrlForget">Забути</button>' : ''}</div>
    ${ctrlKey() ? '' : '<div class="opt"><input id="ctrlInp" type="password" autocomplete="off" placeholder="Ключ" aria-label="Ключ керування" style="flex:1;font:inherit;font-size:var(--f17);border:0;border-radius:10px;background:var(--fill);color:var(--ink);padding:8px 12px;min-width:0"><button class="testbtn" id="ctrlSave">Зберегти</button></div>'}
    <div class="opt"><div><b>Економ-режим</b><small>Коли квартира переходить на інвертор — вимкнути бойлер і теплу підлогу, а з поверненням мережі — увімкнути назад лише те, що вимкнув сам</small></div><button class="sw" id="ecoSw" role="switch" aria-checked="false" aria-label="Економ-режим" disabled></button></div>
  </div>
`;
  const th = window.SvitloTheme ? window.SvitloTheme() : 'classic';
  h += `  <h2 class="sec">Оформлення</h2><div class="box" role="radiogroup" aria-label="Тема оформлення">
    ${THEMES.map(([k, n, d]) => `<button class="opt thopt" role="radio" data-th="${k}" aria-checked="${k === th}"><div><b>${n}</b><small>${d}</small></div><span class="chk" aria-hidden="true">✓</span></button>`).join('')}
  </div>
`;
  h += `  <h2 class="sec">Секція</h2><div class="box">
    <div class="opt"><div><b>${s ? esc(s.building + ' · ' + s.name) : '—'}</b><small>Стан секції з OkLand — довідка на вкладці «Моніторинг», без пушів.</small></div></div>
  </div>
  <h2 class="sec">Синхронізація</h2><div class="box">
    <div class="opt"><div><b>Ключ синхронізації</b><small id="syncHint">${syncOn() ? 'Підключено — налаштування зберігаються в приватному GitHub Gist' : 'Не підключено. Токен GitHub (лише право gist) — той самий, що в «Тю і Шо глянемо»'}</small></div><button class="testbtn" id="syncOpen">${syncOn() ? 'Керувати' : 'Додати'}</button></div>
  </div>
  <p class="note">Світло в квартирі міряє ESP32 вдома й надсилає на сервер кожні 20 с і одразу при зміні — пуш приходить за ≈ 10–30 с (зміну підтверджують два заміри). Якщо ESP32 не на зв'язку, сервер перевіряє реле Tuya раз на 3 хв — тоді пуш за ≈ 3–6 хв, а коли батарея вже розряджається — за ≈ 30 с.<br><a href="https://t.me/okland_portal_bot" target="_blank" rel="noopener">Відкрити бота OkLand</a></p>`;
  $('#app').innerHTML = h;
  paintPush(); paintEco();
  { const i = $('#devInp'); if (i) i.value = cache.get('dev') || ''; }
  syncSub(false).then(paintDevs);
  if (ctrlKey()) loadTuya().then(() => { if (tab === 'settings') paintPush(); });   // свіжий relayAt — для підказки про таймінги
  clearInterval(tick);
}
/* ---------- керування квартирою: ключ зберігається лише на цьому пристрої (svitlo.ctrl, без синхронізації) ---------- */
const ctrlKey = () => { try { return localStorage.getItem('svitlo.ctrl') || ''; } catch (_) { return ''; } };
const keyHdr = () => ctrlKey() ? { 'X-Key': ctrlKey() } : {};
window.SvitloCtrl = ctrlKey;
async function ctrlPost(path, body) {
  const r = await fetch(LIVE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Key': ctrlKey() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function paintEco() {
  const b = $('#ecoSw'); if (!b) return;
  if (ctrlKey()) try { const j = await (await fetch(LIVE + '/home/cfg', { cache: 'no-store', headers: keyHdr() })).json(); b.setAttribute('aria-checked', String(!!j.eco)); } catch (_) {}
  b.disabled = !ctrlKey();
}

const TTL = { home: 'Дім', now: 'Моніторинг 3 секції', dtek: 'Графік ДТЕК', settings: 'Налаштування' };
const SHORT = { home: 'Дім', now: 'Моніторинг', dtek: 'Графік' };   // підписи вкладок і кнопки «назад»
/* великий заголовок — завжди в один рядок: довгий («Моніторинг 3 секції») трохи зменшується, щоб не переносився */
function fitTitle() {
  const h = $('#ttl'); if (!h) return; h.style.fontSize = '';
  for (let f = 34; f >= 22 && h.scrollWidth > h.clientWidth + 1; f -= 1) h.style.fontSize = f + 'px';
}
addEventListener('resize', () => fitTitle());

/* ---------- перемикання вкладок: натискання на панелі або свайп пальцем уліво/вправо ----------
   вміст іде за пальцем 1:1 (на крайніх вкладках — пружний опір), після відпускання старий екран доїжджає за край,
   новий — заїжджає з протилежного боку; позиція прокрутки кожної вкладки запам'ятовується */
const ORDER = ['home', 'now', 'dtek'], scrollOf = {};
const EASE_OUT = 'cubic-bezier(.2,.9,.25,1)';
function slideIn(app, from) {
  app.style.transition = 'none'; app.style.transform = `translate3d(${from}px,0,0)`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    app.style.transition = `transform .36s ${EASE_OUT}`; app.style.transform = 'translate3d(0,0,0)';
  }));
}
function goTab(t, dir, fromPx) {
  if (!ORDER.includes(t) || t === tab) return;
  if (dir == null) dir = ORDER.indexOf(t) > ORDER.indexOf(tab) ? 1 : -1;
  scrollOf[tab] = scrollY;
  tab = t; try { sessionStorage.setItem('svitlo.tab', tab); } catch (_) {}
  window.TyuSound && TyuSound.play('tick'); clearInterval(tick);
  render(); scrollTo(0, scrollOf[tab] || 0);
  const app = $('#app');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) slideIn(app, fromPx != null ? fromPx : dir * Math.min(innerWidth * 0.3, 120));
  if (tab === 'dtek') loadDtek(); if (tab === 'now') loadDhist(); if (tab === 'home') loadTuya();
}
(() => {
  let x0 = 0, y0 = 0, on = false, horiz = null, dx = 0, lastX = 0, lastT = 0, vel = 0, raf = 0;
  const app = () => $('#app');
  const paint = () => { raf = 0; if (!on) return; const i = ORDER.indexOf(tab), edge = (dx > 0 && i === 0) || (dx < 0 && i === ORDER.length - 1);
    const x = edge ? dx * 0.25 : dx; app().style.transform = `translate3d(${x}px,0,0)`; };
  addEventListener('touchstart', e => {
    const p = e.touches[0];
    on = e.touches.length === 1 && tab !== 'settings' && p.clientX > 20 && p.clientX < innerWidth - 20 && !e.target.closest('#tabs, .seg, input, select, textarea, .sheet, .syncov, header');
    x0 = lastX = p.clientX; y0 = p.clientY; lastT = performance.now(); horiz = null; dx = 0; vel = 0;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (!on) return;
    const p = e.touches[0], ddx = p.clientX - x0, ddy = p.clientY - y0;
    if (horiz == null && (Math.abs(ddx) > 8 || Math.abs(ddy) > 8)) { horiz = Math.abs(ddx) > Math.abs(ddy) * 1.2; if (horiz) { x0 = p.clientX; app().style.transition = 'none'; app().style.willChange = 'transform'; } }
    if (!horiz) return;
    e.preventDefault();   // поки тягнемо вбік — сторінка не прокручується
    const now = performance.now(); vel = (p.clientX - lastX) / Math.max(1, now - lastT); lastX = p.clientX; lastT = now;
    dx = p.clientX - x0; if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: false });
  const end = () => {
    if (!on) return; on = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }   // інакше відкладений кадр повертав зсув уже після відпускання
    if (!horiz) return;
    const a = app(), W = innerWidth, i = ORDER.indexOf(tab), dir = dx < 0 ? 1 : -1, j = i + dir;
    const go = j >= 0 && j < ORDER.length && (Math.abs(dx) > W * 0.28 || (Math.abs(vel) > 0.35 && Math.sign(vel) === -dir));
    a.style.willChange = '';
    if (!go) { a.style.transition = `transform .4s ${EASE_OUT}`; a.style.transform = 'translate3d(0,0,0)'; return; }
    a.style.transition = 'transform .16s cubic-bezier(.4,0,1,1)'; a.style.transform = `translate3d(${-dir * W}px,0,0)`;
    setTimeout(() => goTab(ORDER[j], dir, dir * W), 150);
  };
  addEventListener('touchend', end, { passive: true });
  addEventListener('touchcancel', end, { passive: true });
})();

/* підзаголовок «Дому»: час даних і кількість попереджень (натискання — до списку) (v115) */
function homePlace() {
  const n = tuya && tuya.success && window.SvitloHome ? SvitloHome.warnings(tuya).length : 0;
  $('#place').innerHTML = tuya && tuya.success ? `<span class="tm">Оновлено ${hm(tuya.at || Date.now())}${n ? ' · ' : ''}</span>${n ? `<button class="wn" id="warnGo" aria-label="Попереджень: ${n}. Показати">увага: ${n}</button>` : ''}` : 'Квартира';
}
/* VoiceOver: оголошується лише зміна стану, а не кожне перемальовування чи секунда таймера (v115) */
let said = null;
function announce(k) { const t = G[k].t, el = $('#live'); if (said != null && said !== t && el) el.textContent = 'Секція: ' + t; said = t; }
function render() {
  const inSet = tab === 'settings';
  $('#tabs').hidden = inSet; $('#settingsBtn').hidden = inSet; $('#backBtn').hidden = !inSet; $('#place').hidden = inSet;
  document.documentElement.dataset.tab = tab; $('#ttl').textContent = TTL[tab] || 'Світло'; fitTitle();
  if (inSet) { $('#backLbl').textContent = SHORT[prevTab] || 'Назад'; document.documentElement.classList.remove('svone'); renderSettings(); return; }
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  if (tab === 'dtek') { renderDtek(); return; }
  const c = cfg(), secs = (status && status.sections) || [];
  const s = secs.find(x => x.id === Number(c.sec)) || secs[0];
  /* v112: «Дім» (квартира й батарея) не залежить від OkLand — показуємо й тоді, коли кабінет OkLand недоступний */
  if (tab === 'home' && !s) {
    document.documentElement.classList.remove('svone'); clearInterval(tick); homePlace();
    $('#app').innerHTML = window.SvitloHome ? SvitloHome.html('unk', [], Date.now(), tuya, tuyaFail) : ''; return;
  }
  if (!s) { $('#app').innerHTML = '<div class="box muted">Секцій у даних немає.</div>'; return; }
  $('#place').textContent = `${s.building} · ${s.name}`;
  const k = kind(s.group, s.state), g = G[k], run = runStart(s.id);
  announce(k);
  if (tab === 'home') {
    document.documentElement.classList.remove('svone'); clearInterval(tick); homePlace();
    const now = Date.now();
    $('#app').innerHTML = window.SvitloHome ? SvitloHome.html(k, SC.segments(eventsOf(s.id), now - 864e5, now, now), now, tuya, tuyaFail) : '';
    fitHome();
    return;
  }
  const stale = status.fetched && Date.now() - status.fetched > 30 * 60e3;
  const IC = {
    bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 2 5 13.5h6L9.8 22 19 10h-6.2z"/></svg>',
    lift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9.5 9.5 12 7l2.5 2.5M9.5 14.5 12 17l2.5-2.5"/></svg>'
  };
  const bars = [...s.inverters].sort((a, b) => role(a).n - role(b).n).map(i => {
    const r = role(i), lvl = i.battery == null ? 'var(--unk)' : i.battery <= 20 ? 'var(--off)' : i.battery <= 50 ? 'var(--bat)' : 'var(--on)';
    const tail = i.power ? (i.toFull && i.battery < 100 ? 'до повного ≈ ' + i.toFull : 'від мережі') : (i.toEmpty ? '≈ ' + i.toEmpty : 'від батарей');
    return `<div class="irow" style="--bc:${lvl}"><span class="ic">${r.n === 1 ? IC.bolt : IC.lift}</span>
      <div class="bd"><b>${esc(r.t)}</b><small>${esc([tail, i.load].filter(Boolean).join(' · '))}</small></div>
      <div class="pv"><b>${i.battery != null ? i.battery + '%' : '—'}</b><i style="--w:${Math.max(2, i.battery || 0)}%"></i></div></div>`;
  }).join('');

  let h = '', recent = [];
  if (tab === 'now') h = `<div class="mon">
    <div class="box now stc" data-g="${s.group}" style="--c:${g.c};--ct:${g.ct}">
      <div class="st-top"><i></i>Секція</div>
      <h2>${g.t}${k === 'on' ? ' <em>від мережі</em>' : k === 'battery' ? ' <em>на батареях</em>' : ''}</h2>
      ${run ? `<div class="hm-pow"><b id="dur">${(run.exact ? '' : 'понад ') + dur(Date.now() - run.t)}</b><span>${k === 'on' ? 'зі світлом' : k === 'unk' ? 'без даних' : 'без світла'}<br>${run.exact ? 'з' : 'щонайменше з'} ${when(run.t)}</span></div>` : ''}
      ${bars ? `<div class="ilist in">${bars}</div>` : indicator(k, s)}
    </div>
    <div class="updrow"><button class="tbtn" id="refreshBig"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"></path><path d="M20 4v7h-7"></path></svg>Оновити</button>
    <div class="upd" id="updAt">${updText()}</div></div>
    ${stale ? `<div class="warn">Дані застарілі: остання перевірка ${when(status.fetched)}</div>` : ''}
    ${status.error && status.errorAt > (status.fetched || 0) ? `<div class="warn">Кабінет OkLand не відповідає (${esc(status.error)})</div>` : ''}
  </div>`;

  if (tab === 'now') {
    /* під поточним станом — колишня вкладка «Історія»: статистика й графік */
    const now = Date.now(), from = dayStart(now) - (range - 1) * 864e5;
    const ev = eventsOf(s.id), stt = SC.stats(ev, from, now), offMs = stt.offMs, longest = stt.longest, pl = planOf();
    if (!dhist) loadDhist();
    h += `<h2 class="sec">Статистика</h2><div class="box">
      <div class="seg" role="group" aria-label="Період">${[[1, 'Сьогодні'], [7, '7 днів'], [30, '30 днів']].map(([v, t]) => `<button data-range="${v}" aria-pressed="${range === v}">${t}</button>`).join('')}</div>
      <div class="kpis"><div class="kpi"><b>${hrU(offMs)}</b><small>без світла</small></div><div class="kpi"><b>${stt.count}</b><small>${plural(stt.count, 'відключення', 'відключення', 'відключень')}</small></div><div class="kpi"><b>${stt.share == null ? '—' : Math.round(stt.share * 100) + '%'}</b><small>зі світлом</small></div><div class="kpi"><b>${hrU(longest || 0)}</b><small>найдовше</small></div></div>
      <div class="tl">${Array.from({ length: Math.min(range, 7) }, (_, n) => {
        const d0 = dayStart(now) - n * 864e5, d1 = d0 + 864e5;
        return `<div class="d">${n === 0 ? 'Сьогодні' : n === 1 ? 'Вчора' : DAYS[new Date(d0).getDay()] + ' ' + new Date(d0).getDate()}</div><div class="track">${segments(s.id, d0, d1).map(x => `<i style="left:${(x.s - d0) / 864e5 * 100}%;width:${(x.e - x.s) / 864e5 * 100}%;background:${G[x.k].c}"></i>`).join('')}${pl.planned.filter(p => p.e > d0 && p.s < d1).map(p => { const a = Math.max(p.s, d0), b = Math.min(p.e, d1); return `<u class="pf" style="left:${(a - d0) / 864e5 * 100}%;width:${(b - a) / 864e5 * 100}%"></u>`; }).join('')}</div>`;
      }).join('')}<div class="ax"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div>
      <div class="legend"><span style="--c:var(--on)">світло є</span><span style="--c:var(--bat)">батареї</span><span style="--c:var(--off)">немає живлення</span><span style="--c:var(--unk)">немає даних</span>${pl.planned.length ? '<span class="lplan">за графіком ДТЕК</span>' : ''}</div>`;

    /* графік ДТЕК проти фактичних відключень — окремою карткою під «Статистикою» */
    const vp = SC.vsPlan(ev, pl.planned, pl.covered, from, now);
    /* окрема картка під «Статистикою» (з v97), щоб сама статистика вміщалась на екрані разом зі станом секції */
    h += `</div><div class="box vpbox"><div class="vp"><h3>Графік ДТЕК проти факту</h3>`;
    if (!vp.coveredMs) h += `<div class="vp-note" style="margin:0">Порівняння з'явиться, щойно мине перший день зі збереженим графіком. Графіки ДТЕК зберігаються з ${pl.first ? new Date(pl.first).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' }) : 'сьогодні'} — YASNO показує лише сьогодні й завтра, тож минулі дні наш сервер записує сам.</div>`;
    else {
      const pct = vp.match == null ? null : Math.round(vp.match * 100), R = 34, C = 2 * Math.PI * R;
      const ring = `<svg class="vp-ring" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${R}" class="t"/>${pct ? `<circle cx="42" cy="42" r="${R}" class="v" style="stroke-dasharray:${pct / 100 * C} ${C}"/>` : ''}</svg>`;
      const chip = (m, word) => m == null ? '<b class="muted">—</b>' : `<b class="${Math.abs(m) <= 10 ? 'ok' : 'late'}">${m === 0 ? 'вчасно' : (m > 0 ? '+' : '−') + Math.abs(m) + ' хв'}</b>`;
      h += `<div class="vp-top">
          <div class="vp-gauge">${ring}<div class="vp-pct"><b>${pct == null ? '—' : pct + '%'}</b><small>збіг</small></div></div>
          <div class="vp-facts">
            <div><span>Вимикають</span>${chip(vp.startShift)}</div>
            <div><span>Вмикають</span>${chip(vp.endShift)}</div>
            <div><span>Поза графіком</span><b>${hrU(vp.extraMs)}</b></div>
          </div>
        </div>
        <p class="vp-note">За графіком ${hrs(vp.plannedMs)} год, з них світла справді не було ${hrs(vp.hitMs)} год. Рамки на смугах днів — відключення за графіком. «+» — пізніше за графік. Дні з екстреними відключеннями не враховуються.</p>`;
    }
    h += `</div></div>`;

    /* останні події */
    recent = SC.periods(ev, now).reverse().slice(0, 20);
    /* з v92 увесь блок згорнуто за замовчуванням (вибір користувача: «занадто масивний»); стан — allOpen */
    if (recent.length) h += `<div class="box"><details class="tlv-old tlv-all" id="tlvAll"${allOpen ? ' open' : ''}><summary>Останні зміни <span>${recent.length} ${zm(recent.length)}</span></summary>${changesHtml(recent, now)}
      <p class="note" style="margin:10px 0 0;padding:0">Смужка — тривалість періоду. «≥» — точний початок невідомий (до початку записів або після перерви в даних).</p></details></div>`;

    /* усі секції */
    const blds = [...new Set(secs.map(x => x.building))];
    h += `<h2 class="sec">Усі секції</h2><div class="box">${blds.map(b => `<div class="bld"><h3>${esc(b)}</h3><div class="secs">${secs.filter(x => x.building === b).map(x => { const xk = kind(x.group, x.state); return `<div class="sc${x.id === s.id ? ' mine' : ''}" role="img" aria-label="${esc(b + ', ' + x.name + ': ' + G[xk].t)}"><span class="dot" style="--c:${G[xk].c}"></span>${esc(x.name.replace('Секція ', 'С'))}<small>${xk === 'on' ? 'світло' : xk === 'unk' ? 'н/д' : x.battery != null ? x.battery + '%' : 'немає'}</small></div>`; }).join('')}</div></div>`).join('')}
      <div class="sub muted" style="font-size:var(--f13)">Довідково: стан усіх секцій. Застосунок і пуші — для вашої, Будинок 56 · Секція 3.${status.total != null ? ` Зі світлом: ${status.on} з ${status.total}.` : ''}</div></div>`;

    h += `<p class="note">Стан оновлюється наживо при відкритті; сервер записує стан секції щохвилини. Секція — довідка, пушів про неї немає.<br>Остання: ${status.fetched ? when(status.fetched) : '—'}${status.api ? ' · дані OkLand на ' + hm(status.api) : ''}.<br><a href="https://t.me/okland_portal_bot" target="_blank" rel="noopener">Відкрити бота OkLand</a></p>`;


  }
  $('#app').innerHTML = h;
  document.documentElement.classList.remove('svone');
  clearInterval(tick);
  tick = setInterval(() => { const d = $('#dur'); if (d && run) d.textContent = (run.exact ? '' : 'понад ') + dur(Date.now() - run.t); const u = $('#updAt'); if (u) u.textContent = updText(); const ld = $('#liveDur'); if (ld && recent.length) { const p = recent[0]; ld.textContent = (p.exact ? '' : '≥ ') + dur(Date.now() - p.s); } }, 30e3);
}

/* v121 (Дмитро): картка батареї на «Домі» закінчується за 12 px над панеллю вкладок — висоту підбирає схема */
function fitHome() {
  const f = document.querySelector('.hm-pw .flow2'), sm = document.querySelector('#batDet summary'), tb = $('#tabs');
  if (!f || !sm || !tb) return;
  const st = f.closest('.hm-pw').style; st.removeProperty('--flowH'); st.removeProperty('--fitG'); st.removeProperty('--fitT');
  const h = f.offsetHeight, gap = tb.getBoundingClientRect().top - 12 - (sm.getBoundingClientRect().bottom + scrollY);
  if (gap > 160 || gap < -60) return;
  const nh = Math.max(168, Math.min(h + 30, h + gap)), rest = Math.max(-18, gap - (nh - h));   // решта — порівну над схемою і під нею
  st.setProperty('--flowH', nh + 'px'); st.setProperty('--fitG', 12 + rest / 2 + 'px'); st.setProperty('--fitT', 14 + rest / 2 + 'px');
}
addEventListener('resize', () => { if (tab === 'home') fitHome(); });

/* ---------- відключення за графіком ДТЕК як суцільні проміжки (для таймера) ---------- */
function dtekIntervals() {
  const sc = (dtekData && dtekData.success && dtekData.schedule) || {}, outs = [];
  for (const k of ['today', 'tomorrow']) {
    const day = sc[k]; if (!day) continue;
    const d0 = dayStartOf(day); if (d0 == null) continue;
    for (const sl of day.slots || []) if (sl.type === 'Definite') outs.push({ s: d0 + sl.start * 60e3, e: d0 + sl.end * 60e3 });
  }
  outs.sort((a, b) => a.s - b.s);
  const merged = [];   // склеїти 22:00–24:00 сьогодні і 00:00–… завтра в одне відключення
  for (const o of outs) { const l = merged[merged.length - 1]; if (l && o.s <= l.e) l.e = Math.max(l.e, o.e); else merged.push({ ...o }); }
  return { outs: merged, emergency: sc.today && sc.today.status === 'EmergencyShutdowns' };
}
/* ---------- вкладка «Графік» (YASNO через посередника /dtek) ---------- */
const mm = m => pad(Math.floor(m / 60) % 24 === 0 && m >= 1440 ? 24 : Math.floor(m / 60)) + ':' + pad(m % 60);
/* стани графіка: піктограма й колір (зелений — світло за графіком, помаранчевий — відключення за графіком, червоний — екстрені, сірий — графіка немає) */
const CAL = '<rect x="3" y="4.5" width="18" height="16.5" rx="3.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>';
const DS = {
  on: { c: 'var(--on)', ct: 'var(--onT)', t: 'світло за графіком', ic: CAL + '<path d="m12.9 11.3-3.4 4.4h2.4l-.8 3.1 3.5-4.5h-2.4z" fill="currentColor" stroke-width="1"/>' },
  off: { c: 'var(--bat)', ct: 'var(--batT)', t: 'відключення за графіком', ic: CAL + '<path d="m9.3 12.6 5.4 5.4M14.7 12.6l-5.4 5.4" stroke-width="2.4"/>' },
  emerg: { c: 'var(--off)', ct: 'var(--offT)', t: 'екстрені відключення', ic: '<path d="M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.6M12 17.2h.01" stroke-width="2.6"/>' },
  none: { c: 'var(--on)', ct: 'var(--onT)', t: 'без відключень', ic: CAL + '<path d="m8.6 15.2 2.4 2.4 4.4-4.6" stroke-width="2.4"/>' },
  wait: { c: 'var(--unk)', ct: 'var(--muted)', t: 'графіка ще немає', ic: CAL + '<path d="M8.2 15.2h.01M12 15.2h.01M15.8 15.2h.01" stroke-width="2.8"/>' }
};
const dsIcon = k => `<span class="dsi" style="--c:${DS[k].c}">${svg(DS[k].ic)}</span>`;
const dsLine = (k, t) => `<div class="dsl">${dsIcon(k)}<span>${t}</span></div>`;
const DST = {
  ScheduleApplies: 'Діє графік відключень',
  WaitingForSchedule: 'Графік ще не опубліковано',
  EmergencyShutdowns: 'Екстрені відключення — графік тимчасово не діє',
  NoOutages: 'Відключень не заплановано'
};
async function loadDtek(force) {
  if (!LIVE) return;
  try {
    const r = await fetch(LIVE + '/dtek?t=' + Math.floor(Date.now() / (force ? 1 : 120e3)), { cache: 'no-store' });
    const j = await r.json();
    if (j && j.success) { dtekData = j; cache.set('dtek', j); }
    else if (!dtekData) dtekData = j;
  } catch (e) {}
  if (tab === 'dtek') renderDtek();
}
function dayStartOf(day) { const d = new Date(day.date); return Number.isFinite(d.getTime()) ? dayStart(d.getTime()) : null; }
function renderDtek() {
  const d = dtekData;
  if (!d) { $('#app').innerHTML = '<div class="skel"></div>'; loadDtek(); return; }
  if (!d.success) { $('#app').innerHTML = `<div class="box muted" style="text-align:center">Не вдалося отримати графік ДТЕК${d.error ? ' (' + esc(d.error) + ')' : ''}. Спробуй пізніше.</div>`; return; }
  const sc = d.schedule || {}, now = Date.now();
  const days = [['today', 'Сьогодні'], ['tomorrow', 'Завтра']].map(([k, label]) => ({ k, label, day: sc[k] })).filter(x => x.day);
  /* усі відключення як абсолютні проміжки */
  const outs = [];
  for (const x of days) { const d0 = dayStartOf(x.day); if (d0 == null) continue; for (const sl of x.day.slots || []) if (sl.type === 'Definite') outs.push({ s: d0 + sl.start * 60e3, e: d0 + sl.end * 60e3 }); }
  outs.sort((a, b) => a.s - b.s);
  const td = sc.today, iv = dtekIntervals(), cur = iv.outs.find(o => o.s <= now && now < o.e), next = iv.outs.find(o => o.s > now);
  const at = t => (dayStart(t) !== dayStart(now) ? 'завтра о ' : 'о ') + hm(t);
  /* верхня картка — та сама анатомія, що й на «Домі» та «Моніторингу»: крапка з підписом, заголовок з уточненням, велике число */
  const card = (st, title, em, big, cap, to = '') => `<div class="box stc dtimer" style="--c:${DS[st].c};--ct:${DS[st].ct}"${to ? ` data-to="${to}"` : ''}>
    <div class="st-top">${dsIcon(st)}Черга ${esc(d.group || '—')}</div>
    <h2${em ? '' : ' class="tint"'}>${title}${em ? ` <em>${em}</em>` : ''}</h2>
    ${big ? `<div class="hm-pow"><b id="dtv">${big}</b><span>${cap}</span></div>` : cap ? `<div class="st">${cap}</div>` : ''}
  </div>`;
  let head;
  const wait2 = sc.tomorrow && sc.tomorrow.status === 'WaitingForSchedule' ? '<br>Графік на завтра ще не опубліковано' : '';
  if (iv.emergency) head = card('emerg', 'Екстрені відключення', '', '', 'Графік не діє: світло можуть вимкнути раптово');
  else if (cur) head = card('off', 'Світла немає', 'за графіком', clock(cur.e - now), `до увімкнення<br>${at(cur.e)}`, cur.e);
  else if (next) head = card('on', 'Світло є', 'за графіком', clock(next.s - now), `до відключення<br>${at(next.s)} – ${hm(next.e)}`, next.s);
  else if (!td || (td.status === 'WaitingForSchedule' && !outs.length)) head = card('wait', 'Графіка ще немає', '', '', 'ДТЕК ще не опублікував його на сьогодні');
  else head = card('none', 'Світло є', 'за графіком', '', (outs.some(o => dayStart(o.s) === dayStart(now)) ? 'Сьогодні відключень більше немає' : 'Відключень не заплановано') + wait2);
  $('#place').textContent = `Черга ${d.group || '—'}${d.address ? ' · ' + d.address.replace(/^просп\.\s*/i, '') : ''}`;
  let h = head;
  /* екстрені: погодинної таблиці немає, замість неї — справжній стан секції (v115) */
  if (iv.emergency) {
    const S = ((status && status.sections) || []).find(x => x.id === Number(cfg().sec)), kk = S ? kind(S.group, S.state) : 'unk', r = S && runStart(S.id);
    if (S) h += `<h2 class="sec">Насправді зараз</h2><div class="box stc" style="--c:${G[kk].c};--ct:${G[kk].ct}">
      <div class="st-top"><span class="dsi" style="--c:${G[kk].c}">${svg(G[kk].ic)}</span>${esc(S.name)}</div>
      <h2>${G[kk].t}${kk === 'on' ? ' <em>від мережі</em>' : kk === 'battery' ? ' <em>на батареях</em>' : ''}</h2>
      ${r ? `<div class="hm-pow"><b>${(r.exact ? '' : 'понад ') + dur(now - r.t)}</b><span>${kk === 'on' ? 'зі світлом' : kk === 'unk' ? 'без даних' : 'без світла'}<br>${r.exact ? 'з' : 'щонайменше з'} ${when(r.t)}</span></div>` : ''}
    </div>`;
    if (!days.some(x => x.day.status !== 'EmergencyShutdowns')) h += `<h2 class="sec">${days.length > 1 ? 'Сьогодні й завтра' : 'Сьогодні'}</h2><div class="box">${dsLine('emerg', 'Погодинний графік з\'явиться, щойно ДТЕК скасує екстрені відключення.')}</div>`;
  }
  /* кожна доба — смуга з 48 півгодин: червоні — відключення за графіком, синя риска — зараз */
  for (const x of days) {
    if (iv.emergency && x.day.status === 'EmergencyShutdowns') continue;
    const d0 = dayStartOf(x.day), sl = (x.day.slots || []).filter(z => z.type === 'Definite');
    h += `<h2 class="sec">${x.label}${d0 != null ? ' · ' + new Date(d0).getDate() + '.' + pad(new Date(d0).getMonth() + 1) : ''}</h2><div class="box">`;
    if (!sl.length && x.day.status === 'WaitingForSchedule') { h += dsLine('wait', 'ДТЕК ще не опублікував графік на цей день. Зазвичай він з\'являється ввечері.') + '</div>'; continue; }
    if (x.day.status === 'EmergencyShutdowns') { h += dsLine('emerg', esc(DST.EmergencyShutdowns)) + '</div>'; continue; }
    if (!sl.length && ['NoOutages', 'ScheduleApplies'].includes(x.day.status)) { h += dsLine('none', DST.NoOutages) + '</div>'; continue; }
    if (x.day.status && x.day.status !== 'ScheduleApplies') h += `<div class="dstat">${esc(DST[x.day.status] || x.day.status)}</div>`;
    const nowMin = x.k === 'today' && d0 != null ? (now - d0) / 60e3 : -1;
    const pc = m => (Math.max(0, Math.min(1440, m)) / 1440 * 100).toFixed(3) + '%';
    const bars = sl.map(z => `<i class="so" style="left:${pc(z.start)};width:calc(${pc(z.end)} - ${pc(z.start)})"></i>`).join('');
    const ticks = [3, 6, 9, 12, 15, 18, 21].map(hh => `<i class="tk" style="left:${pc(hh * 60)}"></i>`).join('');
    const live = nowMin >= 0 && nowMin < 1440;
    h += `<div class="stripw${live ? ' live' : ''}"><div class="strip" role="img" aria-label="${esc(sl.length ? 'Відключення: ' + sl.map(z => mm(z.start) + '–' + mm(z.end)).join(', ') : 'Відключень не заплановано')}">${bars}${ticks}${live ? `<i class="past" style="width:${pc(nowMin)}"></i>` : ''}</div>${live ? `<i class="nowl" style="left:${pc(nowMin)}"><b${nowMin < 90 ? ' style="transform:translateX(-12%)"' : nowMin > 1350 ? ' style="transform:translateX(-88%)"' : ''}>${hm(now)}</b></i>` : ''}</div>
      <div class="ax"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>`;
    /* погодинна таблиця як у ДТЕК: дві колонки 00–12 і 12–24, половинки годин */
    const cov = (a0, a1) => sl.some(z => z.start < a1 && z.end > a0);
    const cell = hr => {
      const f = cov(hr * 60, hr * 60 + 30), l = cov(hr * 60 + 30, hr * 60 + 60);
      const stt = f && l ? 'full' : f ? 'first' : l ? 'second' : '';
      const cu = nowMin >= hr * 60 && nowMin < hr * 60 + 60, lbl = `${pad(hr)}–${pad(hr + 1)}`;
      return `<div class="hr${cu ? ' cur' : ''}" role="row" aria-label="${lbl}: ${stt === 'full' ? 'відключення' : stt === 'first' ? 'відключення першу половину години' : stt === 'second' ? 'відключення другу половину години' : 'світло є'}"><span class="ht">${lbl}</span><span class="hc ${stt}">${stt === 'full' ? svg('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/><path d="M3 3l18 18"/>') : ''}</span></div>`;
    };
    h += `<div class="hgrid"><div class="hcol">${Array.from({ length: 12 }, (_, i) => cell(i)).join('')}</div><div class="hcol">${Array.from({ length: 12 }, (_, i) => cell(i + 12)).join('')}</div></div>`;
    if (sl.length) {
      h += `<div class="slots">${sl.map(z => { const a1 = d0 + z.start * 60e3, b1 = d0 + z.end * 60e3; return `<span class="slot${b1 <= now ? ' past' : a1 <= now && now < b1 ? ' cur' : ''}">${mm(z.start)}–${mm(z.end)}</span>`; }).join('')}</div>`;
      h += `<div class="sub muted" style="font-size:var(--f13);margin-top:10px">Без світла за графіком: ${hrs(sl.reduce((t, z) => t + z.end - z.start, 0) * 60e3)} год</div>`;
    } else h += '<div class="sub" style="color:var(--onT);font-weight:600;margin-top:10px">Відключень не заплановано</div>';
    h += '</div>';
  }
  if (!days.length) h += '<div class="box muted">Графік на найближчі дні ще не опубліковано.</div>';
  h += `<p class="note">Це прогноз ДТЕК за графіком; фактичний стан секції — на вкладці «Моніторинг».<br>${sc.updatedOn ? 'ДТЕК оновив графік: ' + when(Date.parse(sc.updatedOn)) + '. ' : ''}Перевірено: ${d.fetched ? when(d.fetched) : '—'}.</p>`;
  $('#app').innerHTML = h;
  clearInterval(tick);
  let n = 0;
  tick = setInterval(() => {
    if (tab !== 'dtek') return;
    const box = document.querySelector('[data-to]'), v = $('#dtv');
    const left = box ? Number(box.dataset.to) - Date.now() : 0;
    if (++n >= 60 || (box && left <= 0)) { renderDtek(); return; }
    if (v) v.textContent = clock(left);
  }, 1000);
}

/* ---------- пуші: підписка на посередника (реле квартири міряє ESP32 вдома; без нього — Tuya раз на 3 хв; сервер сам надсилає сповіщення) ---------- */
const b64u = buf => { let x = ''; for (const c of new Uint8Array(buf)) x += String.fromCharCode(c); return btoa(x).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64u = x => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((x.length + 3) % 4)), c => c.charCodeAt(0));
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iPhone|iPad/.test(navigator.userAgent);
async function pushState() {
  if (!LIVE) return { ok: false, why: 'nolive' };
  if (isIOS() && !standalone()) return { ok: false, why: 'install' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, why: 'unsupported' };
  const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
  return { ok: true, sub, on: !!sub && Notification.permission === 'granted' && cache.get('sub') === sub.endpoint };
}
async function registerSub(sub, name) {   // назву шлемо лише коли її змінюють тут: щоденне оновлення не має затирати назву, вписану з іншого пристрою
  const c = cfg();
  if (!ctrlKey()) throw new Error('Сповіщення про квартиру — лише з ключем керування: введи його нижче');
  const r = await fetch(LIVE + '/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json', ...keyHdr() }, body: JSON.stringify({ sub: sub.toJSON(), sec: Number(c.sec), ack: true, ...(name != null ? { name } : {}) }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.locked ? 'Посередник не прийняв підписку: ' + (j.error || 'потрібен ключ') : 'Посередник не прийняв підписку — спробуй ще раз'); }
  const ok = await r.json().catch(() => ({}));
  cache.set('sub', sub.endpoint); cache.set('reg', Date.now()); cache.set('devId', ok.id || null); if (ok.id) cache.set('ackV', 1);
}
/* прибрати підписку і з сервера, і з самого телефону (v119) */
async function dropSub(sub) {
  await fetch(LIVE + '/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
async function pushOn() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Дозвіл на сповіщення не надано. Його можна ввімкнути в Параметрах iPhone → Сповіщення.');
  const reg = await navigator.serviceWorker.ready;
  const pub = (await (await fetch(LIVE + '/vapid', { cache: 'no-store' })).json()).pub;
  let sub = await reg.pushManager.getSubscription();
  if (sub) await dropSub(sub);   // v119: увімкнення — завжди нова підписка (стара на iOS може «зависнути»: Apple відповідає 201, а пуш не доходить)
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(pub) });
  await registerSub(sub, cache.get('dev'));
}
async function pushOff() {
  const st = await pushState();
  if (st.sub) await dropSub(st.sub);
  cache.set('sub', null);
}
/* оновити підписку на посереднику (секція, поріг) — при зміні налаштувань і раз на добу */
async function syncSub(force) {
  try { const st = await pushState(); if (st.on && (force || !cache.get('ackV') || Date.now() - (cache.get('reg') || 0) > 864e5)) await registerSub(st.sub); } catch (e) {}
}
/* ---------- пристрої з пушами (v117): хто підписаний і чи телефон підтвердив показ останнього пуша ---------- */
function devLine(d, now = Date.now()) {
  const x = d.log[d.log.length - 1];
  if (!x) return [d.ack ? 'Пушів ще не було' : 'Відкрий на ньому застосунок, щоб оновився', ''];
  const head = when(x.m) + ' · ' + x.title;
  if (x.shown) return [head, 'Показано', 'ok'];
  if (x.fail) return [head, 'Телефон отримав, але не показав', 'bad'];
  if (x.code != null && (x.code < 200 || x.code >= 300)) return [head, 'Не надіслано' + (x.code ? ' (код ' + x.code + ')' : ''), 'bad'];
  if (now - x.m < 30e3) return [head, 'Чекаю підтвердження…', ''];
  return d.ack ? [head, 'Телефон не підтвердив показ', 'bad'] : [head, 'Невідомо: відкрий на ньому застосунок, щоб оновився', ''];
}
function devHtml(list, me) {
  return `<h2 class="sec">Пристрої з пушами</h2><div class="box">${list.length ? list.map(d => { const [a, b, c] = devLine(d);
    return `<div class="opt"><div><b>${esc(d.name || 'Без назви')}${d.id === me ? ' <span class="devme">цей пристрій</span>' : ''}</b><small>${esc(a)}</small>${b ? `<small class="${c ? 'dev-' + c : ''}">${esc(b)}</small>` : ''}</div>${d.id === me ? '' : `<button class="testbtn" data-devname="${esc(d.id)}" data-name="${esc(d.name)}" aria-label="Назвати пристрій: ${esc(d.name || 'Без назви')}">Назвати</button>`}</div>`; }).join('') : '<div class="muted" style="font-size:var(--f15)">Жоден пристрій не підписаний</div>'}</div>
  <p class="note">«Показано» — телефон отримав пуш і передав його в Центр сповіщень. Банер і звук при цьому може сховати режим «Фокус».</p>`;
}
async function paintDevs() {
  if (!ctrlKey() || !$('#devBox')) return;
  try {
    const r = await fetch(LIVE + '/subs', { cache: 'no-store', headers: keyHdr() }), j = await r.json(), box = $('#devBox');
    if (!r.ok || !Array.isArray(j.devices) || !box) return;
    if (box.querySelector('input')) return;   // саме вписують назву — не перемальовувати
    const me = cache.get('devId'); box.innerHTML = devHtml(j.devices, me);
    const mine = j.devices.find(d => d.id === me), inp = $('#devInp'); if (mine) { cache.set('dev', mine.name); if (inp && document.activeElement !== inp) inp.value = mine.name; }
  } catch (e) {}
}
async function paintPush() {
  const sw = $('#pushSw'), hint = $('#pushHint'); if (!sw) return;
  const st = await pushState().catch(() => ({ ok: false }));
  if (!st.ok) { hint.textContent = st.why === 'install' ? 'Спершу додай застосунок на головний екран: Поділитися → На екран Додому' : st.why === 'nolive' ? 'Посередник не налаштований' : 'Цей браузер не підтримує сповіщення'; return; }
  sw.disabled = false;
  sw.setAttribute('aria-checked', String(st.on));
  const tr = $('#testRow'); if (tr) tr.hidden = !st.on;
  const nr = $('#nameRow'); if (nr) nr.hidden = !st.on;
  /* v112: справжні таймінги — з ESP32 (relayAt у /tuya свіжий) пуш за секунди, без нього — перевірка Tuya раз на 3 хв */
  const local = tuya && tuya.relayAt && Date.now() - tuya.relayAt < 5 * 60e3;
  hint.textContent = !st.on ? 'Вимкнено' : local ? 'Увімкнено: ESP32 міряє вдома, пуш — за ≈ 10–30 с після зміни' : 'Увімкнено: ESP32 зараз не на зв\'язку — перевірка раз на 3 хв, пуш за ≈ 3–6 хв';
}

function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2600); }

document.addEventListener('click', async e => {
  if (e.target.closest('#syncOpen')) {
    const b = $('#syncBtn'), ov = document.querySelector('.syncov'); if (!b) return;
    b.click();
    if (ov) { const mo = new MutationObserver(() => { if (ov.hidden) { mo.disconnect(); if (tab === 'settings') renderSettings(); } }); mo.observe(ov, { attributes: true, attributeFilter: ['hidden'] }); }
    return;
  }
  if (e.target.closest('#ctrlSave')) {
    const k = ($('#ctrlInp').value || '').trim(); if (!k) return;
    try { localStorage.setItem('svitlo.ctrl', k); await ctrlPost('/tuya/cmd', { check: true }); toast('Ключ підійшов — керування ввімкнено'); tuya = null; loadTuya(); syncSub(true); }
    catch (err) { try { localStorage.removeItem('svitlo.ctrl'); } catch (_) {} toast(err.message || 'Не вдалося'); }
    renderSettings(); return;
  }
  if (e.target.closest('#warnGo')) { const w = $('#warnH'); if (w) w.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
  if (e.target.closest('#goKey')) { prevTab = tab; tab = 'settings'; render(); const i = $('#ctrlInp'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus({ preventScroll: true }); } return; }
  const rh = e.target.closest('#retryHome'); if (rh) { rh.disabled = true; rh.textContent = 'З\'єднуюсь…'; await Promise.all([load(true), loadTuya()]); return; }
  if (e.target.closest('#ctrlForget')) { try { localStorage.removeItem('svitlo.ctrl'); } catch (_) {} toast('Ключ забуто'); tuya = { success: false, configured: true, locked: true }; cache.set('tuya', null); renderSettings(); return; }
  const eco = e.target.closest('#ecoSw'); if (eco && !eco.disabled) {
    const want = eco.getAttribute('aria-checked') !== 'true'; eco.disabled = true;
    try { await ctrlPost('/home/cfg', { eco: want }); eco.setAttribute('aria-checked', String(want)); toast(want ? 'Економ-режим увімкнено 🌿' : 'Економ-режим вимкнено'); } catch (err) { toast(err.message || 'Не вдалося'); }
    eco.disabled = false; return;
  }
  const cmd = e.target.closest('[data-cmd]'); if (cmd && !cmd.disabled) {
    e.preventDefault();
    const [name, code] = [cmd.dataset.name, cmd.dataset.cmd];
    const value = code === 'temp_set' ? Number(cmd.dataset.val) : cmd.getAttribute('aria-checked') !== 'true';
    cmd.disabled = true; if (code !== 'temp_set') cmd.setAttribute('aria-checked', String(value));
    try { await ctrlPost('/tuya/cmd', { name, code, value }); window.TyuSound && TyuSound.play('click'); toast(code === 'temp_set' ? `${name}: ${String(value).replace('.', ',')}°` : `${name}: ${value ? 'увімкнено' : 'вимкнено'}`); }
    catch (err) { if (code !== 'temp_set') cmd.setAttribute('aria-checked', String(!value)); toast(err.message || 'Не вдалося'); }
    cmd.disabled = false; setTimeout(loadTuya, 1500); return;
  }
  if (e.target.closest('#settingsBtn')) { prevTab = tab; tab = 'settings'; window.TyuSound && TyuSound.play('tick'); render(); scrollTo({ top: 0 }); return; }
  if (e.target.closest('#backBtn')) { tab = prevTab || 'home'; render(); if (tab === 'dtek') loadDtek(); scrollTo({ top: 0 }); return; }
  const dd = e.target.closest('[data-dday]'); if (dd) { dday = dd.dataset.dday; window.TyuSound && TyuSound.play('tick'); renderDtek(); return; }
  const tb = e.target.closest('#tabs [data-tab]'); if (tb) { if (tb.dataset.tab === tab) { scrollOf[tab] = 0; scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } else goTab(tb.dataset.tab); return; }   // повторне натискання на відкриту вкладку — угору, як в iOS
  const r = e.target.closest('[data-range]'); if (r) { range = Number(r.dataset.range); window.TyuSound && TyuSound.play('tick'); render(); return; }
  const rb = e.target.closest('#refreshBig'); if (rb) {
    if (rb.classList.contains('spin')) return;
    const before = status && status.fetched; rb.classList.add('spin'); window.TyuSound && TyuSound.play('click');
    const live = await load(true);
    const after = status && status.fetched;
    toast(live ? 'Дані оновлено наживо' : after && after !== before ? 'Дані оновлено' : after ? 'Свіжих даних немає — посередник недоступний, показано останню перевірку' : 'Не вдалося оновити');
    return;
  }
  const dn = e.target.closest('[data-devname]'); if (dn && !dn.disabled) {
    const row = dn.closest('.opt'), old = row.querySelector('input');
    if (!old) { row.firstElementChild.outerHTML = `<input class="devinp" type="text" maxlength="24" autocomplete="off" placeholder="Назва" aria-label="Назва пристрою" value="${esc(dn.dataset.name)}">`; dn.textContent = 'Зберегти'; row.querySelector('input').focus(); return; }
    dn.disabled = true;
    try { await ctrlPost('/subs/name', { id: dn.dataset.devname, name: old.value.trim() }); toast('Назву збережено'); old.remove(); await paintDevs(); }
    catch (err) { toast(err.message || 'Не вдалося'); dn.disabled = false; }
    return;
  }
  const ds = e.target.closest('#devSave'); if (ds && !ds.disabled) {
    ds.disabled = true;
    try { const st = await pushState(); if (!st.on) throw new Error('Спершу ввімкни сповіщення'); const nm = $('#devInp').value.trim(); await registerSub(st.sub, nm); cache.set('dev', nm); toast('Назву збережено'); paintDevs(); }
    catch (err) { toast(err.message || 'Не вдалося'); }
    ds.disabled = false; return;
  }
  const tp = e.target.closest('#testPush'); if (tp && !tp.disabled) {
    tp.disabled = true; tp.textContent = 'Надсилаю…';
    try {
      const st = await pushState();
      if (!st.on) throw new Error('Спершу ввімкни сповіщення');
      const r = await fetch(LIVE + '/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: st.sub.endpoint }) });
      const j = await r.json().catch(() => ({}));
      if (j.success) toast('Надіслано — сповіщення має прийти за кілька секунд');
      else if (r.status === 404) { cache.set('sub', null); toast('Пристрій не знайдено на сервері — увімкни сповіщення ще раз'); }
      else toast('Не вдалося: ' + (j.error || ('Apple відповів ' + j.status)));
    } catch (err) { toast(err.message || 'Не вдалося'); }
    tp.disabled = false; tp.textContent = 'Надіслати'; paintPush(); paintDevs(); setTimeout(paintDevs, 6000); setTimeout(paintDevs, 32e3);
    return;
  }
  const sw = e.target.closest('#pushSw'); if (sw && !sw.disabled) {
    const want = sw.getAttribute('aria-checked') !== 'true'; sw.disabled = true;
    try {
      if (want) { await pushOn(); toast('Сповіщення про світло ввімкнено 🔔'); }
      else { await pushOff(); toast('Сповіщення про світло вимкнено'); }
    } catch (err) { toast(err.message || 'Не вдалося'); }
    paintPush(); paintDevs();
  }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { load(); if (tab === 'dtek') loadDtek(); if (tab === 'home') loadTuya(); } });
setInterval(() => { if (document.visibilityState === 'visible') { load(); if (tab === 'home') loadTuya(); } }, 60e3);

if (cfg().sec !== DEF.sec) { setCfg({ sec: DEF.sec }); setTimeout(() => syncSub(true), 0); }
if (status || tab === 'dtek' || tab === 'home') render();
load();
loadDtek();
if (tab === 'home') loadTuya();
syncSub(false);
/* номер версії — ледь помітно внизу сторінки (v111, на прохання користувача); береться з ?v= цього скрипта */
(() => { const el = document.getElementById('appVer'), sc = document.querySelector('script[src*="svitlo.js"]');
  const v = sc && new URL(sc.src, location.href).searchParams.get('v'); if (el && v) el.textContent = 'Версія ' + v; })();
