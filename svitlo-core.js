/* «Тю і де світло?» — ядро історії: чисті функції без DOM, спільні для svitlo.js і тестів
   (.github/tests/svitlo-core.test.mjs). Подія історії: [t (мс), group ('on'|'off'|'unk'), state].
   Правила, через які раніше ламалась тривалість:
   1) тривалість — від зміни «світло є ↔ немає» до наступної такої зміни (grid↔charging, battery↔off її не переривають);
   2) пропуск у даних позначається подією 'unk' (стан 'gap') — період до нього не продовжується через пропуск;
   3) перший відомий період і період одразу після пропуску — «щонайменше» (точний початок невідомий);
   4) короткий збій даних (стан unknown < 10 хв між однаковими станами) не розриває період. */
(function (root) {
  'use strict';
  /* група за станом секції — як sections_on у бота OkLand */
  const grpOf = (g, st) => st === 'grid' || st === 'charging' ? 'on' : st === 'battery' || st === 'off' ? 'off' : st === 'gap' || st === 'no_data' ? 'unk' : (g || 'unk');

  /* навести лад: числовий час, не з майбутнього, за зростанням, групи заново за станом, без повторів підряд */
  function clean(ev, now) {
    const lim = (now || Date.now()) + 5 * 60e3;
    const a = (ev || []).filter(e => Array.isArray(e) && Number.isFinite(e[0]) && e[0] > 0 && e[0] <= lim)
      .map(e => [e[0], grpOf(e[1], e[2]), String(e[2] || '')]).sort((x, y) => x[0] - y[0]);
    return a.filter((e, i) => i === 0 || e[1] !== a[i - 1][1] || e[2] !== a[i - 1][2]);
  }

  /* періоди за групою: [{s, e (null — триває), g, kind, exact}]
     kind: 'on' | 'battery' | 'off' (якщо в періоді живлення зникало повністю) | 'unk' */
  const BLIP = 10 * 60e3;   // короткий збій даних OkLand ('unknown' на хвилину) не розриває період

  function periods(ev, now) {
    const raw = periodsRaw(ev, now), out = [];
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i];
      if (p.g === 'unk' && p.e != null && p.e - p.s < BLIP && out.length) continue;   // пропустити блім
      const last = out[out.length - 1];
      if (last && last.g === p.g) { last.e = p.e; if (p.kind === 'off') last.kind = 'off'; continue; }   // склеїти той самий стан
      if (last) last.e = p.s;
      out.push({ ...p, exact: !!last && last.g !== 'unk' });   // після довгого пропуску чи на початку записів — «щонайменше»
    }
    return out;
  }

  function periodsRaw(ev, now) {
    const out = [];
    for (const e of clean(ev, now)) {
      const last = out[out.length - 1];
      if (last && last.g === e[1]) { if (e[2] === 'off') last.kind = 'off'; continue; }
      if (last) last.e = e[0];
      out.push({ s: e[0], e: null, g: e[1], kind: e[1] === 'on' ? 'on' : e[1] === 'off' ? (e[2] === 'off' ? 'off' : 'battery') : 'unk', exact: !!last && last.g !== 'unk' });
    }
    return out;
  }

  /* поточний період (для головної картки) */
  function current(ev, now) { const p = periods(ev, now); return p.length ? p[p.length - 1] : null; }

  /* відрізки для графіка в межах [from, to) */
  function segments(ev, from, to, now) {
    const n = now || Date.now();
    return periods(ev, n).map(p => ({ s: Math.max(p.s, from), e: Math.min(p.e == null ? Math.min(n, to) : p.e, to), k: p.kind }))
      .filter(x => x.e > x.s);
  }

  /* статистика за [from, now): години без світла, кількість відключень, найдовше, частка часу зі світлом */
  function stats(ev, from, now) {
    const n = now || Date.now(), segs = segments(ev, from, n, n);
    const off = segs.filter(x => x.k === 'battery' || x.k === 'off'), known = segs.filter(x => x.k !== 'unk');
    const offMs = off.reduce((a, x) => a + x.e - x.s, 0), knownMs = known.reduce((a, x) => a + x.e - x.s, 0);
    return { offMs, count: off.length, longest: off.reduce((a, x) => Math.max(a, x.e - x.s), 0), share: knownMs ? 1 - offMs / knownMs : null };
  }

  /* «Графік проти факту»: planned — відключення за графіком ДТЕК [{s,e}], covered — проміжки, для яких графік збережено [{s,e}].
     Рахуємо лише минулий час [from, now) з відомим станом (без 'unk').
     hitMs — скільки запланованого часу світла справді не було; extraMs — відключення поза графіком (у днях із графіком);
     startShift/endShift — середній зсув (хв) фактичного вимкнення/увімкнення від планового (у межах ±90 хв; + — пізніше). */
  const inter = (A, B) => { const out = []; for (const a of A) for (const b of B) { const s = Math.max(a.s, b.s), e = Math.min(a.e, b.e); if (e > s) out.push({ s, e }); } return out; };
  const sum = A => A.reduce((n, x) => n + x.e - x.s, 0);
  const minus = (A, B) => { let cur = A.map(x => ({ ...x })); for (const b of B) { const nx = []; for (const a of cur) { if (b.e <= a.s || b.s >= a.e) { nx.push(a); continue; } if (b.s > a.s) nx.push({ s: a.s, e: b.s }); if (b.e < a.e) nx.push({ s: b.e, e: a.e }); } cur = nx; } return cur; };
  function vsPlan(ev, planned, covered, from, now) {
    const n = now || Date.now(), W = [{ s: from, e: n }];
    const segs = segments(ev, from, n, n), known = segs.filter(x => x.k !== 'unk');
    const offRaw = segs.filter(x => x.k === 'battery' || x.k === 'off'), off = [];
    for (const x of offRaw) { const l = off[off.length - 1]; if (l && x.s <= l.e) l.e = Math.max(l.e, x.e); else off.push({ s: x.s, e: x.e }); }
    const cov = inter(inter(covered, W), known), plan = inter(inter(planned, W), cov);
    const plannedMs = sum(plan), hitMs = sum(inter(plan, off)), extraMs = sum(minus(inter(off, cov), plan));
    const near = (t, pts) => { let best = null; for (const p of pts) if (Math.abs(p - t) <= 90 * 6e4 && (best == null || Math.abs(p - t) < Math.abs(best - t))) best = p; return best; };
    const offStarts = off.map(x => x.s), offEnds = off.filter(x => x.e < n).map(x => x.e), ss = [], es = [];
    for (const p of planned) {
      if (p.s >= from && p.s < n && cov.some(c => p.s >= c.s && p.s < c.e)) { const t = near(p.s, offStarts); if (t != null) ss.push((t - p.s) / 6e4); }
      if (p.e >= from && p.e < n && cov.some(c => p.e > c.s && p.e <= c.e)) { const t = near(p.e, offEnds); if (t != null) es.push((t - p.e) / 6e4); }
    }
    const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
    return { plannedMs, hitMs, extraMs, match: plannedMs ? hitMs / plannedMs : null, startShift: avg(ss), endShift: avg(es), nStart: ss.length, nEnd: es.length, coveredMs: sum(cov) };
  }

  const api = { grpOf, clean, periods, current, segments, stats, vsPlan };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SvitloCore = api;
})(typeof self !== 'undefined' ? self : this);
