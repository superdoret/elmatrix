// T32: a city picked from the picker must be stored as "Name|Zone" through EVERY user path (and survive save/load).
const test = require('node:test');
const assert = require('node:assert');
const E = require('./load.js');
const S = require('../js/settings.js');
const { SettingsModel } = require('../js/settingsmodel.js');
const { create } = require('../js/pickers.js');

const press = (m, ...k) => k.forEach(n => m.handleKey(n));
function open(settings) {
  const m = new SettingsModel(settings, { providers: create({ getJson: () => Promise.reject(new Error('offline')), apiKey: () => '123' }) });
  const go = l => { for (let i = 0; i < 60 && m.view().rows[m.view().cursor].label !== l; i++) m.handleKey('down'); };
  go('Reloj mundial'); m.handleKey('right'); go('Ciudades'); m.handleKey('ok');
  return { m, go };
}
const reload = st => S.merge(JSON.parse(JSON.stringify(st))); // what a save + restart does
const zonesOf = st => st.widgets.worldclock.config.zones;
const typeText = (m, t) => t.split('').forEach(c => m.typeChar(c));
const every = z => z.every(e => /^[^|]+\|[A-Za-z_\/+-]+$/.test(e));

test('add via typed filter (buenos) then Listo then OK', () => {
  const st = S.defaults(), { m, go } = open(st);
  go('+ Añadir'); press(m, 'ok', 'ok'); typeText(m, 'buenos'); m.finishKeyboard(); press(m, 'ok');
  assert.ok(zonesOf(st).includes('Buenos Aires|America/Argentina/Buenos_Aires'), JSON.stringify(zonesOf(st)));
  assert.ok(every(zonesOf(reload(st))), JSON.stringify(zonesOf(reload(st))));
});

test('add from the region list without typing (every region, first and later results)', () => {
  for (const regionClicks of [0, 4]) for (const downs of [0, 3]) {
    const st = S.defaults(), { m, go } = open(st);
    go('+ Añadir'); press(m, 'ok', 'up'); for (let i = 0; i < regionClicks; i++) m.handleKey('right');
    press(m, 'down'); for (let i = 0; i < downs; i++) m.handleKey('down'); // on the query row, then results
    m.handleKey('down'); m.handleKey('ok');
    assert.ok(every(zonesOf(st)), 'live ' + JSON.stringify(zonesOf(st)));
  }
});

test('editing an existing entry with OK replaces it by a full "Name|Zone"', () => {
  const st = S.defaults(), { m } = open(st);
  press(m, 'ok', 'ok'); typeText(m, 'buenos'); m.finishKeyboard(); press(m, 'ok');
  assert.strictEqual(zonesOf(st)[0], 'Buenos Aires|America/Argentina/Buenos_Aires');
  assert.ok(every(zonesOf(reload(st))));
});

test('every one of the 266 cities, picked through the model, is stored with its zone and survives save/load', () => {
  const Ci = E.cities;
  for (const c of Ci.CITIES) {
    const st = S.defaults(); st.widgets.worldclock.config.zones = [];
    const { m, go } = open(st);
    go('+ Añadir'); press(m, 'ok', 'ok'); typeText(m, c.name.slice(0, 40)); m.finishKeyboard();
    // pick exactly this city among the results
    for (let i = 0; i < 300 && m.view().rows[m.view().cursor].label !== c.name; i++) m.handleKey('down');
    m.handleKey('ok');
    assert.deepStrictEqual(st.widgets.worldclock.config.zones, [c.name + '|' + c.zone], 'live ' + c.name); // before any save/heal
    assert.deepStrictEqual(reload(st).widgets.worldclock.config.zones, [c.name + '|' + c.zone], c.name);
  }
});

test('list coercion never strips the zone from a "Label|Zone" entry', () => {
  const f = require('../js/catalog.js').byId('worldclock').fields[0];
  assert.deepStrictEqual(S.coerceField(f, ['Buenos Aires|America/Argentina/Buenos_Aires', 'Madrid|Europe/Madrid']), ['Buenos Aires|America/Argentina/Buenos_Aires', 'Madrid|Europe/Madrid']);
});

// ---- defensive: legacy / zone-less entries ------------------------------------------------------------------
const C = require('../js/cities.js');
test('city lookup by label: accents, case, spaces, English names; ambiguous or unknown stay unresolved', () => {
  assert.strictEqual(C.resolve('Buenos Aires'), 'America/Argentina/Buenos_Aires');
  assert.strictEqual(C.resolve('  buenos   AIRES '), 'America/Argentina/Buenos_Aires');
  assert.strictEqual(C.resolve('sao paulo'), 'America/Sao_Paulo');
  assert.strictEqual(C.resolve('MÉRIDA'), 'America/Merida');
  assert.strictEqual(C.resolve('New York'), 'America/New_York');
  assert.strictEqual(C.resolve('Nueva York'), 'America/New_York');
  assert.strictEqual(C.resolve('Córdoba'), null, 'Córdoba exists in Argentina and Spain: ambiguous');
  assert.strictEqual(C.resolve('Atlantis'), null); assert.strictEqual(C.resolve(''), null);
});

test('the exact list stored on the TV is healed on load and renders 3 rows', () => {
  const stored = { widgets: { worldclock: { config: { zones: ['Buenos Aires', 'Madrid|Europe/Madrid', 'Melbourne|Australia/Melbourne'] } } } };
  const st = S.merge(stored);
  assert.deepStrictEqual(st.widgets.worldclock.config.zones, ['Buenos Aires|America/Argentina/Buenos_Aires', 'Madrid|Europe/Madrid', 'Melbourne|Australia/Melbourne']);
  // the widget resolves it even without a settings write
  const W = E.widgets.worldclock, es = W.parseEntries(stored.widgets.worldclock.config.zones);
  assert.deepStrictEqual(es.map(e => [e.label, e.zone, e.valid]), [['Buenos Aires', 'America/Argentina/Buenos_Aires', true], ['Madrid', 'Europe/Madrid', true], ['Melbourne', 'Australia/Melbourne', true]]);
});

const fs = require('fs'), path = require('path');
const { Framebuffer } = require('../js/framebuffer.js');
const { createContext } = require('../js/context.js');
const { parseBDF } = require('../js/bdf.js');
const { Scheduler, Signal, isAbort } = require('../js/scheduler.js');
const { FakeClock } = require('./fakeclock.js');
const fonts = {};
['tom-thumb', '5x8', '6x13', '7x14B', '9x18B', '10x20'].forEach(n => { fonts[n] = parseBDF(fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', n + '.bdf'), 'utf8')); });
const tick = () => new Promise(r => setImmediate(r));
async function render(zones, w, h) {
  const clock = new FakeClock(), sch = new Scheduler({ clock: { now: () => clock.now, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock) }, getEnabled: () => [], getPauseSeconds: () => 0, getOrder: () => 'shuffle', runWidget: async () => {} });
  const signal = new Signal(), control = { signal, sleep: ms => sch.sleep(ms, signal), activeNow: () => sch.activeNow(), isPaused: () => false, isPinned: () => false };
  const fb = new Framebuffer(w || 192, h || 101), cfg = Object.assign({}, S.defaults().widgets.worldclock.config, { zones, duration: 2 });
  const ctx = createContext({ fb, fonts, cfg, control, rng: Math.random, audio: null, nowMs: () => Date.UTC(2026, 10, 13, 12, 0, 0) + clock.now });
  const p = E.widgets.worldclock.run(ctx).catch(e => { if (!isAbort(e)) throw e; });
  for (let t = 0; t < 600; t += 50) { clock.advance(50); await tick(); }
  signal.abort(); await p;
  return fb;
}
const lit = fb => fb.data.filter(v => v !== 0).length;

test('an unresolvable entry stays in the list as an invalid row (never dropped); max 6 counts invalid ones', () => {
  const W = E.widgets.worldclock;
  const es = W.parseEntries(['Atlantis', 'Madrid|Europe/Madrid', 'Foo|Nowhere/City', 'Córdoba']);
  assert.deepStrictEqual(es.map(e => e.valid), [false, true, false, false]);
  assert.deepStrictEqual(es.map(e => e.label), ['Atlantis', 'Madrid', 'Foo', 'Córdoba']);
  const many = W.parseEntries(['A', 'B', 'C', 'Madrid|Europe/Madrid', 'D', 'E', 'F', 'G']);
  assert.strictEqual(many.length, 6, 'at most 6, invalid ones included');
  assert.deepStrictEqual(W.parseZones(['Atlantis', 'Madrid|Europe/Madrid']).map(z => z.zone), ['Europe/Madrid']);
});

test('layouts of 1..6 rows render, including invalid rows', async () => {
  const pool = ['Buenos Aires', 'Madrid|Europe/Madrid', 'Atlantis', 'Melbourne|Australia/Melbourne', 'Narnia', 'Tokio|Asia/Tokyo'];
  for (let n = 1; n <= 6; n++) for (const [w, h] of [[192, 101], [96, 43]]) {
    const fb = await render(pool.slice(0, n), w, h);
    assert.ok(lit(fb) > 100, n + ' rows @' + w);
  }
});

test('settings editor: zone-less entries are flagged and OK opens the city picker to fix them; deleting still works', () => {
  const st = S.defaults(); st.widgets.worldclock.config.zones = ['Atlantis', 'Madrid|Europe/Madrid'];
  const { m } = open(st);
  assert.strictEqual(m.view().rows[0].label, 'Atlantis  (sin zona: elige una ciudad)');
  assert.strictEqual(m.view().rows[1].label, 'Madrid');
  m.handleKey('ok'); assert.strictEqual(m.stack[m.stack.length - 1].type, 'picker', 'no keyboard / free-text path: the picker opens');
  press(m, 'ok'); typeText(m, 'lima'); m.finishKeyboard(); m.handleKey('ok'); // pick Lima
  assert.deepStrictEqual(st.widgets.worldclock.config.zones, ['Lima|America/Lima', 'Madrid|Europe/Madrid']);
  const st2 = S.defaults(); st2.widgets.worldclock.config.zones = ['Atlantis'];
  const o2 = open(st2); o2.m.handleKey('yellow'); assert.deepStrictEqual(st2.widgets.worldclock.config.zones, []);
});

// ---- T33: old engines whose Intl throws for real zones (Chromium 38 on the TV) --------------------------------
const U = require('../js/util.js'), Z = require('../js/zones.js');
const TV_THROWS = ['America/Port_of_Spain', 'America/Argentina/Buenos_Aires', 'America/Argentina/Cordoba', 'America/Argentina/Mendoza', 'America/Argentina/Salta', 'America/Argentina/Tucuman',
  'America/Argentina/Ushuaia', 'Asia/Kolkata', 'Asia/Ho_Chi_Minh', 'Asia/Kathmandu', 'Asia/Yangon', 'Africa/Dar_es_Salaam'];
async function withIntl(fake, fn) {
  const keep = Object.getOwnPropertyDescriptor(global, 'Intl');
  try { Object.defineProperty(global, 'Intl', { value: fake, configurable: true, writable: true }); U.setIntlReliable(null); return await fn(); }
  finally { Object.defineProperty(global, 'Intl', keep); U.setIntlReliable(null); }
}
const RealDTF = Intl.DateTimeFormat;
const throwingIntl = () => ({ DateTimeFormat: function (loc, o) { if (o && TV_THROWS.indexOf(o.timeZone) >= 0) throw new RangeError('Invalid time zone specified: ' + o.timeZone); return new RealDTF(loc, o); } });
const SAVED = ['Madrid|Europe/Madrid', 'Melbourne|Australia/Melbourne', 'Buenos Aires|America/Argentina/Buenos_Aires'];
const OLD_DEFAULT = ['Barcelona|Europe/Madrid', 'Rosario|America/Argentina/Cordoba', 'Tokyo|Asia/Tokyo'];

for (const [name, mk] of [['Intl throws for the 12 zones the TV rejects', throwingIntl], ['Intl missing entirely', () => undefined]]) {
  test('T33 ' + name + ': all 169 picker zones are valid and use the table; saved and default lists render 3 valid rows', async () => {
    await withIntl(mk(), async () => {
      const W = E.widgets.worldclock, zones = E.cities.zones();
      assert.strictEqual(zones.length, 169);
      const when = new Date(Date.UTC(2026, 6, 1, 12, 30, 0));
      zones.forEach(z => { assert.strictEqual(U.zoneValid(z), true, z); assert.deepStrictEqual(U.zoneParts(when, z), Z.parts(when, z), z); });
      TV_THROWS.forEach(z => assert.strictEqual(U.zoneValid(z), true, z));
      assert.strictEqual(U.zoneValid('Mars/Olympus'), false);
      for (const list of [SAVED, OLD_DEFAULT]) {
        const es = W.parseEntries(list);
        assert.deepStrictEqual(es.map(e => e.valid), [true, true, true], JSON.stringify(list));
        const fb = await render(list, 192, 101);
        assert.ok(lit(fb) > 500);
      }
      // every picker zone renders without throwing through the widget path
      for (let i = 0; i < zones.length; i += 6) { const fb = await render(zones.slice(i, i + 6).map(z => z.split('/').pop().replace(/_/g, ' ') + '|' + z), 192, 101); assert.ok(lit(fb) > 100); }
    });
  });
}

test('T33 times for Buenos Aires / Kolkata / Kathmandu are the real ones even when Intl rejects them', async () => {
  await withIntl(throwingIntl(), () => {
    const d = new Date(Date.UTC(2026, 10, 13, 12, 0, 0));
    assert.deepStrictEqual([U.zoneParts(d, 'America/Argentina/Buenos_Aires').h, U.zoneParts(d, 'Asia/Kolkata').h, U.zoneParts(d, 'Asia/Kathmandu').h, U.zoneParts(d, 'Asia/Kathmandu').mi], [9, 17, 17, 45]);
  });
});

test('API: the city helpers used by the TV code are exported under the names the code calls', () => {
  ['resolve', 'parseEntry', 'filter', 'zones', 'norm'].forEach(k => assert.strictEqual(typeof E.cities[k], 'function', k));
  assert.strictEqual(E.cities, require('../js/cities.js'));
  assert.strictEqual(typeof E.widgets.worldclock.parseEntries, 'function');
});
