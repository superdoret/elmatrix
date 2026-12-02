// Guards for the ES5 build (dist/): it must parse as ES5 and avoid APIs/CSS missing in Chromium 38 (webOS 3.x).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const acorn = require('acorn');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

test.before(() => { execFileSync(process.execPath, [path.join(root, 'tools', 'build.js')], { stdio: 'pipe' }); });

const distJs = () => fs.readdirSync(path.join(dist, 'js')).filter(f => f.endsWith('.js')).map(f => path.join(dist, 'js', f));

test('dist contains the package files', () => {
  ['index.html', 'appinfo.json', 'icon.png', 'largeIcon.png', 'css/app.css', 'js/elmatrix.js', 'js/polyfills.js', 'assets/fonts/7x14B.bdf', 'assets/fonts/README.md'].forEach(f =>
    assert.ok(fs.existsSync(path.join(dist, f)), f));
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  refs.forEach(r => assert.ok(fs.existsSync(path.join(dist, r)), 'missing ' + r));
  assert.deepStrictEqual(refs.filter(r => r.endsWith('.js')), ['js/polyfills.js', 'js/elmatrix.js']);
});

test('every dist JS file parses as ES5 (acorn, ecmaVersion 5)', () => {
  distJs().forEach(f => {
    assert.doesNotThrow(() => acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 5, sourceType: 'script' }), path.basename(f));
  });
});

test('dist JS tokens contain no ES2015+ constructs', () => {
  distJs().forEach(f => {
    const src = fs.readFileSync(f, 'utf8'), toks = [...acorn.tokenizer(src, { ecmaVersion: 5 })], name = path.basename(f);
    toks.forEach((tok, i) => {
      ['`', '=>', '...'].forEach(l => assert.notStrictEqual(tok.type.label, l, l + ' in ' + name));
      if (tok.type.label !== 'name') return;
      const prev = toks[i - 1], next = toks[i + 1];
      const isProp = prev && prev.type.label === '.'; // e.g. runtime.async = ... is a property name, not syntax
      if (isProp) return;
      // keyword-like identifiers that would mean unconverted ES2015+ syntax
      if (['let', 'const', 'await'].includes(tok.value)) assert.fail('identifier ' + tok.value + ' in ' + name);
      if (tok.value === 'async' && next && (next.type.label === 'function' || next.type.label === 'name')) assert.fail('async syntax in ' + name);
    });
  });
});

// APIs missing in Chromium 38 and NOT polyfilled by js/compat.js (or regenerator).
const FORBIDDEN_API = [
  /URLSearchParams/, /formatToParts/, /hourCycle/, /Object\.(entries|values|getOwnPropertyDescriptors|fromEntries)/,
  /roundRect/, /\.ellipse\(/, /\.closest\(/, /\.matches\(/, /\.flatMap?\(/, /\.replaceAll\(/, /Promise\.allSettled/, /\.finally\(/,
  /\?\./, /\?\?/, /IntersectionObserver|ResizeObserver|structuredClone|TextEncoder|TextDecoder/, /new URL\(/,
  /\bgetContext\(['"]2d['"],\s*\{/, /\.(padEnd|trimStart|trimEnd)\(/, /\.at\(-?\d/
];

test('app source and dist avoid APIs that Chromium 38 lacks (compat.js polyfills excepted)', () => {
  const files = [];
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js') && e.name !== 'compat.js') files.push(p);
    });
  })(path.join(root, 'js'));
  files.push(path.join(dist, 'js', 'elmatrix.js'));
  files.forEach(f => {
    let src = fs.readFileSync(f, 'utf8');
    if (f.endsWith('elmatrix.js')) { // drop the compat.js section from the bundle: it only defines polyfills
      const a = src.indexOf('/* js/compat.js */'), b = src.indexOf('/* js/fallbackfont.js */');
      assert.ok(a >= 0 && b > a, 'compat section markers');
      src = src.slice(0, a) + src.slice(b);
    }
    src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    FORBIDDEN_API.forEach(re => assert.ok(!re.test(src), re + ' found in ' + path.relative(root, f)));
  });
});

// CSS features missing in Chromium 38. Exceptions: none.
const FORBIDDEN_CSS = [
  [/var\(/, 'custom properties'], [/--[a-z]/, 'custom property definition'], [/display:\s*(inline-)?grid|grid-(template|area|column|row|gap)/, 'CSS grid'],
  [/position:\s*sticky/, 'sticky'], [/(^|[;{\s])inset:/, 'inset'], [/aspect-ratio/, 'aspect-ratio'], [/\b(clamp|min|max)\(/, 'clamp()/min()/max()'],
  [/backdrop-filter/, 'backdrop-filter'], [/:focus-visible/, ':focus-visible'], [/(^|[;{\s])(row-|column-)?gap:/, 'gap'],
  [/:is\(|:where\(|:has\(/, 'modern selectors'], [/@supports|@container|@layer/, 'modern at-rules']
];

test('CSS (source and dist) avoids features missing in Chromium 38', () => {
  [path.join(root, 'css', 'app.css'), path.join(dist, 'css', 'app.css')].forEach(f => {
    const css = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    FORBIDDEN_CSS.forEach(([re, what]) => assert.ok(!re.test(css), what + ' in ' + path.relative(root, f)));
    // unprefixed keyframes/animation need -webkit- twins on Chromium < 43
    if (/@keyframes/.test(css)) assert.ok(/@-webkit-keyframes/.test(css) && /-webkit-animation/.test(css), 'missing -webkit- animation fallback');
  });
});

test('dist HTML has no inline modern-only constructs and loads nothing external', () => {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.ok(!/https?:\/\//.test(html.replace(/<html[^>]*>/, '')));
  assert.ok(!/type="module"|nomodule/.test(html));
});

test('audio engine: playback is <audio> only; Web Audio is just an optional analyser tap, resume() is feature-checked', () => {
  const src = fs.readFileSync(path.join(root, 'js', 'audio.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/createOscillator|createBufferSource|createGain|createConvolver|createDynamicsCompressor|createDelay/.test(src), 'no Web Audio playback/synthesis');
  assert.ok(/createMediaElementSource/.test(src) && /createAnalyser/.test(src));
  const resumes = src.match(/\.resume\(/g) || [];
  assert.strictEqual(resumes.length, 1);
  assert.ok(/typeof ctx\.resume === 'function'/.test(src), 'resume() must be feature-checked');
  assert.ok(/web0s\|webos/i.test(fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8')), 'TVs never use the Web Audio tap');
});

test('dist ships the bundled MP3s (assets/music) and the credit line', () => {
  ['ambient.mp3', 'christmas.mp3'].forEach(f => {
    const a = path.join(dist, 'assets', 'music', f), b = path.join(root, 'assets', 'music', f);
    assert.ok(fs.existsSync(a), f);
    assert.strictEqual(fs.statSync(a).size, fs.statSync(b).size);
  });
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const version = JSON.parse(fs.readFileSync(path.join(dist, 'appinfo.json'), 'utf8')).version;
  assert.ok(html.includes('<span class="by-left">Desarrollado por Matias Toro</span>'), 'credit text (left) in dist/index.html');
  assert.ok(html.includes('<span id="version" class="by-right">v' + version + '</span>'), 'version (right) matches dist/appinfo.json: ' + version);
  assert.ok(!html.includes('{{'), 'no unreplaced placeholders');
  assert.ok(fs.readFileSync(path.join(root, 'index.html'), 'utf8').includes('Desarrollado por Matias Toro'));
  assert.ok(/\.byline\s*\{[^}]*pointer-events:\s*none/.test(fs.readFileSync(path.join(dist, 'css', 'app.css'), 'utf8')), 'credit ignores input');
  // the music data used only by the offline renderer is not part of the shipped scripts
  assert.ok(!fs.existsSync(path.join(dist, 'js', 'music')));
});

// ---- the settings flow against the built ES5 bundle (what the TV runs)
test('built bundle (dist/js/elmatrix.js): picking Buenos Aires stores the zone and every picker zone is valid', () => {
  const vm = require('vm');
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  ctx.window = ctx;
  for (const f of ['polyfills.js', 'elmatrix.js']) { try { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'dist', 'js', f), 'utf8'), ctx); } catch (e) { /* app.js needs a DOM; the modules are already registered */ } }
  const X = ctx.ELM, st = X.settings.defaults();
  const m = new X.settingsmodel.SettingsModel(st, { providers: X.pickers.create({ getJson: () => Promise.reject(new Error('x')), apiKey: () => '123' }) });
  const go = l => { for (let i = 0; i < 60 && m.view().rows[m.view().cursor].label !== l; i++) m.handleKey('down'); };
  go('Reloj mundial'); m.handleKey('right'); go('Ciudades'); m.handleKey('ok'); go('+ Añadir'); m.handleKey('ok'); m.handleKey('ok');
  'buenos'.split('').forEach(c => m.typeChar(c)); m.finishKeyboard(); m.handleKey('ok');
  assert.strictEqual(st.widgets.worldclock.config.zones[3], 'Buenos Aires|America/Argentina/Buenos_Aires');
  X.cities.zones().forEach(z => assert.ok(X.util.zoneValid(z), z));
});

