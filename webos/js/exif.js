/* EXIF orientation for JPEG photos. Chromium 38 (webOS 3.x) ignores the EXIF Orientation tag, so phone photos would
 * show sideways: the app reads the tag from the first 64 KB of the file (HTTP Range) and rotates the image itself.
 * orientation() is a pure parser that never throws (returns 1 on anything unexpected). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  var HEAD_BYTES = 65536, TIMEOUT_MS = 4000;

  /* ArrayBuffer with the start of a JPEG -> EXIF orientation 1..8 (1 = upright / unknown). */
  function orientation(buf) {
    try {
      if (!buf || !buf.byteLength) return 1;
      var v = new DataView(buf), len = v.byteLength;
      if (len < 4 || v.getUint16(0) !== 0xffd8) return 1;
      var off = 2;
      while (off + 4 <= len) {
        var marker = v.getUint16(off);
        if ((marker & 0xff00) !== 0xff00) return 1;
        if (marker === 0xffda || marker === 0xffd9) return 1; // image data started: no EXIF before it
        var size = v.getUint16(off + 2);
        if (marker === 0xffe1) return fromApp1(v, off + 4, Math.min(len, off + 2 + size));
        off += 2 + size;
      }
    } catch (e) { /* truncated or malformed */ }
    return 1;
  }

  function fromApp1(v, start, end) {
    // "Exif\0\0"
    if (start + 14 > end || v.getUint32(start) !== 0x45786966 || v.getUint16(start + 4) !== 0) return 1;
    var tiff = start + 6, bom = v.getUint16(tiff), little;
    if (bom === 0x4949) little = true; else if (bom === 0x4d4d) little = false; else return 1;
    if (v.getUint16(tiff + 2, little) !== 42) return 1;
    var ifd = tiff + v.getUint32(tiff + 4, little);
    if (ifd + 2 > end) return 1;
    var count = v.getUint16(ifd, little);
    for (var i = 0; i < count; i++) {
      var e = ifd + 2 + i * 12;
      if (e + 12 > end) return 1;
      if (v.getUint16(e, little) === 0x0112) {
        var o = v.getUint16(e + 8, little);
        return o >= 1 && o <= 8 ? o : 1;
      }
    }
    return 1;
  }

  /* Clockwise rotation (degrees) that shows the photo upright. Mirrored variants (2, 4, 5, 7) keep only their
   * rotation: a mirrored photo is rare and still reads correctly upright. */
  function rotationFor(o) {
    switch (o) {
      case 3: return 180;
      case 6: case 7: return 90;
      case 8: case 5: return 270;
      default: return 0;
    }
  }

  /* Rotation for a photo URL: GET the first 64 KB (Range) as an ArrayBuffer. Always resolves; 0 on any failure.
   * opts: {XHR (constructor; null = none), timeoutMs} */
  function fetchRotation(url, opts) {
    opts = opts || {};
    var XHR = 'XHR' in opts ? opts.XHR : (typeof g.XMLHttpRequest === 'function' ? g.XMLHttpRequest : null);
    return new Promise(function (resolve) {
      var done = false;
      function finish(deg) { if (!done) { done = true; resolve(deg); } }
      if (!XHR) return finish(0);
      try {
        var x = new XHR();
        x.open('GET', url, true);
        x.responseType = 'arraybuffer';
        x.timeout = opts.timeoutMs || TIMEOUT_MS;
        x.setRequestHeader('Range', 'bytes=0-' + (HEAD_BYTES - 1));
        x.onload = function () {
          var ok = x.status === 200 || x.status === 206;
          finish(ok && x.response ? rotationFor(orientation(x.response)) : 0);
        };
        x.onerror = x.ontimeout = x.onabort = function () { finish(0); };
        x.send(null);
      } catch (e) { finish(0); }
    });
  }

  var api = { orientation: orientation, rotationFor: rotationFor, fetchRotation: fetchRotation, HEAD_BYTES: HEAD_BYTES };
  E.exif = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
