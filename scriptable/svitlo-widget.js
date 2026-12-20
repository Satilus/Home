// «Тю і де світло?» — віджет для Scriptable (iPhone). Світло в квартирі, заряд домашнього акумулятора, бойлер.
// Встановлення: App Store → Scriptable → «+» → вставити цей код → назвати «Тю і де світло?» → ▶︎ (один раз ввести ключ керування).
// Головний екран: утримати порожнє місце → «Редагувати» → «Додати віджет» → Scriptable → розмір → торкнутися віджета → Script: «Тю і де світло?».
// Розміри: малий, середній, а також екран блокування (круглий, прямокутний, рядок над годинником).
// Колір віджета = світло в квартирі: зелений — від мережі, жовтий — працює інвертор, червоний — світла немає, сірий — немає даних.
// Дані — з нашого сервера (GET /home/widget, лише з ключем CTRL_KEY), а не з Tuya напряму: ліміт Tuya віджет не витрачає.
// Ключ зберігається в Keychain iPhone (не в коді). Змінити ключ — запустити скрипт у Scriptable й вибрати «Змінити ключ».

const LIVE = 'https://home.gfatalll.workers.dev';
const APP = 'https://satilus.github.io/Home/svitlo.html';
const KEY = 'svitlo.ctrl';
const WHITE = Color.white(), SOFT = new Color('#FFFFFF', 0.85), CHIP = new Color('#FFFFFF', 0.2), TRACKC = new Color('#FFFFFF', 0.28);
const S = {
  grid: { g: ['#3DD26A', '#1F9D45'], t: 'Світло є', e: 'від мережі', ic: 'lightbulb.fill', dot: '🟢' },
  on: { g: ['#3DD26A', '#1F9D45'], t: 'Світло є', e: '', ic: 'lightbulb.fill', dot: '🟢' },
  inv: { g: ['#FFC93C', '#F59E0B'], t: 'Світла немає', e: 'працює інвертор', ic: 'battery.75percent', dot: '🟡' },
  none: { g: ['#FF6259', '#D93025'], t: 'Світла немає', e: 'зовсім', ic: 'moon.fill', dot: '🔴' },
  unk: { g: ['#9A9AA0', '#6C6C72'], t: 'Немає даних', e: 'реле не на зв\'язку', ic: 'questionmark.circle.fill', dot: '⚪️' },
  lock: { g: ['#9A9AA0', '#6C6C72'], t: 'Потрібен ключ', e: 'відкрий скрипт у Scriptable', ic: 'key.fill', dot: '🔑' },
};
const sym = n => (SFSymbol.named(n) || SFSymbol.named('bolt.fill')).image;
const fm = FileManager.local(), CACHE = fm.joinPath(fm.cacheDirectory(), 'svitlo-home-widget.json');
const kw = w => w == null ? '' : w >= 1000 ? String(Math.round(w / 100) / 10).replace('.', ',') + ' кВт' : Math.round(w) + ' Вт';
const dur = ms => { const m = Math.max(1, Math.round(ms / 6e4)), h = Math.floor(m / 60); return h ? `${h} год${m % 60 ? ' ' + String(m % 60).padStart(2, '0') + ' хв' : ''}` : `${m} хв`; };

/* ключ керування: з Keychain; у застосунку Scriptable — запитати, якщо немає */
async function askKey() {
  const a = new Alert(); a.title = 'Ключ керування'; a.message = 'Той самий, що в застосунку «Тю і де світло?» (Налаштування → Керування квартирою).';
  a.addSecureTextField('Ключ', ''); a.addAction('Зберегти'); a.addCancelAction('Скасувати');
  if (await a.present() === -1) return null;
  const k = a.textFieldValue(0).trim(); if (k) Keychain.set(KEY, k); return k || null;
}
async function load(key) {
  const r = new Request(LIVE + '/home/widget'); r.timeoutInterval = 15; r.headers = { Accept: 'application/json', 'X-Key': key };
  const j = await r.loadJSON();
  if (j && j.locked) return { locked: true, error: j.error };
  if (!j || !j.success) throw new Error((j && j.error) || 'сервер не відповів');
  fm.writeString(CACHE, JSON.stringify({ ...j, savedAt: Date.now() }));
  return j;
}

/* кільце заряду; pct == null — «—» (дані про акумулятор дасть ESP32) */
function ring(pct, size, line, fontSize) {
  const dc = new DrawContext(); dc.size = new Size(size, size); dc.opaque = false; dc.respectScreenScale = true;
  const r = (size - line) / 2, c = size / 2;
  dc.setStrokeColor(TRACKC); dc.setLineWidth(line); dc.strokeEllipse(new Rect(line / 2, line / 2, size - line, size - line));
  if (pct != null && pct > 0) {
    const p = new Path(), pts = [], n = Math.max(2, Math.round(90 * pct / 100));
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (2 * Math.PI * pct / 100) * i / n; pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a))); }
    p.addLines(pts); dc.addPath(p); dc.setStrokeColor(WHITE); dc.setLineWidth(line); dc.strokePath();
  }
  dc.setTextAlignedCenter(); dc.setTextColor(WHITE); dc.setFont(Font.heavySystemFont(fontSize));
  dc.drawTextInRect(pct == null ? '—' : Math.round(pct) + '%', new Rect(0, c - fontSize * 0.62, size, fontSize * 1.3));
  return dc.getImage();
}
const txt = (st, s, font, color = WHITE, lines = 1) => { const t = st.addText(s); t.font = font; t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = 0.7; return t; };
function chip(st, s, size) { const c = st.addStack(); c.backgroundColor = CHIP; c.cornerRadius = 10; c.setPadding(5, 8, 5, 8); txt(c, s, Font.semiboldSystemFont(size)); return c; }
function boilerText(d, small) {
  const b = d.boiler; if (!b) return '';
  let s = b.line || ''; if (small) s = s.replace(/^Бойлер\s+/, '');
  if (!small && b.on && (b.w || 0) > 50 && !/інвертора/.test(s)) s += ' · ' + kw(b.w);
  return '♨️ ' + s;
}

function build(d) {
  const fam = config.widgetFamily || 'medium', k = d.locked ? 'lock' : (S[d.src] ? d.src : 'unk'), s = S[k];
  const w = new ListWidget(); w.url = APP; w.refreshAfterDate = new Date(Date.now() + 10 * 60e3);
  const since = d.since && !d.locked ? 'вже ' + dur(Date.now() - d.since) : '';
  const stale = d.savedAt && Date.now() - d.savedAt > 30 * 60e3 ? ' · офлайн' : '';
  /* екран блокування — системні монохромні віджети */
  if (fam === 'accessoryInline') { txt(w, `${s.dot} ${s.t}${d.battery != null ? ' · 🔋 ' + d.battery + '%' : ''}${d.boiler && !d.locked ? ' · ♨️ ' + (d.boiler.on && (d.boiler.w || 0) > 50 ? 'гріє' : d.boiler.on ? 'увімк.' : 'вимк.') : ''}`, Font.semiboldSystemFont(13)); return w; }
  if (fam === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; const i = w.addImage(d.battery != null ? ring(d.battery, 60, 6, 15) : sym(s.ic)); i.centerAlignImage(); if (d.battery == null) i.imageSize = new Size(28, 28); return w; }
  if (fam === 'accessoryRectangular') { w.addAccessoryWidgetBackground = true; txt(w, `${s.dot} ${s.t}`, Font.boldSystemFont(14)); txt(w, d.locked ? s.e : `🔋 ${d.battery != null ? d.battery + '%' : '—'}${since ? ' · ' + since : ''}`, Font.systemFont(13)); if (d.boiler && !d.locked) txt(w, boilerText(d, false), Font.systemFont(13)); return w; }

  const g = new LinearGradient(); g.colors = s.g.map(x => new Color(x)); g.locations = [0, 1]; g.startPoint = new Point(0, 0); g.endPoint = new Point(1, 1); w.backgroundGradient = g;
  const top = st => { const t = st.addStack(); t.centerAlignContent(); const im = t.addImage(sym(s.ic)); im.imageSize = new Size(13, 13); im.tintColor = SOFT; t.addSpacer(5); txt(t, 'КВАРТИРА' + stale.toUpperCase(), Font.boldSystemFont(11), SOFT); return t; };
  if (fam === 'small') {
    w.setPadding(14, 14, 14, 14);
    const r = w.addStack(); r.topAlignContent(); const l = r.addStack(); l.layoutVertically(); l.addSpacer(4); top(l); r.addSpacer(); r.addImage(ring(d.battery, 44, 5, 12)).imageSize = new Size(44, 44);
    w.addSpacer(2); txt(w, s.t, Font.heavySystemFont(20)); if (s.e) txt(w, s.e, Font.semiboldSystemFont(13), SOFT);
    w.addSpacer(); if (d.boiler && !d.locked) chip(w, boilerText(d, true), 12); else if (since) txt(w, since, Font.systemFont(12), SOFT);
    return w;
  }
  /* середній (і великий — так само) */
  w.setPadding(16, 16, 16, 16);
  const row = w.addStack(), left = row.addStack(); left.layoutVertically();
  top(left); left.addSpacer(4);
  txt(left, s.t, Font.heavySystemFont(26)); if (s.e) txt(left, s.e, Font.semiboldSystemFont(15), SOFT);
  if (since) { left.addSpacer(2); txt(left, since + (d.w != null && d.src !== 'none' ? ' · бере ' + kw(d.w) : ''), Font.systemFont(12), SOFT); }
  left.addSpacer(); if (d.boiler && !d.locked) chip(left, boilerText(d, false), 12.5);
  row.addSpacer(12);
  const right = row.addStack(); right.layoutVertically(); right.centerAlignContent(); right.addSpacer();
  const ri = right.addImage(ring(d.battery, 96, 9, 26)); ri.imageSize = new Size(96, 96); right.addSpacer(4);
  const cap = right.addStack(); cap.addSpacer(); txt(cap, d.battery != null ? 'акумулятор' : 'акумулятор · н/д', Font.semiboldSystemFont(11), SOFT); cap.addSpacer();
  right.addSpacer();
  return w;
}

async function main() {
  let key = Keychain.contains(KEY) ? Keychain.get(KEY) : null;
  if (config.runsInApp) {
    if (key) { const a = new Alert(); a.title = 'Тю і де світло?'; a.addAction('Показати віджет'); a.addAction('Змінити ключ'); a.addCancelAction('Скасувати'); const i = await a.present(); if (i === -1) return; if (i === 1) key = await askKey(); }
    else key = await askKey();
  }
  let data;
  if (!key) data = { locked: true };
  else { try { data = await load(key); } catch (e) { data = fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : { src: 'unk' }; } }
  const widget = build(data);
  if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
}
await main();
Script.complete();
