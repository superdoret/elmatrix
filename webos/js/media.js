/* Media layer: full-screen real photos and videos over the LED canvas (used by the NAS modes). Two <img> buffers
 * crossfade (opacity + CSS transition) and one <video> plays clips. Widgets get it as ctx.media; the app hides it
 * whenever a widget ends or is skipped, so a video never keeps playing behind another mode.
 * DOM (index.html): #media > (#media-fa > img#media-a), (#media-fb > img#media-b), video#media-video.
 * Everything is injectable (document, timers) so it runs in Node tests with fakes. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  var ROTATIONS = { 0: 1, 90: 1, 180: 1, 270: 1 };

  function abortError(msg) { var e = new Error(msg || 'aborted'); e.name = 'AbortError'; return e; }

  /* Engines with CSS image-orientation (Chrome 81+) apply the EXIF orientation themselves; Chromium 38 (webOS 3.x) does not,
   * so there the app rotates the photo. Rotating on a modern engine would turn the photo twice. */
  function detectAutoOrient(doc) {
    try { var st = doc.documentElement && doc.documentElement.style; return !!st && 'imageOrientation' in st; } catch (e) { return false; }
  }

  /* opts: {doc, timers:{setTimeout, clearTimeout}, startTimeoutMs (15 s), stallMs (20 s), imageTimeoutMs (20 s), autoOrients} */
  function createMedia(opts) {
    opts = opts || {};
    var doc = opts.doc || g.document;
    var T = opts.timers || { setTimeout: function (f, ms) { return setTimeout(f, ms); }, clearTimeout: function (t) { clearTimeout(t); } };
    var START_MS = opts.startTimeoutMs || 15000, STALL_MS = opts.stallMs || 20000, IMAGE_MS = opts.imageTimeoutMs || 20000;
    var root = doc && doc.getElementById('media');
    if (!root) return null;
    var frames = [doc.getElementById('media-fa'), doc.getElementById('media-fb')];
    var imgs = [doc.getElementById('media-a'), doc.getElementById('media-b')];
    var video = doc.getElementById('media-video');
    var front = -1;        // index of the visible image buffer (-1 = none)
    var pendingImg = null; // {reject, cleanup}
    var vid = null;        // current video session

    function setOpacity(el, v) { if (el && el.style) el.style.opacity = String(v); }
    /* On webOS 3 a <video> element punches a black hole through the layer (hardware video plane) even with opacity 0
     * and no src, hiding the photos (measured on the TV). It only takes part in layout while a clip loads or plays. */
    function setVideoShown(on) { if (video && video.style) video.style.display = on ? '' : 'none'; }
    setVideoShown(false);
    function hideImages() { setOpacity(frames[0], 0); setOpacity(frames[1], 0); front = -1; }

    function cancelImage(err) {
      if (!pendingImg) return;
      var p = pendingImg; pendingImg = null;
      p.cleanup(); p.reject(err);
    }

    function finishVideo(s, err, outcome) {
      if (vid !== s) return;
      vid = null;
      T.clearTimeout(s.startTimer); T.clearTimeout(s.stallTimer);
      s.listeners.forEach(function (l) { try { video.removeEventListener(l[0], l[1]); } catch (e) { /* ignore */ } });
      s.listeners = [];
      if (!s.started) s.reject(err || abortError('video stopped'));
      else if (err) s.endReject(err);
      else s.endResolve(outcome || 'stopped');
    }

    function releaseVideo() {
      if (!video) return;
      try { video.pause(); } catch (e) { /* ignore */ }
      try { video.removeAttribute('src'); if (video.load) video.load(); } catch (e2) { /* ignore: frees the decoder */ }
      setOpacity(video, 0);
      setVideoShown(false);
    }

    function stopVideo(err) {
      if (vid) finishVideo(vid, err, 'stopped');
      releaseVideo();
    }

    var m = { autoOrients: opts.autoOrients !== undefined ? !!opts.autoOrients : detectAutoOrient(doc) };
    m.show = function () { root.hidden = false; };
    m.isVisible = function () { return !root.hidden; };
    /* Stop and release everything (video decoder, image memory) and hide the layer. */
    m.hide = function () {
      stopVideo(null);
      cancelImage(abortError('media hidden'));
      imgs.forEach(function (img) { if (img) { img.onload = img.onerror = null; try { img.removeAttribute('src'); } catch (e) { /* ignore */ } } });
      hideImages();
      root.hidden = true;
    };
    /* Fade every layer to black (the CSS transition does the fade). */
    m.blank = function () { hideImages(); setOpacity(video, 0); };

    /* Load `url` into the back buffer, then crossfade to it. rotationDeg: 0/90/180/270 clockwise (EXIF; ignored when
     * the engine orients photos itself). */
    m.showImage = function (url, rotationDeg) {
      cancelImage(abortError('superseded'));
      var back = front === 0 ? 1 : 0, img = imgs[back], frame = frames[back];
      var rot = !m.autoOrients && ROTATIONS[rotationDeg] ? rotationDeg : 0;
      return new Promise(function (resolve, reject) {
        var timer = null, entry;
        function cleanup() { T.clearTimeout(timer); img.onload = img.onerror = null; if (pendingImg === entry) pendingImg = null; }
        entry = { reject: reject, cleanup: cleanup };
        pendingImg = entry;
        timer = T.setTimeout(function () { cleanup(); reject(new Error('image timeout')); }, IMAGE_MS);
        img.onload = function () {
          cleanup();
          setOpacity(frame, 1);
          if (front >= 0 && front !== back) setOpacity(frames[front], 0);
          setOpacity(video, 0);
          front = back;
          resolve();
        };
        img.onerror = function () { cleanup(); reject(new Error('image error')); };
        setOpacity(frame, 0);
        frame.className = 'media-frame rot' + rot;
        img.src = url;
      });
    };

    /* Play `url`. Resolves with {ended: Promise('ended'|'stopped'), stop()} once playback started; rejects on error,
     * when it does not start within startTimeoutMs, or when it is stopped first. A stall while playing (no progress for
     * stallMs, paused time excluded) rejects `ended`. opts: {muted} */
    m.playVideo = function (url, o) {
      o = o || {};
      stopVideo(abortError('superseded'));
      if (!video) return Promise.reject(new Error('no video element'));
      return new Promise(function (resolve, reject) {
        var s = { started: false, paused: false, listeners: [], startTimer: null, stallTimer: null, reject: reject };
        s.ended = new Promise(function (a, b) { s.endResolve = a; s.endReject = b; });
        s.ended.then(null, function () { /* handled by the widget; never an unhandled rejection */ });
        var handle = { ended: s.ended, stop: function () { if (vid === s) stopVideo(null); } };
        vid = s;
        function on(type, fn) { video.addEventListener(type, fn); s.listeners.push([type, fn]); }
        function fail(err) { if (vid !== s) return; stopVideo(err); }
        function clearStall() { T.clearTimeout(s.stallTimer); s.stallTimer = null; }
        function stall() {
          if (!s.started || s.paused || s.stallTimer) return;
          s.stallTimer = T.setTimeout(function () { fail(new Error('video stalled')); }, STALL_MS);
        }
        s.clearStall = clearStall;
        on('playing', function () {
          clearStall();
          if (s.started) return;
          s.started = true;
          T.clearTimeout(s.startTimer);
          hideImages();
          setOpacity(video, 1);
          resolve(handle);
        });
        on('timeupdate', clearStall);
        on('waiting', stall);
        on('stalled', stall);
        on('error', function () { fail(new Error('video error')); });
        on('ended', function () { finishVideo(s, null, 'ended'); });
        s.startTimer = T.setTimeout(function () { fail(new Error('video start timeout')); }, START_MS);
        try {
          setVideoShown(true);
          video.muted = !!o.muted;
          video.loop = false;
          video.src = url;
          var p = video.play();
          if (p && typeof p.then === 'function') p.then(null, function (e) { fail(e || new Error('video play refused')); });
        } catch (e) { fail(e); }
      });
    };

    m.pauseVideo = function () {
      if (!vid || vid.paused) return;
      vid.paused = true;
      vid.clearStall();
      try { video.pause(); } catch (e) { /* ignore */ }
    };
    m.resumeVideo = function () {
      if (!vid || !vid.paused) return;
      var s = vid;
      s.paused = false;
      try {
        var p = video.play();
        if (p && typeof p.then === 'function') p.then(null, function (e) { if (vid === s) stopVideo(e || new Error('video play refused')); });
      } catch (e) { stopVideo(e); }
    };

    return m;
  }

  var api = { createMedia: createMedia };
  E.media = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
