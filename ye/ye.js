/* «Тю, є світло?» — застосунок для друзів: лише чи є світло від міста й відколи (GET /city). Без ключів, без резервних копій, без інших даних. */
'use strict';
if (window.top !== window.self) document.documentElement.hidden = true;   // не показуватись у чужих рамках
const LIVE = 'https://home.gfatalll.workers.dev/city';
const VER = (document.currentScript.src.match(/v=(\d+)/) || [])[1] || '';
const JOKES = {
  on: ['Став чайник, поки дають!', 'Холодильник каже «дякую»', 'Заряджай усе, що заряджається', 'Кіт милується лампочкою', 'Пральна машина вже скучила', 'Ліфт знову твій друг'],
  off: ['Кіт усе бачить, а ти ні', 'Тю, знову вечеря при свічках', 'Чайник просив не турбувати', 'Холодильник не відкривай, хай спить', 'Саме час згадати, де ліхтарик', 'Світло вийшло, ключів не взяло']
};
const $ = id => document.getElementById(id);
const mem = { get(k) { try { return localStorage.getItem('ye.' + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('ye.' + k, v); } catch (e) {} } };
const TZ = 'Europe/Kiev';
const hm = t => new Date(t).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const day = t => new Date(t).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', timeZone: TZ });
const when = t => (day(t) === day(Date.now()) ? '' : day(t) + ', ') + hm(t);
function dur(ms) {
  const m = Math.floor(ms / 6e4), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24;
  if (m < 1) return 'Щойно';
  return 'Вже ' + (d ? d + ' д' + (h ? ' ' + h + ' год' : '') : h ? h + ' год' + (m % 60 ? ' ' + m % 60 + ' хв' : '') : m + ' хв');
}

let cur = null, shown = '', okAt = 0, busy = false;
/* жарт — наступний за списком при кожному відкритті та зміні стану */
function joke(s) { const L = JOKES[s], i = (Number(mem.get('joke.' + s)) || 0) % L.length; mem.set('joke.' + s, i + 1); return L[i]; }
function render() {
  if (!cur) return;
  const s = cur.s === 'on' || cur.s === 'off' ? cur.s : 'unk';
  $('app').className = s;
  if (shown !== s + !!cur.net) {
    shown = s + !!cur.net;
    $('cat').src = 'cat-' + s + '.svg';   // кіт дивиться на лампочку / лише очі в темряві / не знає
    $('head').textContent = { on: 'Світло є', off: 'Світла немає', unk: 'Немає даних' }[s];
    $('joke').textContent = s !== 'unk' ? joke(s) : cur.net ? 'Не бачимо сервера. Перевір свій інтернет' : 'Може, світло є, а може, й ні. Зв’язок загубився, шукаємо';
  }
  const since = s !== 'unk' && cur.since;
  $('dur').hidden = !since;
  if (since) { $('durT').textContent = dur(Date.now() - cur.since); $('durS').textContent = 'з ' + when(cur.since); }
  const old = Math.floor((Date.now() - okAt) / 6e4);
  $('chk').textContent = s === 'unk' ? (cur.at ? 'Останні дані були о ' + when(cur.at) : '') : old < 1 ? 'Перевірено щойно, чесне слово' : 'Перевірено ' + old + ' хв тому';
}
async function load() {
  if (busy) return; busy = true;
  try {
    const r = await fetch(LIVE, { cache: 'no-store', signal: AbortSignal.timeout(12e3) }), j = await r.json();
    if (!r.ok || !j.success) throw new Error('HTTP ' + r.status);
    cur = j; okAt = Date.now();
  } catch (e) {
    /* коротка перерва не ховає щойно перевірений стан; довша — чесне «немає даних» */
    if (!cur || Date.now() - okAt > 2 * 6e4) cur = { s: 'unk', at: cur && cur.at || null, net: true };
  }
  busy = false; render();
}

/* ---------- сповіщення ---------- */
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const same = (a, b) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const post = (p, b) => fetch(LIVE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(2e4) });
const HINT = 'тюкнемо, коли зникне чи з’явиться';
function pushUi(on, text) {
  $('push').hidden = false; $('pushT').textContent = text || HINT;
  const b = $('pushB'); b.className = on ? 'tg' : 'btn'; b.textContent = on ? '' : 'Увімкнути'; b.dataset.on = on ? '1' : '';
  if (on) b.setAttribute('aria-label', 'Вимкнути сповіщення'); else b.removeAttribute('aria-label');
}
async function subNow() { const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
async function pushInit() {
  if (!canPush) return;
  const sub = await subNow(), on = !!sub && Notification.permission === 'granted' && mem.get('push') === sub.endpoint;
  pushUi(on, Notification.permission === 'denied' ? 'заборонені в налаштуваннях iPhone' : '');
}
async function pushToggle() {
  const b = $('pushB'), was = !!b.dataset.on; b.disabled = true;
  try {
    if (was) {
      const sub = await subNow();
      if (sub) { const r = await post('/unsubscribe', { endpoint: sub.endpoint }); if (!r.ok) throw new Error(); await sub.unsubscribe(); }
      mem.set('push', ''); pushUi(false);
    } else {
      if (await Notification.requestPermission() !== 'granted') { pushUi(false, 'дозволь їх у налаштуваннях iPhone'); return; }
      const v = await fetch(LIVE.replace('/city', '/vapid'), { cache: 'no-store', signal: AbortSignal.timeout(12e3) }), key = bytes((await v.json()).pub);
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !same(sub.options && sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const r = await post('/subscribe', { sub: sub.toJSON() }), j = await r.json().catch(() => ({}));
      if (!r.ok) { await sub.unsubscribe(); pushUi(false, j.full ? 'усі місця зайняті, напиши тому, хто дав посилання' : 'не вийшло, спробуй ще раз'); return; }
      mem.set('push', sub.endpoint); pushUi(true);
    }
  } catch (e) { pushUi(was, 'не вийшло, спробуй ще раз'); }
  finally { b.disabled = false; }
}

/* ---------- запуск ---------- */
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function start() {
  $('inst').hidden = true; $('app').hidden = false; $('ver').textContent = VER ? 'Версія ' + VER : '';
  load(); pushInit().catch(() => {});
  setInterval(() => { if (!document.hidden) load(); }, 30e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { shown = ''; load(); } });
}
/* «Оновити застосунок»: новий service worker, чистий кеш і перезавантаження */
$('upd').addEventListener('click', async () => {
  $('upd').classList.add('busy');
  try {
    if (navigator.onLine && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update();
      for (const k of await caches.keys()) if (k.startsWith('ye-')) await caches.delete(k);
    }
  } catch (e) {}
  location.reload();
});
$('pushB').addEventListener('click', pushToggle);
$('peek').addEventListener('click', start);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (ios && !standalone) $('inst').hidden = false; else start();
