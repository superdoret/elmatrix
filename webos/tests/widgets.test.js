const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');

const fixture = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
const W = E.widgets;

// ---- util -------------------------------------------------------------
test('util: parseYMD rejects impossible dates; daysBetween is DST safe', () => {
  const U = E.util;
  assert.deepStrictEqual(U.parseYMD('2027-01-01'), { y: 2027, m: 1, d: 1 });
  assert.strictEqual(U.parseYMD('2027-02-31'), null);
  assert.strictEqual(U.parseYMD('27-1-1'), null);
  assert.strictEqual(U.daysBetween({ y: 2026, m: 11, d: 10 }, { y: 2027, m: 1, d: 1 }), 52);
  assert.strictEqual(U.daysBetween({ y: 2026, m: 3, d: 28 }, { y: 2026, m: 3, d: 30 }), 2); // spans a DST change in Europe
  assert.strictEqual(U.daysBetween({ y: 2026, m: 1, d: 5 }, { y: 2026, m: 1, d: 1 }), -4);
});

test('util: parsePairs, formatNumberEs, weekday, Spanish date', () => {
  const U = E.util;
  assert.deepStrictEqual(U.parsePairs(['A|b', 'nosep', '|x', 'c | d ']), [{ label: 'A', value: 'b' }, { label: 'c', value: 'd' }]);
  assert.strictEqual(U.formatNumberEs(1234.5, 2), '1.234,50');
  assert.strictEqual(U.formatNumberEs(67432, 0), '67.432');
  assert.strictEqual(U.formatNumberEs(0.5, 4), '0,5000');
  assert.strictEqual(U.formatNumberEs(-1234567, 0), '-1.234.567');
  assert.strictEqual(U.weekdayOfYMD({ y: 2026, m: 11, d: 10 }), 2); // Tuesday
  assert.strictEqual(U.formatDateEs(new Date(2026, 10, 10)), 'MARTES 10 DE NOVIEMBRE');
});

// ---- clock / worldclock -------------------------------------------------
test('clock: 12h and 24h text', () => {
  assert.deepStrictEqual(W.clock.timeText(new Date(2026, 0, 1, 0, 5), true), { hh: '00', mm: '05', ampm: '' });
  assert.deepStrictEqual(W.clock.timeText(new Date(2026, 0, 1, 0, 5), false), { hh: '12', mm: '05', ampm: 'AM' });
  assert.deepStrictEqual(W.clock.timeText(new Date(2026, 0, 1, 15, 30), false), { hh: '3', mm: '30', ampm: 'PM' });
});

test('worldclock: valid zones kept, invalid dropped, max 6', () => {
  const z = W.worldclock.parseZones(['Madrid|Europe/Madrid', 'Bad|Mars/Olympus', 'Tokyo|Asia/Tokyo', 'nolabel']);
  assert.deepStrictEqual(z.map(x => x.label), ['Madrid', 'Tokyo']);
  const many = W.worldclock.parseZones(Array.from({ length: 9 }, (_, i) => 'Z' + i + '|UTC'));
  assert.strictEqual(many.length, 6);
});

test('worldclock: zone times and day difference', () => {
  // 2026-11-10 20:00 UTC
  const d = new Date(Date.UTC(2026, 10, 10, 20, 0, 0));
  const tokyo = W.worldclock.zoneClock(d, 'Asia/Tokyo', true, new Date(Date.UTC(2026, 10, 10, 20, 0, 0)));
  assert.strictEqual(tokyo.hh + ':' + tokyo.mm, '05:00'); // UTC+9, next day
  const madrid = W.worldclock.zoneClock(d, 'Europe/Madrid', true, d);
  assert.strictEqual(madrid.hh + ':' + madrid.mm, '21:00'); // CET in November
  const ny = W.worldclock.zoneClock(d, 'America/New_York', false, d);
  assert.strictEqual(ny.hh + ':' + ny.mm + ' ' + ny.ampm, '3:00 PM'); // EST
  const utc = W.worldclock.zoneClock(d, 'UTC', true, d);
  assert.strictEqual(utc.dayDiff, 0);
  // dayDiff is relative to the supplied local date, independent of the machine zone
  const local = new Date(2026, 10, 10, 12, 0, 0);
  assert.strictEqual(W.worldclock.zoneClock(d, 'Asia/Tokyo', true, new Date(2026, 10, 10, 12)).dayDiff, 1);
  assert.strictEqual(W.worldclock.zoneClock(d, 'America/New_York', true, local).dayDiff, 0);
  assert.strictEqual(W.worldclock.zoneClock(d, 'America/New_York', true, new Date(2026, 10, 11, 12)).dayDiff, -1);
});

test('worldclock: dayDiff with explicit calendar dates', () => {
  const U = E.util;
  const d = new Date(Date.UTC(2026, 10, 10, 20, 0, 0));
  const p = U.zoneParts(d, 'Asia/Tokyo');
  assert.deepStrictEqual([p.y, p.m, p.d, p.h], [2026, 11, 11, 5]);
  assert.strictEqual(U.zoneParts(new Date(Date.UTC(2026, 0, 1, 0, 0, 0)), 'UTC').h, 0); // never 24
});

// ---- countdown -----------------------------------------------------------
test('countdown: parse keeps invalid dates, order, past filtering', () => {
  const ev = W.countdown.parseEvents(['Ano nuevo|2026-12-05', 'Mal|2027-13-01', 'Cumple|2026-11-12', 'Viejo|2026-11-01', '|2026-01-01']);
  assert.deepStrictEqual(ev.map(e => e.name), ['Ano nuevo', 'Mal', 'Cumple', 'Viejo']);
  assert.strictEqual(ev[1].date, null);
  const today = { y: 2026, m: 11, d: 10 };
  const b = W.countdown.buildCountdown(ev, today, false);
  assert.deepStrictEqual(b.rows, [{ name: 'Cumple', days: 2, invalid: false }, { name: 'Ano nuevo', days: 25, invalid: false }, { name: 'Mal', days: null, invalid: true }]);
  assert.strictEqual(b.hiddenPast, 1);
  const withPast = W.countdown.buildCountdown(ev, today, true);
  assert.deepStrictEqual(withPast.rows.map(r => r.days), [2, 25, -9, null]);
  assert.strictEqual(withPast.hiddenPast, 0);
  assert.strictEqual(W.countdown.daysLabel(0), '¡HOY!');
  assert.strictEqual(W.countdown.daysLabel(1), 'MAÑANA');
  assert.strictEqual(W.countdown.daysLabel(5), 'DÍAS');
});

test('countdown: "|yearly" events count to the next occurrence (today included) and are never past', () => {
  const c = W.countdown, today = { y: 2026, m: 11, d: 10 };
  const ev = c.parseEvents(['Hoy|1990-11-10|yearly', 'Ayer|1985-11-09|yearly', 'Manana|2000-11-11|yearly', 'Una vez|2026-11-09', 'Mal|2027-02-31|yearly', 'Raro|2027-01-01|monthly']);
  assert.deepStrictEqual(ev.map(e => e.yearly), [true, true, true, false, true, false]);
  assert.strictEqual(ev[4].date, null);
  assert.strictEqual(ev[5].date, null, 'an unknown flag stays visible as invalid');
  const b = c.buildCountdown(ev, today, false);
  assert.deepStrictEqual(b.rows.map(r => [r.name, r.days]), [['Hoy', 0], ['Manana', 1], ['Mal', null], ['Raro', null]]);
  assert.strictEqual(b.hiddenPast, 1, 'only the one-time event is past');
  assert.strictEqual(b.hiddenLater, 1, 'a yearly event whose next occurrence is far is later, not past');
});

test('countdown: a yearly Feb 29 event falls on Feb 28 in non-leap years', () => {
  const c = W.countdown, ev = c.parseEvents(['Leo|2000-02-29|yearly']);
  const days = today => E.util.orderEvents(ev, today)[0].days;
  assert.strictEqual(days({ y: 2027, m: 2, d: 28 }), 0);
  assert.strictEqual(days({ y: 2027, m: 3, d: 1 }), 365); // -> 29 Feb 2028
  assert.strictEqual(days({ y: 2028, m: 2, d: 28 }), 1);
  assert.strictEqual(days({ y: 2028, m: 2, d: 29 }), 0);
});

test('countdown screen: only events up to the same day next month (inclusive), past ones still follow show_past', () => {
  const c = W.countdown, today = { y: 2026, m: 11, d: 10 };
  const ev = c.parseEvents(['Hoy|2026-11-10', 'Limite|2026-12-10', 'Fuera|2026-12-11', 'Anual|2000-12-05|yearly',
    'Anual lejos|2000-12-11|yearly', 'Vieja|2020-01-01', 'Mal|x']);
  const b = c.buildCountdown(ev, today, false);
  assert.deepStrictEqual(b.rows.map(r => r.name), ['Hoy', 'Anual', 'Limite', 'Mal']);
  assert.deepStrictEqual([b.hiddenPast, b.hiddenLater], [1, 2]);
  const p = c.buildCountdown(ev, today, true);
  assert.deepStrictEqual(p.rows.map(r => r.name), ['Hoy', 'Anual', 'Limite', 'Vieja', 'Mal']);
  assert.deepStrictEqual([p.hiddenPast, p.hiddenLater], [0, 2]);
});

test('countdown screen: the one-month window clamps to the end of shorter months and crosses the year', () => {
  const c = W.countdown;
  const names = (today, list) => c.buildCountdown(c.parseEvents(list), today, false).rows.map(r => r.name);
  assert.deepStrictEqual(names({ y: 2027, m: 1, d: 31 }, ['a|2027-02-28', 'b|2027-03-01']), ['a']);
  assert.deepStrictEqual(names({ y: 2028, m: 1, d: 31 }, ['a|2028-02-29', 'b|2028-03-01']), ['a']);
  assert.deepStrictEqual(names({ y: 2026, m: 12, d: 15 }, ['a|2027-01-15', 'b|2027-01-16']), ['a']);
});

test('countdown screen: empty and hidden texts never call a later event past', () => {
  const c = W.countdown, t = (hiddenPast, hiddenLater) => c.emptyText({ hiddenPast, hiddenLater });
  assert.deepStrictEqual(t(0, 0), { title: 'Sin eventos', note: '' });
  assert.deepStrictEqual(t(1, 0), { title: 'Sin eventos próximos', note: '1 evento pasado oculto' });
  assert.deepStrictEqual(t(0, 2), { title: 'Sin eventos este mes', note: '2 eventos más adelante' });
  assert.deepStrictEqual(t(3, 1), { title: 'Sin eventos este mes', note: '1 más adelante · 3 pasados ocultos' });
});

test('countdown: the "star" flag combines with "yearly" in any order and does not change order or window', () => {
  const c = W.countdown, today = { y: 2026, m: 11, d: 10 };
  const ev = c.parseEvents(['A|2026-11-20|star', 'B|2000-11-12|yearly|star', 'C|2000-11-12|star|yearly', 'D|2026-11-11',
    'Far|2027-06-01|star', 'Bad|2026-11-11|star|gold']);
  assert.deepStrictEqual(ev.map(e => [e.star, e.yearly]), [[true, false], [true, true], [true, true], [false, false], [true, false], [false, false]]);
  assert.strictEqual(ev[5].date, null);
  const b = c.buildCountdown(ev, today, false);
  assert.deepStrictEqual(b.rows.map(r => [r.name, !!r.star]), [['D', false], ['B', true], ['C', true], ['A', true], ['Bad', false]]);
  assert.strictEqual(b.hiddenLater, 1);
  assert.strictEqual(c.frameRate(b.rows), 12);
  assert.strictEqual(c.frameRate(c.buildCountdown(ev.slice(3, 4), today, false).rows), 2);
});

// ---- rates ------------------------------------------------------------------
test('rates: CoinGecko canned JSON', () => {
  const rows = W.rates.parseCrypto(fixture('coingecko'), ['bitcoin', 'ethereum', 'solana', 'missing'], 'usd');
  assert.deepStrictEqual(rows.map(r => r.symbol), ['BTC', 'ETH', 'SOL']);
  assert.strictEqual(rows[0].text, '67.432');
  assert.ok(rows[0].change > 2.3 && rows[1].change < 0);
  assert.strictEqual(rows[2].change, null); // null change tolerated
  assert.strictEqual(rows[2].text, '0,5000');
  assert.deepStrictEqual(W.rates.parseCrypto(null, ['bitcoin'], 'usd'), []);
  assert.deepStrictEqual(W.rates.parseCrypto({ bitcoin: { eur: 1 } }, ['bitcoin'], 'usd'), []);
});

test('rates: dolarapi canned JSON and formatting', () => {
  const d = W.rates.parseDolar(fixture('dolarapi'), 'blue');
  assert.deepStrictEqual(d, { name: 'BLUE', buy: 1180, sell: 1200 });
  assert.strictEqual(W.rates.parseDolar({}, 'blue'), null);
  assert.strictEqual(W.rates.parseDolar('x', 'blue'), null);
  assert.strictEqual(W.rates.formatChange(2.345), '+2,3%');
  assert.strictEqual(W.rates.formatChange(-1.25), '-1,3%');
  assert.deepStrictEqual(W.rates.cleanIds([' Bitcoin ', 'bad id!', 'bitcoin', 'eth-1']), ['bitcoin', 'eth-1']);
});

// ---- forecast -----------------------------------------------------------------
test('forecast: geocode + daily parsing, WMO icons', () => {
  assert.deepStrictEqual(W.forecast.parseGeocode(fixture('geocode')), { name: 'Barcelona', lat: 41.38879, lon: 2.15899 });
  assert.strictEqual(W.forecast.parseGeocode({}), null);
  assert.strictEqual(W.forecast.parseGeocode({ results: [{ name: 'x' }] }), null);
  const days = W.forecast.parseDaily(fixture('forecast'), 3);
  assert.strictEqual(days.length, 3);
  assert.deepStrictEqual(days[2], { date: '2026-11-12', code: 61, tmax: 15.8, tmin: 9.5 });
  assert.deepStrictEqual(W.forecast.parseDaily({ daily: { time: ['2026-11-10'] } }, 2), [{ date: '2026-11-10', code: null, tmax: null, tmin: null }]);
  assert.deepStrictEqual(W.forecast.parseDaily(null, 3), []);
  const I = E.icons;
  assert.deepStrictEqual([0, 2, 3, 45, 63, 75, 95, 1234].map(I.iconForWmo), ['clear', 'partly', 'cloudy', 'fog', 'rain', 'snow', 'storm', 'unknown']);
  assert.strictEqual(W.forecast.formatTemp(14.6), '15');
  assert.strictEqual(W.forecast.formatTemp(null), '--');
  assert.strictEqual(W.forecast.dayLabel('2026-11-10', 0), 'HOY');
  assert.strictEqual(W.forecast.dayLabel('2026-11-11', 1), 'MIÉ 11');
});

// ---- sports --------------------------------------------------------------------
test('sports: the disabled free key "3" and blanks map to the current test key "123"', () => {
  assert.strictEqual(W.sports.sportsKey('3'), '123');
  assert.strictEqual(W.sports.sportsKey(' 3 '), '123');
  assert.strictEqual(W.sports.sportsKey(''), '123');
  assert.strictEqual(W.sports.sportsKey(undefined), '123');
  assert.strictEqual(W.sports.sportsKey('123'), '123');
  assert.strictEqual(W.sports.sportsKey('mykey'), 'mykey');
});

test('sports: event dates are UTC converted to local and tolerate missing time', () => {
  const r = W.sports.eventDate({ strTimestamp: '2026-11-15T20:00:00' });
  assert.strictEqual(r.date.toISOString(), '2026-11-15T20:00:00.000Z');
  assert.strictEqual(r.hasTime, true);
  const d = W.sports.eventDate({ dateEvent: '2026-11-15' });
  assert.strictEqual(d.hasTime, false);
  assert.strictEqual(W.sports.eventDate({}), null);
  assert.strictEqual(W.sports.formatWhen({}), '--/--');
  assert.match(W.sports.formatWhen({ dateEvent: '2026-11-15' }), /^15\/11$/);
});

// ---- phrases / word / data ------------------------------------------------------
test('data: phrases and words are non-empty uppercase Spanish/English strings', () => {
  assert.ok(E.data.phrases.length > 40);
  assert.ok(E.data.words.length > 100);
  assert.ok(E.data.phrases.every(p => typeof p === 'string' && p.length > 5));
  assert.ok(!E.data.phrases.some(p => p.includes('DÏAS')));
});

test('phrases: effects return colours; word: slide offsets converge to zero', () => {
  const FB = E.fb;
  W.phrases.EFFECTS.forEach(e => {
    const c = W.phrases.effectColor(e, FB, 1.2, 100)(10, 5);
    assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff, e);
  });
  ['left', 'right', 'top', 'bottom'].forEach(dir => {
    const start = W.word.slideOffset(dir, 0, 1, 192, 108);
    assert.ok(Math.abs(start.dx) === 192 || Math.abs(start.dy) === 108);
    assert.deepStrictEqual(W.word.slideOffset(dir, 1, 1, 192, 108), { dx: 0, dy: 0 });
  });
  assert.strictEqual(W.word.easeOut(0), 0);
  assert.strictEqual(W.word.easeOut(2), 1);
});

// ---- pixelart --------------------------------------------------------------------
test('pixelart scene: sky, night and body arc', () => {
  const P = W.pixelart;
  assert.deepStrictEqual(P.skyColor(12), [90, 170, 255]);
  assert.deepStrictEqual(P.skyColor(0), [4, 4, 28]);
  assert.deepStrictEqual(P.skyColor(24), P.skyColor(0));
  assert.strictEqual(P.isNight(3), true);
  assert.strictEqual(P.isNight(12), false);
  assert.strictEqual(P.isNight(19.5), true);
  const noon = P.bodyPosition(12, 192, 90, 10);
  assert.strictEqual(noon.kind, 'sun');
  assert.ok(Math.abs(noon.x - 95) <= 1 && noon.y === 10);
  const dawn = P.bodyPosition(6, 192, 90, 10);
  assert.ok(dawn.x === 0 && dawn.y === 90);
  assert.strictEqual(P.bodyPosition(0, 192, 90, 10).kind, 'moon');
});

test('pixelart snake: never reverses, avoids walls and body, eats food', () => {
  const P = W.pixelart;
  // head in a corner: only inward moves are legal
  assert.deepStrictEqual(P.legalMoves([[0, 0]], [5, 5], 10, 10).map(String).sort(), ['0,1', '1,0']);
  // cannot reverse into the neck
  const body = [[3, 3], [2, 3]];
  assert.ok(!P.legalMoves(body, null, 10, 10).some(d => d[0] === -1 && d[1] === 0));
  // advance: moves, grows when eating, dies on walls
  const r = P.advance([[1, 1], [0, 1]], [1, 0], null, 5, 5);
  assert.deepStrictEqual(r.body, [[2, 1], [1, 1]]);
  const eat = P.advance([[1, 1], [0, 1]], [1, 0], [2, 1], 5, 5);
  assert.strictEqual(eat.ate, true);
  assert.strictEqual(eat.body.length, 3);
  assert.strictEqual(P.advance([[4, 0], [3, 0]], [1, 0], null, 5, 5), null);
  // food never spawns on the snake
  const f = P.placeFood([[0, 0], [1, 0]], 2, 2, () => 0);
  assert.deepStrictEqual(f, [0, 1]);
  assert.strictEqual(P.placeFood([[0, 0]], 1, 1), null);
});

test('pixelart snake: a full autoplay run stays legal and makes progress', () => {
  const P = W.pixelart;
  let seed = 7;
  const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const g = new P.SnakeGame(24, 14, rng);
  let steps = 0;
  while (!g.over && steps < 4000) {
    const before = g.body.length;
    g.step();
    steps++;
    const seen = new Set(g.body.map(String));
    assert.strictEqual(seen.size, g.body.length, 'body overlaps itself');
    g.body.forEach(c => assert.ok(c[0] >= 0 && c[0] < 24 && c[1] >= 0 && c[1] < 14));
    assert.ok(g.body.length >= before);
  }
  assert.ok(g.eaten >= 3, 'snake should eat several apples, ate ' + g.eaten);
  g.reset();
  assert.strictEqual(g.body.length, 1);
  assert.strictEqual(g.over, false);
});
