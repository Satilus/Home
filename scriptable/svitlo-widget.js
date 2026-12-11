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
  return { place: `${String(b.name).replace('Будинок ', 'Буд. ')} · ${String(s.name).replace('Секція ', 'С')}`, kind: kindOf(s.state, inv.some(i => i.has_power)), battery: typeof main.battery_percent === 'number' ? main.battery_percent : null, left: main.to_empty_text || '' };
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

function timelineImage(seg, w, h) {
  const dc = new DrawContext(); dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const bg = new Path(); bg.addRoundedRect(new Rect(0, 0, w, h), h / 2, h / 2); dc.addPath(bg); dc.setFillColor(new Color('#8E8E93', 0.3)); dc.fillPath();
  for (const s of seg) { const p = new Path(); p.addRect(new Rect(s.a * w, 0, Math.max(1, (s.b - s.a) * w), h)); dc.addPath(p); dc.setFillColor(C[s.k]); dc.fillPath(); }
  const nx = ((Date.now() - new Date().setHours(0, 0, 0, 0)) / 864e5) * w;
  const n = new Path(); n.addRect(new Rect(Math.min(w - 2, nx), 0, 2, h)); dc.addPath(n); dc.setFillColor(Color.white()); dc.fillPath();
  return dc.getImage();
}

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

async function build() {
  const s = await load(), fam = config.widgetFamily || 'medium';
  const w = new ListWidget(); w.url = APP;
  w.refreshAfterDate = new Date(Date.now() + 5 * 60e3);
  const durTxt = s.start ? (s.exact ? '' : 'понад ') + dur(Date.now() - s.start) : '';
  const dtk = dtekText(s.dtek);

  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const st = w.addStack(); st.layoutVertically(); st.centerAlignContent();
    const im = st.addImage(sym(SYM[s.kind])); im.imageSize = new Size(20, 20); im.centerAlignImage();
    const t = st.addText(s.kind === 'on' ? 'є' : s.battery != null ? s.battery + '%' : '—'); t.font = Font.boldRoundedSystemFont(12); t.centerAlignText();
    return w;
  }
  if (fam === 'accessoryInline') { w.addText(`${T[s.kind]}${durTxt ? ' · ' + durTxt : ''}`); return w; }
  if (fam === 'accessoryRectangular') {
    const t = w.addText(`${T[s.kind]}${durTxt ? ' · ' + durTxt : ''}`); t.font = Font.boldSystemFont(14); t.lineLimit = 1; t.minimumScaleFactor = 0.8;
    if (s.kind !== 'on' && s.battery != null) { const b = w.addText(`Заряд ${s.battery}%${s.left ? ' · ≈ ' + s.left : ''}`); b.font = Font.systemFont(12); b.lineLimit = 1; }
    if (dtk) { const d = w.addText(dtk); d.font = Font.systemFont(12); d.lineLimit = 1; d.minimumScaleFactor = 0.8; }
    return w;
  }

  const small = fam === 'small';
  w.backgroundColor = BG;
  w.setPadding(14, 15, 12, 15);
  const top = w.addStack(); top.centerAlignContent();
  const ic = top.addImage(sym(SYM[s.kind])); ic.imageSize = new Size(small ? 24 : 26, small ? 24 : 26); ic.tintColor = C[s.kind];
  top.addSpacer();
  if (s.battery != null) { const p = top.addText(s.battery + '%'); p.font = Font.semiboldRoundedSystemFont(small ? 15 : 17); p.textColor = s.battery <= 20 ? C.off : s.battery <= 50 ? C.battery : INK; }
  w.addSpacer(small ? 6 : 8);
  const tt = w.addText(T[s.kind]); tt.font = Font.boldSystemFont(small ? 19 : 22); tt.textColor = C[s.kind]; tt.minimumScaleFactor = 0.7; tt.lineLimit = 1;
  if (durTxt) { const d = w.addText((s.kind === 'on' ? 'уже ' : '') + durTxt + (small ? '' : ' · з ' + hm(s.start))); d.font = Font.mediumSystemFont(small ? 13 : 14); d.textColor = INK; d.lineLimit = 1; d.minimumScaleFactor = 0.8; }
  if (!small && s.kind !== 'on' && s.left) { const l = w.addText('Батарей вистачить ≈ ' + s.left); l.font = Font.systemFont(13); l.textColor = MUTED; l.lineLimit = 1; }
  w.addSpacer();
  if (!small && s.seg && s.seg.length) { const im = w.addImage(timelineImage(s.seg, 300, 6)); im.imageSize = new Size(300, 6); w.addSpacer(6); }
  const foot = w.addText(s.stale ? '⚠︎ Немає звʼязку · ' + hm(s.at) : (dtk || s.place)); foot.font = Font.systemFont(small ? 11 : 12); foot.textColor = MUTED; foot.lineLimit = small ? 2 : 1; foot.minimumScaleFactor = 0.8;
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else if (config.runsInAccessoryWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
