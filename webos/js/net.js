/* Network helper: JSON/text GET with timeout, TTL cache and stale fallback. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  /* deps: {fetch(url, opts) -> Promise<Response-like {ok,status,json(),text()}>, now(), timeoutMs} */
  function Net(deps) {
    deps = deps || {};
    this.fetchImpl = deps.fetch || (typeof fetch === 'function' ? function (u, o) { return fetch(u, o); } : null);
    this.now = deps.now || function () { return Date.now(); };
    this.timeoutMs = deps.timeoutMs || 8000;
    this.cache = {};
  }

  /* Shared GET core: `read(res)` turns the response into the value (json/text). Fresh cache (age < ttlMs) wins; on
   * network failure a stale cached value is returned if present, otherwise the promise rejects. Text and JSON values
   * are cached under separate keys so both views of one URL can coexist. */
  Net.prototype.request = function (url, ttlMs, kind, read) {
    var self = this;
    var key = kind + ' ' + url;
    var hit = this.cache[key];
    if (hit && self.now() - hit.at < (ttlMs || 0)) return Promise.resolve(hit.data);
    if (!this.fetchImpl) return Promise.reject(new Error('fetch unavailable'));
    var timer;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(new Error('timeout')); }, self.timeoutMs);
    });
    var req = Promise.resolve().then(function () { return self.fetchImpl(url, { cache: 'no-store' }); }).then(function (res) {
      if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
      return read(res);
    });
    return Promise.race([req, timeout]).then(function (data) {
      clearTimeout(timer);
      self.cache[key] = { at: self.now(), data: data };
      return data;
    }, function (err) {
      clearTimeout(timer);
      if (hit) return hit.data;
      throw err;
    });
  };

  /* Resolves with the response body as a string (e.g. RSS/XML). */
  Net.prototype.getText = function (url, ttlMs) {
    return this.request(url, ttlMs, 'text', function (res) { return res.text(); });
  };

  /* Resolves with parsed JSON. */
  Net.prototype.getJson = function (url, ttlMs) {
    return this.request(url, ttlMs, 'json', function (res) { return res.json(); });
  };

  var api = { Net: Net };
  E.net = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
