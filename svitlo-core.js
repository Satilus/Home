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

  const api = { grpOf, clean, periods, current, segments, stats };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SvitloCore = api;
})(typeof self !== 'undefined' ? self : this);
