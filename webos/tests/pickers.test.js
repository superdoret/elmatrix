// Shared list editor, search picker and date picker (pure model, driven by remote keys) and the lists they edit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('./load.js');
const S = require('../js/settings.js');
const { SettingsModel } = require('../js/settingsmodel.js');
const { create } = require('../js/pickers.js');
const { FakeClock } = require('./fakeclock.js');

const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
const press = (m, ...names) => names.map(n => m.handleKey(n));
const tick = () => new Promise(r => setImmediate(r));
const type = (m, text) => text.split('').forEach(ch => m.typeChar(ch));

// A model with real providers, a fake network (url -> JSON or error) and fake timers.
function setup(urls, today) {
  const settings = S.defaults(), clock = new FakeClock(), calls = [], async = { n: 0 };
  const net = { getJson(url) {
    calls.push(url);
    for (const [k, v] of Object.entries(urls || {})) if (url.includes(k)) return v instanceof Error ? Promise.reject(v) : v instanceof Promise ? v : Promise.resolve(v);
    return Promise.reject(new Error('unexpected ' + url));
  } };
  const providers = create({ getJson: (u, ttl) => net.getJson(u, ttl), apiKey: () => '123' });
  const m = new SettingsModel(settings, { providers, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock), onAsync: () => async.n++, today: () => today || new Date(2026, 10, 13) });
  return { m, settings, clock, calls, async };
}
function openField(m, widgetLabel, fieldLabel) {
  for (let i = 0; i < 40 && m.view().rows[m.view().cursor].label !== widgetLabel; i++) m.handleKey('down');
  m.handleKey('right');
  for (let i = 0; i < 40 && m.view().rows[m.view().cursor].label !== fieldLabel; i++) m.handleKey('down');
  assert.strictEqual(m.view().rows[m.view().cursor].label, fieldLabel);
  m.handleKey('ok');
}
const focused = m => m.view().rows[m.view().cursor];
function gotoRow(m, label) { for (let i = 0; i < 700 && focused(m).label !== label; i++) m.handleKey('down'); assert.strictEqual(focused(m).label, label); }
const finish = m => m.finishKeyboard();

// ---- list editor -----------------------------------------------------------------------------------------
test('list editor: phrases list shows the 56 defaults, edit/add/delete, counter and paging', () => {
  const { m, settings } = setup();
  openField(m, 'Frases positivas', 'Lista de frases');
  let v = m.view();
  assert.strictEqual(v.type, 'list');
  assert.strictEqual(v.rows.length, 56 + 3, '56 phrases + add + restore + back');
  assert.match(v.counter, /^56 elementos {2}·  1\/56$/);
  press(m, 'right'); // page down: 10 rows
  assert.strictEqual(m.view().cursor, 10);
  press(m, 'left', 'left');
  assert.strictEqual(m.view().cursor, 0, 'clamped at the top');
  for (let i = 0; i < 9; i++) press(m, 'right'); // beyond the end of the phrases clamps to the last row
  assert.strictEqual(m.view().cursor, 59 - 1);
  assert.strictEqual(focused(m).label, 'Volver');
  press(m, 'right', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left'); // back near the top
  m.handleKey('up'); // wraps? no: from 0 up goes to the last row
  // edit phrase 0
  m.handleKey('down');
  while (m.view().cursor !== 0) m.handleKey('down');
  press(m, 'ok');
  assert.strictEqual(m.view().mode, 'keyboard');
  assert.strictEqual(m.view().text, settings.widgets.phrases.config.phrases[0]);
  for (let i = 0; i < 200; i++) m.backspace();
  type(m, 'HOLA MUNDO');
  finish(m);
  assert.strictEqual(settings.widgets.phrases.config.phrases[0], 'HOLA MUNDO');
  // delete with yellow
  press(m, 'yellow');
  assert.strictEqual(settings.widgets.phrases.config.phrases.length, 55);
  // add: long phrases are accepted up to maxLen (160), not the old 60
  gotoRow(m, '+ Añadir'); press(m, 'ok');
  type(m, 'X'.repeat(200)); // physical keyboard
  assert.strictEqual(m.view().text.length, 160);
  finish(m);
  const list = settings.widgets.phrases.config.phrases;
  assert.strictEqual(list.length, 56);
  assert.strictEqual(list[55].length, 160);
});

test('list editor: empty text on edit deletes, empty text on add adds nothing', () => {
  const { m, settings } = setup();
  openField(m, 'Palabra', 'Lista de palabras');
  assert.strictEqual(m.view().rows.length, 252 + 3);
  press(m, 'ok');
  for (let i = 0; i < 40; i++) m.backspace();
  finish(m);
  assert.strictEqual(settings.widgets.word.config.words.length, 251);
  gotoRow(m, '+ Añadir'); press(m, 'ok'); finish(m);
  assert.strictEqual(settings.widgets.word.config.words.length, 251);
});

test('list editor: "Restaurar lista original" asks for confirmation and any other key cancels', () => {
  const { m, settings } = setup();
  openField(m, 'Palabra', 'Lista de palabras');
  settings.widgets.word.config.words = ['uno', 'dos'];
  gotoRow(m, 'Restaurar lista original');
  press(m, 'ok');
  assert.strictEqual(focused(m).label, '¿Seguro? OK para restaurar la lista original');
  assert.strictEqual(settings.widgets.word.config.words.length, 2, 'not restored yet');
  press(m, 'up', 'down'); // cancel
  assert.strictEqual(focused(m).label, 'Restaurar lista original');
  press(m, 'ok', 'ok');
  assert.strictEqual(settings.widgets.word.config.words.length, 252);
  assert.deepStrictEqual(settings.widgets.word.config.words, E.data.words);
  assert.notStrictEqual(settings.widgets.word.config.words, E.data.words, 'a copy, never the shared default');
});

test('list editor: at the entry limit "+ Añadir" disappears; a list can be emptied; widgets fall back to the defaults', () => {
  const { m, settings } = setup();
  settings.widgets.worldclock.config.zones = ['A|UTC', 'B|UTC', 'C|UTC', 'D|UTC', 'E|UTC', 'F|UTC'];
  openField(m, 'Reloj mundial', 'Ciudades');
  assert.ok(!m.view().rows.some(r => r.label === '+ Añadir'), 'max 6 cities');
  settings.widgets.phrases.config.phrases = [];
  assert.deepStrictEqual(E.widgets.phrases.pool(settings.widgets.phrases.config), E.data.phrases);
  settings.widgets.word.config.words = [];
  assert.deepStrictEqual(E.widgets.word.pool(settings.widgets.word.config), E.data.words);
  assert.deepStrictEqual(E.widgets.word.pool({ words: ['x'] }), ['x']);
});

test('settings: stored phrase/word lists survive reload, empty lists stay empty, limits apply', () => {
  const st = S.defaults();
  st.widgets.phrases.config.phrases = ['UNA', 'DOS'];
  const back = S.merge(JSON.parse(JSON.stringify(st)));
  assert.deepStrictEqual(back.widgets.phrases.config.phrases, ['UNA', 'DOS']);
  st.widgets.word.config.words = [];
  assert.deepStrictEqual(S.merge(JSON.parse(JSON.stringify(st))).widgets.word.config.words, []);
  const f = require('../js/catalog.js').byId('word').fields[1];
  assert.strictEqual(S.coerceField(f, new Array(900).fill('a')).length, 600);
  assert.strictEqual(S.coerceField(f, ['x'.repeat(100)])[0].length, 24);
});

// ---- city picker (world clock) ----------------------------------------------------------------------------
test('city picker: the list shows names; add through region filter and typing; duplicates are ignored', () => {
  const { m, settings } = setup();
  openField(m, 'Reloj mundial', 'Ciudades');
  assert.deepStrictEqual(m.view().rows.slice(0, 3).map(r => r.label), ['Barcelona', 'Rosario', 'Tokyo']);
  gotoRow(m, '+ Añadir'); press(m, 'ok');
  let v = m.view();
  assert.strictEqual(v.type, 'picker');
  assert.strictEqual(v.rows[0].label, 'Región'); assert.strictEqual(v.rows[0].value, 'Todas');
  assert.strictEqual(v.rows[1].label, 'Buscar');
  const total = v.rows.filter(r => r.kind === 'result').length;
  assert.ok(total >= 250, 'a few hundred cities: ' + total);
  // region filter: left/right on the filter row
  press(m, 'up'); // cursor starts on the query row; go to the filter row
  assert.strictEqual(m.view().cursor, 0);
  press(m, 'right');
  assert.strictEqual(m.view().rows[0].value, 'Europa');
  const eu = m.view().rows.filter(r => r.kind === 'result').map(r => r.label);
  assert.ok(eu.includes('Madrid') && !eu.includes('Tokio'));
  assert.deepStrictEqual(eu.slice(0, 3), ['Alicante', 'Ámsterdam', 'Andorra la Vieja'], 'alphabetical ignoring accents');
  press(m, 'left');
  assert.strictEqual(m.view().rows[0].value, 'Todas');
  // type-to-filter in the keyboard (live)
  press(m, 'down', 'ok');
  assert.strictEqual(m.view().mode, 'keyboard');
  type(m, 'sao');
  assert.deepStrictEqual(m.view().preview.lines, ['São Paulo  ·  América del Sur']);
  assert.strictEqual(m.view().preview.status, '1 resultado');
  finish(m);
  assert.strictEqual(m.view().rows[1].value, 'sao');
  assert.strictEqual(focused(m).label, 'São Paulo', 'the cursor lands on the first result');
  press(m, 'ok');
  assert.strictEqual(m.view().type, 'list');
  assert.deepStrictEqual(settings.widgets.worldclock.config.zones, ['Barcelona|Europe/Madrid', 'Rosario|America/Argentina/Cordoba', 'Tokyo|Asia/Tokyo', 'São Paulo|America/Sao_Paulo']);
  // the same city again does not duplicate
  gotoRow(m, '+ Añadir'); press(m, 'ok', 'ok'); type(m, 'sao'); finish(m); press(m, 'ok');
  assert.strictEqual(settings.widgets.worldclock.config.zones.length, 4);
});

test('city picker: no match, picking replaces when editing, back leaves the list untouched', () => {
  const { m, settings } = setup();
  openField(m, 'Reloj mundial', 'Ciudades');
  press(m, 'ok'); // edit "Barcelona"
  assert.strictEqual(m.view().type, 'picker');
  press(m, 'ok'); type(m, 'zzzz'); finish(m);
  assert.strictEqual(m.view().counter, 'Sin resultados');
  assert.strictEqual(m.view().rows.filter(r => r.kind === 'result').length, 0);
  press(m, 'ok'); for (let i = 0; i < 4; i++) m.backspace(); type(m, 'lima'); finish(m);
  press(m, 'ok');
  assert.strictEqual(settings.widgets.worldclock.config.zones[0], 'Lima|America/Lima');
  press(m, 'ok', 'back'); // open again and leave
  assert.strictEqual(m.view().type, 'list');
  assert.strictEqual(settings.widgets.worldclock.config.zones.length, 3);
});

test('city picker: left/right page through results; the previous screen is restored on back', () => {
  const { m } = setup();
  openField(m, 'Reloj mundial', 'Ciudades');
  gotoRow(m, '+ Añadir'); press(m, 'ok');
  const c0 = m.view().cursor; press(m, 'right');
  assert.strictEqual(m.view().cursor, c0 + 10);
  press(m, 'back');
  assert.strictEqual(m.view().type, 'list');
});

// ---- search picker with a network provider (forecast) ------------------------------------------------------
const GEO = 'geocoding-api.open-meteo.com';
test('place picker: debounced search, status texts, result stores name + coordinates + time zone', async () => {
  const { m, settings, clock, calls, async } = setup({ [GEO]: fx('geocoding/rosario') });
  openField(m, 'Pronóstico', 'Ciudad');
  assert.strictEqual(m.stack[m.stack.length - 2].type, 'picker');
  assert.strictEqual(m.view().mode, 'keyboard', 'remote pickers start in the keyboard');
  assert.strictEqual(m.view().preview.status, 'Escribe al menos 2 letras');
  type(m, 'r');
  assert.strictEqual(calls.length, 0, 'below the minimum length: no request');
  type(m, 'o'); type(m, 's');
  assert.strictEqual(calls.length, 0, 'debounced: nothing sent while typing');
  assert.strictEqual(m.view().preview.status, 'Buscando…');
  clock.advance(349); assert.strictEqual(calls.length, 0);
  clock.advance(2); assert.strictEqual(calls.length, 1, 'one request after the pause');
  assert.match(calls[0], /name=ros/); assert.match(calls[0], /count=10/); assert.match(calls[0], /language=es/);
  await tick();
  assert.ok(async.n >= 1, 'view must redraw when results arrive');
  assert.strictEqual(m.view().preview.lines.length, 4);
  assert.strictEqual(m.view().preview.lines[0], 'Rosario  ·  Provincia de Santa Fe, Argentina');
  finish(m);
  const v = m.view();
  assert.strictEqual(v.counter, '5 resultados');
  assert.strictEqual(v.rows[0].value, 'ros');
  assert.strictEqual(focused(m).label, 'Rosario'); assert.strictEqual(focused(m).value, 'Provincia de Santa Fe, Argentina');
  press(m, 'ok');
  assert.strictEqual(m.view().type, 'widget');
  assert.deepStrictEqual(settings.widgets.forecast.config.place, { name: 'Rosario', lat: -32.94682, lon: -60.63932, timezone: 'America/Argentina/Cordoba', region: 'Provincia de Santa Fe', country: 'Argentina' });
});

test('place picker: a stale answer never overwrites a newer search; failures show "Sin conexión"; no results show "Sin resultados"', async () => {
  let resolveFirst; const first = new Promise(r => { resolveFirst = r; });
  const answers = [first, fx('geocoding/empty')]; let n = 0;
  const settings = S.defaults(), clock = new FakeClock();
  const providers = create({ getJson: () => { const a = answers[n++]; return a instanceof Promise ? a : Promise.resolve(a); }, apiKey: () => '123' });
  const m = new SettingsModel(settings, { providers, setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock) });
  openField(m, 'Pronóstico', 'Ciudad');
  type(m, 'ro'); clock.advance(400); // request 1 (pending)
  type(m, 'x'); clock.advance(400); // request 2 -> empty
  await tick();
  assert.strictEqual(m.view().preview.status, 'Sin resultados');
  resolveFirst(fx('geocoding/rosario')); await tick();
  assert.strictEqual(m.view().preview.status, 'Sin resultados', 'the old answer was ignored');
  assert.deepStrictEqual(m.view().preview.lines, []);

  const off = setup({ [GEO]: new Error('offline') });
  openField(off.m, 'Pronóstico', 'Ciudad');
  type(off.m, 'madrid'); off.clock.advance(400); await tick();
  assert.strictEqual(off.m.view().preview.status, 'Sin conexión');
  finish(off.m);
  assert.strictEqual(off.m.view().counter, 'Sin conexión');
});

test('place picker: leaving cancels a pending debounced search', () => {
  const { m, clock, calls } = setup({ [GEO]: fx('geocoding/rosario') });
  openField(m, 'Pronóstico', 'Ciudad');
  type(m, 'rosario');
  press(m, 'back', 'back'); // keyboard, then picker
  clock.advance(1000);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(m.view().type, 'widget');
});

// ---- team picker -------------------------------------------------------------------------------------------
const SDB = 'thesportsdb.com';
test('team picker: sport filter (Spanish labels, refreshed from all_sports.php), search, selection stores the team', async () => {
  const { m, settings, clock, calls } = setup({ all_sports: fx('sportsdb/all_sports'), searchteams: fx('sportsdb/searchteams_boca') });
  openField(m, 'Deportes', 'Equipo');
  assert.strictEqual(m.stack[m.stack.length - 2].type, 'picker');
  await tick();
  assert.match(calls[0], /all_sports\.php/);
  press(m, 'back'); // close the keyboard, keep the picker
  assert.strictEqual(m.view().rows[0].label, 'Deporte'); assert.strictEqual(m.view().rows[0].value, 'Todos');
  press(m, 'up'); // to the filter row (cursor starts on the query row)
  press(m, 'right');
  assert.strictEqual(m.view().rows[0].value, 'Fútbol');
  press(m, 'down', 'ok'); type(m, 'boca'); clock.advance(400); await tick();
  assert.match(calls[calls.length - 1], /searchteams\.php\?t=boca/);
  finish(m);
  assert.strictEqual(focused(m).label, 'Boca Unidos');
  assert.strictEqual(focused(m).value, 'Fútbol · Argentina Torneo Federal A · Argentina');
  press(m, 'ok');
  assert.deepStrictEqual(settings.widgets.sports.config.team, { id: '140804', name: 'Boca Unidos', sport: 'Soccer', league: 'Argentina Torneo Federal A', leagueId: '5523', country: 'Argentina' });
});

test('team picker: filtering by another sport hides teams of other sports', async () => {
  const { m, clock } = setup({ all_sports: fx('sportsdb/all_sports'), searchteams: fx('sportsdb/searchteams_boca') });
  openField(m, 'Deportes', 'Equipo'); await tick(); press(m, 'back', 'up', 'right', 'right'); // Baloncesto
  assert.strictEqual(m.view().rows[0].value, 'Baloncesto');
  press(m, 'down', 'ok'); type(m, 'boca'); clock.advance(400); await tick(); finish(m);
  assert.strictEqual(m.view().counter, 'Sin resultados');
});

// ---- date picker + event editor ----------------------------------------------------------------------------
test('event editor: name via keyboard, date via arrows; month/year changes clamp the day; no free-text dates', () => {
  const { m, settings } = setup({}, new Date(2026, 0, 31)); // today = 31 Jan 2026
  openField(m, 'Cuenta regresiva', 'Eventos');
  assert.strictEqual(m.view().rows[0].label, 'Año nuevo  ·  01/01/2027');
  gotoRow(m, '+ Añadir'); press(m, 'ok');
  assert.strictEqual(m.view().mode, 'keyboard');
  type(m, 'Cumple'); finish(m);
  let v = m.view();
  assert.strictEqual(v.mode, 'date');
  assert.deepStrictEqual(v.cols.map(c => c.value), ['31', 'enero', '2026', 'Una sola vez', 'No']);
  assert.strictEqual(v.summary, 'sábado 31 de enero de 2026');
  press(m, 'right', 'up'); // month -> febrero: day clamps to 28
  v = m.view();
  assert.deepStrictEqual(v.cols.map(c => c.value), ['28', 'febrero', '2026', 'Una sola vez', 'No']);
  press(m, 'right', 'up', 'up', 'left', 'left'); // year 2028 (leap), back to the day column
  press(m, 'up'); // day 28 -> 29 exists in 2028
  assert.deepStrictEqual(m.view().cols.map(c => c.value), ['29', 'febrero', '2028', 'Una sola vez', 'No']);
  press(m, 'up'); // wraps to day 1 of the month
  assert.strictEqual(m.view().cols[0].value, '01');
  press(m, 'down', 'down'); // 01 -> 29 -> 28
  assert.strictEqual(m.view().cols[0].value, '28');
  press(m, 'ok');
  assert.strictEqual(m.view().type, 'list');
  assert.deepStrictEqual(settings.widgets.countdown.config.events, ['Año nuevo|2027-01-01', 'Cumple|2028-02-28']);
});

test('event editor: editing keeps the stored date, invalid stored dates start at today, cancel changes nothing, name with | is cleaned', () => {
  const { m, settings } = setup({}, new Date(2026, 5, 15));
  settings.widgets.countdown.config.events = ['Roto|2027-02-31', 'Bueno|2027-03-04'];
  openField(m, 'Cuenta regresiva', 'Eventos');
  assert.strictEqual(m.view().rows[1].label, 'Roto  ·  fecha inválida'); // invalid entries are listed last
  press(m, 'down', 'ok'); finish(m);
  assert.deepStrictEqual(m.view().cols.map(c => c.value), ['15', 'junio', '2026', 'Una sola vez', 'No']);
  press(m, 'back');
  assert.strictEqual(settings.widgets.countdown.config.events[0], 'Roto|2027-02-31', 'cancel keeps the old entry');
  press(m, 'up', 'ok'); for (let i = 0; i < 5; i++) m.backspace(); type(m, 'A|B'); finish(m);
  assert.deepStrictEqual(m.view().cols.map(c => c.value), ['04', 'marzo', '2027', 'Una sola vez', 'No']);
  press(m, 'ok');
  assert.strictEqual(settings.widgets.countdown.config.events[1], 'A B|2027-03-04');
  press(m, 'ok'); for (let i = 0; i < 10; i++) m.backspace(); finish(m); // empty name on edit deletes
  assert.strictEqual(settings.widgets.countdown.config.events.length, 1);
});

test('event editor: the fourth column makes an event yearly; editing keeps the stored date and flag and can turn it off', () => {
  const { m, settings } = setup({}, new Date(2026, 5, 15));
  openField(m, 'Cuenta regresiva', 'Eventos');
  assert.match(m.view().hint, /OK en un evento.*se repita cada año/);
  gotoRow(m, '+ Añadir'); press(m, 'ok'); type(m, 'Ana'); finish(m);
  press(m, 'left', 'left', 'up'); // two columns left of the day column: repeat
  let v = m.view();
  assert.strictEqual(v.col, 3);
  assert.deepStrictEqual(v.cols[3], { label: 'Repetir', value: 'Cada año', wide: true });
  assert.match(v.summary, /se repite cada año/);
  assert.match(v.hint, /repetir/);
  press(m, 'down');
  assert.strictEqual(m.view().cols[3].value, 'Una sola vez');
  press(m, 'up', 'ok');
  assert.strictEqual(settings.widgets.countdown.config.events[1], 'Ana|2026-06-15|yearly');
  assert.strictEqual(focused(m).label, 'Ana  ·  15/06/2026  ·  cada año'); // today: listed first

  settings.widgets.countdown.config.events[1] = 'Ana|1984-03-07|yearly';
  gotoRow(m, 'Ana  ·  07/03/1984  ·  cada año'); press(m, 'ok'); finish(m);
  assert.deepStrictEqual(m.view().cols.map(c => c.value), ['07', 'marzo', '1984', 'Cada año', 'No']);
  press(m, 'ok');
  assert.strictEqual(settings.widgets.countdown.config.events[1], 'Ana|1984-03-07|yearly');
  press(m, 'ok'); finish(m); press(m, 'left', 'left', 'down', 'ok');
  assert.strictEqual(settings.widgets.countdown.config.events[1], 'Ana|1984-03-07');
});

const eventNames = m => m.view().rows.filter(r => r.kind === 'item').map(r => r.label.split('  ·  ')[0]);

test('event editor: the list follows the countdown order and edit/delete/add hit the right entry', () => {
  const { m, settings } = setup({}, new Date(2026, 5, 15));
  const stored = ['Old|2026-01-01', 'Bad|2027-02-31', 'Far|2027-03-04', 'Xmas|2020-12-25|yearly', 'Recent|2026-06-01',
    'Today|2000-06-15|yearly', 'Tie A|2026-07-01', 'Tie B|2026-07-01'];
  settings.widgets.countdown.config.events = stored.slice();
  openField(m, 'Cuenta regresiva', 'Eventos');
  assert.deepStrictEqual(eventNames(m), ['Today', 'Tie A', 'Tie B', 'Xmas', 'Far', 'Recent', 'Old', 'Bad']);
  const c = E.widgets.countdown, shown = c.buildCountdown(c.parseEvents(stored), { y: 2026, m: 6, d: 15 }, true).rows.map(r => r.name);
  assert.deepStrictEqual(shown, eventNames(m).filter(n => shown.includes(n)), 'same order as the screen');
  assert.ok(!shown.includes('Far') && eventNames(m).includes('Far'), 'the editor lists events the screen leaves for later');
  assert.deepStrictEqual(settings.widgets.countdown.config.events, stored, 'showing the list rewrites nothing');

  gotoRow(m, 'Recent  ·  01/06/2026'); press(m, 'yellow');
  assert.deepStrictEqual(settings.widgets.countdown.config.events, stored.filter(e => !e.startsWith('Recent')));

  gotoRow(m, 'Far  ·  04/03/2027'); press(m, 'ok'); finish(m);
  press(m, 'right', 'right', 'down', 'ok'); // year 2027 -> 2026: now past, between nothing newer and 'Old'
  assert.strictEqual(settings.widgets.countdown.config.events[2], 'Far|2026-03-04');
  assert.deepStrictEqual(eventNames(m), ['Today', 'Tie A', 'Tie B', 'Xmas', 'Far', 'Old', 'Bad']);
  assert.strictEqual(focused(m).label, 'Far  ·  04/03/2026', 'the cursor follows the edited event');
  assert.match(m.view().counter, /5\/7$/);

  gotoRow(m, '+ Añadir'); press(m, 'ok'); type(m, 'New'); finish(m);
  press(m, 'right', 'up', 'ok'); // 15 July 2026
  assert.deepStrictEqual(eventNames(m), ['Today', 'Tie A', 'Tie B', 'New', 'Xmas', 'Far', 'Old', 'Bad']);
  assert.strictEqual(focused(m).label, 'New  ·  15/07/2026', 'the cursor is on the new event');
  assert.strictEqual(settings.widgets.countdown.config.events.length, 8);
});

test('event editor: the fifth column highlights an event; editing preserves it and the list says so', () => {
  const { m, settings } = setup({}, new Date(2026, 5, 15));
  settings.widgets.countdown.config.events = ['Xmas|2026-12-25|star|yearly'];
  openField(m, 'Cuenta regresiva', 'Eventos');
  assert.strictEqual(focused(m).label, 'Xmas  ·  25/12/2026  ·  cada año  ·  destacado');
  press(m, 'ok'); finish(m);
  assert.deepStrictEqual(m.view().cols.map(c => c.value), ['25', 'diciembre', '2026', 'Cada año', 'Sí']);
  press(m, 'ok');
  assert.deepStrictEqual(settings.widgets.countdown.config.events, ['Xmas|2026-12-25|yearly|star']);
  press(m, 'ok'); finish(m); press(m, 'left');
  assert.deepStrictEqual(m.view().cols[4], { label: 'Destacado', value: 'Sí', wide: true });
  assert.match(m.view().summary, /destacado/);
  assert.match(m.view().hint, /destacar/);
  press(m, 'up', 'ok');
  assert.deepStrictEqual(settings.widgets.countdown.config.events, ['Xmas|2026-12-25|yearly']);
});

test('date picker bounds: years stay in 1900..2100', () => {
  const { m } = setup({}, new Date(2100, 11, 31));
  openField(m, 'Cuenta regresiva', 'Eventos'); gotoRow(m, '+ Añadir'); press(m, 'ok'); type(m, 'x'); finish(m);
  press(m, 'right', 'right', 'up', 'up');
  assert.strictEqual(m.view().cols[2].value, '2100');
  for (let i = 0; i < 210; i++) press(m, 'down');
  assert.strictEqual(m.view().cols[2].value, '1900');
});

// ---- settings coercion and migration -------------------------------------------------------------------------
test('migration: old forecast city text becomes a pending place, Barcelona stays the default place; old sports team text keeps working', () => {
  const mk = txt => ({ getItem: () => txt, setItem(k, v) { this.saved = v; } });
  const old = new S.Store(mk(JSON.stringify({ widgets: { forecast: { enabled: true, config: { city: 'Rosario', days: 4 } }, sports: { enabled: true, config: { team: 'Boca Juniors', api_key: '3' } } } })));
  assert.deepStrictEqual(old.data.widgets.forecast.config.place, { name: 'Rosario', pending: true });
  assert.strictEqual(old.data.widgets.forecast.config.days, 4);
  assert.strictEqual('city' in old.data.widgets.forecast.config, false);
  assert.deepStrictEqual(old.data.widgets.sports.config.team, { name: 'Boca Juniors' });
  const bcn = new S.Store(mk(JSON.stringify({ widgets: { forecast: { config: { city: 'barcelona' } } } })));
  assert.strictEqual(bcn.data.widgets.forecast.config.place.lat, 41.38879);
  const st = mk(null), a = new S.Store(st);
  a.data.widgets.forecast.config.place = { name: 'Lima', lat: -12.04, lon: -77.03, timezone: 'America/Lima', region: 'Lima', country: 'Perú' };
  a.save();
  assert.strictEqual(JSON.parse(st.saved)._v, 3);
  assert.deepStrictEqual(new S.Store(mk(st.saved)).data.widgets.forecast.config.place.name, 'Lima');
  // an old list saved by the previous version (a plain text per line) still loads
  const lst = new S.Store(mk(JSON.stringify({ widgets: { worldclock: { config: { zones: ['Lima|America/Lima'] } }, countdown: { config: { events: ['Boda|2027-06-05'] } } } })));
  assert.deepStrictEqual(lst.data.widgets.worldclock.config.zones, ['Lima|America/Lima']);
  assert.deepStrictEqual(lst.data.widgets.countdown.config.events, ['Boda|2027-06-05']);
});

test('coerce place/team: junk falls back to the defaults, bad coordinates become pending', () => {
  const place = require('../js/catalog.js').byId('forecast').fields.find(f => f.key === 'place');
  const team = require('../js/catalog.js').byId('sports').fields.find(f => f.key === 'team');
  assert.deepStrictEqual(S.coerceField(place, 42), place.def);
  assert.deepStrictEqual(S.coerceField(place, {}), place.def);
  assert.deepStrictEqual(S.coerceField(place, { name: 'X', lat: 99, lon: 0 }), { name: 'X', pending: true });
  assert.deepStrictEqual(S.coerceField(place, { name: 'X', lat: null, lon: null }), { name: 'X', pending: true });
  assert.deepStrictEqual(S.coerceField(place, { name: 'Y', lat: '10', lon: '20', evil: 1 }), { name: 'Y', lat: 10, lon: 20, timezone: '', region: '', country: '' });
  assert.deepStrictEqual(S.coerceField(team, null), team.def);
  assert.deepStrictEqual(S.coerceField(team, { name: 'A', id: 5, junk: 1 }), { id: '5', name: 'A', sport: '', league: '', leagueId: '', country: '' });
  assert.deepStrictEqual(S.coerceField(team, ''), team.def);
});
