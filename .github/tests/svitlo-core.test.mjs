// Тести ядра історії «Тю і де світло?» (svitlo-core.js) і щохвилинної перевірки Worker.
// Відтворюють випадки, через які тривалість відключень показувалась неправильно (03.12.2026).
// Запуск: node .github/tests/svitlo-core.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const SC = require('../../svitlo-core.js');
const T = Date.parse('2026-12-03T00:00:00+02:00'), H = 36e5, M = 6e4;
const at = (h, m = 0) => T + h * H + m * M;
let n = 0; const test = (name, fn) => { fn(); n++; console.log('✓', name); };

test('grid↔charging не перериває «світло є»: 14:00–16:38 = 2 год 38 хв', () => {
  const ev = [[at(13, 13), 'off', 'battery'], [at(14, 0), 'on', 'charging'], [at(14, 18), 'on', 'grid'], [at(14, 50), 'on', 'charging'], [at(14, 52), 'on', 'grid'], [at(16, 10), 'on', 'charging'], [at(16, 38), 'off', 'battery']];
  const p = SC.periods(ev, at(17));
  assert.equal(p.length, 3);
  assert.equal(p[1].g, 'on'); assert.equal(p[1].e - p[1].s, 2 * H + 38 * M);
  assert.equal(p[2].e, null); assert.equal(p[2].exact, true);
  assert.equal(p[0].exact, false, 'перший період — «щонайменше»');
});

test('battery→off у межах відключення — одне відключення, позначене «живлення зникло»', () => {
  const p = SC.periods([[at(8), 'off', 'battery'], [at(10), 'off', 'off'], [at(11), 'on', 'grid']], at(12));
  assert.equal(p.length, 2); assert.equal(p[0].kind, 'off'); assert.equal(p[0].e - p[0].s, 3 * H);
});

test('пропуск у даних не розтягує відключення', () => {
  const ev = [[at(7, 49), 'off', 'battery'], [at(11, 1), 'unk', 'gap'], [at(13, 13), 'off', 'battery'], [at(14), 'on', 'grid']];
  const p = SC.periods(ev, at(15));
  assert.deepEqual(p.map(x => x.g), ['off', 'unk', 'off', 'on']);
  assert.equal(p[0].e - p[0].s, 3 * H + 12 * M);
  assert.equal(p[2].exact, false, 'після пропуску — «щонайменше»');
  const st = SC.stats(ev, T, at(15));
  assert.equal(st.offMs, 3 * H + 12 * M + 47 * M); assert.equal(st.count, 2);
});

test('старі записи з неправильною групою виправляються за станом', () => {
  const p = SC.periods([[at(7), 'off', 'battery'], [at(13), 'on', 'battery'], [at(14), 'on', 'charging']], at(15));
  assert.deepEqual(p.map(x => [x.g, x.e && (x.e - x.s) / H]), [['off', 7], ['on', null]]);
});

test('події з майбутнього, нечислові й невпорядковані відкидаються/сортуються', () => {
  const c = SC.clean([[at(10), 'on', 'grid'], ['x', 'off', 'battery'], [at(9), 'off', 'battery'], [at(30), 'off', 'battery']], at(12));
  assert.deepEqual(c.map(e => e[0]), [at(9), at(10)]);
});

test('статистика за сьогодні обрізає відключення, що почалось учора', () => {
  const st = SC.stats([[at(-2), 'off', 'battery'], [at(3), 'on', 'grid']], T, at(6));
  assert.equal(st.offMs, 3 * H); assert.equal(st.count, 1); assert.equal(Math.round(st.share * 100), 50);
});

test('хвилинний збій OkLand (unknown) не розриває відключення', () => {
  const ev = [[at(16, 38), 'off', 'battery'], [at(20, 4), 'unk', 'unknown'], [at(20, 5), 'off', 'battery'], [at(22, 15), 'on', 'charging']];
  const p = SC.periods(ev, at(22, 40));
  assert.deepEqual(p.map(x => x.g), ['off', 'on']);
  assert.equal(p[0].e - p[0].s, 5 * H + 37 * M);
  assert.equal(p[1].exact, true);
  assert.equal(SC.stats(ev, T, at(22, 40)).count, 1);
});

test('довгий пропуск (≥10 хв) лишається «немає даних»', () => {
  const p = SC.periods([[at(10), 'off', 'battery'], [at(11), 'unk', 'gap'], [at(11, 20), 'off', 'battery']], at(12));
  assert.deepEqual(p.map(x => x.g), ['off', 'unk', 'off']); assert.equal(p[2].exact, false);
});

test('збій у момент зміни стану не ламає тривалість', () => {
  const p = SC.periods([[at(8), 'off', 'battery'], [at(9), 'unk', 'unknown'], [at(9, 1), 'on', 'grid']], at(10));
  assert.deepEqual(p.map(x => x.g), ['off', 'on']); assert.equal(p[0].e, at(9, 1));
});

/* ---- Worker: щохвилинна перевірка позначає перерву 'unk' і не скидає історію ---- */
const W = await import('../../cloudflare/svitlo-worker.js');
const kv = new Map();
const env = { SV: { get: async (k, o) => kv.has(k) ? (o && o.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => kv.set(k, v) } };
let api;
globalThis.fetch = async () => new Response(JSON.stringify(api));
const mk = (state, since) => ({ success: true, buildings: [{ building: 'id:2', name: 'Будинок 56', sections: [{ id: 2, name: 'Секція 3', state }] }], inverters: { buildings: [{ building: 'id:2', sections: [{ id: 2, inverters: [{ name: 'Інвертор 3.3', state, has_power: state !== 'battery', since }, { name: 'Інвертор опалення + вода', state: 'charging', has_power: true, since: null }] }] }] } });

await (async () => {
  api = mk('battery', new Date(at(7, 49)).toISOString()); await W.tick(env, at(8));
  api = mk('battery', new Date(at(7, 49)).toISOString()); await W.tick(env, at(8, 1));
  api = mk('grid', null); await W.tick(env, at(13, 30));            // перерва 5,5 год
  const ev = JSON.parse(kv.get('state')).events['2'];
  test('Worker: перерва в перевірках позначена «немає даних»', () => {
    assert.deepEqual(ev.map(e => e[1]), ['off', 'unk', 'on']);
    assert.equal(ev[0][0], at(7, 49), 'час початку — від інвертора');
    assert.ok(ev[1][0] > at(8) && ev[1][0] <= at(8, 2));
  });
  api = mk('battery', new Date(at(13, 40)).toISOString());
  await W.tick(env, at(13, 41));
  test('Worker: секція battery (а «опалення + вода» в charging) → «немає світла», час — від інвертора в тому ж стані', () => {
    const e = JSON.parse(kv.get('state')).events['2'].at(-1);
    assert.deepEqual([e[0], e[1], e[2]], [at(13, 40), 'off', 'battery']);
  });
  /* інші секції ЖК не пишуть історію (інакше вичерпується ліміт записів KV і пуші зупиняються) */
  const two = st => { const a = mk(st, null); a.buildings[0].sections.push({ id: 9, name: 'Секція 9', state: st === 'grid' ? 'battery' : 'grid' }); a.inverters.buildings[0].sections.push({ id: 9, inverters: [{ name: 'Інвертор 9.9', state: 'grid', has_power: true, since: null }] }); return a; };
  let puts = 0; const put0 = env.SV.put; env.SV.put = async (k, v) => { puts++; return put0(k, v); };
  api = two('battery'); await W.tick(env, at(13, 42));
  puts = 0;
  for (let i = 0; i < 5; i++) { api = two(i % 2 ? 'grid' : 'battery'); api.buildings[0].sections[0].state = 'battery'; api.inverters.buildings[0].sections[0].inverters[0].state = 'battery'; await W.tick(env, at(13, 43 + i)); }
  test('Worker: зміни в чужих секціях не пишуть у KV щохвилини', () => {
    assert.equal(JSON.parse(kv.get('state')).events['9'], undefined);
    assert.ok(puts <= 1, 'лише планова позначка «перевірено» раз на 5 хв');
  });
  /* заряд АКБ (grid↔charging) при наявному світлі не пише історію */
  api = mk('grid', null); await W.tick(env, at(14));
  const n0 = JSON.parse(kv.get('state')).events['2'].length; puts = 0;
  api = mk('charging', null); await W.tick(env, at(14, 1)); api = mk('grid', null); await W.tick(env, at(14, 2));
  test('Worker: grid↔charging не пише в KV і не додає подій', () => { assert.equal(puts, 0); assert.equal(JSON.parse(kv.get('state')).events['2'].length, n0); });
  /* історія графіків ДТЕК: запис лише при зміні, неопублікований графік не затирає збережений */
  { const d = new Date(Date.now()).toISOString().slice(0, 10) + 'T00:00:00+02:00';
    const sch = st => ({ today: { date: d, status: st, slots: [{ start: 360, end: 720, type: 'Definite' }, { start: 720, end: 900, type: 'NotPlanned' }] } });
    puts = 0; const a = await W.saveDtek(env, sch('ScheduleApplies')), b = await W.saveDtek(env, sch('ScheduleApplies')), c = await W.saveDtek(env, { today: { date: d, status: 'WaitingForSchedule', slots: [] } });
    test('Worker: графік ДТЕК пишеться лише при зміні', () => { assert.equal(a, true); assert.equal(b, false); assert.equal(c, false); assert.equal(puts, 1); assert.deepEqual(JSON.parse(kv.get('dtekHist'))[d.slice(0, 10)].o, [[360, 720]]); }); }
  /* «Графік проти факту» */
  { const H = 36e5, d0 = Date.UTC(2026, 11, 9), e = [[d0, 'on', 'grid'], [d0 + 6 * H + 20 * 6e4, 'off', 'battery'], [d0 + 12 * H + 40 * 6e4, 'on', 'grid'], [d0 + 20 * H, 'off', 'battery'], [d0 + 21 * H, 'on', 'grid']];
    const r = SC.vsPlan(e, [{ s: d0 + 6 * H, e: d0 + 12 * H }], [{ s: d0, e: d0 + 24 * H }], d0, d0 + 24 * H);
    test('vsPlan: збіг, поза графіком, зсув', () => { assert.equal(r.hitMs, 340 * 6e4); assert.equal(r.extraMs, 100 * 6e4); assert.equal(r.startShift, 20); assert.equal(r.endShift, 40); }); }
  env.SV.put = async () => { throw new Error('KV put() limit exceeded for the day.'); };
  test('Worker: збій запису KV не ламає перевірку', async () => { const r = await W.tick(env, at(13, 55)); assert.ok(!r.error); });
  env.SV.put = put0;
})();

// Підпис Tuya — приклад з офіційної документації (developer.tuya.com, «Sign requests for Cloud Authorization»)
{
  const { tuyaSign } = await import('../../cloudflare/svitlo-worker.js');
  const base = { id: '1KAD46OrT9HafiKdsXeg', secret: '4OHBOnWOqaEC1mWXOpVL3yV50s0qGSRC', t: '1588925778000', nonce: '5138cc3a9033d69856923fd07b491173', headers: 'area_id:29a33e8796834b1efa6\ncall_id:8afdb70ab2ed11eb85290242ac130003\n' };
  assert.equal(await tuyaSign({ ...base, url: '/v1.0/token?grant_type=1' }), '9E48A3E93B302EEECC803C7241985D0A34EB944F40FB573C7B5C2A82158AF13E');
  assert.equal(await tuyaSign({ ...base, token: '3f4eda2bdec17232f67c0b188af3eec1', url: '/v2.0/apps/schema/users?page_size=50&page_no=1' }), 'AE4481C692AA80B25F3A7E12C3A5FD9BBF6251539DD78E565A1A72A508A88784');
  n++; console.log('✓ підпис Tuya збігається з прикладом документації');
}

{
  const { scaleOf, tuyaShape } = await import('../../cloudflare/svitlo-worker.js');
  const sc = scaleOf({ status: [{ code: 'temp_set', type: 'Integer', values: '{"unit":"℃","min":50,"max":350,"scale":1,"step":5}' }, { code: 'switch', type: 'Boolean', values: '{}' }, { code: 'cur_power', type: 'Integer', values: '{"unit":"W","scale":1}' }] });
  const d = tuyaShape({ id: 'secret-id', local_key: 'k', ip: '1.2.3.4', name: 'Батарея спальня', category: 'wk', online: true, status: [{ code: 'temp_set', value: 220 }, { code: 'switch', value: true }, { code: 'cur_power', value: 14642 }] }, sc);
  assert.equal(d.v.temp_set, 22); assert.equal(d.u.temp_set, '℃'); assert.equal(d.v.switch, true); assert.equal(d.v.cur_power, 1464.2);
  assert.ok(!('id' in d) && !('local_key' in d) && !('ip' in d), 'id, ключ та IP назовні не віддаються');
  { const sb = scaleOf({ status: [{ code: 'fault', type: 'Bitmap', values: '{"label":["low_battery","e2"],"maxlen":2}' }] }); assert.deepEqual(tuyaShape({ status: [{ code: 'fault', value: 1 }] }, sb).v.fault_labels, ['low_battery']); }
  n++; console.log('✓ Tuya: множники з опису пристрою, без id/ключів у відповіді');
}

// Квартира (Tuya): джерело живлення лише за реле, пуші при зміні, нагадування про бойлер, пристрої не на зв'язку
{
  const { homeTick, homeSrc } = await import('../../cloudflare/svitlo-worker.js');
  const kv = {}; const env = { SV: { get: async (k) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const dev = (name, v, extra = {}) => ({ name, cat: 'cz', online: true, v, u: { cur_voltage: 'V', cur_power: 'W' }, ...extra });
  const apt = (on, p = 200) => dev('Квартира', { switch_1: true, cur_voltage: on ? 220 : 0, cur_power: p });
  const net = on => dev('Мережа', { switch_1: true, cur_voltage: on ? 221 : 0 });
  const boil = p => dev('Бойлер', { switch_1: true, cur_power: p });
  assert.equal(homeSrc([apt(true)]), 'on', 'без реле «Мережа» — просто «світло є»');
  assert.equal(homeSrc([apt(true), net(false)]), 'inv');
  assert.equal(homeSrc([apt(false), net(false)]), 'none');
  /* лічильник «Мережа» (zndb): напруга в raw phase_a (base64, байти 0–1 = В × 10); назва може бути «Лічильник Мережа» */
  const ph = volt => Buffer.from([volt * 10 >> 8, volt * 10 & 255, 0, 0, 0, 0, 0, 0]).toString('base64');
  const meter = (v, name = 'Лічильник Мережа') => ({ name, cat: 'zndb', online: true, v: { phase_a: ph(v) }, u: {} });
  assert.equal(homeSrc([apt(true), meter(230)]), 'grid', 'лічильник з напругою — мережа');
  assert.equal(homeSrc([apt(true), meter(0)]), 'inv', 'лічильник без напруги — інвертор');
  assert.equal(homeSrc([apt(true), meter(231, 'Мережа')]), 'grid');
  assert.equal(homeSrc([apt(true), { name: 'Мережа', cat: 'zndb', online: true, v: { forward_energy_total: 5 }, u: {} }]), 'on', 'напруга невідома — не вгадувати інвертор');
  const T0 = Date.parse('2026-12-16T10:00:00+02:00');
  let r = await homeTick(env, T0, [apt(true), net(true), boil(0)]);
  assert.equal(r.src, 'grid'); assert.equal(r.msgs.length, 0, 'перший запуск — без пуша');
  r = await homeTick(env, T0 + 3 * M, [apt(true), net(false), boil(1900)]);
  assert.equal(r.src, 'grid'); assert.equal(r.msgs.length, 0, 'перший замір без мережі — ще чекаємо підтвердження');
  r = await homeTick(env, T0 + 6 * M, [apt(true), net(false), boil(1900)]);
  assert.equal(r.src, 'inv'); assert.deepEqual(r.msgs.map(x => x.tag), ['home-src'], 'про бойлер — у тому ж пуші');
  assert.equal(r.msgs[0].title, '🟡 Тю, світло зникло'); assert.equal(r.msgs[0].body, 'Тримаємось на інверторі, квартира бере 200 Вт.\n♨️ Бойлер гріє від інвертора (1,9 кВт) — батарея сяде швидше ⚠️');
  assert.equal(JSON.parse(kv.home).srcAt, T0 + 3 * M, 'час зміни — від першого заміру');
  r = await homeTick(env, T0 + 9 * M, [apt(true), net(false), boil(1900)]);
  assert.equal(r.msgs.length, 0, 'без змін — тиша, бойлер нагадує лише раз');
  const kvBefore = kv.home; await homeTick(env, T0 + 12 * M, [apt(true), net(false), boil(1900)]); assert.equal(kv.home, kvBefore, 'без змін — без запису в KV');
  r = await homeTick(env, T0 + 15 * M, [apt(true), net(true), boil(0)]); assert.equal(r.msgs.length, 0);
  r = await homeTick(env, T0 + 18 * M, [apt(true), net(true), boil(0)]);
  assert.equal(r.msgs[0].title, '🟢 Тю, світло є!'); assert.equal(r.msgs[0].body, 'Мережа повернулась після 12 хв.\n♨️ Водичка в бойлері вже гаряча 🛁');
  assert.deepEqual(JSON.parse(kv.home).ev.map(e => e.src), ['grid', 'inv', 'grid'], 'журнал змін джерела для диригента');
  const offB = { ...boil(0), online: false };
  r = await homeTick(env, T0 + 21 * M, [apt(true), net(true), offB]); assert.equal(r.msgs.length, 0);
  r = await homeTick(env, T0 + 33 * M, [apt(true), net(true), offB]); assert.equal(r.msgs[0].tag.startsWith('home-off'), true, 'не на зв\'язку понад 10 хв');
  n++; console.log('✓ Квартира: пуші лише за реле, нагадування про бойлер, пристрій не на зв\'язку, KV лише при змінах');
}

// «Диригент» (v104): журнал змін джерела квартири й відключення з прогнозом часу роботи від батареї
{
  const { runLog } = await import('../../cloudflare/svitlo-worker.js');
  const T0 = Date.parse('2026-12-19T10:00:00+02:00'), H = {};
  const bat = (t, soc, rem, a) => ({ at: t, soc, rem, v: 26, a, w: Math.round(26 * a) });
  const apt = p => ({ name: 'Квартира', v: { cur_power: p } });
  runLog(H, 'grid', 'inv', T0, bat(T0 - 6e4, 80, 80, -10), apt(234));
  assert.equal(H.run.predH, Math.round(80 * 26 / (234 / 0.93 + 40) * 100) / 100, 'прогноз — тією ж формулою, що й картка (за споживанням квартири)');
  assert.equal(H.run.s0.soc, 80);
  runLog(H, 'inv', 'grid', T0 + 2 * 36e5, bat(T0 + 2 * 36e5, 62, 62, 5), apt(300));
  assert.equal(H.run, undefined); assert.equal(H.runs.length, 1); assert.equal(H.runs[0].s1.soc, 62); assert.equal(H.runs[0].to, 'grid');
  runLog(H, 'grid', 'inv', T0 + 5 * 36e5, bat(T0 - 36e5, 60, 60, 0), apt(0));
  assert.equal(H.run.s0, null, 'застарілі дані батареї — без знімка'); assert.equal(H.run.predH, null);
  runLog(H, 'inv', 'inv', T0 + 6 * 36e5, null, null); assert.ok(H.run, 'без зміни джерела — відключення триває');
  n++; console.log('✓ Диригент: відключення з прогнозом і фактичним зарядом');
}

// Квартира: лічильник «Мережа» (до АВР) зникає зі зв'язку разом з містом; збої лічильника не дають хибних пушів
{
  const { homeTick, homeSrc, widgetShape } = await import('../../cloudflare/svitlo-worker.js');
  const kv = {}; const env = { SV: { get: async (k) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const dev = (name, v, extra = {}) => ({ name, cat: 'cz', online: true, v, u: { cur_voltage: 'V', cur_power: 'W' }, ...extra });
  const apt = (on = true) => dev('Квартира', { switch_1: true, cur_voltage: on ? 220 : 0, cur_power: 300 });
  const net = (v = 221, online = true) => dev('Мережа', { cur_voltage: v }, { online });
  const unknown = { name: 'Мережа', cat: 'zndb', online: true, v: { forward_energy_total: 5 }, u: {} };
  assert.equal(homeSrc([apt(), net(221, false)]), 'inv', 'лічильник не на зв\'язку, квартира живиться — інвертор');
  assert.equal(homeSrc([apt(false), net(221, false)]), 'none');
  const T0 = Date.parse('2026-12-16T10:00:00+02:00'); let r;
  await homeTick(env, T0, [apt(), net()]);
  r = await homeTick(env, T0 + 3 * M, [apt(), net(221, false)]); assert.equal(r.msgs.length, 0);
  r = await homeTick(env, T0 + 6 * M, [apt(), net()]); assert.equal(r.msgs.length, 0, 'лічильник на хвилину зник з Wi-Fi — без пуша');
  r = await homeTick(env, T0 + 9 * M, [apt(), unknown]); r = await homeTick(env, T0 + 12 * M, [apt(), unknown]);
  assert.equal(r.msgs.length, 0, 'напруга невідома — не «світло повернулось»'); assert.equal(r.src, 'grid');
  r = await homeTick(env, T0 + 15 * M, [apt(), net()]); assert.equal(r.msgs.length, 0);
  assert.equal(JSON.parse(kv.home).srcAt, T0, '«вже …» не збивається');
  assert.equal(widgetShape([apt(), unknown], JSON.parse(kv.home)).since, T0, 'віджет: «вже …» від справжньої зміни');
  r = await homeTick(env, T0 + 18 * M, [apt(), net(221, false)]); r = await homeTick(env, T0 + 21 * M, [apt(), net(221, false)]);
  assert.equal(r.msgs[0].title, '🟡 Тю, світло зникло', 'справжнє відключення — пуш після другого заміру');
  r = await homeTick(env, T0 + 40 * M, [apt(), net(221, false)]); assert.equal(r.msgs.length, 0, 'лічильник без міста — без пуша «не на зв\'язку»');
  n++; console.log('✓ Квартира: лічильник не на зв\'язку = інвертор, підтвердження двома замірами, без хибного «світло є»');
}

// Економ-режим пам'ятає стан до переходу: вимкнена до відключення підлога з поверненням мережі лишається вимкненою
{
  const { homeTick } = await import('../../cloudflare/svitlo-worker.js');
  const kv = { home: JSON.stringify({ eco: true }) }; const env = { SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const calls = []; const cmd = async (e, d, code, value) => { calls.push(d.name + ':' + value); };
  const dv = (name, cat, v) => ({ name, cat, online: true, v, u: { cur_voltage: 'V' } });
  const devs = city => [dv('Квартира', 'cz', { switch_1: true, cur_voltage: 220, cur_power: 300 }), dv('Мережа', 'cz', { cur_voltage: city ? 220 : 0 }),
    dv('Бойлер', 'cz', { switch_1: true, cur_power: 0 }), dv('Підлога ванна', 'wk', { switch: true }), dv('Підлога кухня', 'wk', { switch: false })];
  const T0 = Date.parse('2026-12-16T10:00:00+02:00');
  await homeTick(env, T0, devs(true), cmd);
  await homeTick(env, T0 + 2 * M, devs(false), cmd);
  assert.deepEqual(calls, [], 'один замір — ще нічого не вимикаємо');
  await homeTick(env, T0 + 5 * M, devs(false), cmd);
  assert.deepEqual(calls, ['Бойлер:false', 'Підлога ванна:false'], 'вимикаємо лише увімкнене');
  calls.length = 0;
  await homeTick(env, T0 + 60 * M, devs(true), cmd);
  await homeTick(env, T0 + 63 * M, devs(true), cmd);
  assert.deepEqual(calls, ['Бойлер:true', 'Підлога ванна:true'], 'вмикаємо назад лише те, що вимикали; «Підлога кухня» лишається вимкненою');
  { const kv2 = { home: JSON.stringify({ eco: true, src: 'grid', srcAt: T0 }) }; const env2 = { SV: { get: async k => kv2[k] ? JSON.parse(kv2[k]) : null, put: async (k, v) => { kv2[k] = v; } } };
    await homeTick(env2, T0 + 2 * M, devs(false), async () => {});
    const r = await homeTick(env2, T0 + 5 * M, devs(false), async () => {});
    assert.equal(r.msgs.length, 1, 'економ-режим — у тому ж пуші, без окремого');
    assert.equal(r.msgs[0].body, 'Тримаємось на інверторі, квартира бере 300 Вт.\n♨️ Бойлер відпочиває 😴\n🌿 Підлога ванна теж відпочиває 😴'); }
  { const { widgetShape } = await import('../../cloudflare/svitlo-worker.js');
    const w = widgetShape(devs(false), { src: 'inv', srcAt: T0, ecoOff: ['Бойлер'] });
    assert.equal(w.src, 'inv'); assert.equal(w.since, T0); assert.equal(w.w, 300); assert.equal(w.boiler.eco, true); assert.equal(w.boiler.line, 'Бойлер відпочиває 😴'); assert.equal(w.battery, null);
    assert.equal(widgetShape(devs(true), { src: 'inv', srcAt: T0 }).since, null, 'стан ще не збережено — без «вже …»'); }
  n++; console.log('✓ Економ-режим: повертає лише те, що сам вимкнув');
}

// Безпека: квартира, підписки й службові адреси — лише з ключем; неправильний ключ швидко вичерпує ліміт спроб
{
  const { default: Wk } = await import('../../cloudflare/svitlo-worker.js');
  const kv = { push: JSON.stringify({ subs: [] }) }; const counts = new Map();
  const KEYRL = { limit: async ({ key, delta = 1 }) => { const c = counts.get(key) || 0; if (c >= 30) return { success: false }; counts.set(key, c + delta); return { success: true }; } };
  const env = { CTRL_KEY: 'correct-long-key-1234567890', TUYA_ID: 'x', TUYA_SECRET: 'y', KEYRL, SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const ctx = { waitUntil() {} };
  const call = (method, path, ip, key, body) => Wk.fetch(new Request('https://w.test' + path, { method, headers: { 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', ...(key ? { 'X-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  const goodSub = { sub: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }, sec: 2, low: 0 };
  for (const [m, pth, b] of [['GET', '/tuya'], ['GET', '/home/cfg'], ['POST', '/home/cfg', { eco: true }], ['POST', '/tuya/cmd', { check: true }], ['POST', '/subscribe', goodSub], ['GET', '/subs'], ['GET', '/pushlog'], ['GET', '/home/widget']]) {
    const r = await call(m, pth, '1.1.1.' + pth.length, '', b); assert.equal(r.status, 403, m + ' ' + pth + ' без ключа');
    assert.equal((await r.json()).locked, true);
  }
  assert.equal(JSON.parse(kv.push).subs.length, 0, 'чужа підписка не збереглась');
  assert.equal((await call('POST', '/subscribe', '2.2.2.2', env.CTRL_KEY, goodSub)).status, 200);
  assert.equal(JSON.parse(kv.push).subs.length, 1, 'з ключем підписка зберігається');
  assert.equal((await call('GET', '/subs', '2.2.2.2', env.CTRL_KEY)).status, 200);
  assert.equal((await call('POST', '/tuya/cmd', '2.2.2.2', env.CTRL_KEY, { check: true })).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/tuya/cmd', '6.6.6.6', 'guess' + i, { check: true })).status, 403);
  assert.equal((await call('POST', '/tuya/cmd', '6.6.6.6', env.CTRL_KEY, { check: true })).status, 429, 'після 3 невдалих спроб — пауза навіть для правильного ключа');
  assert.equal((await call('POST', '/tuya/cmd', '2.2.2.2', env.CTRL_KEY, { check: true })).status, 200, 'інша IP не страждає');
  n++; console.log('✓ Безпека: квартира й підписки лише з ключем, ліміт спроб вгадування');
}

{ /* домашня батарея від ESP32: лише з ESP_KEY, ключ ESP не відкриває квартиру, KV — не частіше разу на 5 хв */
  const { batShape, batWarn, widgetShape } = await import('../../cloudflare/svitlo-worker.js');
  const Wk = (await import('../../cloudflare/svitlo-worker.js')).default;
  const kv = {}; let puts = 0;
  const env = { CTRL_KEY: 'correct-long-key-1234567890', ESP_KEY: 'esp-only-key-0987654321', SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; puts++; } } };
  const call = (method, path, key, body) => Wk.fetch(new Request('https://w.test' + path, { method, headers: { 'CF-Connecting-IP': '9.9.9.' + (key || '').length, 'Content-Type': 'application/json', ...(key ? { 'X-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  const real = { v: 27.381, a: 2.56, rem: 89.54, full: 100, cyc: 153, cells: [3.43, 3.42, 3.41, 3.42, 3.43, 3.41, 3.42, 3.42], t: [16.4, 14.2, 13.8], st: '00020800000000000000000300000000040000000006800000' };
  assert.equal((await call('POST', '/home/bat', '', real)).status, 403, 'без ключа — ні');
  assert.equal((await call('POST', '/home/bat', env.CTRL_KEY, real)).status, 403, 'ключ керування для ESP не підходить');
  assert.equal((await call('POST', '/home/cfg', env.ESP_KEY, { eco: true })).status, 403, 'ключ ESP не відкриває квартиру');
  assert.equal((await call('POST', '/home/bat', env.ESP_KEY, { v: 'x' })).status, 400, 'сміття відкидається');
  assert.equal((await call('POST', '/home/bat', env.ESP_KEY, real)).status, 200);
  assert.equal((await call('POST', '/home/bat', env.ESP_KEY, real)).status, 200);
  assert.equal(puts, 1, 'два знімки поспіль — один запис у KV');
  const b = JSON.parse(kv.bat);
  assert.equal(b.soc, 90); assert.equal(b.w, 70); assert.equal(b.cells.length, 8); assert.deepEqual(b.warn, []); assert.equal(b.soc24.length, 1);
  assert.deepEqual(batWarn('00020800000200000000000300010000'), ['Комірка 3: напруга вище норми', 'Датчик температури 2: нижче норми']);
  assert.equal(batShape({ v: 99, a: 1, rem: 1, full: 1 }), null, 'неможлива напруга');
  const now = Date.now();
  assert.equal(widgetShape([], {}, { soc: 77, at: now - 60e3 }, now).battery, 77, 'віджет бере свіжий заряд');
  assert.equal(widgetShape([], {}, { soc: 77, at: now - 20 * 60e3 }, now).battery, null, 'застарілий заряд віджет не показує');
  n++; console.log('✓ Батарея: ESP32 пише лише з ESP_KEY, дані перевіряються, KV не частіше разу на 5 хв');
}
{ /* картка «Інвертор і батарея» на справжніх даних: без «Демо», з комірками; без даних — підказка */
  globalThis.window = globalThis.window || {}; require('../../svitlo-home.js');
  const now = Date.now(), bat = { at: now - 30e3, v: 27.38, a: 2.5, w: 68, soc: 90, rem: 89.6, full: 100, cyc: 153, cells: [3.4, 3.41, 3.42, 3.4, 3.41, 3.42, 3.4, 3.41], temps: [13, 16], warn: [], soc24: [[now - 36e5, 85], [now - 18e5, 88]] };
  const apt = { name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 230, cur_power: 400, switch_1: true }, u: { cur_voltage: 'V' } };
  const h = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: bat });
  assert.ok(h.includes('Батарея заряджається') && !h.includes('Інвертор і батарея') && h.includes('src-g') && h.includes('90%') && !h.includes('>Демо<') && h.includes('3,420'), 'справжні дані без позначки «Демо»');
  const old = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: { ...bat, at: now - 30 * 60e3 } });
  assert.ok(old.includes("Немає зв'язку з батареєю"), 'застарілі дані позначено');
  assert.ok(window.SvitloHome.html('on', [], now, { success: true, devices: [apt] }).includes('hm-pw-soon'), 'без ESP32 — підказка');
  n++; console.log('✓ «Дім»: картка батареї зі справжніх даних ESP32');
}

{ /* швидкий пуш: батарея (ESP32) підтверджує зміну з першого заміру; без неї — як раніше, два заміри */
  const { homeTick, batAgrees, batFlip } = await import('../../cloudflare/svitlo-worker.js');
  const T0 = Date.parse('2026-12-10T12:00:00+02:00');
  const dv = (city) => [{ name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 2280, switch_1: true, cur_power: 300 }, u: {} }, { name: 'Мережа', cat: 'zndb', online: true, v: { cur_voltage: city ? 2290 : 0 }, u: {} }];
  const mkEnv = () => { const kv = { home: JSON.stringify({ src: 'grid', srcAt: T0 - 36e5 }), push: JSON.stringify({ subs: [] }) }; return { kv, env: { SV: { get: async (k, o) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } } }; };
  const a = mkEnv(); await homeTick(a.env, T0, dv(false), async () => {}, { at: T0 - 20e3, a: -12 });
  assert.equal(JSON.parse(a.kv.home).src, 'inv', 'батарея розряджається — зміна з першого заміру');
  const b = mkEnv(); await homeTick(b.env, T0, dv(false), async () => {}, { at: T0 - 20e3, a: 2.5 });
  assert.equal(JSON.parse(b.kv.home).src, 'grid', 'батарея заряджається — реле могло збрехати, чекаємо другого заміру');
  const c = mkEnv(); await homeTick(c.env, T0, dv(false), async () => {}, { at: T0 - 10 * 6e4, a: -12 });
  assert.equal(JSON.parse(c.kv.home).src, 'grid', 'застарілі дані батареї не рахуються');
  await homeTick(c.env, T0 + 18e4, dv(false), async () => {}, null);
  assert.equal(JSON.parse(c.kv.home).src, 'inv', 'без батареї — після двох замірів, як і раніше');
  assert.ok(batAgrees('grid', { at: T0, a: 0.1 }, T0) && !batAgrees('none', { at: T0, a: -5 }, T0));
  assert.ok(batFlip({ at: T0, a: 2 }, { at: T0 + 6e4, a: -8 }) && batFlip({ at: T0, a: -8 }, { at: T0 + 6e4, a: 1 }) && !batFlip({ at: T0, a: 2 }, { at: T0 + 6e4, a: 1.5 }));
  n++; console.log('✓ Швидкий пуш: розряд батареї підтверджує «світло зникло» з першого заміру реле');
}

{ /* v98: пуш «батарея сідає» — по разу на поріг 30 % і 20 %, лише під час відключення, з прогнозом */
  const { batLowMsg } = await import('../../cloudflare/svitlo-worker.js');
  const bat = (soc, a) => ({ soc, a, v: 25.6, w: Math.round(25.6 * a), rem: soc, full: 100 });
  let r = batLowMsg(bat(29, -12), { src: 'inv' });
  assert.ok(r.msg && /сідає/.test(r.msg.title) && /Лишилось 29 %/.test(r.msg.body) && /вистачить ≈ \d/.test(r.msg.body) && /307 Вт/.test(r.msg.body), r.msg && r.msg.body);
  assert.deepEqual(r.sent, [30]);
  assert.equal(batLowMsg(bat(28, -12), { src: 'inv', batLow: [30] }).msg, null, 'той самий поріг — без повтору');
  r = batLowMsg(bat(19, -12), { src: 'inv', batLow: [30] });
  assert.ok(r.msg && /майже сіла/.test(r.msg.title)); assert.deepEqual(r.sent.sort(), [20, 30]);
  assert.equal(batLowMsg(bat(25, 0.2), { src: 'grid' }).msg, null, 'від мережі — не турбуємо');
  assert.deepEqual(batLowMsg(bat(40, 5), { src: 'grid', batLow: [20, 30] }).sent, [], 'мережа повернулась і заряд піднявся — пороги знову активні');
  r = batLowMsg(bat(15, -12), { src: 'inv' }); assert.ok(/майже сіла/.test(r.msg.title)); assert.deepEqual(r.sent.sort(), [20, 30], 'одразу нижче обох — один пуш');
  n++; console.log('✓ Пуш «батарея сідає»: 30 % і 20 % по одному разу, з прогнозом');
}
{ /* v98: реле без хмари — свіжі виміри ESP32 замінюють Tuya; застарілі не рахуються; без Tuya — замінники; пуш за секунди */
  const { relShape, applyRelay, homeSrc, homeTick } = await import('../../cloudflare/svitlo-worker.js');
  const T0 = Date.parse('2026-12-10T12:00:00+02:00');
  assert.equal(relShape({ net: { v: 'x' } }, T0), null); assert.equal(relShape({ net: { v: 999 } }, T0), null, 'неможлива напруга');
  const rel = relShape({ net: { v: 0 }, apt: { v: 228.4, w: 340 } }, T0);
  const tuya = [{ name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 2280, switch_1: true, cur_power: 100 }, u: {} }, { name: 'Мережа', cat: 'zndb', online: true, v: { cur_voltage: 2290 }, u: {} }, { name: 'Бойлер', cat: 'cz', online: true, v: { switch_1: true, cur_power: 0 }, u: {} }];
  assert.equal(homeSrc(tuya), 'grid'); assert.equal(homeSrc(applyRelay(tuya, rel, T0)), 'inv', 'ESP32 бачить 0 В на мережі — інвертор');
  assert.equal(applyRelay(tuya, rel, T0).find(d => d.name === 'Квартира').v.cur_power, 340);
  assert.equal(homeSrc(applyRelay(tuya, rel, T0 + 3 * 6e4)), 'grid', 'застарілі виміри — знову Tuya');
  assert.equal(homeSrc(applyRelay([], relShape({ net: { v: 230 }, apt: { v: 229 } }, T0), T0)), 'grid', 'Tuya недоступна — замінники з ESP32');
  const silent = tuya.map(d => d.name === 'Мережа' ? { ...d, online: false } : d);
  assert.equal(homeSrc(silent), 'inv', 'лише Tuya: лічильник мовчить — інвертор (як з v88)');
  assert.equal(homeSrc(applyRelay(silent, relShape({ apt: { v: 229, w: 200 } }, T0), T0)), 'on', 'ESP32 пропустив net — невідомо, не відключення');
  { const kv2 = { home: JSON.stringify({ src: 'grid', srcAt: T0 - 36e5 }), push: JSON.stringify({ subs: [] }) }, env2 = { SV: { get: async k => kv2[k] ? JSON.parse(kv2[k]) : null, put: async (k, v) => { kv2[k] = v; } } };
    for (let i = 0; i < 3; i++) await homeTick(env2, T0 + i * 20e3, silent, async () => {}, null, relShape({ apt: { v: 229 } }, T0 + i * 20e3));
    const h2 = JSON.parse(kv2.home); assert.ok(h2.src === 'grid' && !h2.pend, 'без net — жодного хибного «світло зникло»'); }
  const kv = { home: JSON.stringify({ src: 'grid', srcAt: T0 - 36e5 }), push: JSON.stringify({ subs: [] }) }, env = { SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  await homeTick(env, T0, tuya, async () => {}, null, rel); assert.equal(JSON.parse(kv.home).src, 'grid', 'перший замір — чекаємо другого');
  await homeTick(env, T0 + 10e3, tuya, async () => {}, null, relShape({ net: { v: 0 }, apt: { v: 228 } }, T0 + 10e3));
  assert.equal(JSON.parse(kv.home).src, 'inv', 'другий замір ESP32 через 10 с — пуш, не за 3 хв');
  n++; console.log('✓ Реле без хмари: ESP32 замінює Tuya, Tuya — запасна');
}
{ /* v98: збій Tuya записується (видно в /pushlog), а з реле ESP32 перевірка триває */
  const { homeTick, relShape } = await import('../../cloudflare/svitlo-worker.js');
  const T0 = Date.now(), kv = { home: JSON.stringify({ src: 'grid', srcAt: T0 - 36e5 }), push: JSON.stringify({ subs: [] }) };
  const env = { TUYA_ID: 'x', TUYA_SECRET: 'y', SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; }, delete: async () => {} } };
  const realFetch = globalThis.fetch, realCaches = globalThis.caches, err = console.error;
  globalThis.fetch = async () => new Response(JSON.stringify({ success: false, code: 1004, msg: 'sign invalid' }));
  globalThis.caches = { default: { match: async () => null, put: async () => {}, delete: async () => {} } }; console.error = () => {};
  try {
    const r = await homeTick(env, T0, undefined, async () => {}, null, null);
    assert.ok(r.error && /sign invalid/.test(JSON.parse(kv.home).err.m), 'помилку Tuya записано');
    const r2 = await homeTick(env, T0 + 5e3, undefined, async () => {}, null, relShape({ net: { v: 230 }, apt: { v: 229 } }, T0 + 5e3));
    assert.equal(r2.src, 'grid', 'реле ESP32 працюють і без Tuya');
  } finally { globalThis.fetch = realFetch; globalThis.caches = realCaches; console.error = err; }
  n++; console.log('✓ Збій Tuya записано, ESP32 тримає перевірку');
}
{ /* v98: час роботи від батареї на картці за поточного споживання */
  globalThis.window = globalThis.window || {}; require('../../svitlo-home.js');
  const now = Date.now(), bat = { at: now - 30e3, v: 26.5, a: 0.1, w: 3, soc: 80, rem: 80, full: 100, cyc: 1, cells: [3.3, 3.3], temps: [20], warn: [], soc24: [] };
  const apt = { name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 230, cur_power: 400, switch_1: true }, u: { cur_voltage: 'V' } };
  const h = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: bat });
  assert.ok(/без світла — на ≈ 4 год 31 хв/.test(h) && /Прогноз без світла — квартира.*≈ 400 Вт/.test(h), 'від мережі — скільки протримається квартира (÷0,93 + 40 Вт інвертора)');
  const h2 = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: { ...bat, a: -12, w: -318 } });
  assert.ok(/вистачить ≈ 4 год 31 хв/.test(h2) && /при споживанні 400 Вт/.test(h2), 'розряд — за споживанням реле «Квартира»');
  const h3 = window.SvitloHome.html('on', [], now, { success: true, devices: [{ ...apt, v: { ...apt.v, cur_power: 0 } }], battery: { ...bat, a: -12, w: -318 } });
  assert.ok(/при споживанні 318 Вт/.test(h3), 'без даних реле — за розрядом батареї');
  assert.ok(!/hm-netsrc/.test(h + h2), 'напису про лічильник «Мережа» немає');
  const boil = { name: 'Бойлер', cat: 'cz', online: true, v: { switch_1: true, cur_power: 759 }, u: {} };
  const hEco1 = window.SvitloHome.html('on', [], now, { success: true, eco: true, devices: [{ ...apt, v: { ...apt.v, cur_power: 1159 } }, boil], battery: bat });
  assert.ok(/без світла — на ≈ 4 год 31 хв/.test(hEco1) && /≈ 400 Вт, бойлер вимкне економ-режим/.test(hEco1), 'v109: економ-режим вимкне бойлер — його немає в прогнозі');
  const hEco2 = window.SvitloHome.html('on', [], now, { success: true, eco: false, devices: [{ ...apt, v: { ...apt.v, cur_power: 1159 } }, boil], battery: bat });
  assert.ok(/≈ 1,2 кВт/.test(hEco2) && !/бойлер вимкне/.test(hEco2), 'без економ-режиму бойлер лишається в прогнозі');
  /* 19.12 12:10: 87 А·год, квартира 182 Вт, BMS показує лише −22 Вт — рахуємо за квартирою: 87×26,5 ÷ (182/0,93+35) ≈ 10 год */
  const h4 = window.SvitloHome.html('on', [], now, { success: true, devices: [{ ...apt, v: { ...apt.v, cur_power: 182 } }], battery: { ...bat, soc: 87, rem: 87, a: -0.83, w: -22 } });
  assert.ok(/вистачить ≈ 9 год 4\d хв/.test(h4) && /при споживанні 182 Вт/.test(h4), 'малий розряд BMS не роздуває прогноз');
  const h5 = window.SvitloHome.html('on', [], now, { success: true, devices: [{ ...apt, v: { ...apt.v, cur_power: 182 } }], battery: { ...bat, soc: 87, rem: 87, a: -0.83, w: -22, soc24: [[now - 60 * 6e4, 92], [now - 30 * 6e4, 90]] } });
  assert.ok(/За фактом, остання година<\/span><b>≈ 133 Вт/.test(h5) && /Бере інвертор \(оцінка\)<\/span><b>≈ 236 Вт/.test(h5), 'факт за падінням заряду видно поруч з оцінкою');
  const { batDraw } = await import('../../cloudflare/svitlo-worker.js');
  assert.equal(Math.round(batDraw(74, -12)), 120); assert.equal(Math.round(batDraw(0, -300)), 300);
  n++; console.log('✓ Картка: час роботи від батареї');
}

{ /* v100: випадок 19.12 11:52 — лічильник «Мережа» мовчить, ESP32 не передав net, батарея віддає лише 12 Вт при 74 Вт квартири.
     Мережа невідома (решту дає вона), а не «інвертор»; верхня картка й схема кажуть одне й те саме; справжнє відключення ловиться за розрядом */
  const { applyRelay, homeSrc, relShape, cityGuess } = await import('../../cloudflare/svitlo-worker.js');
  const T0 = Date.parse('2026-12-19T11:52:00+02:00');
  const tuya = [{ name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 2200, switch_1: true, cur_power: 74 }, u: {} }, { name: 'Мережа', cat: 'zndb', online: false, v: {}, u: {} }];
  const rel = relShape({ apt: { v: 220, w: 74 } }, T0);
  const small = { at: T0 - 30e3, a: -0.45, w: -12, v: 27 }, big = { at: T0 - 30e3, a: -3.4, w: -92, v: 27 };
  assert.equal(cityGuess(small, 74, T0), null); assert.equal(cityGuess(big, 74, T0), false); assert.equal(cityGuess({ ...small, a: 2, w: 54 }, 74, T0), true);
  assert.equal(homeSrc(applyRelay(tuya, rel, T0, small)), 'on', 'малий розряд — невідомо, без пуша');
  assert.equal(homeSrc(applyRelay(tuya, rel, T0, big)), 'inv', 'розряд покриває квартиру — відключення');
  globalThis.window = globalThis.window || {}; require('../../svitlo-home.js');
  const T = { success: true, relayAt: T0, devices: [{ name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 220, cur_power: 74, switch_1: true }, u: { cur_voltage: 'V' } }, { name: 'Мережа', cat: 'zndb', online: true, v: {}, u: {} }] };
  const bt = b => ({ ...b, soc: 89, rem: 89, full: 100, cyc: 1, cells: [3.3], temps: [20], warn: [], soc24: [] });
  const h = window.SvitloHome.html('on', [], T0, { ...T, battery: bt({ ...small, at: T0 - 30e3 }) });
  assert.ok(!/>Мережа</.test(h.split('hm-pw')[0]), 'верхня картка не каже «Мережа», коли джерело невідоме');
  assert.ok(!/>немає</.test(h) && /АВР<\/b><small>невідомо/.test(h), 'схема не каже «Мережа: немає»');
  const h2 = window.SvitloHome.html('on', [], T0, { ...T, battery: bt({ ...big, at: T0 - 30e3 }) });
  assert.ok(/від інвертора/.test(h2) && />немає</.test(h2) && /від АКБ/.test(h2), 'справжнє відключення — інвертор і там, і там');
  n++; console.log('✓ Мережа невідома: без хибних «Мережа»/«немає», відключення — за розрядом батареї');
}

{ /* v105: Cache API на workers.dev не працює — реле, батарея й знімок Tuya живуть у спільному Durable Object «Mem» */
  const { Mem, memOp, getRel, getBat } = await import('../../cloudflare/svitlo-worker.js');
  const store = new Map(), state = { storage: { put: async o => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); }, get: async k => store.get(k) } };
  let obj = new Mem(state), calls = 0;
  const env = { MEM: { idFromName: n => n, get: () => ({ fetch: (u, init) => { calls++; return obj.fetch(new Request(u, init)); } }) } };
  const t = Date.now(), rel = { at: t, net: { v: 0 }, apt: { v: 228, w: 96 } };
  const r = await memOp(env, { rel, junk: 1 }, ['rel', 'junk', 'bat']);
  assert.deepEqual(r, { rel, bat: null }, 'чужі ключі не пишуться й не читаються');
  obj = new Mem(state);   // інший запуск об'єкта — дані з його сховища
  assert.deepEqual((await getRel(env)).apt, { v: 228, w: 96 }, 'реле, записане одним запитом, бачить інший');
  await memOp(env, { bat: { at: t + 5, soc: 70, a: -5, v: 26.5, w: -132 } });
  assert.equal((await getBat(env)).soc, 70, 'батарея — теж зі спільної пам\'яті');
  assert.equal(calls, 4, 'один запит до об\'єкта на операцію');
  assert.deepEqual(await memOp({}, { rel }, ['rel']), {}, 'без прив\'язки MEM — тихо нічого');
  n++; console.log('✓ Спільна пам\'ять Mem: реле й батарея видно між запитами');
}

{ /* v107: стан квартири й секцій живе в Mem — у KV не пишеться (безплатний KV — 1000 записів на добу) */
  const { Mem, homeTick, getJ } = await import('../../cloudflare/svitlo-worker.js');
  const store = new Map(), state = { storage: { put: async o => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); }, get: async k => store.get(k) } };
  const obj = new Mem(state), kv = { home: JSON.stringify({ eco: true, src: 'grid', srcAt: 1 }), push: JSON.stringify({ subs: [] }) }; let puts = 0;
  const env = { MEM: { idFromName: n => n, get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) }, SV: { get: async (k, o) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { puts++; kv[k] = v; } } };
  const now = Date.now(), devs = [{ name: 'Квартира', cat: 'cz', online: true, v: { switch_1: true, cur_voltage: 220, cur_power: 90 }, u: {} }, { name: 'Мережа', cat: 'zndb', online: true, v: { cur_voltage: 0 }, u: {} }, { name: 'Датчик', cat: 'wsdcg', online: false, v: {}, u: {} }];
  await homeTick(env, now, devs, async () => {}, null, null); await homeTick(env, now + 18e4, devs, async () => {}, null, null);
  assert.equal(puts, 0, 'жодного запису в KV');
  assert.equal((await getJ(env, 'H')).src, 'inv', 'перший стан узято з KV, далі — у Mem');
  n++; console.log('✓ Стан квартири — у Mem, KV не витрачається');
}

test('«Дім»: підлога й батарея однієї кімнати групуються попри відмінки й прийменники', () => {
  globalThis.window = globalThis.window || {}; require('../../svitlo-home.js'); const P = n => window.SvitloHome.parse({ name: n, v: {}, cat: '' });
  const ds = ['Підлога ванна', 'Батарея у ванній', 'Тепла підлога у ванній кімнаті', 'Радіатор на кухні', 'Підлога кухня'].map(P);
  assert.deepEqual(ds.map(d => d.type), ['floor', 'trv', 'floor', 'trv', 'floor']);
  assert.equal(new Set(ds.slice(0, 3).map(d => d.roomKey)).size, 1); assert.equal(ds[1].room, 'Ванна');
  assert.equal(ds[3].roomKey, ds[4].roomKey); assert.notEqual(ds[0].roomKey, ds[3].roomKey);
  const mk = (name, cat, v) => ({ name, cat, online: true, v, u: {} });
  const h = window.SvitloHome.realHtml({ success: true, devices: [mk('Підлога Кухня', 'wk', { switch: false }), mk('Батарея Кухня вітальня', 'wkf', { switch: true, temp_set: 16 }), mk('Датчик Кухня вітальня', 'wsdcg', { va_temperature: 21 })] }, 'on');
  assert.ok(h.indexOf('>Радіатори<') > -1 && h.indexOf('>Радіатори<') < h.indexOf('>Тепла підлога<'), 'спершу радіатори, потім підлога');
  assert.ok(!h.includes('>Датчики<'), 'датчик кімнати — у рядку її батареї');
});

{ /* v110: iOS мовчки замінює сповіщення з тим самим тегом — тег щоразу новий, тип події лишається на початку */
  const a = W.showTag('home-src', 1797786065537), b = W.showTag('home-src', 1797786065537 + 1000);
  assert.ok(a.startsWith('home-src-') && a !== b, 'тег пуша унікальний для кожного сповіщення');
  const sw = (await import('node:fs')).readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.ok(/renotify: !!d\.tag/.test(sw), 'sw.js показує сповіщення з тим самим тегом знову (renotify)');
  n++; console.log('✓ Новий пуш не замінює мовчки попередній');
}

{ /* v112: всебічна перевірка — економ-режим не губить вимкнене, «світло є» без хибного «повернулось», повний блекаут — один пуш, прогноз без бойлера */
  const { homeTick } = await import('../../cloudflare/svitlo-worker.js');
  const mk = init => { const kv = { home: JSON.stringify(init) }; return { kv, env: { SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } } }; };
  const dv = (name, cat, v, online = true) => ({ name, cat, online, v, u: { cur_voltage: 'V', cur_power: 'W' } });
  const T0 = Date.parse('2026-12-20T19:00:00+02:00'), calls = [], cmd = async (e, d, c, v) => calls.push(d.name + ':' + v);
  const devs = (apt, city, boilOn = true, aptOn = true) => [dv('Квартира', 'cz', { switch_1: true, cur_voltage: apt ? 220 : 0, cur_power: 2100 }, aptOn), dv('Мережа', 'cz', { cur_voltage: city ? 220 : 0 }), dv('Бойлер', 'cz', { switch_1: boilOn, cur_power: boilOn ? 1900 : 0 }, aptOn), dv('Підлога ванна', 'wk', { switch: false }, aptOn)];
  /* інвертор → зовсім темно → знову інвертор → мережа: бойлер, вимкнений на початку, повертається */
  const a = mk({ eco: true, src: 'grid', srcAt: T0 - 36e5 });
  const bat = { at: T0, a: -40, soc: 90, rem: 90, v: 26, w: -1040 };
  await homeTick(a.env, T0, devs(true, false), cmd, bat);
  assert.deepEqual(calls, ['Бойлер:false']);
  assert.equal(JSON.parse(a.kv.home).run.load, 200, 'прогноз — без бойлера, який вимкнув економ-режим');
  await homeTick(a.env, T0 + 3 * M, devs(false, false, false), cmd, null); await homeTick(a.env, T0 + 6 * M, devs(false, false, false), cmd, null);
  await homeTick(a.env, T0 + 9 * M, devs(true, false, false), cmd, null); await homeTick(a.env, T0 + 12 * M, devs(true, false, false), cmd, null);
  assert.deepEqual(JSON.parse(a.kv.home).ecoOff, ['Бойлер'], 'вимкнене на початку не загубилось');
  calls.length = 0;
  await homeTick(a.env, T0 + 60 * M, devs(true, true, false), cmd, null); const r = await homeTick(a.env, T0 + 63 * M, devs(true, true, false), cmd, null);
  assert.deepEqual(calls, ['Бойлер:true']); assert.equal(r.msgs[0].body.split('\n')[0], 'Мережа повернулась після 1 год.', '«після …» — від зникнення мережі');
  /* «світло є, звідки — невідомо» → мережа: без пуша «повернулось» */
  const b = mk({ src: 'on', srcAt: T0 });
  await homeTick(b.env, T0, devs(true, true), async () => {}); const r2 = await homeTick(b.env, T0 + 3 * M, devs(true, true), async () => {});
  assert.equal(JSON.parse(b.kv.home).src, 'grid'); assert.equal(r2.msgs.length, 0, 'світло й так було — без хибного «світло є!»');
  /* на інверторі квартира зникла зі зв'язку — один пуш «схоже, зовсім темно», без лавини про бойлер і підлогу */
  const c = mk({ src: 'inv', srcAt: T0 });
  await homeTick(c.env, T0, devs(true, false, true, false), async () => {}, { at: T0, a: -10, soc: 4, rem: 4, v: 24, w: -240 });
  const r3 = await homeTick(c.env, T0 + 12 * M, devs(true, false, true, false), async () => {}, { at: T0, a: -10, soc: 4, rem: 4, v: 24, w: -240 });
  assert.equal(r3.msgs.length, 1); assert.equal(r3.msgs[0].title, '🔴 Тю, схоже, зовсім темно'); assert.ok(r3.msgs[0].body.includes('4 %'));
  n++; console.log('✓ v112: економ-режим не губить вимкнене, без хибного «повернулось», блекаут — один пуш');
}
{ /* v113: «зазвичай» — середня витрата минулих відключень; картка показує обидва прогнози */
  const runs = [{ t0: 1797786065537, s0: { rem: 96.79 }, t1: 1797798787171, s1: { rem: 24.05 } }, { t0: 1797862081769, s0: { rem: 98.93 }, t1: 1797874933210, s1: { rem: 56.86 } }, { t0: 0, s0: { rem: 90 }, t1: 10 * 6e4, s1: { rem: 89 } }];
  assert.deepEqual(W.typDraw(runs), { ah: 16.2, n: 2 }, '20.12 і 21.12 — ≈ 16 А·год за годину; коротке відключення не рахується');
  assert.equal(W.typDraw([]), null);
  const now = Date.now(), bat = { at: now - 30e3, v: 26.5, a: 0.1, w: 3, soc: 80, rem: 80, full: 100, cyc: 1, cells: [3.3, 3.3], temps: [20], warn: [], soc24: [] };
  const apt = { name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 230, cur_power: 400, switch_1: true }, u: { cur_voltage: 'V' } };
  const g = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: bat, typ: { ah: 16.2, n: 2 } });
  assert.ok(/без світла ≈ 4 год 31 хв при 400 Вт/.test(g) && /зазвичай ≈ 4 год 56 хв/.test(g), 'від мережі: за поточного споживання і зазвичай');
  const b = window.SvitloHome.html('on', [], now, { success: true, devices: [apt], battery: { ...bat, a: -12, w: -318 }, typ: { ah: 16.2, n: 2 } });
  assert.ok(/вистачить ≈ 4 год 31 хв при 400 Вт/.test(b) && /зазвичай ≈ 4 год 56 хв/.test(b), 'на батареї: обидва прогнози');
  assert.ok(/Зазвичай без світла/.test(b), 'у «Докладніше» — середня витрата');
  n++; console.log('✓ Прогноз батареї: за поточного споживання і зазвичай');
}
{ /* v114: застосунок для друзів — лише «світло від міста», пуші після пушів квартири */
  const { default: Wk, Mem, homeTick, cityShape, citySrc, FRIENDS_MAX, b64u } = await import('../../cloudflare/svitlo-worker.js');
  const store = new Map(), obj = new Mem({ storage: { put: async o => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); }, get: async k => store.get(k) } });
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const mk = id => ({ endpoint: 'https://web.push.apple.com/' + id, keys: { p256dh, auth } });
  const kv = { push: JSON.stringify({ subs: [mk('owner')] }) }, sent = [], dead = new Set(); let tuya = 0;
  const env = { TUYA_ID: 'x', TUYA_SECRET: 'y', MEM: { idFromName: n => n, get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) }, SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const fetch0 = globalThis.fetch;
  globalThis.fetch = async u => { u = String(u); if (/tuya/.test(u)) tuya++; const id = u.split('/').pop(); sent.push(id); return new Response(null, { status: dead.has(id) ? 410 : 201 }); };
  const call = async (method, path, body) => { const r = await Wk.fetch(new Request('https://w.test' + path, { method, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} }); return { status: r.status, j: await r.json() }; };
  try {
    const dev = (name, cat, v, online = true) => ({ name, cat, online, v, u: {} }), T = Date.now();
    const D = (apt, net) => [dev('Квартира', 'cz', { switch_1: true, cur_voltage: apt, cur_power: 340 }), dev('Мережа', 'zndb', { cur_voltage: net }), dev('Бойлер', 'cz', { switch_1: true, cur_power: 1900 })];
    for (const id of ['f1', 'f2']) assert.equal((await call('POST', '/city/subscribe', { sub: mk(id) })).status, 200);
    dead.add('fake'); assert.equal((await call('POST', '/city/subscribe', { sub: mk('fake') })).status, 502, 'вигадана адреса не займає місце');
    assert.equal((await call('POST', '/city/subscribe', { sub: { ...mk('z'), endpoint: 'https://evil.test/z' } })).status, 400);
    assert.equal(JSON.parse(kv.friends).subs.length, 2); assert.equal(JSON.parse(kv.push).subs.length, 1, 'друзі не потрапляють у підписки квартири');
    sent.length = 0;
    const tk = (dt, a, n) => homeTick(env, T + dt * 6e4, D(a, n), async () => {}, null, null);
    await tk(-20, 230, 230); assert.deepEqual(sent, [], 'перший запуск — без пуша');
    await tk(-17, 230, 0); await tk(-14, 230, 0);
    { const o = sent.splice(0); assert.deepEqual([o[0], ...o.slice(1).sort()], ['owner', 'f1', 'f2'], 'спершу пуш квартири, потім друзям'); }   // друзям — паралельно, порядок між ними довільний
    await tk(-13, 0, 0); await tk(-12, 0, 0); assert.deepEqual(sent.splice(0), ['owner'], 'інвертор → темно: для друзів світла як не було, так і немає');
    await tk(-11, 0, 230); assert.deepEqual(sent.splice(0).sort(), ['f1', 'f2'], 'місто дало світло, хоч у квартирі ще темно');
    const H = store.get('H'); assert.equal(H.city, 'on');
    store.set('rel', { at: T, net: { v: 230 }, apt: { v: 229, w: 340 } }); obj.m.clear();
    const r = await call('GET', '/city');
    assert.deepEqual(r.j, { success: true, s: 'on', since: T - 11 * 6e4, at: T }, 'назовні — лише стан, відколи й час перевірки');
    dead.add('f1'); await tk(-9, 230, 0); await tk(-6, 230, 0); assert.deepEqual(JSON.parse(kv.friends).subs.map(s => s.endpoint.split('/').pop()), ['f2'], 'мертву підписку прибрано');
    assert.equal(store.get('H').cityAt, T - 9 * 6e4, 'час зникнення — від першого заміру');
    for (let i = 0; i < 8; i++) await call('POST', '/city/subscribe', { sub: mk('g' + i) });
    assert.equal(JSON.parse(kv.friends).subs.length, FRIENDS_MAX); assert.equal((await call('POST', '/city/subscribe', { sub: mk('late') })).j.full, true);
    await call('POST', '/city/unsubscribe', { endpoint: mk('g0').endpoint }); assert.equal(JSON.parse(kv.friends).subs.length, FRIENDS_MAX - 1);
    assert.equal(cityShape(H, { at: T, devs: [dev('Квартира', 'cz', {}, false)] }, { at: T - 5 * 6e4, net: { v: 230 } }, T).s, 'unk', 'квартира не на зв\'язку — «немає даних», а не старий стан');
    assert.equal(cityShape(H, { at: T, devs: D(230, 230) }, null, T).s, 'on'); assert.equal(cityShape(null, null, null, T).s, 'unk');
    assert.equal(citySrc(D(230, 230), 'on'), null, 'звідки світло, невідомо — не вгадувати');
    assert.equal((await call('GET', '/city/tuya')).status, 404); assert.equal(tuya, 0, 'Tuya не викликається');
  } finally { globalThis.fetch = fetch0; }
  const fs = (await import('node:fs')), rd = f => fs.readFileSync(new URL('../../ye/' + f, import.meta.url), 'utf8');
  const page = rd('index.html') + rd('ye.js') + rd('sw.js') + rd('manifest.webmanifest');
  assert.ok(!/Окланд|Повітряних|Дмитро|svitlo\.html|shared\.js|X-Key|\/tuya|\/home\//.test(page), 'у застосунку друзів немає адреси, імені й шляхів до даних квартири');
  const ver = JSON.parse(fs.readFileSync(new URL('../../version.json', import.meta.url), 'utf8')).v;
  assert.ok(rd('index.html').includes('ye.js?v=' + ver) && rd('sw.js').includes("'ye-v" + ver + "'"), 'версія ye/ — та сама, що у version.json');
  n++; console.log('✓ Застосунок для друзів: лише світло від міста, пуші після пушів квартири');
}
{ /* v115 — дизайн-аудит: порожні стани з дією, попередження під батареєю, один колір і один формат чисел */
  const now = Date.now(), SH = window.SvitloHome;
  const apt = { name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 230, cur_power: 1184, switch_1: true }, u: { cur_voltage: 'V' } };
  const net = { name: 'Мережа', cat: 'dlq', online: false, v: {}, u: {} }, boil = { name: 'Бойлер', cat: 'cz', online: true, v: { switch_1: false, cur_power: 0 }, u: {} };
  const trv = { name: 'Батарея кабінет', cat: 'wkf', online: true, v: { switch: true, temp_current: 20, temp_set: 20, battery_percentage: 18 }, u: { temp_set: '℃', temp_current: '℃' } };
  const bat = { at: now - 30e3, v: 26.2, a: -48, w: -1250, soc: 82, rem: 82, full: 100, cyc: 1, cells: [3.28, 3.28], temps: [22], warn: [], soc24: [] };
  const T = { success: true, at: now, devices: [apt, net, boil, trv], battery: bat }, h = SH.html('on', [], now, T);
  assert.ok(/id="retryHome"/.test(SH.html('unk', [], now, null, true)) && /class="skel"/.test(SH.html('unk', [], now, null, false)), 'немає зв\'язку — кнопка; ще вантажиться — заглушка');
  const lock = SH.html('unk', [], now, { success: false, locked: true });
  assert.ok(/id="goKey"/.test(lock) && !/ESP32/.test(lock), 'без ключа — кнопка «Ввести ключ» і без тексту про ESP32');
  assert.equal(SH.warnings(T, now).length, 1, 'лічильник «Мережа» під час розряду — не попередження');
  assert.ok(h.indexOf('id="warnH"') > h.indexOf('hm-pw') && h.indexOf('id="warnH"') < h.indexOf('>Бойлер<'), '«Увага» — одразу під карткою батареї');
  assert.ok(/stroke:color-mix\(in oklab, var\(--bat\) 90%, var\(--off\)\)/.test(h) && />Радіатори</.test(h) && !/>Батареї</.test(h), 'кільце на інверторі — від помаранчевого до червоного за зарядом (v121, 82 % → 90 %); радіатори названо радіаторами');
  assert.ok(h.includes('1,2 кВт') && !h.includes('1,18 кВт') && !/\d\.\d+ кВт/.test(h), 'один формат потужності');
  n++; console.log('✓ v115: порожні стани, «Увага», колір і формат чисел');
}
{ /* v117: пристрої з назвами й підтвердження, що телефон показав пуш */
  const { default: Wk, Mem, homeTick, plApply, devId, devName, b64u, PL_KEEP } = await import('../../cloudflare/svitlo-worker.js');
  const store = new Map(), obj = new Mem({ storage: { put: async o => { for (const [k, v] of Object.entries(o)) store.set(k, structuredClone(v)); }, get: async k => store.get(k) } });
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), au = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const mk = id => ({ endpoint: 'https://web.push.apple.com/' + id, keys: { p256dh, auth: au } });
  const kv = { push: JSON.stringify({ subs: [mk('old')] }) }, dead = new Set();
  const env = { CTRL_KEY: 'k'.repeat(32), DIAG_KEY: 'd'.repeat(32), MEM: { idFromName: n => n, get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) }, SV: { get: async k => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const call = async (method, path, body, key) => { const r = await Wk.fetch(new Request('https://w.test' + path, { method, headers: key ? { 'X-Key': key } : {}, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} }); return { status: r.status, j: await r.json() }; };
  const fetch0 = globalThis.fetch; globalThis.fetch = async u => new Response(null, { status: dead.has(String(u).split('/').pop()) ? 410 : 201 });
  try {
    const me = (await call('POST', '/subscribe', { sub: mk('me'), sec: 2, name: ' <Дмитро>\n', ack: true }, env.CTRL_KEY)).j.id;
    assert.equal(me, await devId(mk('me').endpoint)); assert.equal(devName('я'.repeat(50)).length, 24);
    await call('POST', '/subscribe', { sub: mk('me'), sec: 2, ack: true }, env.CTRL_KEY);   // щоденне оновлення без назви
    const devs = async () => (await call('GET', '/subs', null, env.CTRL_KEY)).j.devices;
    assert.deepEqual((await devs()).map(d => [d.name, d.ack]), [['', false], ['Дмитро', true]], 'назва очищена й не губиться; стара підписка — без назви');
    assert.equal((await call('GET', '/subs')).status, 403, 'без ключа пристроїв не видно');
    const oldId = await devId(mk('old').endpoint);   // v118: назвати інший пристрій зі списку
    assert.equal((await call('POST', '/subs/name', { id: oldId, name: 'Кухня' })).status, 403);
    assert.equal((await call('POST', '/subs/name', { id: 'f'.repeat(16), name: 'Кухня' }, env.CTRL_KEY)).status, 404);
    assert.equal((await call('POST', '/subs/name', { id: oldId, name: ' Кухня ' }, env.CTRL_KEY)).j.name, 'Кухня'); assert.equal((await devs())[0].name, 'Кухня');
    const T = Date.now(), D = net => [{ name: 'Квартира', cat: 'cz', online: true, v: { switch_1: true, cur_voltage: 230, cur_power: 90 }, u: {} }, { name: 'Мережа', cat: 'zndb', online: true, v: { cur_voltage: net }, u: {} }];
    for (const [dt, v] of [[-9, 230], [-6, 0], [-3, 0]]) await homeTick(env, T + dt * 6e4, D(v), async () => {}, null, null);
    let l = (await devs()).map(d => d.log); assert.ok(l.every(x => x.length === 1 && x[0].code === 201 && !x[0].shown && /зникло/.test(x[0].title)), 'надіслано обом, показ ще не підтверджено');
    const m = l[1][0].m;
    assert.equal((await call('POST', '/push/ack', { d: me, m, ok: true })).status, 200);
    await call('POST', '/push/ack', { d: me, m: 1, ok: true }); await call('POST', '/push/ack', { d: 'f'.repeat(16), m, ok: true });
    assert.equal((await call('POST', '/push/ack', { d: '__proto__', m, ok: true })).status, 400);
    l = (await devs()).map(d => d.log); assert.ok(!l[0][0].shown && l[1][0].shown >= m && l[1].length === 1, 'підтверджено лише на своєму пристрої');
    assert.equal(Object.keys(store.get('pl')).length, 2, 'чужі підтвердження нічого не створюють');
    const dg = await call('GET', '/home/diag', null, env.DIAG_KEY); assert.equal(dg.j.subs, 2); assert.equal(dg.j.devs[1].name, 'Дмитро'); assert.ok(!JSON.stringify(dg.j).includes('push.apple.com'), 'адрес підписок назовні немає');
    dead.add('old'); for (const dt of [0, 3]) await homeTick(env, T + dt * 6e4, D(230), async () => {}, null, null);
    assert.deepEqual((await devs()).map(d => d.name), ['Дмитро'], 'мертву підписку прибрано'); assert.deepEqual(store.get('H').ev.pop().push, [410, 201]);
    assert.equal((await call('POST', '/test', { endpoint: mk('me').endpoint })).j.success, true); assert.equal((await devs())[0].log.length, 3); assert.deepEqual(Object.keys(store.get('pl')), [me], 'журнал прибраного пристрою стерто');
    let pl = {}; for (let i = 0; i < 15; i++) pl = plApply(pl, { add: [{ d: 'a', m: i, title: 't' }] }); assert.equal(pl.a.length, PL_KEEP);
    env.MEM = { idFromName: n => n, get: () => ({ fetch: async () => { throw new Error('збій'); } }) };
    assert.equal((await call('POST', '/test', { endpoint: mk('me').endpoint })).status, 429); { const P = JSON.parse(kv.push); delete P.subs[0].testAt; kv.push = JSON.stringify(P); }
    assert.equal((await call('POST', '/test', { endpoint: mk('me').endpoint })).j.success, true, 'збій журналу не заважає пушу');
  } finally { globalThis.fetch = fetch0; }
  /* sw.js: спершу показ, потім підтвердження; без ack (пуші «Шо глянемо») — жодних запитів */
  const vm = await import('node:vm'), code = (await import('node:fs')).readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const run = async (data, fail) => { const on = {}, ev = []; const self = { addEventListener: (k, f) => { on[k] = f; }, registration: { showNotification: async () => { ev.push('show'); if (fail) throw new Error('ні'); } } };
    vm.runInNewContext(code, { self, URL, Promise, setTimeout, JSON, fetch: async (u, o) => { ev.push([u, JSON.parse(o.body)]); } }); let p; on.push({ data: { json: () => data }, waitUntil: x => { p = x; } }); await p; return ev; };
  const ack = { d: 'a'.repeat(16), m: 5 }, u = 'https://home.gfatalll.workers.dev/push/ack';
  assert.deepEqual(await run({ title: 'x', ack }), ['show', [u, { ...ack, ok: true }]]); assert.deepEqual(await run({ title: 'x', ack }, true), ['show', [u, { ...ack, ok: false }]]); assert.deepEqual(await run({ title: 'x' }), ['show']);
  n++; console.log('✓ Пристрої й підтвердження показу');
}
{ /* v120: Topic пуша — коректний base64url однакової довжини; економ-режим повертає бойлер, щойно той вийде на зв'язок */
  const { homeTick, pushTopic } = await import('../../cloudflare/svitlo-worker.js');
  const t1 = await pushTopic('home-off-Підлога ванна'), t2 = await pushTopic('home-off-Підлога кухня');
  assert.ok(/^[0-9a-f]{32}$/.test(t1) && t1 !== t2, 'Topic — 32 символи [0-9a-f], різний для різних пристроїв (раніше «home-off-» → 400 від Apple)');
  const kv = {}; const env = { SV: { get: async (k) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const dev = (name, v, extra = {}) => ({ name, cat: 'cz', online: true, v, u: { cur_voltage: 'V', cur_power: 'W' }, ...extra });
  const apt = () => dev('Квартира', { switch_1: true, cur_voltage: 220, cur_power: 200 });
  const net = on => dev('Мережа', { switch_1: true, cur_voltage: on ? 221 : 0 });
  const boil = (on, online = true) => dev('Бойлер', { switch_1: on, cur_power: 0 }, { online });
  const sent = []; const cmd = async (e, d, code, val) => { sent.push([d.name, code, val]); };
  const T0 = Date.parse('2026-12-25T00:00:00+02:00');
  kv.home = JSON.stringify({ eco: true });
  await homeTick(env, T0 + 9 * M, [apt(), net(true), boil(true)], cmd);
  sent.length = 0;
  await homeTick(env, T0 + 15 * M, [apt(), net(false), boil(true)], cmd); await homeTick(env, T0 + 18 * M, [apt(), net(false), boil(true)], cmd);
  assert.deepEqual(sent, [['Бойлер', 'switch_1', false]]); sent.length = 0;
  /* мережа повернулась, а бойлер ще не на зв'язку — лишається в черзі */
  await homeTick(env, T0 + 300 * M, [apt(), net(true), boil(false, false)], cmd);
  let r = await homeTick(env, T0 + 303 * M, [apt(), net(true), boil(false, false)], cmd);
  assert.equal(r.src, 'grid'); assert.deepEqual(sent, [], 'бойлер не на зв\'язку — ще не вмикаємо');
  assert.deepEqual(JSON.parse(kv.home).ecoOff, ['Бойлер'], 'але й не забуваємо');
  assert.ok(!r.msgs.some(m => (m.tag || '').startsWith('home-off')), 'одразу після повернення мережі — без пуша «не на зв\'язку»');
  r = await homeTick(env, T0 + 306 * M, [apt(), net(true), boil(false)], cmd);
  assert.deepEqual(sent, [['Бойлер', 'switch_1', true]], 'вийшов на зв\'язок — увімкнули');
  assert.ok(r.msgs.some(m => m.tag === 'home-eco' && /бойлер знову працює/.test(m.title)), 'пуш, що бойлер знову працює');
  assert.deepEqual(JSON.parse(kv.home).ecoOff, []);
  n++; console.log('✓ v120: Topic пуша коректний; економ-режим повертає бойлер, коли той вийде на зв\'язок');
}
{ /* v126: пуш «батарея сідає» не повторюється, коли струм коливається біля −1 А при мережі (АВР завис) */
  const { batLowMsg } = await import('../../cloudflare/svitlo-worker.js');
  const b = (soc, a) => ({ soc, a, v: 25, w: Math.round(25 * a), rem: soc });
  let H = { src: 'grid', batLow: [] }, r = batLowMsg(b(19, -40), H, 2000);
  assert.ok(r.msg && /майже сіла/.test(r.msg.title)); H.batLow = r.sent;
  r = batLowMsg(b(19, -0.5), H); H.batLow = r.sent; assert.ok(!r.msg && H.batLow.includes(20), 'струм біля нуля — поріг не знімається');
  r = batLowMsg(b(19, -30), H); assert.equal(r.msg, null, 'знову розряд — без повторного пуша');
  r = batLowMsg(b(22, 20), H); H.batLow = r.sent; assert.deepEqual(H.batLow, [], 'справжній заряд від мережі — поріг знято');
  n++; console.log('✓ v126: пуш «батарея сідає» без повторів при коливанні струму');
}
{ /* v127: мережа є, а квартира далі на батареї (АВР завис 28.12) — економ-режим не повертає, через 2 хв пуш */
  const { homeTick } = await import('../../cloudflare/svitlo-worker.js');
  const kv = {}; const env = { SV: { get: async (k) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const dev = (name, v, extra = {}) => ({ name, cat: 'cz', online: true, v, u: { cur_voltage: 'V', cur_power: 'W' }, ...extra });
  const apt = () => dev('Квартира', { switch_1: true, cur_voltage: 220, cur_power: 2000 });
  const net = on => dev('Мережа', { switch_1: true, cur_voltage: on ? 223 : 0 });
  const boil = on => dev('Бойлер', { switch_1: on, cur_power: 0 });
  const sent = []; const cmd = async (e, d, code, val) => { sent.push([d.name, code, val]); };
  const T0 = Date.parse('2026-12-28T00:00:00+02:00'), bat = (t, a) => ({ at: t, a, w: Math.round(25 * a), soc: 50, v: 25 });
  kv.home = JSON.stringify({ eco: true });
  await homeTick(env, T0, [apt(), net(true), boil(true)], cmd, bat(T0, 2));
  await homeTick(env, T0 + 3 * M, [apt(), net(false), boil(true)], cmd, bat(T0 + 3 * M, -80));
  assert.deepEqual(sent, [['Бойлер', 'switch_1', false]]); sent.length = 0;
  let r; for (const m of [30, 33]) r = await homeTick(env, T0 + m * M, [apt(), net(true), boil(false)], cmd, bat(T0 + m * M, -80));
  assert.equal(r.src, 'grid'); assert.deepEqual(sent, [], 'батарея ще віддає — бойлер не вмикаємо');
  assert.ok(!r.msgs.some(m => m.tag === 'home-stuck'), 'ще менше 2 хв — без пуша');
  r = await homeTick(env, T0 + 36 * M, [apt(), net(true), boil(false)], cmd, bat(T0 + 36 * M, -80));
  assert.ok(r.msgs.some(m => m.tag === 'home-stuck' && /квартира на батареї/.test(m.title)), 'пуш «мережа є, а квартира на батареї»');
  r = await homeTick(env, T0 + 39 * M, [apt(), net(true), boil(false)], cmd, bat(T0 + 39 * M, -80));
  assert.ok(!r.msgs.some(m => m.tag === 'home-stuck'), 'пуш один раз'); assert.deepEqual(sent, []);
  r = await homeTick(env, T0 + 42 * M, [apt(), net(true), boil(false)], cmd, bat(T0 + 42 * M, 10));
  assert.deepEqual(sent, [['Бойлер', 'switch_1', true]], 'АВР перемкнувся — бойлер повернули');
  assert.ok(r.msgs.some(m => m.tag === 'home-stuck' && /вже на мережі/.test(m.title)), 'пуш, що квартира вже на мережі');
  n++; console.log('✓ v127: мережа є, а квартира на батареї — пуш і економ-режим чекає');
}
{ /* v128: пуш «мережа є, а квартира на батареї» — за часом замірів батареї, а не перевірок (30.12 прийшов уже після перемикання) */
  const { homeTick } = await import('../../cloudflare/svitlo-worker.js');
  const kv = {}; const env = { SV: { get: async (k) => kv[k] ? JSON.parse(kv[k]) : null, put: async (k, v) => { kv[k] = v; } } };
  const dev = (name, v) => ({ name, cat: 'cz', online: true, v, u: { cur_voltage: 'V', cur_power: 'W' } });
  const devs = () => [dev('Квартира', { switch_1: true, cur_voltage: 220, cur_power: 300 }), dev('Мережа', { switch_1: true, cur_voltage: 223 })];
  const T0 = Date.parse('2026-12-30T01:00:00+02:00'), bat = (t, a) => ({ at: t, a, w: Math.round(25 * a), soc: 90, v: 25 }), cmd = async () => {};
  kv.home = JSON.stringify({ src: 'grid', srcAt: T0 - 36e5 });
  const b1 = bat(T0 + 15 * M, -12);
  let r = await homeTick(env, T0 + 15.2 * M, devs(), cmd, b1);
  for (const m of [16.5, 17.5]) { r = await homeTick(env, T0 + m * M, devs(), cmd, b1); assert.ok(!r.msgs.some(x => x.tag === 'home-stuck'), 'той самий старий замір — без пуша, хоч минуло понад 2 хв перевірок'); }
  r = await homeTick(env, T0 + 18 * M, devs(), cmd, bat(T0 + 16.5 * M, -12));
  assert.ok(!r.msgs.some(x => x.tag === 'home-stuck'), 'новий замір лише через 1,5 хв — ще рано');
  r = await homeTick(env, T0 + 18.2 * M, devs(), cmd, bat(T0 + 17.1 * M, -12));
  assert.ok(r.msgs.some(x => x.tag === 'home-stuck' && /квартира на батареї/.test(x.title)), 'новий замір через 2 хв досі з розрядом — пуш');
  r = await homeTick(env, T0 + 25 * M, devs(), cmd, bat(T0 + 17.1 * M, -12));
  assert.ok(!r.msgs.some(x => x.tag === 'home-stuck'), 'дані батареї застаріли — «вже на мережі» не кажемо навмання');
  n++; console.log('✓ v128: пуш «мережа є, а квартира на батареї» — за часом замірів батареї');
}
{ /* v128: бойлер одразу після ввімкнення — сервер ще раз бере дані, застосунок не пише «не гріє» за знімком першої хвилини */
  const { cmdRecheck } = await import('../../cloudflare/svitlo-worker.js');
  const t = Date.parse('2026-12-31T13:07:09+02:00'), c = [{ t, n: 'Бойлер', c: 'switch_1', v: true, ok: true }];
  assert.equal(cmdRecheck(c, t + 1000, t + 3 * M), true, 'знімок через 1 с після команди — на наступній перевірці беремо ще раз');
  assert.equal(cmdRecheck(c, t + 3 * M, t + 6 * M), false, 'вже взяли пізніший — більше не треба');
  assert.equal(cmdRecheck(c, t + 1000, t + 30e3), false, 'щойно взяли — не частіше');
  assert.equal(cmdRecheck(c, t + 1000, t + 20 * M), false, 'команда давня — не чіпаємо');
  assert.equal(cmdRecheck([{ ...c[0], ok: false }], t + 1000, t + 3 * M), false, 'невдала команда — не рахується');
  globalThis.window = globalThis.window || {}; require('../../svitlo-home.js');
  const boil = { name: 'Бойлер', cat: 'cz', online: true, v: { switch_1: true, cur_power: 0 }, u: { cur_power: 'W' } };
  const apt = { name: 'Квартира', cat: 'cz', online: true, v: { cur_voltage: 230, cur_power: 400, switch_1: true }, u: { cur_voltage: 'V' } };
  const h1 = window.SvitloHome.html('on', [], t + 2 * M, { success: true, at: t + 1000, cmdAt: t, devices: [apt, boil] });
  assert.ok(h1.includes('>увімкнено<') && !h1.includes('не гріє'), 'знімок першої хвилини — просто «увімкнено»');
  const h2 = window.SvitloHome.html('on', [], t + 5 * M, { success: true, at: t + 4 * M, cmdAt: t, devices: [apt, boil] });
  assert.ok(h2.includes('увімкнено · не гріє'), 'пізніший знімок без нагріву — «не гріє»');
  n++; console.log('✓ v128: бойлер одразу після ввімкнення не «не гріє»');
}
console.log(`\nУсі ${n} перевірок пройдено.`);
