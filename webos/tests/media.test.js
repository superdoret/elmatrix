const test = require('node:test');
const assert = require('node:assert');
require('./load.js');
const M = require('../js/media.js');
const { FakeClock, FakeAudio } = require('./fakeclock.js');

class FakeImg {
  constructor(id) { this.id = id; this.style = {}; this.className = ''; this._src = ''; this.onload = null; this.onerror = null; }
  get src() { return this._src; }
  set src(v) { this._src = v; }
  removeAttribute(a) { if (a === 'src') this._src = ''; }
}
function fakeDoc() {
  const els = { media: new FakeImg('media'), 'media-fa': new FakeImg('media-fa'), 'media-fb': new FakeImg('media-fb'), 'media-a': new FakeImg('media-a'), 'media-b': new FakeImg('media-b'), 'media-video': new FakeAudio() };
  els.media.hidden = true;
  return { els, getElementById: id => els[id] || null };
}
const tick = () => new Promise(r => setImmediate(r));
function setup() {
  const doc = fakeDoc(), clock = new FakeClock();
  const m = M.createMedia({ doc, timers: clock });
  return { m, doc, clock, e: doc.els, v: doc.els['media-video'] };
}
const op = el => Number(el.style.opacity || 0);

test('createMedia: null without the DOM container; show/hide toggle the layer', () => {
  assert.strictEqual(M.createMedia({ doc: { getElementById: () => null } }), null);
  const t = setup();
  t.m.show(); assert.strictEqual(t.e.media.hidden, false);
  t.m.hide(); assert.strictEqual(t.e.media.hidden, true);
});

test('showImage: loads into the back buffer, then crossfades (front 1, old 0) and applies the rotation class', async () => {
  const t = setup();
  t.m.show();
  const p1 = t.m.showImage('http://nas/a.jpg', 90);
  assert.strictEqual(t.e['media-a'].src, 'http://nas/a.jpg');
  assert.strictEqual(op(t.e['media-fa']), 0, 'not visible before it loaded');
  t.e['media-a'].onload();
  await p1;
  assert.strictEqual(op(t.e['media-fa']), 1);
  assert.ok(/\brot90\b/.test(t.e['media-fa'].className), t.e['media-fa'].className);
  const p2 = t.m.showImage('http://nas/b.jpg', 0);
  assert.strictEqual(t.e['media-b'].src, 'http://nas/b.jpg', 'uses the other buffer');
  t.e['media-b'].onload();
  await p2;
  assert.strictEqual(op(t.e['media-fb']), 1);
  assert.strictEqual(op(t.e['media-fa']), 0, 'old image fades out');
  assert.ok(/\brot0\b/.test(t.e['media-fb'].className));
  t.m.showImage('c', 45); assert.ok(/\brot0\b/.test(t.e['media-fa'].className), 'odd angles fall back to 0');
});

test('showImage: rejects on error and on timeout; a newer request or hide() rejects the pending one', async () => {
  const t = setup();
  const p1 = t.m.showImage('bad', 0);
  t.e['media-a'].onerror();
  await assert.rejects(p1, /image error/);
  const p2 = t.m.showImage('slow', 0);
  t.clock.advance(30000);
  await assert.rejects(p2, /timeout/);
  const p3 = t.m.showImage('x', 0);
  const p4 = t.m.showImage('y', 0);
  await assert.rejects(p3, e => e.name === 'AbortError');
  t.m.hide();
  await assert.rejects(p4, e => e.name === 'AbortError');
  assert.strictEqual(t.e['media-a'].src + t.e['media-b'].src, '', 'image memory released');
});

test('playVideo: resolves on "playing" with a handle; ended resolves; muted flag; images fade out', async () => {
  const t = setup();
  const pi = t.m.showImage('a', 0); t.e['media-a'].onload(); await pi;
  const p = t.m.playVideo('http://nas/v.mp4', { muted: true });
  assert.strictEqual(t.v.src, 'http://nas/v.mp4');
  assert.strictEqual(t.v.muted, true);
  assert.strictEqual(t.v.plays, 1);
  t.v.emit('playing');
  const h = await p;
  assert.strictEqual(op(t.v), 1);
  assert.strictEqual(op(t.e['media-fa']), 0);
  let ended = null; h.ended.then(r => { ended = r; });
  t.v.emit('ended'); await tick();
  assert.strictEqual(ended, 'ended');
  assert.strictEqual(t.v.listenerCount(), 0, 'listeners removed');
  const p2 = t.m.playVideo('w.mp4', {}); t.v.emit('playing'); await p2;
  assert.strictEqual(t.v.muted, false);
});

test('playVideo: rejects on error or when it does not start within 15 s; stall while playing rejects ended', async () => {
  const t = setup();
  const p = t.m.playVideo('bad.mkv', {}); t.v.emit('error');
  await assert.rejects(p, /video error/);
  const p2 = t.m.playVideo('slow.mp4', {});
  t.clock.advance(14000); await tick();
  t.clock.advance(1500);
  await assert.rejects(p2, /start timeout/);
  assert.strictEqual(t.v.src, '', 'failed video released');
  const p3 = t.m.playVideo('s.mp4', {}); t.v.emit('playing'); const h = await p3;
  let err = null; h.ended.then(null, e => { err = e; });
  t.v.emit('waiting'); t.clock.advance(5000); t.v.emit('playing'); t.clock.advance(30000); await tick();
  assert.strictEqual(err, null, 'recovered buffering is fine');
  t.v.emit('stalled'); t.clock.advance(25000); await tick();
  assert.ok(err && /stalled/.test(err.message));
});

test('pause/resume video; paused time never counts as a stall; hide() stops and frees the decoder', async () => {
  const t = setup();
  const p = t.m.playVideo('v.mp4', {}); t.v.emit('playing'); const h = await p;
  let settled = null; h.ended.then(r => { settled = r; }, e => { settled = e; });
  t.m.pauseVideo();
  assert.strictEqual(t.v.paused, true);
  t.v.emit('waiting'); t.clock.advance(120000); await tick();
  assert.strictEqual(settled, null);
  t.m.resumeVideo();
  assert.strictEqual(t.v.paused, false);
  assert.strictEqual(t.v.plays, 2);
  const loads = t.v.loads;
  t.m.hide();
  await tick();
  assert.strictEqual(t.v.paused, true);
  assert.strictEqual(t.v.src, '');
  assert.ok(t.v.loads > loads, 'load() after removing src frees the decoder');
  assert.strictEqual(settled, 'stopped');
  assert.strictEqual(t.e.media.hidden, true);
  const p2 = t.m.playVideo('x.mp4', {}); t.m.hide();
  await assert.rejects(p2, e => e.name === 'AbortError', 'pending start is rejected by hide()');
});

test('blank() fades every layer to black (between videos)', async () => {
  const t = setup();
  const p = t.m.playVideo('v.mp4', {}); t.v.emit('playing'); await p;
  t.m.blank();
  assert.strictEqual(op(t.v), 0);
  assert.strictEqual(op(t.e['media-fa']) + op(t.e['media-fb']), 0);
});

test('widget context exposes media, nasUrl, isPaused, isPinned and the active (pause-free) clock', () => {
  const { createContext } = require('../js/context.js');
  const { Signal } = require('../js/scheduler.js');
  const { Framebuffer } = require('../js/framebuffer.js');
  let paused = false, pinned = true, now = 5000;
  const control = { signal: new Signal(), sleep: () => Promise.resolve(), activeNow: () => now, isPaused: () => paused, isPinned: () => pinned };
  const media = { show() {} };
  const ctx = createContext({ fb: new Framebuffer(4, 4), fonts: {}, cfg: {}, control, media, nasUrl: 'http://nas:8099/' });
  assert.strictEqual(ctx.media, media);
  assert.strictEqual(ctx.nasUrl, 'http://nas:8099/');
  assert.strictEqual(ctx.isPaused(), false); paused = true; assert.strictEqual(ctx.isPaused(), true);
  assert.strictEqual(ctx.isPinned(), true);
  assert.strictEqual(ctx.activeMs(), 5000);
  const bare = createContext({ fb: new Framebuffer(4, 4), fonts: {}, cfg: {}, control: { signal: new Signal(), activeNow: () => 1 } });
  assert.strictEqual(bare.media, null);
  assert.strictEqual(bare.nasUrl, '');
  assert.strictEqual(bare.isPaused(), false);
  assert.strictEqual(bare.isPinned(), false);
});

test('app wiring: media layer in index.html between canvas and overlays, ctx gets it, release hides it and resumes the music', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ['id="media"', 'id="media-fa"', 'id="media-fb"', 'id="media-a"', 'id="media-b"', 'id="media-video"'].forEach(s => assert.ok(html.includes(s), s));
  assert.ok(html.indexOf('id="media"') > html.indexOf('id="matrix"') && html.indexOf('id="media"') < html.indexOf('id="settings"'));
  const order = ['js/nas.js', 'js/exif.js', 'js/media.js', 'js/app.js'].map(s => html.indexOf('src="' + s + '"'));
  assert.ok(order.every(i => i > 0) && order.slice().sort((a, b) => a - b).join() === order.join(), 'script order ' + order);
  const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
  assert.ok(/media:\s*media/.test(app) && /nasUrl:/.test(app), 'runWidget passes media and nasUrl to the context');
  assert.ok(/var release = function \(\) \{[^}]*media\.hide\(\)[^}]*audio\.resume\(\)/.test(app), 'release() hides the media layer and resumes the music');
  assert.ok(/signal\.onAbort\([^)]*hide/.test(app), 'skip/prev hides the media layer at once');
  // z-order: canvas/byline < media < toast/hints < settings
  const css = fs.readFileSync(path.join(root, 'css', 'app.css'), 'utf8');
  const z = sel => { const m = new RegExp(sel.replace('.', '\\.') + '\\s*\\{[^}]*z-index:\\s*(\\d+)').exec(css); return m ? +m[1] : null; };
  assert.ok(z('.media') > z('.byline'), 'media above the byline');
  assert.ok(z('.toast') > z('.media') && z('.hint') > z('.media') && z('.settings') > z('.toast'), 'overlays above media, settings on top');
  assert.ok(/object-fit:\s*contain/.test(css) && /-webkit-transition:\s*opacity/.test(css) && /\.rot90/.test(css) && /\.rot270/.test(css));
});

test('engines that already apply EXIF orientation (CSS image-orientation exists) are not rotated twice', async () => {
  const doc = fakeDoc();
  doc.documentElement = { style: { imageOrientation: '' } }; // modern Chrome: rotates JPEGs itself
  const m = M.createMedia({ doc, timers: new FakeClock() });
  assert.strictEqual(m.autoOrients, true);
  const p = m.showImage('a.jpg', 90); doc.els['media-a'].onload(); await p;
  assert.ok(/\brot0\b/.test(doc.els['media-fa'].className), doc.els['media-fa'].className);
  const old = setup(); // Chromium 38 (webOS 3): no image-orientation -> the app rotates
  assert.strictEqual(old.m.autoOrients, false);
});

test('fotos widget skips the EXIF request when the engine orients photos itself', () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'widgets', 'fotos.js'), 'utf8');
  assert.ok(/!media\.autoOrients/.test(src));
});

// Measured on a real webOS 3 TV: a <video> element in the layer punches a black hole over the photos even with
// opacity 0 and no src (hardware video plane). It must be display:none whenever no clip is playing.
test('video element is display:none except while a clip is loading or playing', async () => {
  const t = setup();
  assert.strictEqual(t.v.style.display, 'none', 'hidden from the start');
  t.m.show();
  const pi = t.m.showImage('http://nas/a.jpg', 0);
  t.e['media-a'].onload(); await pi;
  assert.strictEqual(t.v.style.display, 'none', 'photos: no video element on screen');
  const pv = t.m.playVideo('http://nas/v.mp4', {});
  assert.strictEqual(t.v.style.display, '', 'shown (still transparent) so it can start');
  t.v.emit('playing');
  const h = await pv;
  assert.strictEqual(t.v.style.display, '');
  h.stop();
  assert.strictEqual(t.v.style.display, 'none', 'stopped: hidden again');
  const pv2 = t.m.playVideo('http://nas/w.mp4', {});
  t.v.emit('error');
  await assert.rejects(pv2);
  assert.strictEqual(t.v.style.display, 'none', 'failed: hidden again');
  const pv3 = t.m.playVideo('http://nas/x.mp4', {});
  t.v.emit('playing'); await pv3;
  t.m.hide();
  assert.strictEqual(t.v.style.display, 'none', 'hide(): hidden');
});
