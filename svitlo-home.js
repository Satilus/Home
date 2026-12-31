/* «Тю і де світло?» — вкладка «Дім»: домашній інвертор MUST PV18-3024 VPM (PV1800, 3 кВт / 24 В) і батарея MUST LP16-24100 (LiFePO4 25,6 В 100 А·год).
   Батарея — СПРАВЖНІ дані BMS: ESP32 біля інвертора читає її по RS485 (PYLON) і щохвилини шле у Worker, сторінка бере їх з GET /tuya (T.battery).
   Інвертор поки не читаємо: потік «Мережа → Дім» оцінюється за реле «Квартира» й «Мережа». demo() лишився для розробки (SHOW_DEMO).
   Над демо — СПРАВЖНІ дані квартири з Tuya / Smart Life (Worker GET /tuya): реле «Квартира» (після АВР: споживання квартири,
   живлення від мережі або інвертора), реле «Мережа» (перед АВР, коли з'явиться; до того — стан секції з OkLand),
   бойлер, тепла підлога, термоголовки й датчики за кімнатами, попередження. Назви пристроїв — «Тип кімната». */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (x, d = 1) => Number(x).toLocaleString('uk-UA', { maximumFractionDigits: d }).replace('-', '−');
  const CAP = 100, NOM = 25.6;                       // А·год, номінальна напруга 8S LiFePO4
  const r1 = x => Math.round(x * 10) / 10;
  const hm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const dur = h => { const m = Math.round(h * 60); return m >= 60 ? Math.floor(m / 60) + ' год' + (m % 60 ? ' ' + (m % 60) + ' хв' : '') : m + ' хв'; };

  /* демо-знімок; kind — стан світла в секції ('on' | 'battery' | 'off' | 'unk'), soc24 — крива заряду за добу */
  function demo(kind, segs, now) {
    const gridOn = kind === 'on' || kind === 'unk';
    /* крива заряду за 24 год: без світла −9 %/год (≈ 230 Вт), зі світлом +18 %/год до 100 % */
    const from = now - 864e5, pts = [];
    let soc = 92, t = from;
    const kAt = x => { const s = (segs || []).find(q => q.s <= x && x < q.e); return s ? s.k : 'on'; };
    for (; t <= now; t += 15 * 60e3) {
      const k = kAt(t);
      soc += (k === 'on' || k === 'unk') ? 4.5 : -2.25;
      soc = Math.max(12, Math.min(100, soc));
      pts.push([t, soc]);
    }
    let SOC = Math.round(pts.length ? pts[pts.length - 1][1] : 78);
    if (!gridOn && SOC > 86) { const d = SOC - 86; SOC = 86; pts.forEach((p, i) => { if (i > pts.length - 8) p[1] = Math.max(12, p[1] - d * (i - pts.length + 8) / 7); }); }   // розряд не може йти від 100 %
    const load = gridOn ? 380 : 420;                 // Вт, споживання дому
    const charge = gridOn && SOC < 100 ? 760 : 0;   // Вт, заряд батареї від мережі
    const batW = gridOn ? charge : -load;            // + заряд, − розряд
    const volt = r1(NOM + (SOC - 50) * 0.018 + (batW > 0 ? 0.6 : batW < 0 ? -0.3 : 0));
    const amp = r1(batW / volt);
    const cells = [3.302, 3.296, 3.305, 3.299, 3.311, 3.294, 3.301, 3.298].map((v, i) => Math.round((v + (volt / 8 - 3.3) + (i % 3 - 1) * 0.002) * 1000) / 1000);
    return {
      demo: true, at: now, soc: SOC, volt, amp, temp: 21, cycles: 87, remain: r1(CAP * SOC / 100), full: CAP,
      grid: gridOn ? load + charge : 0, city: gridOn, load, batW, mode: gridOn ? (charge ? 'charge' : 'grid') : 'battery',
      cells, soc24: pts
    };
  }

  const ICON = {
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8l-2 6h4l-8 12 2-9H8z"/></svg>',
    inv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 9c1.3-1.6 2.7-1.6 4 0s2.7 1.6 4 0M8 15h8"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
    drop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>',
    radiator: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7.5 6v12M12 6v12M16.5 6v12M6 18v2M18 18v2"/></svg>',
    floor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 20.5h19"/><path d="M6.5 16.5c-2.2-2 2.2-4 0-6.5s2.2-4 0-6.5M12 16.5c-2.2-2 2.2-4 0-6.5s2.2-4 0-6.5M17.5 16.5c-2.2-2 2.2-4 0-6.5s2.2-4 0-6.5"/></svg>',
    sensor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M9 9v7"/><path d="M18 4s3 3.3 3 5.5a3 3 0 0 1-6 0C15 7.3 18 4 18 4z"/></svg>',
    boiler: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="17" rx="3"/><circle cx="12" cy="8.5" r="2.5"/><path d="M12 12.5c-1.2 1.3-1.2 2.7 0 4M9 19.5v2M15 19.5v2"/></svg>',
    therm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9v7"/></svg>',
    bat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="16" height="10" rx="2.5"/><path d="M21 10.5v3"/><path d="M6.5 10v4M9.5 10v4M12.5 10v4"/></svg>'
  };

  function ring(soc, color) {
    const R = 70, C = 2 * Math.PI * R;
    return `<svg class="hm-ring" viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="${R}" class="t"/><circle cx="80" cy="80" r="${R}" class="v" style="stroke:${color};stroke-dasharray:${soc / 100 * C} ${C}"/></svg>`;
  }

  /* потік енергії так, як у щитку: Мережа → АВР → Дім (АВР — кольором активного джерела); АКБ (разом з інвертором MUST, окремо його не малюємо — вибір користувача) заряджається від мережі, а без неї живить АВР.
     Активні лінії — кольором джерела (мережа — фіолетова, інвертор — жовта), пунктир біжить у напрямку потоку */
  function flow(d) {
    const w = W;   // один формат потужності на всьому екрані (v115)
    const unk = d.city == null, city = !!d.city, home = d.load > 0 || city || d.batW < 0;
    const chg = city && d.batW > 0, dis = !city && d.batW < 0;
    const src = city ? 'g' : unk ? '' : dis || home ? 'b' : '';
    /* лінія: спокійна основа кольором джерела + світлий імпульс, що плавно біжить у напрямку потоку й пульсує */
    const ln = (dd, on, c) => on ? `<path d="${dd}" class="fp base ${c}"/><path d="${dd}" class="fp pulse ${c}" pathLength="100"/>` : `<path d="${dd}" class="fp"/>`;
    const node = (cls, x, y, ic, val, name) => `<div class="fn2 ${cls}" style="left:${x / 3.4}%;top:${y / 1.9}%"><span class="fi">${ic}</span><span class="ft"><b>${val}</b><small>${name}</small></span></div>`;
    const soc = Math.max(0, Math.min(100, d.soc || 0));
    /* АКБ — вертикальна батарея з блискавкою, заливка за зарядом (вибір користувача: варіант 3) */
    const fh = (13 * soc / 100).toFixed(1);
    const icB = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="18.5" rx="3"/><path d="M10 1.5h4"/><rect x="7.5" y="${(19.8 - fh).toFixed(1)}" width="9" height="${fh}" rx="1.2" fill="currentColor" stroke="none" opacity=".55"/><path d="m13 7-2.6 4.4h3.2L11 16" stroke-width="2.2"/></svg>`;
    const ats = city ? 'від мережі' : unk ? 'невідомо' : home ? 'від АКБ' : 'немає живлення';
    return `<div class="flow2">
      <svg viewBox="0 0 340 190" preserveAspectRatio="none" aria-hidden="true">
        ${ln('M72 40H143', city, 'g')}
        ${ln('M197 40H268', home && src, src)}
        ${ln('M170 132V112', dis || (!city && !unk && home), 'b')}
        ${ln('M45 112V142Q45 158 61 158H138', chg, 'g')}
      </svg>
      ${node('g' + (city ? '' : ' idle'), 45, 40, ICON_POLE, city ? w(d.grid) : unk ? '?' : 'немає', 'Мережа')}
      ${node('a' + (city ? ' src-g' : unk ? ' idle' : home ? ' src-b' : ' idle'), 170, 40, ICON_ATS, 'АВР', ats)}
      ${node('h' + (home ? '' : ' idle'), 295, 40, ICON.home, home ? w(d.load) : '—', 'Дім')}
      ${node('b side' + (d.batW ? d.batW > 0 ? ' chg' : '' : ' idle'), 170, 158, icB, (d.batW > 0 ? '+' : d.batW < 0 ? '−' : '') + w(Math.abs(d.batW || 0)), d.batW > 0 ? 'АКБ · заряд' : d.batW < 0 ? 'АКБ · віддає' : d.city === false && !(d.load > 0) ? 'АКБ · не живить' : 'АКБ · очікує')}
    </div>`;
  }
  /* піктограми схеми (вибір користувача 18.12.2026): мережа — опора ЛЕП, АВР — два входи зливаються в один, дім — контурний */
  const ICON_POLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 22 12 2.5 16.5 22M5 7h14M6.5 11.5h11M9.6 15.5h4.8M8.6 18.5 15 22M15.4 18.5 9 22M9.8 11.5 14.2 15.5M14.2 11.5 9.8 15.5"/></svg>';
  const ICON_ATS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h5l4 6M3 18h5l4-6h9"/><path d="m18 9 3 3-3 3"/></svg>';

  function spark(pts, now) {
    if (!pts || pts.length < 2) return '';
    const W = 320, H = 64, from = now - 864e5, x = t => (t - from) / 864e5 * W, y = v => H - 4 - v / 100 * (H - 8);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(' ');
    return `<svg class="hm-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line} L${W} ${H} L0 ${H} Z" class="a"/><path d="${line}" class="l"/>
      ${[0.25, 0.5, 0.75].map(q => `<line x1="${q * W}" x2="${q * W}" y1="0" y2="${H}" class="g"/>`).join('')}
    </svg><div class="ax"><span>${hm(from)}</span><span>${hm(from + 432e5)}</span><span>зараз</span></div>`;
  }

  /* ---------- головний індикатор (спільний для «Моніторингу» і «Дому»): плаский об'ємний прямокутник ----------
     k: on — мережа (зелена смуга з вилкою, пульсує); battery — від батарей секції (форма батареї, помаранчева заливка за pct, < 20 % червона);
     inv — квартира від домашнього інвертора: помаранчева заливка за зарядом домашньої батареї (ESP32), без заряду — лише рамка; off — порожня батарея з червоною рамкою; unk — сіра смуга */
  const IG = {
    plug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2v5M15 2v5"/><path d="M6 7h12v4a6 6 0 0 1-12 0z" fill="currentColor"/><path d="M12 17v5"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.6 2 5 13.4h6.1L9.9 22 19 10.3h-6.2z"/></svg>',
    off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.6 2 5 13.4h6.1L9.9 22 19 10.3h-6.2z"/><path d="M3 3l18 18"/></svg>',
    unk: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg>'
  };
  const batMix = (soc, T = '') => `color-mix(in oklab, var(--bat${T}) ${Math.round(Math.max(0, Math.min(1, (soc - 10) / 80)) * 100)}%, var(--off${T}))`;
  function ind(k, pct, aria, label) {
    if (pct != null) pct = Math.max(0, Math.min(100, Math.round(pct)));
    const bat = k === 'battery' || k === 'off' || k === 'inv';
    const lab = (ic, t) => `<div class="ind-lab">${ic}<span>${t}</span></div>`;
    const inner = k === 'on' ? (label ? lab(IG.bolt, label) : lab(IG.plug, 'Мережа'))
      : k === 'battery' ? (pct == null ? lab(IG.bolt, 'Від батарей') : `<div class="ind-fill" style="width:max(0px,calc(${pct}% - 8px))"></div>`)
      : k === 'inv' ? (pct == null ? lab(IG.bolt, 'Інвертор') : `<div class="ind-fill" style="width:max(0px,calc(${pct}% - 8px))"></div>`) : k === 'off' ? lab(IG.off, 'Немає живлення') : lab(IG.unk, 'Немає даних');
    const fill = (k === 'battery' || k === 'inv') && pct != null;
    return `<div class="ind k-${k}${fill && pct < 20 ? ' low' : ''} s-${bat ? 'bat' : 'flat'}" ${fill ? ` style="--yel:${batMix(pct)}"` : ''} role="img" aria-label="${esc((aria || '') + (pct != null ? ', заряд ' + pct + '%' : ''))}">
      <div class="ind-body">${inner}</div>${bat ? '<div class="ind-nub"></div>' : ''}${fill ? `<div class="ind-pct">${pct}%</div>` : ''}
    </div>`;
  }

  /* ---------- справжні дані Tuya ---------- */
  const isNum = x => typeof x === 'number' && isFinite(x);
  const tC = x => isNum(x) ? (Math.abs(x) > 60 ? x / 10 : x) : null;                     // запасний множник, якщо опису немає
  const volts = (d, c = 'cur_voltage') => { let x = d.v[c];
    if (!isNum(x)) { if (c === 'cur_voltage' && typeof d.v.phase_a === 'string') { try { const b = atob(d.v.phase_a); if (b.length >= 2) return ((b.charCodeAt(0) << 8) | b.charCodeAt(1)) / 10; } catch (e) {} } return null; }   // лічильник zndb: raw phase_a
    if (!d.u[c]) while (x > 400) x /= 10; return x; };
  const amps = d => { const x = d.v.cur_current; if (!isNum(x)) return null; return d.u.cur_current === 'A' ? x : x / 1000; };
  const watts = d => isNum(d.v.cur_power) ? d.v.cur_power : null;
  const W = x => x == null ? '—' : x >= 1000 ? nf(x / 1000, 1) + ' кВт' : Math.round(x) + ' Вт';
  const deg = x => x == null ? '—' : nf(x) + '°';
  /* кімната з назви пристрою: «Підлога ванна», «Батарея у ванній», «Тепла підлога у ванній кімнаті» → одна кімната «Ванна».
     Ключ групи — основи слів (перші 4 літери), тож відмінки, прийменники й слово «кімната» не розділяють кімнату. */
  const ROOM = { 'спальні': 'спальня', 'ванній': 'ванна', 'кухні': 'кухня', 'кабінеті': 'кабінет', 'вітальні': 'вітальня', 'коридорі': 'коридор', 'дитячій': 'дитяча', 'передпокої': 'передпокій', 'туалеті': 'туалет', 'балконі': 'балкон', 'гардеробній': 'гардеробна', 'санвузлі': 'санвузол' };
  const TYPEW = /^(тепла|теплої|підлога|підлоги|батарея|батареї|радіатор|радіатора|термоголовка|термоголовки|датчик|датчика|температури|і|та|вологості|у|в|на|із|з|кімната|кімнаті|кімнати)$/;
  const roomOf = n => {
    const ws = n.toLowerCase().replace(/[^a-zа-щьюяїієґ'0-9\s]/gi, ' ').split(/\s+/).filter(w => w && !TYPEW.test(w));
    return { key: ws.map(w => w.slice(0, 4)).join(' '), name: ws.map(w => ROOM[w] || w).join(' ') };
  };
  function parse(dev) {
    const n = dev.name.trim(), low = n.toLowerCase();
    let type = 'other';
    if (/мереж/.test(low) && !/квартир/.test(low)) type = 'net';
    else if (/квартир/.test(low) && (dev.cat === 'cz' || dev.cat === 'dlq' || 'cur_voltage' in dev.v)) type = 'apt';
    else if (/^бойлер/.test(low)) type = 'boiler';
    else if (/підлог/.test(low)) type = 'floor';
    else if (/батаре|радіатор|термоголов/.test(low)) type = 'trv';
    else if (/^датчик/.test(low) || dev.cat === 'wsdcg') type = 'sensor';
    else if (dev.cat === 'wg2' || /^міст|^шлюз/.test(low)) type = 'hub';
    const r = roomOf(n);
    const room = r.name ? r.name[0].toUpperCase() + r.name.slice(1) : '';
    return { ...dev, type, room, roomKey: r.key };
  }

  const SPLIT = '<!--split-->';
  const BAT_OLD = 10 * 6e4;   // дані батареї старші — ESP32 не на зв'язку
  const batFresh = (T, now) => !!(T && T.battery && now - T.battery.at < BAT_OLD);
  /* друга думка, коли мережа невідома (лічильник без напруги, ESP32 не передав net): за енергобалансом батареї (з v100, як cityGuess у Worker).
     Заряд — мережа є; розряд, що покриває ≥ 60 % споживання квартири, — інвертор; малий розряд при більшому споживанні — решту дає мережа, тож не «відключення» */
  const cityGuess = (T, load, now) => { const b = T && T.battery; if (!b || now - b.at > 3 * 6e4) return null; if (b.a > 0.3) return true; if (b.a < -0.3 && -b.w >= 0.6 * Math.max(load || 0, 30)) return false; return null; };
  /* місто: true / false / null (невідомо) — однаково для верхньої картки й схеми */
  function cityOf(T, net, kind, load, now) {
    const nv = net ? (net.online ? volts(net) : 0) : undefined;
    if (nv === undefined) return kind === 'on' ? true : kind === 'unk' ? null : false;
    return nv == null ? cityGuess(T, load, now) : nv > 100;
  }
  /* знімок для картки «Інвертор і батарея» зі справжніх даних BMS; навантаження дому — за реле «Квартира», мережа — за реле «Мережа» або станом секції */
  function realBat(T, kind, now) {
    const b = T.battery, D = (T.devices || []).map(parse);
    const apt = D.find(d => d.type === 'apt'), net = D.find(d => d.type === 'net');
    const load = apt && apt.online ? watts(apt) || 0 : 0;
    const city = cityOf(T, net, kind, load, now);
    /* що економ-режим вимкне при відключенні (бойлер, тепла підлога) — у прогноз «без світла — на …» не входить (v109) */
    const ecoW = T.eco ? D.filter(d => d.online && ((d.type === 'boiler' && d.v.switch_1) || (d.type === 'floor' && d.v.switch))).reduce((a, d) => a + (watts(d) || 0), 0) : 0;
    const batW = Math.abs(b.a) < 0.3 ? 0 : b.w;   // струм спокою BMS не рахуємо
    const mode = batW > 0 ? 'charge' : batW < 0 ? 'battery' : b.soc >= 98 ? 'grid' : 'idle';
    return { demo: false, at: b.at, soc: b.soc, volt: b.v, amp: b.a, temp: b.temps.length ? Math.max(...b.temps) : null, temps: b.temps, cycles: b.cyc, remain: b.rem, full: b.full,
      grid: city ? Math.max(0, load + batW) : 0, city, onInv: city === false, load, ecoW, typ: T.typ && T.typ.ah > 0 ? T.typ : null, batW, mode, cells: b.cells, soc24: b.soc24 || [], warn: b.warn || [], stale: now - b.at >= BAT_OLD };
  }
  let detOpen = false; const openRooms = new Set();   // розгорнуті кімнати лишаються розгорнутими між оновленнями   // «Докладніше про батарею» лишається відкритим між щохвилинними оновленнями
  if (typeof document !== 'undefined') document.addEventListener('toggle', e => { const t = e.target; if (!t) return; if (t.id === 'batDet') detOpen = t.open; else if (t.classList && t.classList.contains('room')) { if (t.open) openRooms.add(t.dataset.room); else openRooms.delete(t.dataset.room); } }, true);
  /* порожній стан: одна причина й одна дія (v115) */
  const empty = (t, p, id, btn) => `<div class="box empt"><b>${esc(t)}</b><p>${esc(p)}</p><button class="testbtn" id="${id}">${btn}</button></div>`;
  /* попередження: список під карткою батареї, кількість — у підзаголовку «Дому» (v115) */
  function warnings(T, now = Date.now()) {
    if (!T || !T.success) return [];
    const D = (T.devices || []).map(parse);
    const warn = [];
    for (const d of D) {
      if (d.type === 'hub' && d.online) continue;
      /* v112: лічильник «Мережа» стоїть до АВР і живиться від міста — під час відключення (батарея розряджається) він і має мовчати */
      if (!d.online && d.type === 'net' && T.battery && now - T.battery.at < 3 * 6e4 && T.battery.a < -1) continue;
      if (!d.online) warn.push(`«${d.name}» не на зв'язку`);
      if (isNum(d.v.battery_percentage) && d.v.battery_percentage <= 20) warn.push(`«${d.name}»: батарейки ${d.v.battery_percentage}% — час замінити`);
      /* fault термоголовок («battery_temp_fault») не показуємо: прошивка тримає його постійно, на екранах помилок немає (16.12.2026) */
    }
    return warn;
  }
  /* v121: скільки вже триває поточний стан квартири (джерело з Worker: H.src/H.srcAt), наживо */
  const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const lasts = ms => { const m = Math.max(0, Math.floor(ms / 60e3)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d} д ${h % 24} год` : h ? `${h} год ${m % 60} хв` : `${m} хв`; };
  function dayWord(t, now) {
    const a = new Date(t), b = new Date(now), d0 = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dd = Math.round((d0(b) - d0(a)) / 864e5), date = a.getDate() + ' ' + MON[a.getMonth()];
    return dd === 0 ? 'сьогодні, ' + date : dd === 1 ? 'вчора, ' + date : date;
  }
  function sinceHtml(T, k, now) {
    const want = { on: ['grid', 'on', 'inv'], inv: ['inv'], off: ['none'] }[k];
    if (!want || !T.srcAt || !want.includes(T.src) || T.srcAt > now) return '';
    /* «Світло є від мережі» рахуємо з повернення мережі; «on» (джерело невідоме) — так само від останньої зміни */
    const hm = new Date(T.srcAt).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    const what = k === 'off' ? 'темно' : T.src === 'inv' ? 'на інверторі' : 'світло є';
    return `<div class="hm-pow hm-since"><b data-since="${+T.srcAt}">${lasts(now - T.srcAt)}</b><span>${what} з ${hm}<br>${dayWord(T.srcAt, now)}</span></div>`;
  }
  if (typeof document !== 'undefined') setInterval(() => { for (const e of document.querySelectorAll('[data-since]')) e.textContent = lasts(Date.now() - +e.dataset.since); }, 15e3);
  function realHtml(T, kind, now = Date.now(), fail = false) {
    if (!T) return fail ? empty('Немає зв\'язку з квартирою', 'Дані з\'являться самі, щойно повернеться інтернет.', 'retryHome', 'Спробувати ще') : '<div class="skel" role="img" aria-label="Завантаження даних квартири"></div>';
    if (!T.success && T.locked) return empty('Потрібен ключ керування', 'Без нього не видно квартиру й батарею. Ключ вводиться один раз на цьому пристрої.', 'goKey', 'Ввести ключ');
    if (!T.success) return T.configured === false ? '' : empty('Квартира не відповідає', 'Не вдалося отримати дані Smart Life' + (T.error ? ': ' + T.error : '') + '.', 'retryHome', 'Спробувати ще');
    const D = (T.devices || []).map(parse), ctrl = !!(T.ctrl && window.SvitloCtrl && window.SvitloCtrl());
    const apt = D.find(d => d.type === 'apt'), net = D.find(d => d.type === 'net'), boil = D.find(d => d.type === 'boiler');
    let out = '';
    /* квартира: живлення й споживання */
    if (apt) {
      const v = volts(apt), on = apt.online && v != null && v > 100 && apt.v.switch_1 !== false;
      /* лічильник «Мережа» стоїть до АВР: не на зв'язку — отже, міста немає (як у Worker homeSrc) */
      const city = cityOf(T, net, kind, watts(apt), now);
      const st = !apt.online ? ['unk', 'Немає зв\'язку з реле'] : !on ? ['off', 'Світла немає'] : city === false ? ['inv', 'Світло є', 'від інвертора'] : ['on', 'Світло є', city ? 'від мережі' : ''];
      const p = watts(apt);
      const col = { on: 'var(--on)', inv: 'var(--bat)', off: 'var(--off)', unk: 'var(--unk)' }[st[0]];
      const colT = { on: 'var(--onT)', inv: 'var(--batT)', off: 'var(--offT)', unk: 'var(--muted)' }[st[0]];
      out += `<div class="box stc hm-apt" style="--c:${col};--ct:${colT}">
        <div class="st-top"><i></i>Квартира</div>
        <h2>${st[1]}${st[2] ? ` <em>${st[2]}</em>` : ''}</h2>
        ${sinceHtml(T, st[0], now) || (apt.online && on ? `<div class="hm-pow"><b>${esc(W(p))}</b><span>споживає квартира${v != null ? '<br>' + nf(v, 0) + ' В' : ''}</span></div>` : '')}
        ${ind(st[0], st[0] === 'inv' && batFresh(T, Date.now()) ? T.battery.soc : null, st[1] + (st[2] ? ' ' + st[2] : ''), st[0] === 'on' && city == null ? 'Світло є' : '')}
        ${apt.online && on && sinceHtml(T, st[0], now) ? `<div class="hm-use"><span>Споживання <b>${esc(W(p))}</b></span>${v != null ? `<span>Напруга <b>${nf(v, 0)} В</b></span>` : ''}</div>` : ''}
      </div>`;
    }
    out += SPLIT;
    const warn = warnings(T, now);
    if (warn.length) out += `<h2 class="sec" id="warnH">Увага</h2><div class="box hm-warn">${warn.map(w => `<p>${esc(w)}</p>`).join('')}</div>`;   // усе нижче (бойлер, кімнати, попередження) — у самому низу вкладки
    /* бойлер */
    if (boil) {
      const p = watts(boil), onb = boil.v.switch_1 === true || boil.v.switch === true;
      const st = !boil.online ? 'немає зв\'язку' : !onb ? 'вимкнено' : p != null && p > 5 ? 'гріє · ' + W(p) : T.cmdAt && T.at - T.cmdAt < 90e3 ? 'увімкнено' : 'увімкнено · не гріє';   // v128: дані з першої хвилини після команди — нагрів ще міг не початись
      out += `<h2 class="sec">Бойлер</h2><div class="ilist"><div class="irow" style="--bc:${!boil.online ? 'var(--unk)' : onb && p > 5 ? 'var(--bat)' : onb ? 'var(--on)' : 'var(--unk)'}"><span class="ic">${ICON.boiler}</span><div class="bd"><b>${esc(boil.name)}</b><small>${esc(st)}</small></div>${ctrl && boil.online ? `<button class="sw" role="switch" aria-checked="${onb}" aria-label="Бойлер" data-cmd="switch_1" data-name="${esc(boil.name)}"></button>` : `<div class="hv">${!boil.online ? '—' : onb ? 'Увімк.' : 'Вимк.'}</div>`}</div></div>`;
    }
    /* кімнати */
    const rooms = new Map();
    /* групи за типом (вибір користувача 16.12.2026): спочатку батареї, потім тепла підлога; датчик кімнати — у рядку її батареї (або підлоги) */
    const rname = new Map(), HD = D.filter(d => ['floor', 'trv', 'sensor'].includes(d.type));
    for (const d of HD) { const k = d.roomKey || ''; if (!rname.has(k)) rname.set(k, d.room || 'Інше'); }
    const grpOf = d => d.type !== 'sensor' ? d.type : HD.some(x => x.type === 'trv' && x.roomKey === d.roomKey) ? 'trv' : HD.some(x => x.type === 'floor' && x.roomKey === d.roomKey) ? 'floor' : 'sensor';
    for (const d of HD) { const k = grpOf(d) + '|' + rname.get(d.roomKey || ''); if (!rooms.has(k)) rooms.set(k, []); rooms.get(k).push(d); }
    if (rooms.size) {
      const rowOf = ([rk, ds]) => { const room = rk.slice(rk.indexOf('|') + 1);
        const sen = ds.find(d => d.type === 'sensor'), trv = ds.find(d => d.type === 'trv'), fl = ds.find(d => d.type === 'floor');
        const air = sen ? tC(sen.v.va_temperature ?? sen.v.temp_current) : trv ? tC(trv.v.temp_current) : null;
        const main = air != null ? air : fl ? tC(fl.v.temp_current) : null;
        const parts = [];
        if (fl && !fl.online) parts.push('підлога: немає зв\'язку'); else if (fl) parts.push('підлога ' + (fl.v.switch ? deg(tC(fl.v.temp_current)) + ' → ' + deg(tC(fl.v.temp_set)) : 'вимк.'));
        if (trv && !trv.online) parts.push('радіатор: немає зв\'язку'); else if (trv) parts.push('радіатор ' + (trv.v.switch === false ? 'вимк.' : '→ ' + deg(tC(trv.v.temp_set))));
        if (sen && isNum(sen.v.va_humidity)) parts.push('вологість ' + sen.v.va_humidity + '%');
        const live = [fl, trv, sen].some(d => d && d.online), heat = (fl && fl.online && fl.v.switch) || (trv && trv.online && trv.v.switch !== false);
        const row = `<div class="irow" style="--bc:${heat ? 'var(--bat)' : 'var(--unk)'}"><span class="ic">${trv ? ICON.radiator : fl ? ICON.floor : ICON.sensor}</span><div class="bd"><b>${esc(room)}</b><small>${esc(parts.join(' · '))}</small></div><div class="hv hm-t">${live ? deg(main) : '—'}</div></div>`;
        const cdev = [fl, trv].filter(d => d && d.online);
        if (!ctrl || !cdev.length) return row;
        /* керування кімнатою: розгортається натисканням; температура кроком 1° (підлога) / 0,5° (батарея) */
        const line = d => { const t = tC(d.v.temp_set), st = d.type === 'floor' ? 1 : 0.5, on = d.v.switch !== false;
          const val = x => Math.round(Math.max(5, Math.min(35, x)) * 10) / 10;
          return `<div class="rc"><span class="rc-n">${d.type === 'floor' ? 'Підлога' : 'Радіатор'}</span>
            <span class="step"><button data-cmd="temp_set" data-name="${esc(d.name)}" data-val="${val(t - st)}" aria-label="Холодніше"${t == null ? ' disabled' : ''}>−</button><b>${deg(t)}</b><button data-cmd="temp_set" data-name="${esc(d.name)}" data-val="${val(t + st)}" aria-label="Тепліше"${t == null ? ' disabled' : ''}>+</button></span>
            <button class="sw" role="switch" aria-checked="${on}" aria-label="${d.type === 'floor' ? 'Підлога' : 'Радіатор'} — ${esc(room)}" data-cmd="switch" data-name="${esc(d.name)}"></button></div>`; };
        return `<details class="room"${openRooms.has(rk) ? ' open' : ''} data-room="${esc(rk)}"><summary>${row}</summary><div class="rctl">${cdev.map(line).join('')}</div></details>`;
      };
      for (const [g, title] of [['trv', 'Радіатори'], ['floor', 'Тепла підлога'], ['sensor', 'Датчики']]) {
        const list = [...rooms].filter(([rk]) => rk.startsWith(g + '|'));
        if (list.length) out += `<h2 class="sec">${title}</h2><div class="ilist hm-list">${list.map(rowOf).join('')}</div>`;
      }
    }
    const lows = D.filter(d => isNum(d.v.battery_percentage)).map(d => `${d.room || d.name} ${d.v.battery_percentage}%`);
    out += `<p class="note">Дані Smart Life · ${hm(T.at || Date.now())}${lows.length ? ' · батарейки: ' + esc(lows.join(', ')) : ''}</p>`;
    return out;
  }

  /* демо інвертора й батареї показуємо лише тоді, коли з'являться справжні дані від ESP32 (T.battery) — вигадані числа поруч зі справжніми плутають */
  const SHOW_DEMO = false;
  function html(kind, segs, now, T, fail) {
    const real = realHtml(T, kind, now, fail);
    if (!SHOW_DEMO && !(T && T.battery)) {
      const [top, bottom = ''] = real.split(SPLIT);
      return top + (T && T.success ? '<h2 class="sec">Батарея</h2><div class="box muted hm-pw-soon">ESP32 ще не передав даних батареї. Вони з\'являться самі, щойно плата вийде на зв\'язок.</div>' : '') + bottom;
    }
    const d = T && T.battery ? realBat(T, kind, now) : demo(kind, segs, now);
    /* робота від батареї — скрізь помаранчева: смуга, кільце й напис (v115) */
    /* v121 (Дмитро): під час розряду колір батареї плавно йде від помаранчевого --bat (≥ 90 %) до червоного --off (≤ 10 %); від мережі — як раніше */
    const dead = !d.stale && d.city === false && !(d.load > 0) && !d.batW;   // у квартирі темно: інвертор нічого не віддає
    const col = d.stale ? 'var(--unk)' : dead ? 'var(--off)' : d.batW < 0 || d.onInv ? batMix(d.soc) : d.soc <= 20 ? 'var(--off)' : d.soc <= 50 ? 'var(--bat)' : 'var(--on)';
    const mode = d.stale ? ['Немає зв\'язку з батареєю', 'var(--muted)'] : dead ? [d.soc <= 20 ? 'Батарея розряджена' : 'Інвертор вимкнено', 'var(--offT)'] : { charge: ['Батарея заряджається', 'var(--onT)'], grid: ['Батарея повна', 'var(--onT)'], idle: ['Батарея очікує', 'var(--onT)'], battery: ['Батарея віддає енергію', batMix(d.soc, 'T')] }[d.mode];
    /* час роботи від батареї (з v98): під час розряду — за поточним розрядом; від мережі — скільки протримається квартира за її поточного споживання (ККД інвертора ≈ 90 %) */
    /* час роботи (з v103): енергія в батареї (А·год × В) ÷ скільки бере інвертор — споживання квартири за реле ÷ ККД 0,93 + ≈ 40 Вт
       власних потреб інвертора ≈ 40 Вт (як batDraw у Worker); без даних реле — за розрядом батареї */
    /* перевірка фактом: середня витрата за падінням заряду за останні 45–90 хв (крива soc24, точка раз на 15 хв), лише коли заряд лише падав і впав ≥ 2 % */
    const fact = (() => { if (d.stale || !(d.batW < 0 || d.onInv)) return 0; const p = (d.soc24 || []).filter(x => now - x[0] <= 90 * 6e4); if (p.length < 2) return 0;
      const a = p[0], z = [now, d.soc], h = (z[0] - a[0]) / 36e5; if (h < 0.75 || a[1] - z[1] < 2 || p.some((x, i) => i && x[1] > p[i - 1][1])) return 0;
      return (a[1] - z[1]) / 100 * d.full * d.volt / h; })();
    const useLoad = !d.stale && d.load > 20, draw = useLoad ? d.load / 0.93 + 40 : -d.batW, wh = d.remain * d.volt;
    const fut = Math.max(0, d.load - (d.ecoW || 0)), futDraw = fut / 0.93 + 40;   // без мережі: без того, що вимкне економ-режим
    const onBat = !d.stale && (d.batW < 0 || d.onInv) && draw > 0;
    /* v113: два прогнози — за поточного споживання і «зазвичай» (середня витрата минулих відключень, typ.ah А·год/год) */
    const typH = d.typ ? d.remain / d.typ.ah : 0, typL = typH ? `зазвичай ≈ ${dur(typH)}` : '';
    let eta, rt;
    if (d.stale) { eta = `дані на ${hm(d.at)}`; rt = useLoad ? `без світла — на ≈ ${dur(wh / futDraw)}` : `${nf(d.remain)} з ${nf(d.full, 0)} А·год`; }
    else if (dead) { eta = `лишилось ${nf(d.remain)} з ${nf(d.full, 0)} А·год`; rt = d.soc <= 20 ? 'зарядиться, щойно буде мережа' : 'батарея заряджена, але живлення не йде'; }
    else if (onBat) { eta = typL ? `вистачить ≈ ${dur(wh / draw)} при ${W(useLoad ? d.load : draw)}` : `вистачить ≈ ${dur(wh / draw)}`; rt = typL || `при споживанні ${W(useLoad ? d.load : draw)}`; }
    else if (d.batW > 0) { eta = `до повного ≈ ${dur((d.full - d.remain) * d.volt / d.batW)}`; rt = typL ? `зазвичай без світла ≈ ${dur(typH)}` : useLoad ? `без світла — на ≈ ${dur(wh / futDraw)}` : `${nf(d.remain)} з ${nf(d.full, 0)} А·год`; }
    else if (useLoad && typL) { eta = `без світла ≈ ${dur(wh / futDraw)} при ${W(fut)}`; rt = typL; }
    else { eta = 'заряд не змінюється'; rt = useLoad ? `без світла — на ≈ ${dur(wh / futDraw)}` : `${nf(d.remain)} з ${nf(d.full, 0)} А·год`; }
    const vmin = d.cells.length ? Math.min(...d.cells) : 0, vmax = d.cells.length ? Math.max(...d.cells) : 0, delta = Math.round((vmax - vmin) * 1000);
    const [top, bottom = ''] = real.split(SPLIT);
    const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
    const chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
    return top + `
    <div class="box hm-pw" style="--c:${col}" role="group" aria-label="Батарея">
      <div class="pw-top">
        <div class="pw-ring">${ring(d.soc, col)}<b>${d.soc}%</b></div>
        <div class="pw-txt">${d.demo ? '<span class="demo-tag">Демо</span>' : ''}<b style="color:${mode[1]}">${mode[0]}</b><small>${eta}<br>${rt}</small></div>
      </div>
      ${d.warn && d.warn.length ? `<div class="pw-warn">${d.warn.map(esc).join('<br>')}</div>` : ''}
      ${d.stale ? '' : `<div class="pw-flow"${d.batW < 0 || d.onInv ? ` style="--bat:${col.replace('var(--bat)', 'var(--bat0)')}"` : ''}>${flow(d)}</div>`}
      <details id="batDet"${detOpen ? ' open' : ''}><summary>Докладніше про батарею${chev}</summary>
        <div class="pw-det">
          ${kv('Заряд', nf(d.remain) + ' з ' + nf(d.full, 0) + ' А·год')}${kv('Напруга', nf(d.volt, 2) + ' В')}${kv('Струм', (d.amp > 0 ? '+' : '') + nf(d.amp, 1) + ' А')}${kv('Потужність', (d.batW > 0 ? '+' : d.batW < 0 ? '−' : '') + Math.round(Math.abs(d.batW)) + ' Вт')}${useLoad && (d.batW < 0 || d.onInv) ? kv('Бере інвертор (оцінка)', '≈ ' + Math.round(draw) + ' Вт') : ''}${useLoad && !(d.batW < 0 || d.onInv) ? kv('Прогноз без світла — квартира', '≈ ' + W(fut) + (d.ecoW > 20 ? ', бойлер вимкне економ-режим' : '')) : ''}${d.typ ? kv('Зазвичай без світла', '≈ ' + nf(d.typ.ah) + ' А·год за год') : ''}${fact ? kv('За фактом, остання година', '≈ ' + Math.round(fact) + ' Вт') : ''}${d.temp != null ? kv('Температура', (d.temps && d.temps.length > 1 ? nf(Math.min(...d.temps)) + '…' : '') + nf(d.temp) + ' °C') : ''}${d.cycles != null ? kv('Цикли заряду', d.cycles) : ''}
          <div class="pw-h">Комірки</div>
          <div class="cells">${d.cells.map((v, i) => `<div class="cell${delta <= 30 ? '' : v === vmin ? ' lo' : v === vmax ? ' hi' : ''}"><i style="--h:${Math.max(8, Math.min(100, (v - 3.0) / 0.45 * 100))}%"></i><b>${v.toFixed(3).replace('.', ',')}</b><small>${i + 1}</small></div>`).join('')}</div>
          <div class="cdelta">Різниця між комірками <b style="color:${delta <= 30 ? 'var(--onT)' : delta <= 80 ? 'var(--batT)' : 'var(--offT)'}">${delta} мВ</b> · ${delta <= 30 ? 'збалансовано' : 'BMS вирівнює'}</div>
          ${d.soc24 && d.soc24.length > 1 ? `<div class="pw-h">Заряд за добу</div>${spark(d.soc24, now)}` : ''}
          <p class="pw-n">«+» — батарея заряджається, «−» — віддає енергію. Дані батареї — від її BMS через ESP32${d.demo ? '' : ', оновлено о ' + hm(d.at)}. Мережу й споживання дому видно з реле «Мережа» і «Квартира»: сам інвертор поки не читаємо. Інвертор MUST PV18-3024 VPM (3 кВт, 24 В) · батарея MUST LP16-24100 (LiFePO4 25,6 В 100 А·год, 8 комірок).</p>
        </div>
      </details>
    </div>
    ` + bottom;
  }

  window.SvitloHome = { batMix, warnings, html, demo, parse, realHtml, ind, roomOf };
})();
