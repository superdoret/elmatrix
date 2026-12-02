const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'deploy.sh');
const VERSION = require('../appinfo.json').version;
const APP_ID = require('../appinfo.json').id;
const SHA = '0123456789abcdef0123456789abcdef01234567';

/* Runs deploy.sh with fake ares-*, npm, git and gh on PATH: no TV, no build and no GitHub is touched.
 * env.FAKE_DIRTY = '1' makes `git status --porcelain` report changes; env.FAKE_RELEASE_EXISTS = '1' makes `gh release view` succeed. */
function run(args, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
  const log = path.join(dir, 'calls.log');
  const stub = (name, body) => {
    fs.writeFileSync(path.join(dir, name), '#!/usr/bin/env bash\n' + body + '\n', { mode: 0o755 });
  };
  stub('npm', 'echo "npm $*" >> "$CALLS"');
  stub('ares-setup-device', 'printf "name deviceinfo\\n--- ---\\ntv-salon prisoner@1.2.3.4:9922\\ntv-despacho prisoner@1.2.3.5:9922\\n"');
  stub('ares-package', 'out=; while [ $# -gt 0 ]; do [ "$1" = "--outdir" ] && out="$2"; shift; done; : > "$out/' + APP_ID + '_' + VERSION + '_all.ipk"; echo "ares-package" >> "$CALLS"');
  stub('ares-install', 'echo "ares-install $*" >> "$CALLS"');
  stub('ares-launch', 'echo "ares-launch $*" >> "$CALLS"');
  stub('git', 'case "$1" in status) [ "$FAKE_DIRTY" = 1 ] && echo " M webos/js/app.js"; exit 0;; rev-parse) echo ' + SHA + ';; esac');
  stub('gh', 'echo "gh $*" >> "$CALLS"; if [ "$1 $2" = "release view" ]; then [ "$FAKE_RELEASE_EXISTS" = 1 ]; exit $?; fi; if [ "$1 $2" = "release create" ]; then [ "$FAKE_RELEASE_FAIL" != 1 ]; exit $?; fi');
  const r = spawnSync('bash', [SCRIPT].concat(args), {
    env: Object.assign({}, process.env, { PATH: dir + path.delimiter + process.env.PATH, CALLS: log }, env),
    encoding: 'utf8'
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: r.stdout + r.stderr, calls };
}

test('deploy.sh: no argument or an unknown TV fails with the list of registered TVs and installs nothing', () => {
  [[], ['nope']].forEach(args => {
    const r = run(args);
    assert.strictEqual(r.status, 2);
    assert.match(r.out, /tv-salon/);
    assert.deepStrictEqual(r.calls, []);
  });
});

test('deploy.sh: builds, installs, launches and then publishes the release with the ipk', () => {
  const r = run(['tv-salon']);
  assert.strictEqual(r.status, 0, r.out);
  const names = r.calls.map(c => c.split(' ').slice(0, 2).join(' '));
  assert.deepStrictEqual(names, ['npm run', 'ares-package', 'ares-install --device', 'ares-launch --device', 'gh release', 'gh release']);
  assert.match(r.calls[2], /^ares-install --device tv-salon .*_all\.ipk$/);
  assert.match(r.calls[4], /^gh release view v/);
  const create = r.calls[5];
  assert.ok(create.startsWith('gh release create v' + VERSION + ' '), create);
  assert.ok(create.includes(APP_ID + '_' + VERSION + '_all.ipk'), create);
  assert.ok(create.includes('--target ' + SHA), create);
});

test('deploy.sh: a version that already has a release is not published again', () => {
  const r = run(['tv-salon'], { FAKE_RELEASE_EXISTS: '1' });
  assert.strictEqual(r.status, 0, r.out);
  assert.ok(!r.calls.some(c => c.startsWith('gh release create')));
  assert.match(r.out, new RegExp('v' + VERSION.replace(/\./g, '\\.') + '.*ya'));
});

test('deploy.sh: with uncommitted changes the TV install still happens but nothing is published', () => {
  const r = run(['tv-salon'], { FAKE_DIRTY: '1' });
  assert.strictEqual(r.status, 0, r.out);
  assert.ok(r.calls.some(c => c.startsWith('ares-launch')));
  assert.ok(!r.calls.some(c => c.startsWith('gh release')));
  assert.match(r.out, /cambios sin commitear/);
});

test('deploy.sh: a failed release does not fail the deploy (the TV already has the app)', () => {
  const r = run(['tv-salon'], { FAKE_RELEASE_FAIL: '1' });
  assert.strictEqual(r.status, 0, r.out);
  assert.ok(r.calls.some(c => c.startsWith('gh release create')), 'the release was attempted');
  assert.match(r.out, /no se pudo publicar/i);
});
