/* Search-picker providers for the settings screen. A provider describes one kind of search:
 *   {remote, minChars, filters:[{label, options:[{value,label}]}], search(query, filterValues) -> items | Promise<items>,
 *    refreshFilters?() -> Promise<filters>}
 * and every item is {label, sub, value}. The generic picker screen lives in settingsmodel.js; this file only knows
 * where the data comes from (the built-in city list, Open-Meteo geocoding, TheSportsDB). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  function widget(id) { return (E.widgets && E.widgets[id]) || require('./widgets/' + id + '.js'); }
  function cities() { return E.cities || require('./cities.js'); }

  /* deps: {getJson(url, ttlMs) -> Promise<json>, apiKey() -> string} */
  function create(deps) {
    var providers = {};

    // World clock: the built-in list, grouped by region, filtered while typing (accents and case ignored).
    providers.cities = {
      remote: false, minChars: 0,
      filters: [{ label: 'Región', options: [{ value: '', label: 'Todas' }].concat(cities().REGIONS.map(function (r) { return { value: r, label: r }; })) }],
      search: function (query, f) {
        return cities().filter(query, f[0]).map(function (c) { return { label: c.name, sub: c.region, value: c.name + '|' + c.zone }; });
      }
    };

    // Forecast: Open-Meteo geocoding (name, region, country, coordinates, time zone).
    providers.places = {
      remote: true, minChars: 2, filters: [],
      search: function (query) {
        var fc = widget('forecast');
        return deps.getJson(fc.searchUrl(query), 3600000).then(function (data) {
          return fc.parseSearch(data).map(function (p) { return { label: p.name, sub: fc.placeSub(p), value: p }; });
        });
      }
    };

    // Sports: sport filter (Spanish labels; refreshed from all_sports.php) + team name search.
    var sp = widget('sports');
    function sportOptions(list) { return [{ value: '', label: 'Todos' }].concat(list); }
    providers.teams = {
      remote: true, minChars: 3,
      filters: [{ label: 'Deporte', options: sportOptions(sp.defaultSports()) }],
      refreshFilters: function () {
        return deps.getJson(sp.sportsUrl(deps.apiKey()), sp.TTL.sports).then(function (data) {
          var live = sp.parseSports(data);
          var merged = sp.defaultSports(); // always offer the usual sports; add the ones the API reports that we do not know
          live.forEach(function (s) { if (!merged.some(function (m) { return m.value === s.value; })) merged.push(s); });
          return [{ label: 'Deporte', options: sportOptions(merged) }];
        });
      },
      search: function (query, f) {
        return deps.getJson(sp.teamSearchUrl(deps.apiKey(), query), 3600000).then(function (data) {
          return sp.parseTeams(data, f[0]).map(function (t) {
            return { label: t.name, sub: [sp.sportLabel(t.sport), t.league, t.country].filter(Boolean).join(' · '),
              value: { id: t.id, name: t.name, sport: t.sport, league: t.league, leagueId: t.leagueId, country: t.country } };
          });
        });
      }
    };
    return providers;
  }

  var api = { create: create };
  E.pickers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
