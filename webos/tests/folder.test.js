const test = require('node:test');
const assert = require('node:assert');
require('./load.js');
const S = require('../js/settings.js');
const C = require('../js/catalog.js');
const { SettingsModel } = require('../js/settingsmodel.js');

const tick = () => new Promise(r => setImmediate(r));

test('global setting "Servidor NAS": text, empty default, help, only http/https stored (normalized)', () => {
  const f = C.GLOBAL_FIELDS.find(x => x.key === 'nas_url');
  assert.ok(f && f.label === 'Servidor NAS' && f.type === 'text' && f.def === '');
  assert.ok(/http:\/\/192\.168\.18\.10:8099/.test(f.help));
  assert.strictEqual(S.defaults().global.nas_url, '');
  assert.strictEqual(S.coerceField(f, ' http://192.168.18.10:8099 '), 'http://192.168.18.10:8099/');
  assert.strictEqual(S.coerceField(f, '192.168.18.10:8099'), 'http://192.168.18.10:8099/');
  assert.strictEqual(S.coerceField(f, 'ftp://nas'), '');
  assert.strictEqual(S.merge({ global: { nas_url: 'javascript:alert(1)' } }).global.nas_url, '');
});

test('folder field type: relative clean path up to 200 chars; text fields keep the 60-char cut', () => {
  const folder = { type: 'folder', def: '' };
  assert.strictEqual(S.coerceField(folder, '/Fotos//2024/../Viaje/'), 'Fotos/2024/Viaje');
  assert.strictEqual(S.coerceField(folder, 5), '5');
  assert.strictEqual(S.coerceField(folder, null), '');
  const long = Array.from({ length: 30 }, (_, i) => 'carpeta' + i).join('/');
  const cut = S.coerceField(folder, long);
  assert.ok(cut.length <= 200 && cut.length > 190 && !/\/$/.test(cut), cut.length + ' ' + cut.slice(-12));
  assert.strictEqual(S.coerceField({ type: 'text', def: '' }, 'x'.repeat(100)).length, 60);
});

// ---- folder browser ---------------------------------------------------------------------------------------------------
function tree() {
  return { Fotos: { '2023': { Verano: {} }, '2024': {}, 'a.jpg': 1 }, Navidad: {}, '.oculta': {} };
}
function loaderFor(t, opts) {
  const calls = [];
  const load = url => {
    calls.push(url);
    if (opts && opts.fail) return Promise.reject(new Error('down'));
    if (opts && opts.hang) return new Promise(() => {});
    const rel = decodeURIComponent(url.replace('http://nas:8099/', '').replace(/\/$/, ''));
    const node = rel ? rel.split('/').reduce((n, k) => n && n[k], t) : t;
    if (!node) return Promise.reject(new Error('404'));
    return Promise.resolve(Object.keys(node).map(k => ({ name: k, type: typeof node[k] === 'object' ? 'directory' : 'file' })));
  };
  return { load, calls };
}
function setup(opts) {
  const settings = S.defaults();
  settings.global.nas_url = opts && 'url' in opts ? opts.url : 'http://nas:8099/';
  let updates = 0, saved = 0;
  const l = loaderFor(tree(), opts);
  const m = new SettingsModel(settings, { loadListing: l.load, onUpdate: () => updates++, onChange: () => saved++ });
  // open the "Fotos familiares" widget and go to its folder row
  for (let i = 0; i < 80 && m.view().rows[m.view().cursor].label !== 'Fotos familiares'; i++) m.handleKey('down');
  m.handleKey('right');
  for (let i = 0; i < 20 && m.view().rows[m.view().cursor].label !== 'Carpeta'; i++) m.handleKey('down');
  assert.strictEqual(m.view().rows[m.view().cursor].label, 'Carpeta');
  return { m, settings, calls: l.calls, updates: () => updates, saved: () => saved };
}
const labels = m => m.view().rows.map(r => r.label);

test('folder row shows the chosen path and OK opens the browser at the root of the NAS', async () => {
  const t = setup();
  assert.strictEqual(t.m.view().rows[t.m.view().cursor].value, '/ (raíz)');
  t.m.handleKey('ok');
  assert.strictEqual(t.m.view().type, 'folder');
  assert.deepStrictEqual(labels(t.m), ['Cargando…']);
  await tick();
  assert.ok(t.updates() >= 1, 'asks the app to redraw when the listing arrives');
  assert.deepStrictEqual(t.calls, ['http://nas:8099/']);
  assert.deepStrictEqual(labels(t.m), ['▸ Elegir esta carpeta (/)', 'Fotos', 'Navidad']);
  assert.ok(/Carpeta/.test(t.m.view().title));
});

test('folder browser: OK enters a folder, ".. (subir)" and Back go up, choose stores the path; Back at the root closes', async () => {
  const t = setup();
  t.m.handleKey('ok'); await tick();
  t.m.handleKey('down'); t.m.handleKey('ok'); await tick(); // Fotos
  assert.deepStrictEqual(t.calls.slice(-1), ['http://nas:8099/Fotos/']);
  assert.deepStrictEqual(labels(t.m), ['▸ Elegir esta carpeta (/Fotos)', '.. (subir)', '2023', '2024']);
  assert.strictEqual(t.m.view().cursor, 0);
  t.m.handleKey('down'); t.m.handleKey('down'); t.m.handleKey('ok'); await tick(); // 2023
  assert.deepStrictEqual(labels(t.m), ['▸ Elegir esta carpeta (/Fotos/2023)', '.. (subir)', 'Verano']);
  t.m.handleKey('down'); t.m.handleKey('ok'); await tick(); // .. (subir)
  assert.strictEqual(labels(t.m)[0], '▸ Elegir esta carpeta (/Fotos)');
  t.m.handleKey('back'); await tick(); // Back goes up
  assert.strictEqual(labels(t.m)[0], '▸ Elegir esta carpeta (/)');
  t.m.handleKey('down'); t.m.handleKey('down'); t.m.handleKey('ok'); await tick(); // Navidad
  const saved = t.saved();
  const fx = t.m.handleKey('ok'); // choose
  assert.strictEqual(t.settings.widgets.fotos.config.folder, 'Navidad');
  assert.ok(t.saved() > saved);
  assert.strictEqual(t.m.view().type, 'widget');
  assert.ok(fx && /Navidad/.test(fx.toast || ''));
  assert.strictEqual(t.m.view().rows[t.m.view().cursor].value, '/Navidad');
  // reopening starts at the stored folder; Back at the root closes the browser without changes
  t.m.handleKey('ok'); await tick();
  assert.strictEqual(labels(t.m)[0], '▸ Elegir esta carpeta (/Navidad)');
  t.m.handleKey('back'); await tick(); t.m.handleKey('back');
  assert.strictEqual(t.m.view().type, 'widget');
  assert.strictEqual(t.settings.widgets.fotos.config.folder, 'Navidad');
});

test('folder browser states: no server configured, NAS unreachable, late answers for an old folder are ignored', async () => {
  const none = setup({ url: '' });
  none.m.handleKey('ok');
  assert.deepStrictEqual(labels(none.m), ['Configurá primero el Servidor NAS']);
  assert.deepStrictEqual(none.calls, []);
  none.m.handleKey('ok'); none.m.handleKey('back');
  assert.strictEqual(none.m.view().type, 'widget');

  const down = setup({ fail: true });
  down.m.handleKey('ok'); await tick();
  assert.deepStrictEqual(labels(down.m), ['No se pudo leer el NAS']);

  const slow = setup({ hang: true });
  slow.m.handleKey('ok');
  assert.deepStrictEqual(labels(slow.m), ['Cargando…']);
  slow.m.handleKey('ok'); // OK on the status row does nothing
  assert.strictEqual(slow.m.view().type, 'folder');
  slow.m.handleKey('back');
  assert.strictEqual(slow.m.view().type, 'widget');
});

test('settings main screen shows the help of the focused global field (Servidor NAS) and OK opens the keyboard with http://', () => {
  const settings = S.defaults(), m = new SettingsModel(settings, {});
  for (let i = 0; i < 40 && m.view().rows[m.view().cursor].label !== 'Servidor NAS'; i++) m.handleKey('down');
  assert.strictEqual(m.view().rows[m.view().cursor].label, 'Servidor NAS');
  assert.ok(/192\.168\.18\.10:8099/.test(m.view().hint));
  m.handleKey('ok');
  assert.strictEqual(m.view().mode, 'keyboard');
  assert.strictEqual(m.view().text, 'http://');
  '192.168.18.10:8099'.split('').forEach(ch => m.typeChar(ch));
  m.finishKeyboard();
  assert.strictEqual(settings.global.nas_url, 'http://192.168.18.10:8099/');
});
