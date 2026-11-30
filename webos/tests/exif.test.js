const test = require('node:test');
const assert = require('node:assert');
require('./load.js');
const X = require('../js/exif.js');

// Hand-built JPEG: SOI, optional APP0, APP1 "Exif" with a TIFF header and IFD0 holding the Orientation tag (0x0112).
function jpeg(orientation, opts) {
  opts = opts || {};
  const le = !!opts.little;
  const u16 = v => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = v => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const entries = [];
  entries.push([...u16(0x010f), ...u16(2), ...u32(4), 0x41, 0x42, 0x43, 0]); // Make = "ABC" (unrelated tag first)
  if (orientation !== null) entries.push([...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0]);
  const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(entries.length), ...entries.flat(), ...u32(0)];
  const app1Body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]; // "Exif\0\0"
  const len = app1Body.length + 2;
  const bytes = [0xff, 0xd8];
  if (opts.app0) bytes.push(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
  bytes.push(0xff, 0xe1, len >> 8, len & 255, ...app1Body, 0xff, 0xda, 0, 2);
  return new Uint8Array(bytes).buffer;
}

test('orientation: big- and little-endian TIFF, after an APP0 segment', () => {
  for (let o = 1; o <= 8; o++) {
    assert.strictEqual(X.orientation(jpeg(o)), o, 'MM ' + o);
    assert.strictEqual(X.orientation(jpeg(o, { little: true, app0: true })), o, 'II ' + o);
  }
});

test('orientation: anything unexpected is 1 (not a JPEG, no EXIF, no tag, truncated, out-of-range value, junk)', () => {
  assert.strictEqual(X.orientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), 1);
  assert.strictEqual(X.orientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer), 1);
  assert.strictEqual(X.orientation(jpeg(null)), 1);
  assert.strictEqual(X.orientation(jpeg(9)), 1);
  assert.strictEqual(X.orientation(jpeg(0)), 1);
  const full = new Uint8Array(jpeg(6));
  for (let cut = 0; cut < full.length; cut += 3) assert.ok([1, 6].includes(X.orientation(full.slice(0, cut).buffer)), 'cut ' + cut);
  assert.strictEqual(X.orientation(null), 1);
  assert.strictEqual(X.orientation(new ArrayBuffer(0)), 1);
  const bad = new Uint8Array(jpeg(6)); bad[12] = 0x00; // corrupt the TIFF byte-order mark
  assert.strictEqual(X.orientation(bad.buffer), 1);
});

test('rotationFor: degrees clockwise to display upright (mirrored variants mapped to their rotation)', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 0, 99].map(X.rotationFor), [0, 0, 180, 0, 270, 90, 90, 270, 0, 0]);
});

class FakeXHR {
  constructor() { FakeXHR.last = this; this.headers = {}; }
  open(m, u) { this.method = m; this.url = u; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send() { const r = FakeXHR.reply; if (r) setImmediate(() => r(this)); }
}

test('fetchRotation: Range request for the first 64 KB as arraybuffer; any failure resolves 0', async () => {
  FakeXHR.reply = x => { x.status = 206; x.response = jpeg(6); x.onload(); };
  assert.strictEqual(await X.fetchRotation('http://nas/a.jpg', { XHR: FakeXHR }), 90);
  assert.strictEqual(FakeXHR.last.headers.Range, 'bytes=0-65535');
  assert.strictEqual(FakeXHR.last.responseType, 'arraybuffer');
  assert.ok(FakeXHR.last.timeout > 0 && FakeXHR.last.timeout <= 5000);
  FakeXHR.reply = x => { x.status = 200; x.response = jpeg(3); x.onload(); }; // server ignored Range: still fine
  assert.strictEqual(await X.fetchRotation('u', { XHR: FakeXHR }), 180);
  FakeXHR.reply = x => { x.status = 404; x.response = null; x.onload(); };
  assert.strictEqual(await X.fetchRotation('u', { XHR: FakeXHR }), 0);
  FakeXHR.reply = x => x.onerror();
  assert.strictEqual(await X.fetchRotation('u', { XHR: FakeXHR }), 0);
  FakeXHR.reply = x => x.ontimeout();
  assert.strictEqual(await X.fetchRotation('u', { XHR: FakeXHR }), 0);
  assert.strictEqual(await X.fetchRotation('u', { XHR: function () { throw new Error('no xhr'); } }), 0);
  assert.strictEqual(await X.fetchRotation('u', { XHR: null }), 0);
});
