// Widgets reworked for the TV fixes: countdown paging, forecast city search/migration, sports parsers and data loading.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { parseBDF } = require('../js/bdf.js');
const S = require('../js/settings.js');
const { FakeClock } = require('./fakeclock.js');
const W = E.widgets;

const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
const fonts = {};
['tom-thumb', '5x8', '6x13', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const tick = () => new Promise(r => setImmediate(r));
async function advance(clock, ms, step) { step = step || 50; for (let t = 0; t < ms; t += step) { clock.advance(step); await tick(); } }
const adapter = c => ({ now: () => c.now, setTimeout: c.setTimeout.bind(c), clearTimeout: c.clearTimeout.bind(c) });
const NOW = Date.UTC(2026, 10, 13, 12, 0, 0); // 13 Nov 2026

function harness(id, cfgOver, net, saved) {
  const clock = new FakeClock();
  const sch = new Scheduler({ clock: adapter(clock), getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  const signal = new Signal();
  const control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => false };
  const fb = new Framebuffer(192, 108);
  const cfg = Object.assign({}, S.defaults().widgets[id].config, cfgOver || {});
  const ctx = createContext({ fb, fonts, cfg, control, net, rng: () => 0.5, audio: null, nowMs: () => NOW + clock.now, save: () => { if (saved) saved.n++; } });
  return { clock, fb, ctx, cfg, signal };
}
const sig = fb => fb.data.reduce((a, v, i) => (a + v * (i % 97 + 1)) | 0, 0);
const lit = fb => fb.data.filter(v => v !== 0).length;

// ---- countdown -----------------------------------------------------------------------------------------------
const evs = n => Array.from({ length: n }, (_, i) => 'Evento ' + (i + 1) + '|' + new Date(Date.UTC(2026, 10, 14 + (i % 28))).toISOString().slice(0, 10));
const today = { y: 2026, m: 11, d: 13 };

[1, 3, 7, 20].forEach(n => {
  test('countdown: ' + n + ' event(s) are all listed, paged 5 at a time above 4, with the right duration and page cycle', () => {
    const c = W.countdown, b = c.buildCountdown(c.parseEvents(evs(n)), today, false);
    assert.strictEqual(b.rows.length, n, 'no event is dropped');
    const pages = c.paginate(b.rows);
    assert.deepStrictEqual(pages.map(p => p.length), n <= 4 ? [n] : Array.from({ length: Math.ceil(n / 5) }, (_, i) => Math.min(5, n - i * 5)));
    assert.deepStrictEqual([].concat(...pages).map(r => r.name), b.rows.map(r => r.name), 'pages hold every row once, in order');
    const days = b.rows.map(r => r.days);
    assert.deepStrictEqual(days, days.slice().sort((x, y) => x - y), 'sorted by date');
    const secs = c.totalSeconds(8, pages.length);
    assert.strictEqual(secs, pages.length > 1 ? Math.max(8, pages.length * c.PAGE_SECS) : 8);
    // every page is visited within the total duration
    const seen = new Set(); for (let t = 0; t < secs; t += 0.5) seen.add(c.pageAt(t, pages.length));
    assert.strictEqual(seen.size, pages.length);
    assert.strictEqual(c.pageAt(0, 0), 0);
  });
  test('countdown: ' + n + ' event(s) render on every page (not blank, pages differ, indicator only when paged)', () => {
    const c = W.countdown, h = harness('countdown', { events: evs(n) }), pages = c.paginate(c.buildCountdown(c.parseEvents(evs(n)), today, false).rows);
    const sigs = pages.map(rows => { h.fb.clear(0); c.drawPage(h.ctx, rows, n > 4); assert.ok(lit(h.fb) > 50); return sig(h.fb); });
    assert.strictEqual(new Set(sigs).size, pages.length, 'each page looks different');
  });
});

test('countdown: identical dates keep list order; past events hide only when show_past is off; invalid ones are listed last', () => {
  const c = W.countdown;
  const list = ['B|2026-12-01', 'A|2026-12-01', 'Ayer|2026-11-12', 'Roto|2026-02-30', 'C|2026-11-13'];
  const off = c.buildCountdown(c.parseEvents(list), today, false);
  assert.deepStrictEqual(off.rows.map(r => r.name), ['C', 'B', 'A', 'Roto']);
  assert.strictEqual(off.hiddenPast, 1);
  const on = c.buildCountdown(c.parseEvents(list), today, true);
  assert.deepStrictEqual(on.rows.map(r => r.name), ['C', 'B', 'A', 'Ayer', 'Roto']);
  assert.strictEqual(c.buildCountdown([], today, false).rows.length, 0);
  assert.deepStrictEqual(c.paginate([]), []);
});

test('countdown run: stays long enough for every page, the page indicator shows, an empty/hidden list still renders', async () => {
  const h = harness('countdown', { events: evs(12), duration: 3 });
  const done = { v: false }; const p = W.countdown.run(h.ctx).then(() => { done.v = true; });
  await advance(h.clock, 17000); assert.strictEqual(done.v, false, '3 pages x 6 s = 18 s despite duration 3');
  await advance(h.clock, 2000); assert.strictEqual(done.v, true); await p;
  const e = harness('countdown', { events: ['Ayer|2020-01-01'], show_past: false, duration: 2 });
  const p2 = W.countdown.run(e.ctx); await advance(e.clock, 2500); await p2;
  assert.ok(lit(e.fb) > 20, 'shows "Sin eventos próximos"');
});

// Draws one page and returns the framebuffer plus the boxes the widget reports for its texts and stars.
function drawRows(rows, listMode, t, quality, height) {
  const c = W.countdown, h = harness('countdown');
  if (height) { h.fb.resize(192, height); h.ctx.h = height; }
  if (quality) h.ctx.quality = quality;
  h.fb.clear(0);
  const boxes = c.drawPage(h.ctx, rows, listMode, t);
  return { fb: h.fb, boxes };
}
const row = (name, days, star) => ({ name, days, invalid: false, star });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const LAYOUTS = {
  single: [[row('Navidad', 18, true)], false],
  singleLong: [[row('Aniversario de los abuelos en la playa', 30, true)], false],
  singleToday: [[row('Navidad', 0, true)], false],
  grouped: [[row('Hoy es el dia', 0, true), row('Un nombre larguisimo para probar el recorte', 12, true), row('Viaje', 20, false), row('Otro', 31, true)], false],
  list: [[row('Hoy', 0, true), row('Manana', 1, true), row('Un nombre larguisimo para probar el recorte', 12, true), row('Viaje', 20, false), row('Otro', 31, true)], true]
};

Object.keys(LAYOUTS).forEach(name => {
  test('countdown highlight (' + name + '): stars and sparkles never cover the text, at any moment', () => {
    const [rows, listMode] = LAYOUTS[name];
    [100, 108].forEach(height => [0, 0.4, 1.3, 2.7, 4.9].forEach(t => {
      const { fb, boxes } = drawRows(rows, listMode, t, 1, height);
      const texts = boxes.filter(b => b.kind === 'text'), stars = boxes.filter(b => b.kind === 'star');
      assert.ok(stars.length >= rows.filter(r => r.star).length, 'every highlighted row has a star');
      stars.forEach(s => {
        assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.w <= 192 && s.y + s.h <= height, 'star on screen');
        texts.forEach(tx => assert.ok(!overlap(s, tx), 'star over text at t=' + t));
      });
      const plain = drawRows(rows.map(r => Object.assign({}, r, { star: false })), listMode, t, 1, height);
      assert.ok(plain.boxes.every(b => b.kind === 'text'), 'no decoration without a highlight');
      texts.forEach(b => {
        for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
          const px = fb.getPixel(x, y);
          assert.ok(px === b.color || px === b.background, 'foreign pixel in a text box at ' + x + ',' + y + ' t=' + t);
        }
      });
    }));
  });
});

test('countdown highlight: gold name, twinkling animation, confetti only when it is today, fewer particles on low quality', () => {
  const at = (days, t, quality) => drawRows([row('Navidad', days, true)], false, t, quality);
  const later = at(18, 0), today = at(0, 0);
  assert.strictEqual(later.boxes.find(b => b.kind === 'text').color, 0xffd23c);
  assert.notStrictEqual(sig(later.fb), sig(at(18, 0.7).fb), 'animated');
  const confetti = r => { let n = 0; const texts = r.boxes.filter(b => b.kind !== 'decor'); for (let y = 0; y < 108; y++) for (let x = 0; x < 192; x++) if (r.fb.getPixel(x, y) && !texts.some(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)) n++; return n; };
  assert.ok(confetti(today) > confetti(later) + 30, 'celebration on the day');
  assert.ok(confetti(at(0, 0, 0.3)) < confetti(today), 'performance levels scale the particles');
});

// ---- forecast ---------------------------------------------------------------------------------------------
test('forecast: geocoding search results parse to name, coordinates, time zone, region and country', () => {
  const r = W.forecast.parseSearch(fx('geocoding/rosario'));
  assert.strictEqual(r.length, 5);
  assert.deepStrictEqual(r[0], { name: 'Rosario', lat: -32.94682, lon: -60.63932, timezone: 'America/Argentina/Cordoba', region: 'Provincia de Santa Fe', country: 'Argentina' });
  assert.strictEqual(W.forecast.placeSub(r[0]), 'Provincia de Santa Fe, Argentina');
  assert.strictEqual(W.forecast.placeSub({ region: '', country: 'Chile' }), 'Chile');
  assert.deepStrictEqual(W.forecast.parseSearch(fx('geocoding/empty')), [], 'no "results" key = no match');
  assert.deepStrictEqual(W.forecast.parseSearch(null), []);
  assert.deepStrictEqual(W.forecast.parseSearch({ results: [{ name: 'X' }, { name: 'Y', latitude: 'a', longitude: 1 }, null] }), []);
  assert.strictEqual(W.forecast.searchUrl(' São Paulo '), 'https://geocoding-api.open-meteo.com/v1/search?count=10&language=es&format=json&name=S%C3%A3o%20Paulo');
});

test('forecast run: a saved place needs no geocoding; a migrated text city is geocoded once and persisted', async () => {
  const calls = [], net = { getJson(url) { calls.push(url); return Promise.resolve(url.includes('geocoding') ? fx('geocoding/rosario') : fx('forecast')); } };
  const ok = harness('forecast', { duration: 1 }, net);
  const p = W.forecast.run(ok.ctx); await advance(ok.clock, 1500); await p;
  assert.ok(calls.length === 1 && calls[0].includes('latitude=41.38879'), calls.join('\n'));
  const saved = { n: 0 }, old = harness('forecast', { place: { name: 'Rosario', pending: true }, duration: 1 }, net, saved);
  calls.length = 0;
  const p2 = W.forecast.run(old.ctx); await advance(old.clock, 1500); await p2;
  assert.ok(calls[0].includes('geocoding') && calls[0].includes('name=Rosario'));
  assert.strictEqual(old.cfg.place.timezone, 'America/Argentina/Cordoba');
  assert.strictEqual(old.cfg.place.pending, undefined);
  assert.strictEqual(saved.n, 1, 'settings were saved');
  assert.ok(calls[1].includes('latitude=-32.94682'));
  // unknown city: "Ciudad no encontrada" and nothing saved
  const none = harness('forecast', { place: { name: 'Zzzzz', pending: true }, duration: 1 }, { getJson: () => Promise.resolve(fx('geocoding/empty')) }, saved);
  const p3 = W.forecast.run(none.ctx); await advance(none.clock, 4500); await p3;
  assert.strictEqual(saved.n, 1);
});

// ---- sports ----------------------------------------------------------------------------------------------
const SP = W.sports;
test('sports: sports list parses with Spanish labels, known sports first', () => {
  const s = SP.parseSports(fx('sportsdb/all_sports'));
  assert.deepStrictEqual(s, [{ value: 'Soccer', label: 'Fútbol' }, { value: 'Motorsport', label: 'Automovilismo' }]);
  assert.deepStrictEqual(SP.parseSports({ sports: [{ strSport: 'Zorbing' }, { strSport: 'Tennis' }, { strSport: 'Soccer' }] }).map(x => x.label), ['Fútbol', 'Tenis', 'Zorbing']);
  assert.deepStrictEqual(SP.parseSports({}), []);
  assert.strictEqual(SP.defaultSports()[0].label, 'Fútbol');
});

test('sports: team search parsing, sport filter, duplicates and bad rows', () => {
  const t = SP.parseTeams(fx('sportsdb/searchteams_barcelona'));
  assert.deepStrictEqual(t, [{ id: '133739', name: 'Barcelona', sport: 'Soccer', league: 'Spanish La Liga', leagueId: '4335', country: 'Spain', stadium: 'Spotify Camp Nou' }]);
  assert.strictEqual(SP.parseTeams(fx('sportsdb/searchteams_barcelona'), 'Basketball').length, 0);
  assert.strictEqual(SP.parseTeams({ teams: [{ idTeam: '1', strTeam: 'A' }, { idTeam: '1', strTeam: 'A' }, { strTeam: 'no id' }, null] }).length, 1);
  assert.deepStrictEqual(SP.parseTeams({ teams: null }), []);
  assert.strictEqual(SP.pickTeam(fx('sportsdb/searchteams_barcelona'), 'barcelona').idTeam, '133739');
});

test('sports: events, results and fixtures from canned JSON (live shapes), times are UTC converted to local', () => {
  const last = SP.parseEvents(fx('sportsdb/eventslast')), next = SP.parseEvents(fx('sportsdb/eventsnext'));
  assert.strictEqual(last.length, 1);
  assert.deepStrictEqual([last[0].home, last[0].away, last[0].homeScore, last[0].awayScore, last[0].league, last[0].venue], ['Barcelona', 'Aston Villa', 3, 0, 'UEFA Champions League', 'Spotify Camp Nou']);
  assert.strictEqual(last[0].ts, Date.UTC(2026, 10, 3, 20, 0, 0));
  assert.strictEqual(next[0].homeScore, null);
  const team = { id: '133739', name: 'Barcelona' };
  assert.strictEqual(SP.outcome(last[0], team), 'W');
  assert.strictEqual(SP.outcome({ home: 'X', away: 'Barcelona', homeId: '1', awayId: '133739', homeScore: 2, awayScore: 2 }, team), 'D');
  assert.strictEqual(SP.outcome({ home: 'X', away: 'Barcelona', homeId: '1', awayId: '133739', homeScore: 2, awayScore: 1 }, team), 'L');
  // merging team feeds with league feeds: only the team's matches, no duplicates, newest/oldest ordering helpers
  const league = SP.parseEvents(fx('sportsdb/eventspastleague')), leagueNext = SP.parseEvents(fx('sportsdb/eventsnextleague'));
  const all = SP.mergeEvents([last, next, league, leagueNext, last], team);
  assert.ok(all.every(e => e.homeId === '133739' || e.awayId === '133739'));
  assert.strictEqual(new Set(all.map(e => e.id)).size, all.length);
  const res = SP.recentResults(all, 5), up = SP.upcoming(all, Date.UTC(2026, 10, 13), 5);
  assert.deepStrictEqual(res.map(r => r.day).length, 2, 'free tier: eventslast + eventspastleague give two results');
  assert.ok(res[0].ts > res[1].ts, 'most recent first');
  assert.ok(up.every(e => e.homeScore === null) && up[0].ts <= (up[1] || up[0]).ts);
  assert.strictEqual(SP.upcoming(all, Date.UTC(2030, 0, 1), 5).length, 0);
  assert.deepStrictEqual(SP.parseEvents({}), []);
  assert.deepStrictEqual(SP.parseEvents({ results: [{ strHomeTeam: 'A' }] }), [], 'events without a date are dropped');
  assert.strictEqual(SP.formatWhen({ strTimestamp: '2026-11-15T20:00:00' }).length, 11);
  assert.strictEqual(SP.eventDate({ dateEvent: '2026-11-15' }).hasTime, false);
});

test('sports: standings parse, the team row is found, season candidates follow the calendar', () => {
  const t = SP.parseTable(fx('sportsdb/lookuptable'));
  assert.strictEqual(t.length, 5);
  assert.deepStrictEqual([t[0].rank, t[0].name, t[0].points, t[0].played, t[0].win, t[0].draw, t[0].loss, t[0].gd, t[0].form], [1, 'Barcelona', 94, 38, 31, 1, 6, 59, 'LWLWW']);
  assert.strictEqual(SP.teamRow(t, { id: '133739', name: 'x' }).rank, 1);
  assert.strictEqual(SP.teamRow(t, { id: '999', name: 'barcelona' }).rank, 1);
  assert.strictEqual(SP.teamRow(t, { id: '999', name: 'Nobody' }), null);
  assert.deepStrictEqual(SP.parseTable({}), []);
  assert.deepStrictEqual(SP.seasonCandidates(new Date(2026, 10, 13)), ['2026-2027', '2026']);
  assert.deepStrictEqual(SP.seasonCandidates(new Date(2027, 2, 1)), ['2026-2027', '2027']);
});

function sportsNet(fail) {
  const map = [['lookupteam', 'sportsdb/searchteams_barcelona'], ['searchteams', 'sportsdb/searchteams_barcelona'], ['eventslast', 'sportsdb/eventslast'], ['eventspastleague', 'sportsdb/eventspastleague'],
    ['eventsnextleague', 'sportsdb/eventsnextleague'], ['eventsnext', 'sportsdb/eventsnext'], ['lookuptable', 'sportsdb/lookuptable']];
  const calls = [];
  return { calls, getJson(url) {
    calls.push(url);
    if (fail && fail.some(f => url.includes(f))) return Promise.reject(new Error('HTTP 429'));
    for (const [k, f] of map) if (url.includes(k)) return Promise.resolve(fx(f));
    return Promise.reject(new Error('unexpected ' + url));
  } };
}

test('sports load: team, results, fixtures and standing come from the live-shaped fixtures; offline pieces are skipped', async () => {
  const net = sportsNet(), h = harness('sports', {}, net);
  const d = await SP.load(h.ctx, h.cfg);
  assert.strictEqual(d.team.stadium, 'Spotify Camp Nou');
  assert.strictEqual(d.results.length, 2); assert.ok(d.next.length >= 1);
  assert.strictEqual(d.mine.rank, 1);
  assert.ok(net.calls.some(u => u.includes('/123/lookupteam.php?id=133739')), 'key 123 + stored team id');
  assert.ok(net.calls.some(u => u.includes('lookuptable.php?l=4335&s=2026-2027')));
  const pages = SP.buildPages(d);
  assert.deepStrictEqual(pages.map(p => p.kind), ['results', 'next', 'table', 'info']);
  pages.forEach((p, i) => { SP.drawPage(h.ctx, d, pages, i); assert.ok(lit(h.fb) > 100, p.kind); });
  // rate-limited extras: still a usable (smaller) result
  const part = harness('sports', {}, sportsNet(['eventspastleague', 'eventsnextleague', 'lookuptable']));
  const d2 = await SP.load(part.ctx, part.cfg);
  assert.strictEqual(d2.results.length, 1); assert.deepStrictEqual(SP.buildPages(d2).map(p => p.kind), ['results', 'next', 'info']);
  // the team lookup itself failing is "offline"
  const bad = harness('sports', {}, sportsNet(['lookupteam']));
  await assert.rejects(SP.load(bad.ctx, bad.cfg), /429/);
});

test('sports load: a team saved by name only is looked up, remembered with its id, key "3" maps to 123', async () => {
  const net = sportsNet(), saved = { n: 0 }, h = harness('sports', { team: { name: 'barcelona' }, api_key: '3' }, net, saved);
  const d = await SP.load(h.ctx, h.cfg);
  assert.ok(net.calls[0].includes('/123/searchteams.php?t=barcelona'));
  assert.deepStrictEqual(h.cfg.team, { id: '133739', name: 'Barcelona', sport: 'Soccer', league: 'Spanish La Liga', leagueId: '4335', country: 'Spain' });
  assert.strictEqual(saved.n, 1); assert.ok(d.team.id);
  const none = harness('sports', { team: { name: 'zzz' } }, { getJson: () => Promise.resolve({ teams: null }) });
  assert.strictEqual(await SP.load(none.ctx, none.cfg), null);
});

test('sports run: shows every page, lasts at least pages x 5 s, and handles offline / no team', async () => {
  const h = harness('sports', { duration: 2 }, sportsNet()), done = { v: false };
  const p = SP.run(h.ctx).then(() => { done.v = true; });
  await advance(h.clock, 19000, 100); assert.strictEqual(done.v, false, '4 pages x 5 s');
  await advance(h.clock, 3000, 100); assert.strictEqual(done.v, true); await p;
  const off = harness('sports', { duration: 2 }, { getJson: () => Promise.reject(new Error('offline')) });
  const p2 = SP.run(off.ctx); await advance(off.clock, 7000); await p2;
  assert.ok(lit(off.fb) > 20);
  const empty = harness('sports', { team: { name: '' } }, sportsNet());
  empty.cfg.team = { name: '' };
  const p3 = SP.run(empty.ctx); await advance(empty.clock, 4500); await p3;
});
