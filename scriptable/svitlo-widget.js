// «Тю і де світло?» — віджет для Scriptable (iPhone). Чи є світло в секції ЖК Окланд.
// Встановлення: App Store → Scriptable → «+» → вставити цей код → назвати «Тю і де світло?».
// Головний екран: утримати порожнє місце → «Редагувати» → «Додати віджет» → Scriptable → розмір → торкнутися віджета → Script: «Тю і де світло?».
// Parameter віджета — номер секції з API (за замовчуванням 2 = Будинок 56 · Секція 3).
// Розміри: малий, середній, а також віджети екрана блокування (круглий, прямокутний, рядок).
// Дані — з нашого сервера (той самий, що й у застосунку): стан наживо, історія для тривалості й смуги дня, графік ДТЕК.

const SEC = Number(args.widgetParameter || 2);
const LIVE = 'https://home.gfatalll.workers.dev';
const APP = 'https://satilus.github.io/Home/svitlo.html';
const C = { on: Color.dynamic(new Color('#34C759'), new Color('#30D158')), battery: Color.dynamic(new Color('#FF9500'), new Color('#FF9F0A')), off: Color.dynamic(new Color('#FF3B30'), new Color('#FF453A')), unk: new Color('#8E8E93') };
const INK = Color.dynamic(new Color('#000000'), new Color('#FFFFFF'));
const MUTED = Color.dynamic(new Color('#6C6C70'), new Color('#98989F'));
const BG = Color.dynamic(new Color('#FFFFFF'), new Color('#1C1C1E'));
const TRACK = Color.dynamic(new Color('#E5E5EA'), new Color('#3A3A3C'));
const T = { on: 'Світло є', battery: 'Світла немає', off: 'Живлення немає', unk: 'Немає даних' };
/* SF Symbols (у Scriptable — клас SFSymbol); якщо символу немає в цій версії iOS — запасний */
const sym = n => (SFSymbol.named(n) || SFSymbol.named('bolt.fill')).image;
const SYM = { on: 'lightbulb.fill', battery: 'battery.75percent', off: 'lightbulb.slash.fill', unk: 'questionmark.circle.fill' };

async function json(url) { const r = new Request(url); r.timeoutInterval = 15; r.headers = { Accept: 'application/json' }; return r.loadJSON(); }
const kindOf = (state, power) => state === 'grid' || state === 'charging' ? 'on' : state === 'battery' ? 'battery' : state === 'off' ? 'off' : power ? 'on' : 'unk';
const fm = FileManager.local(), CACHE = fm.joinPath(fm.cacheDirectory(), 'svitlo-widget.json');

/* стан секції наживо */
async function getSection() {
  const j = await json(LIVE + '/status');
  let s = null, b = null;
  for (const bl of j.buildings || []) for (const x of bl.sections || []) if (x.id === SEC) { s = x; b = bl; }
  if (!s) throw new Error('секцію не знайдено');
  const ib = ((j.inverters || {}).buildings || []).find(x => x.building === b.building);
  const inv = ((ib && ib.sections || []).find(x => x.id === SEC) || {}).inverters || [];
  const main = inv.find(i => /опален|вода/i.test(i.name || '')) || inv[0] || {};
  const lift = inv.find(i => /інвертор\s*\d/i.test(i.name || '') && i !== main);
  const pct = i => i && typeof i.battery_percent === 'number' ? i.battery_percent : null;
  return { place: `${String(b.name).replace('Будинок ', 'Буд. ')} · ${String(s.name).replace('Секція ', 'С')}`, kind: kindOf(s.state, inv.some(i => i.has_power)), battery: pct(main), lift: pct(lift), left: main.to_empty_text || '', full: main.to_full_text || '' };
}

/* історія: початок поточного періоду «є/немає» (короткі «немає даних» < 10 хв не розривають) і смуга сьогоднішнього дня */
async function getHistory(kind) {
  const h = await json(LIVE + '/history');
  const ev = (h.events || {})[SEC] || [], now = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const grp = e => e[1] === 'on' ? 'on' : e[1] === 'off' ? 'off' : 'unk';
  const want = kind === 'on' ? 'on' : kind === 'unk' ? null : 'off';
  let start = null, exact = false;
  if (want) {
    for (let i = ev.length - 1; i >= 0; i--) {
      const g = grp(ev[i]), end = i + 1 < ev.length ? ev[i + 1][0] : now;
      if (g === want) { start = ev[i][0]; exact = i > 0; continue; }
      if (g === 'unk' && end - ev[i][0] < 10 * 60e3 && ev[i][2] !== 'gap') continue;
      exact = g !== 'unk'; break;   // після пропуску в даних початок невідомий — «понад»
    }
  }
  const from = d0.getTime(), seg = [];
  ev.forEach((e, i) => {
    const a = Math.max(e[0], from), b = Math.min(i + 1 < ev.length ? ev[i + 1][0] : now, now);
    if (b > a) seg.push({ a: (a - from) / 864e5, b: (b - from) / 864e5, k: e[1] === 'on' ? 'on' : e[1] === 'off' ? (e[2] === 'off' ? 'off' : 'battery') : 'unk' });
  });
  return { start, exact, seg };
}

/* графік ДТЕК: найближче відключення або увімкнення */
async function getDtek() {
  const j = await json(LIVE + '/dtek');
  const sc = j && j.schedule; if (!sc) return null;
  const outs = [];
  for (const k of ['today', 'tomorrow']) {
    const day = sc[k]; if (!day || !day.date) continue;
    if (day.status === 'EmergencyShutdowns') return { emergency: true };
    const d0 = new Date(String(day.date).slice(0, 10) + 'T00:00:00').getTime();
    for (const x of day.slots || []) if (x.type === 'Definite') {
      const o = { s: d0 + x.start * 60e3, e: d0 + x.end * 60e3 }, l = outs[outs.length - 1];
      if (l && o.s <= l.e) l.e = Math.max(l.e, o.e); else outs.push(o);
    }
  }
  const now = Date.now(), cur = outs.find(o => o.s <= now && now < o.e), next = outs.find(o => o.s > now);
  if (cur) return { on: cur.e };
  if (next) return { off: next.s, until: next.e };
  return { none: true };
}

function dur(ms) { const m = Math.max(0, Math.round(ms / 60e3)), h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} д ${h % 24} год` : h ? `${h} год ${m % 60} хв` : `${m} хв`; }
function hm(t) { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function at(t) { const d0 = new Date(); d0.setHours(0, 0, 0, 0); return (t >= d0.getTime() + 864e5 ? 'завтра о ' : 'о ') + hm(t); }
function dtekText(d) {
  if (!d) return '';
  if (d.emergency) return 'Екстрені відключення';
  if (d.on) return 'Увімкнення за графіком ' + at(d.on);
  if (d.off) return 'Відключення за графіком ' + at(d.off);
  return 'Відключень за графіком немає';
}

/* смуга сьогоднішнього дня з поділками 6/12/18 і позначкою «зараз» */
function timelineImage(seg, w, h) {
  const dc = new DrawContext(); dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const r = h / 2, clip = new Path(); clip.addRoundedRect(new Rect(0, 0, w, h), r, r);
  dc.addPath(clip); dc.setFillColor(new Color('#8E8E93', 0.28)); dc.fillPath();
  for (const s of seg) { const p = new Path(); p.addRoundedRect(new Rect(s.a * w, 0, Math.max(2, (s.b - s.a) * w), h), r, r); dc.addPath(p); dc.setFillColor(C[s.k]); dc.fillPath(); }
  for (const q of [0.25, 0.5, 0.75]) { const t = new Path(); t.addRect(new Rect(q * w - 0.5, 0, 1, h)); dc.addPath(t); dc.setFillColor(new Color('#000000', 0.18)); dc.fillPath(); }
  const nx = Math.min(w - 3, ((Date.now() - new Date().setHours(0, 0, 0, 0)) / 864e5) * w);
  const n = new Path(); n.addRoundedRect(new Rect(nx - 1.5, -1, 3, h + 2), 1.5, 1.5); dc.addPath(n); dc.setFillColor(Color.white()); dc.fillPath();
  return dc.getImage();
}
/* кільце заряду (як «Батареї» в iOS): дуга від 12 години за годинниковою стрілкою */
function ringImage(pct, color, size, line) {
  const dc = new DrawContext(); dc.size = new Size(size, size); dc.opaque = false; dc.respectScreenScale = true;
  const c = size / 2, R = c - line / 2;
  const arc = (from, to, col) => {
    const pts = [], n = Math.max(2, Math.ceil((to - from) * 120));
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + 2 * Math.PI * (from + (to - from) * i / n); pts.push(new Point(c + R * Math.cos(a), c + R * Math.sin(a))); }
    const p = new Path(); p.addLines(pts); dc.addPath(p); dc.setStrokeColor(col); dc.setLineWidth(line); dc.strokePath();
    for (const q of [pts[0], pts[pts.length - 1]]) { const d = new Path(); d.addEllipse(new Rect(q.x - line / 2, q.y - line / 2, line, line)); dc.addPath(d); dc.setFillColor(col); dc.fillPath(); }
  };
  arc(0, 0.999, new Color('#8E8E93', 0.3));
  if (pct > 0) arc(0, Math.min(0.999, pct / 100), color);
  return dc.getImage();
}
const lvl = p => p == null ? C.unk : p <= 20 ? C.off : p <= 50 ? C.battery : C.on;

async function load() {
  try {
    const s = await getSection();
    const [hi, dt] = await Promise.all([getHistory(s.kind).catch(() => null), getDtek().catch(() => null)]);
    const out = { ...s, start: hi && hi.start, exact: hi && hi.exact, seg: hi ? hi.seg : [], dtek: dt, at: Date.now() };
    fm.writeString(CACHE, JSON.stringify(out));
    return out;
  } catch (e) {
    if (fm.fileExists(CACHE)) { const o = JSON.parse(fm.readString(CACHE)); o.stale = true; return o; }
    return { place: 'Світло', kind: 'unk', battery: null, left: '', seg: [], stale: true, at: Date.now() };
  }
}

function bg(kind) {
  /* легкий відтінок кольору стану поверх системного фону — читається з першого погляду */
  const g = new LinearGradient(); g.locations = [0, 1];
  const tint = { on: ['#E8F8EC', '#10301A'], battery: ['#FFF3E0', '#33240C'], off: ['#FFE9E7', '#3A1412'], unk: ['#F2F2F7', '#1C1C1E'] }[kind];
  g.colors = [Color.dynamic(new Color(tint[0]), new Color(tint[1])), BG];
  return g;
}
function text(stack, str, font, color, opts = {}) {
  const t = stack.addText(str); t.font = font; t.textColor = color; t.lineLimit = opts.lines || 1; t.minimumScaleFactor = opts.scale || 0.75;
  return t;
}

async function build() {
  const s = await load(), fam = config.widgetFamily || 'medium';
  const w = new ListWidget(); w.url = APP;
  w.refreshAfterDate = new Date(Date.now() + 5 * 60e3);
  const durTxt = s.start ? (s.exact ? '' : 'понад ') + dur(Date.now() - s.start) : '';
  const dtk = dtekText(s.dtek);
  const pct = s.kind === 'on' && s.battery == null ? null : s.battery;

  /* --- екран блокування --- */
  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const z = w.addStack(); z.size = new Size(60, 60); z.backgroundImage = ringImage(pct == null ? 0 : pct, Color.white(), 60, 5);
    z.layoutVertically(); z.centerAlignContent();
    const r1 = z.addStack(); r1.addSpacer(); const im = r1.addImage(sym(SYM[s.kind])); im.imageSize = new Size(16, 16); im.tintColor = Color.white(); r1.addSpacer();
    const r2 = z.addStack(); r2.addSpacer(); text(r2, pct != null ? pct + '%' : (s.kind === 'on' ? 'є' : '—'), Font.boldRoundedSystemFont(13), Color.white()); r2.addSpacer();
    return w;
  }
  if (fam === 'accessoryInline') { w.addText(`${T[s.kind]}${durTxt ? ' · ' + durTxt : ''}`); return w; }
  if (fam === 'accessoryRectangular') {
    const h1 = w.addStack(); h1.centerAlignContent();
    const im = h1.addImage(sym(SYM[s.kind])); im.imageSize = new Size(14, 14); h1.addSpacer(4);
    text(h1, T[s.kind], Font.boldSystemFont(15), Color.white());
    text(w, durTxt ? (s.kind === 'on' ? 'уже ' : '') + durTxt : s.place, Font.mediumSystemFont(13), Color.white());
    text(w, s.kind !== 'on' && pct != null ? `Заряд ${pct}%${s.left ? ' · ≈ ' + s.left : ''}` : (dtk || ' '), Font.systemFont(12), Color.white());
    return w;
  }

  /* --- головний екран --- */
  const small = fam === 'small';
  w.backgroundGradient = bg(s.kind);
  w.setPadding(14, 14, 13, 14);

  /* верх: значок у кольоровому колі ··· кільце заряду */
  const top = w.addStack(); top.centerAlignContent();
  const icb = top.addStack(); icb.size = new Size(34, 34); icb.cornerRadius = 17; icb.backgroundColor = C[s.kind]; icb.centerAlignContent();
  const ic = icb.addImage(sym(SYM[s.kind])); ic.imageSize = new Size(19, 19); ic.tintColor = Color.white();
  top.addSpacer();
  if (pct != null) {
    const rg = top.addStack(); rg.size = new Size(40, 40); rg.backgroundImage = ringImage(pct, lvl(pct), 40, 4.5); rg.centerAlignContent();
    text(rg, String(pct), Font.boldRoundedSystemFont(13), INK);
  }

  w.addSpacer();
  /* головне: стан і скільки триває */
  text(w, T[s.kind], Font.semiboldSystemFont(small ? 15 : 16), INK);
  if (durTxt) text(w, durTxt, Font.boldRoundedSystemFont(small ? 24 : 28), C[s.kind], { scale: 0.6 });
  else text(w, ' ', Font.systemFont(small ? 24 : 28), INK);

  if (small) {
    w.addSpacer(2);
    text(w, s.stale ? '⚠︎ Немає звʼязку' : (dtk ? dtk.replace(' за графіком', '') : s.place), Font.systemFont(11), MUTED, { lines: 2 });
    return w;
  }

  /* середній: рядок деталей і смуга дня */
  const det = w.addStack(); det.centerAlignContent();
  const parts = [];
  if (s.start) parts.push('з ' + hm(s.start));
  if (s.kind === 'battery' || s.kind === 'off') { if (s.left) parts.push('батарей ≈ ' + s.left); }
  else if (s.kind === 'on' && s.full && pct != null && pct < 100) parts.push('до повного ≈ ' + s.full);
  if (s.lift != null) parts.push('ліфт ' + s.lift + '%');
  text(det, parts.join(' · ') || s.place, Font.systemFont(12), MUTED);
  w.addSpacer(8);
  if (s.seg && s.seg.length) { const im = w.addImage(timelineImage(s.seg, 296, 7)); im.imageSize = new Size(296, 7); w.addSpacer(5); }
  const ft = w.addStack(); ft.centerAlignContent();
  text(ft, s.stale ? '⚠︎ Немає звʼязку · ' + hm(s.at) : dtk || ' ', Font.mediumSystemFont(11), s.stale ? C.off : MUTED);
  ft.addSpacer();
  text(ft, s.place, Font.systemFont(11), MUTED);
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else if (config.runsInAccessoryWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
