// «Тю і де світло?» — віджет для Scriptable (iPhone). Чи є світло в секції ЖК Окланд.
// Встановлення: Scriptable → «+» → вставити цей код → назвати «Тю і де світло?».
// Головний екран: утримати → «+» → Scriptable → вибрати розмір → Script: «Тю і де світло?».
// Parameter віджета — номер секції з API (за замовчуванням 2 = Будинок 56 · Секція 3).
// Підтримує малий і середній віджет та віджети екрана блокування.

const SEC = Number(args.widgetParameter || 2);
const API = 'https://portalbot.clientbot.space/api/light/status/';
const HIST = 'https://raw.githubusercontent.com/Satilus/Home/svitlo-data/history.json';
const APP = 'https://satilus.github.io/Home/svitlo.html';
const C = { on: new Color('#30D158'), battery: new Color('#FF9F0A'), off: new Color('#FF453A'), unk: new Color('#8E8E93') };
const T = { on: 'Світло є', battery: 'Світла немає', off: 'Живлення немає', unk: 'Немає даних' };
const SYM = { on: 'lightbulb.fill', battery: 'battery.75', off: 'lightbulb.slash.fill', unk: 'questionmark.circle' };

async function json(url) { const r = new Request(url); r.timeoutInterval = 15; r.headers = { Accept: 'application/json' }; return r.loadJSON(); }
const kindOf = (state, power) => state === 'grid' || state === 'charging' ? 'on' : state === 'battery' ? 'battery' : state === 'off' ? 'off' : power ? 'on' : 'unk';

async function getSection() {
  const fm = FileManager.local(), cachePath = fm.joinPath(fm.cacheDirectory(), 'svitlo-last.json');
  try {
    const j = await json(API);
    let s = null, b = null;
    for (const bl of j.buildings) for (const x of bl.sections) if (x.id === SEC) { s = x; b = bl; }
    if (!s) throw new Error('секцію не знайдено');
    const ib = ((j.inverters || {}).buildings || []).find(x => x.building === b.building);
    const inv = ((ib && ib.sections || []).find(x => x.id === SEC) || {}).inverters || [];
    const main = inv.find(i => /опален|вода/i.test(i.name || '')) || inv[0] || {};
    const bats = typeof main.battery_percent === 'number' ? [main.battery_percent] : [];
    const since = Math.max(0, ...inv.map(i => Date.parse(i.since || '') || 0));
    const out = { place: `${b.name.replace('Будинок ', 'Буд. ')} · ${s.name.replace('Секція ', 'С')}`, kind: kindOf(s.state, inv.some(i => i.has_power)), battery: bats.length ? Math.min(...bats) : null, since: since || null, left: main.to_empty_text || '', at: Date.now() };
    fm.writeString(cachePath, JSON.stringify(out));
    return out;
  } catch (e) {
    if (fm.fileExists(cachePath)) { const o = JSON.parse(fm.readString(cachePath)); o.stale = true; return o; }
    return { place: 'Світло', kind: 'unk', battery: null, since: null, left: '', stale: true, at: Date.now() };
  }
}
async function todaySegments() {
  try {
    const h = await json(HIST + '?t=' + Math.floor(Date.now() / 300e3));
    const ev = (h.events || {})[SEC] || [], d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const from = d0.getTime(), now = Date.now(), seg = [];
    ev.forEach((e, i) => { const a = Math.max(e[0], from), b = Math.min(i + 1 < ev.length ? ev[i + 1][0] : now, now); if (b > a) seg.push({ a: (a - from) / 864e5, b: (b - from) / 864e5, k: e[1] === 'on' ? 'on' : e[1] === 'off' ? (e[2] === 'off' ? 'off' : 'battery') : 'unk' }); });
    return seg;
  } catch (e) { return []; }
}
function dur(ms) { const m = Math.max(0, Math.round(ms / 60e3)), h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} д ${h % 24} год` : h ? `${h} год ${m % 60} хв` : `${m} хв`; }
function hm(t) { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

function timelineImage(seg, w, h) {
  const dc = new DrawContext(); dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const bg = new Path(); bg.addRoundedRect(new Rect(0, 0, w, h), h / 2, h / 2); dc.addPath(bg); dc.setFillColor(new Color('#8E8E93', 0.25)); dc.fillPath();
  for (const s of seg) { const p = new Path(); p.addRect(new Rect(s.a * w, 0, Math.max(1, (s.b - s.a) * w), h)); dc.addPath(p); dc.setFillColor(C[s.k]); dc.fillPath(); }
  return dc.getImage();
}

async function build() {
  const s = await getSection(), fam = config.widgetFamily || 'medium';
  const w = new ListWidget(); w.url = APP;
  w.refreshAfterDate = new Date(Date.now() + 5 * 60e3);
  const sinceTxt = s.since ? dur(Date.now() - s.since) : '';

  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const st = w.addStack(); st.layoutVertically(); st.centerAlignContent();
    const im = st.addImage(SF.named(SYM[s.kind]).image); im.imageSize = new Size(22, 22); im.centerAlignImage();
    const t = st.addText(s.kind === 'on' ? 'є' : s.battery != null ? s.battery + '%' : '—'); t.font = Font.boldSystemFont(12); t.centerAlignText();
    return w;
  }
  if (fam === 'accessoryRectangular' || fam === 'accessoryInline') {
    const t = w.addText(`${s.kind === 'on' ? '💡' : '🔋'} ${T[s.kind]}${sinceTxt ? ' · ' + sinceTxt : ''}`); t.font = Font.boldSystemFont(13);
    if (fam === 'accessoryRectangular') { const b = w.addText(s.kind !== 'on' && s.battery != null ? `Заряд ${s.battery}%${s.left ? ' · ≈ ' + s.left : ''}` : s.place); b.font = Font.systemFont(12); }
    return w;
  }

  const grad = new LinearGradient(); grad.locations = [0, 1];
  grad.colors = [new Color('#1C1C1E'), new Color('#000000')]; w.backgroundGradient = grad;
  w.setPadding(14, 14, 12, 14);
  const top = w.addStack(); top.centerAlignContent();
  const ic = top.addImage(SF.named(SYM[s.kind]).image); ic.imageSize = new Size(26, 26); ic.tintColor = C[s.kind];
  top.addSpacer(6);
  const pl = top.addText(s.place); pl.font = Font.semiboldSystemFont(11); pl.textColor = new Color('#98989F'); pl.lineLimit = 1;
  w.addSpacer(6);
  const tt = w.addText(T[s.kind]); tt.font = Font.boldRoundedSystemFont(fam === 'small' ? 20 : 22); tt.textColor = C[s.kind]; tt.minimumScaleFactor = 0.7; tt.lineLimit = 1;
  if (sinceTxt) { const d = w.addText((s.kind === 'on' ? 'вже ' : '') + sinceTxt + ' · з ' + hm(s.since)); d.font = Font.mediumSystemFont(12); d.textColor = Color.white(); d.lineLimit = 1; d.minimumScaleFactor = 0.8; }
  if (s.battery != null) { const b = w.addText(`🔋 ${s.battery}%${s.kind !== 'on' && s.left && fam !== 'small' ? ' · вистачить ≈ ' + s.left : ''}`); b.font = Font.systemFont(12); b.textColor = new Color('#D1D1D6'); b.lineLimit = 1; }
  w.addSpacer();
  if (fam !== 'small') {
    const seg = await todaySegments();
    if (seg.length) { const im = w.addImage(timelineImage(seg, 300, 8)); im.imageSize = new Size(300, 8); w.addSpacer(3); }
  }
  const f = w.addText((s.stale ? '⚠︎ офлайн · ' : '') + 'оновлено ' + hm(s.at)); f.font = Font.systemFont(9); f.textColor = new Color('#8E8E93');
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
