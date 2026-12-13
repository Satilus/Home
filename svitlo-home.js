/* «Тю і де світло?» — вкладка «Дім»: домашній інвертор MUST PV18-3024 VPM (PV1800, 3 кВт / 24 В) і батарея MUST LP16-24100 (LiFePO4 25,6 В 100 А·год).
   Поки ESP32 не підключено — ДЕМО-дані: правдоподібні значення, узгоджені зі станом світла в секції
   (світло є → батарея заряджається від мережі; немає → дім живиться від батареї). Справжні дані прийдуть з Worker (/home). */
(function () {
  'use strict';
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
      grid: gridOn ? load + charge : 0, load, batW, mode: gridOn ? (charge ? 'charge' : 'grid') : 'battery',
      cells, soc24: pts
    };
  }

  const ICON = {
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8l-2 6h4l-8 12 2-9H8z"/></svg>',
    inv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 9c1.3-1.6 2.7-1.6 4 0s2.7 1.6 4 0M8 15h8"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
    bat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="16" height="10" rx="2.5"/><path d="M21 10.5v3"/><path d="M6.5 10v4M9.5 10v4M12.5 10v4"/></svg>'
  };

  function ring(soc, color) {
    const R = 70, C = 2 * Math.PI * R;
    return `<svg class="hm-ring" viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="${R}" class="t"/><circle cx="80" cy="80" r="${R}" class="v" style="stroke:${color};stroke-dasharray:${soc / 100 * C} ${C}"/></svg>`;
  }

  /* потік енергії: Мережа → Інвертор → Дім, Батарея ↕ Інвертор; пунктир біжить у напрямку потоку */
  function flow(d) {
    const node = (cls, ic, name, val) => `<div class="fn ${cls}"><span class="fi">${ic}</span><b>${val}</b><small>${name}</small></div>`;
    const w = v => v >= 1000 ? r1(v / 1000) + ' кВт' : Math.round(v) + ' Вт';
    return `<div class="flow">
      ${node('g' + (d.grid ? '' : ' idle'), ICON.grid, 'Мережа', d.grid ? w(d.grid) : 'немає')}
      <i class="fl h${d.grid ? ' run' : ''}"></i>
      ${node('i', ICON.inv, 'Інвертор', 'MUST')}
      <i class="fl h run"></i>
      ${node('h', ICON.home, 'Дім', w(d.load))}
      <i class="fl v${d.batW ? ' run' : ''}${d.batW > 0 ? ' down' : ''}"></i>
      ${node('b' + (d.batW ? '' : ' idle'), ICON.bat, d.batW > 0 ? 'Заряд' : d.batW < 0 ? 'Розряд' : 'Батарея', d.batW ? w(Math.abs(d.batW)) : '0 Вт')}
    </div>`;
  }

  function spark(pts, now) {
    if (!pts || pts.length < 2) return '';
    const W = 320, H = 64, from = now - 864e5, x = t => (t - from) / 864e5 * W, y = v => H - 4 - v / 100 * (H - 8);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(' ');
    return `<svg class="hm-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line} L${W} ${H} L0 ${H} Z" class="a"/><path d="${line}" class="l"/>
      ${[0.25, 0.5, 0.75].map(q => `<line x1="${q * W}" x2="${q * W}" y1="0" y2="${H}" class="g"/>`).join('')}
    </svg><div class="ax"><span>${hm(from)}</span><span>${hm(from + 432e5)}</span><span>зараз</span></div>`;
  }

  function html(kind, segs, now) {
    const d = demo(kind, segs, now);
    const col = d.soc <= 20 ? 'var(--off)' : d.soc <= 50 ? 'var(--bat)' : 'var(--on)';
    const mode = { charge: ['Заряджається від мережі', 'var(--on)'], grid: ['Від мережі · батарея повна', 'var(--on)'], battery: ['Дім живиться від батареї', 'var(--bat)'] }[d.mode];
    const eta = d.batW < 0 ? `вистачить ≈ ${dur(d.remain * d.volt * 0.9 / -d.batW)}` : d.batW > 0 ? `до повного ≈ ${dur((d.full - d.remain) * d.volt / d.batW)}` : 'заряд не змінюється';
    const vmin = Math.min(...d.cells), vmax = Math.max(...d.cells), delta = Math.round((vmax - vmin) * 1000);
    return `
    <div class="demo-note"><b>Демо</b> Так виглядатиме вкладка, коли ESP32 почне передавати дані з батареї. Числа зараз приблизні й узгоджені зі станом світла в секції.</div>
    <div class="box hm-hero" style="--c:${col}">
      <div class="hm-g">${ring(d.soc, col)}<div class="hm-pct"><b>${d.soc}<span>%</span></b><small>${r1(d.remain)} з ${d.full} А·год</small></div></div>
      <div class="hm-mode" style="color:${mode[1]}">${mode[0]}</div>
      <div class="hm-eta">${eta}</div>
    </div>
    <h2 class="sec">Потік енергії</h2>
    <div class="box">${flow(d)}</div>
    <h2 class="sec">Батарея</h2>
    <div class="ilist hm-list">
      ${[['Напруга', d.volt.toFixed(1) + ' В'], ['Струм', (d.amp > 0 ? '+' : '') + d.amp.toFixed(1) + ' А'], ['Потужність', (d.batW > 0 ? '+' : '') + Math.round(d.batW) + ' Вт'], ['Температура', d.temp + ' °C'], ['Цикли заряду', d.cycles]]
        .map(([k, v]) => `<div class="irow"><div class="bd"><b>${k}</b></div><div class="hv">${v}</div></div>`).join('')}
    </div>
    <p class="note">Знак «+» — батарея заряджається, «−» — віддає енергію.</p>
    <h2 class="sec">Комірки</h2>
    <div class="box">
      <div class="cells">${d.cells.map((v, i) => `<div class="cell${v === vmin ? ' lo' : v === vmax ? ' hi' : ''}"><i style="--h:${Math.max(8, Math.min(100, (v - 3.0) / 0.45 * 100))}%"></i><b>${v.toFixed(3)}</b><small>${i + 1}</small></div>`).join('')}</div>
      <div class="cdelta">Різниця між комірками <b style="color:${delta <= 30 ? 'var(--on)' : delta <= 80 ? 'var(--bat)' : 'var(--off)'}">${delta} мВ</b> · ${delta <= 30 ? 'збалансовано' : 'BMS вирівнює'}</div>
    </div>
    <h2 class="sec">Заряд за добу</h2>
    <div class="box">${spark(d.soc24, now)}</div>
    <p class="note">Інвертор MUST PV18-3024 VPM (3 кВт, 24 В) · батарея MUST LP16-24100 (LiFePO4 25,6 В 100 А·год, 8 комірок). Дані надходитимуть через ESP32 по RS485 або Bluetooth.</p>`;
  }

  window.SvitloHome = { html, demo };
})();
