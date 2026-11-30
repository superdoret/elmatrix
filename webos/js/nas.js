/* NAS media helpers (pure): base URL validation, URL building, nginx JSON listing parsing, recursive collection of
 * media files and the play order (shuffle bag or sequence with a remembered cursor). The NAS side is an nginx container
 * with `autoindex_format json` (see webos/nas/). No `new URL()` / URLSearchParams: they do not exist on Chromium 38. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  var IMAGE_RE = /\.(jpe?g|png|gif|webp|bmp)$/i;
  var VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv)$/i;
  var JPEG_RE = /\.jpe?g$/i;

  /* 'http(s)://host[:port][/path]' -> same with exactly one trailing slash; scheme-less 'host:port' gets http://.
   * Anything else (other schemes, spaces, empty host) -> ''. */
  function normalizeBase(raw) {
    var s = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[a-z0-9.-]+:\d+(\/|$)/i.test(s)) s = 'http://' + s;
    var m = /^(https?):\/\/([^\/?#]*)(\/[^?#]*)?$/i.exec(s);
    if (!m || !/^[a-z0-9.\-\[\]:]+$/i.test(m[2]) || /^[:.]/.test(m[2])) return '';
    var path = (m[3] || '').replace(/\/+/g, '/').replace(/\/+$/, '');
    return m[1] + '://' + m[2] + path + '/';
  }

  /* Relative folder path: no leading/trailing slash, no '.', '..' or empty segments. */
  function cleanPath(p) {
    return String(p === null || p === undefined ? '' : p).split('/').filter(function (seg) {
      return seg && seg !== '.' && seg !== '..';
    }).join('/');
  }

  function encodePath(p) {
    return cleanPath(p).split('/').filter(Boolean).map(function (seg) { return encodeURIComponent(seg); }).join('/');
  }

  function withSlash(base) { return /\/$/.test(base) ? base : base + '/'; }

  /* URL of a file below the base; every path segment is percent-encoded. */
  function joinUrl(base, path) { return withSlash(base) + encodePath(path); }

  /* URL of a directory listing (nginx needs the trailing slash, otherwise it answers with a redirect). */
  function dirUrl(base, path) {
    var enc = encodePath(path);
    return withSlash(base) + (enc ? enc + '/' : '');
  }

  /* Natural, case-insensitive name order: IMG_2 before IMG_10. */
  function compareNames(a, b) {
    var ra = String(a).toLowerCase().match(/\d+|\D+/g) || [], rb = String(b).toLowerCase().match(/\d+|\D+/g) || [];
    for (var i = 0; i < Math.min(ra.length, rb.length); i++) {
      var x = ra[i], y = rb[i];
      if (x === y) continue;
      var nx = /^\d/.test(x), ny = /^\d/.test(y);
      if (nx && ny) { var d = parseInt(x, 10) - parseInt(y, 10); if (d) return d; return x.length - y.length; }
      return x < y ? -1 : 1;
    }
    return ra.length - rb.length;
  }

  /* nginx `autoindex_format json`: [{name, type:'directory'|'file', mtime, size}] -> {dirs:[], files:[]} (names). */
  function parseListing(json) {
    var out = { dirs: [], files: [] };
    if (!Array.isArray(json)) return out;
    json.forEach(function (e) {
      if (!e || typeof e !== 'object' || typeof e.name !== 'string' || !e.name || e.name.charAt(0) === '.') return;
      if (e.type === 'directory') out.dirs.push(e.name);
      else if (e.type === 'file') out.files.push(e.name);
    });
    out.dirs.sort(compareNames);
    out.files.sort(compareNames);
    return out;
  }

  function isImage(name) { return IMAGE_RE.test(String(name || '')); }
  function isVideo(name) { return VIDEO_RE.test(String(name || '')); }
  function isJpeg(name) { return JPEG_RE.test(String(name || '')); }

  function joinRel(a, b) { return a ? a + '/' + b : b; }

  /* Walk `folder` below `base` and resolve with the relative paths of the files that pass opts.filter.
   * opts: {recursive (default true), maxDepth (4), maxFiles (3000), filter(name)}. The root listing failing rejects;
   * a failing subfolder is skipped. Files of a folder come before its subfolders. */
  function collect(getJson, base, folder, opts) {
    opts = opts || {};
    var recursive = opts.recursive !== false, maxDepth = opts.maxDepth || 4, maxFiles = opts.maxFiles || 3000;
    var filter = opts.filter || function () { return true; };
    var out = [];
    function walk(rel, depth) {
      return Promise.resolve().then(function () { return getJson(dirUrl(base, rel)); }).then(function (json) {
        var l = parseListing(json);
        for (var i = 0; i < l.files.length && out.length < maxFiles; i++) {
          if (filter(l.files[i])) out.push(joinRel(rel, l.files[i]));
        }
        if (!recursive || depth >= maxDepth) return null;
        var chain = Promise.resolve();
        l.dirs.forEach(function (d) {
          chain = chain.then(function () {
            if (out.length >= maxFiles) return null;
            return walk(joinRel(rel, d), depth + 1).then(null, function () { return null; }); // tolerate a broken subfolder
          });
        });
        return chain;
      });
    }
    return walk(cleanPath(folder), 0).then(function () { return out; });
  }

  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* Next item of `list`. mode 'random': shuffle bag (each item once per round, the first of a round never repeats the
   * previous one); 'sequence': the item after the last one shown. `memory` ({}) keeps the state across visits. */
  function order(list, mode, rng, memory) {
    memory = memory || {};
    if (!list || !list.length) return null;
    var next;
    if (mode === 'sequence') {
      var i = memory.last === undefined || memory.last === null ? -1 : list.indexOf(memory.last);
      if (i < 0 && memory.last !== undefined && memory.last !== null) {
        next = list[0];
        for (var k = 0; k < list.length; k++) if (compareNames(list[k], memory.last) > 0) { next = list[k]; break; }
      } else next = list[(i + 1) % list.length];
    } else {
      rng = rng || Math.random;
      var present = {};
      list.forEach(function (x) { present[x] = true; });
      var bag = (memory.bag || []).filter(function (x) { return present[x] === true; });
      if (!bag.length) {
        bag = shuffle(list.slice(), rng);
        // consumed from the end: never start a round with the item that ended the previous one
        if (bag.length > 1 && bag[bag.length - 1] === memory.last) {
          var j = Math.floor(rng() * (bag.length - 1)), t = bag[j]; bag[j] = bag[bag.length - 1]; bag[bag.length - 1] = t;
        }
      }
      next = bag.pop();
      memory.bag = bag;
    }
    memory.last = next;
    return next;
  }

  var api = {
    normalizeBase: normalizeBase, cleanPath: cleanPath, joinUrl: joinUrl, dirUrl: dirUrl, compareNames: compareNames,
    parseListing: parseListing, isImage: isImage, isVideo: isVideo, isJpeg: isJpeg, collect: collect, order: order
  };
  E.nas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
