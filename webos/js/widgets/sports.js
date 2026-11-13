/* Sports: a team's recent results, upcoming matches, league standing and venue (TheSportsDB v1, free test key 123).
 * Pure parsers are exported for the unit tests (canned JSON in tests/fixtures/sportsdb). */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};
  E.widgets = E.widgets || {};

  var BASE = 'https://www.thesportsdb.com/api/v1/json/%KEY%/';

  // The old free key "3" was disabled by TheSportsDB; its free test key is now "123".
  function sportsKey(value) {
    var key = String(value || '').trim();
    return (!key || key === '3') ? '123' : key;
  }
  function baseUrl(key) { return BASE.replace('%KEY%', encodeURIComponent(sportsKey(key))); }

  var DAY = 86400000, TEAM_TTL = DAY, EVENT_TTL = 600000, TABLE_TTL = 3600000, SPORTS_TTL = 7 * DAY;
  var PAGE_SECS = 5, PAGE_ROWS = 4; // four rows at 6x13 fit under the header even on a 101-row grid

  // TheSportsDB sport names -> Spanish labels (unknown sports keep their English name)
  var SPORT_ES = {
    'Soccer': 'Fútbol', 'Basketball': 'Baloncesto', 'American Football': 'Fútbol americano', 'Baseball': 'Béisbol', 'Ice Hockey': 'Hockey sobre hielo',
    'Rugby': 'Rugby', 'Tennis': 'Tenis', 'Motorsport': 'Automovilismo', 'Fighting': 'Combate', 'Golf': 'Golf', 'Cycling': 'Ciclismo', 'Handball': 'Balonmano',
    'Volleyball': 'Voleibol', 'Cricket': 'Críquet', 'Australian Football': 'Fútbol australiano', 'Field Hockey': 'Hockey sobre césped', 'Darts': 'Dardos',
    'Snooker': 'Snooker', 'Motorsports': 'Automovilismo', 'Netball': 'Netball', 'Badminton': 'Bádminton', 'Climbing': 'Escalada', 'Esports': 'Deportes electrónicos', 'Gambling': 'Juegos de azar', 'Table Tennis': 'Tenis de mesa'
  };
  var SPORT_ORDER = ['Soccer', 'Basketball', 'Tennis', 'Motorsport', 'Rugby', 'Baseball', 'American Football', 'Ice Hockey', 'Handball', 'Volleyball', 'Cycling', 'Golf', 'Fighting', 'Cricket'];
  function sportLabel(name) { return SPORT_ES[name] || String(name || ''); }

  function list(data, key) {
    var items = data && data[key];
    return Array.isArray(items) ? items.filter(function (e) { return e && typeof e === 'object'; }) : [];
  }
  function text(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function int(v) { var n = parseInt(v, 10); return isFinite(n) ? n : null; }

  /* all_sports.php -> [{value:'Soccer', label:'Fútbol'}] known sports first (fixed order), the others after, alphabetical. */
  function parseSports(data) {
    var seen = {}, names = [];
    list(data, 'sports').forEach(function (s) { var n = text(s.strSport); if (n && !seen[n]) { seen[n] = 1; names.push(n); } });
    var known = SPORT_ORDER.filter(function (n) { return seen[n]; }), rest = names.filter(function (n) { return SPORT_ORDER.indexOf(n) < 0; }).sort();
    return known.concat(rest).map(function (n) { return { value: n, label: sportLabel(n) }; });
  }
  // What the picker offers when all_sports.php is unreachable
  function defaultSports() { return SPORT_ORDER.map(function (n) { return { value: n, label: sportLabel(n) }; }); }

  function teamFromRecord(t) {
    return { id: text(t.idTeam), name: text(t.strTeam), sport: text(t.strSport), league: text(t.strLeague), leagueId: text(t.idLeague), country: text(t.strCountry), stadium: text(t.strStadium) };
  }
  /* searchteams.php / lookupteam.php -> [{id, name, sport, league, leagueId, country, stadium}], optionally only one sport, no duplicate ids. */
  function parseTeams(data, sport) {
    var seen = {}, out = [];
    list(data, 'teams').forEach(function (t) {
      var r = teamFromRecord(t);
      if (!r.id || !r.name || seen[r.id] || (sport && r.sport !== sport)) return;
      seen[r.id] = 1; out.push(r);
    });
    return out;
  }

  // Exact (case-insensitive) name match first, else the first result (used for teams saved by name only).
  function pickTeam(data, name) {
    var teams = list(data, 'teams'), wanted = String(name || '').trim().toLowerCase();
    for (var i = 0; i < teams.length; i++) {
      if (String(teams[i].strTeam || '').trim().toLowerCase() === wanted) return teams[i];
    }
    return teams[0] || null;
  }

  /* Event instant: TheSportsDB reports UTC. -> {date: Date, hasTime} or null. */
  function eventDate(ev) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/.exec(String(ev.strTimestamp || ''));
    if (m) return { date: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])), hasTime: true };
    var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ev.dateEvent || ''));
    if (!d) return null;
    var t = /^(\d{2}):(\d{2})/.exec(String(ev.strTime || ''));
    if (t) return { date: new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0)), hasTime: true };
    return { date: new Date(+d[1], +d[2] - 1, +d[3]), hasTime: false };
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function formatDay(date) { return pad(date.getDate()) + '/' + pad(date.getMonth() + 1); }
  function formatTime(date) { return pad(date.getHours()) + ':' + pad(date.getMinutes()); }
  function formatWhen(ev) {
    var r = eventDate(ev);
    if (!r) return '--/--';
    return r.hasTime ? formatDay(r.date) + ' ' + formatTime(r.date) : formatDay(r.date);
  }

  function score(v) { return v !== null && v !== undefined && /^\d{1,3}$/.test(String(v)) ? int(v) : null; }

  /* Event lists ('results' and/or 'events' arrays) -> normalised events, oldest first:
   * {id, home, away, homeId, awayId, homeScore, awayScore, ts, hasTime, day, time, league, venue, status}. */
  function parseEvents(data) {
    var evs = list(data, 'results').concat(list(data, 'events')), out = [], seen = {};
    evs.forEach(function (ev) {
      var r = eventDate(ev), id = text(ev.idEvent);
      if (!r || (id && seen[id])) return;
      if (id) seen[id] = 1;
      out.push({
        id: id, home: text(ev.strHomeTeam) || '?', away: text(ev.strAwayTeam) || '?', homeId: text(ev.idHomeTeam), awayId: text(ev.idAwayTeam),
        homeScore: score(ev.intHomeScore), awayScore: score(ev.intAwayScore), ts: r.date.getTime(), hasTime: r.hasTime,
        day: formatDay(r.date), time: r.hasTime ? formatTime(r.date) : '', league: text(ev.strLeague), venue: text(ev.strVenue),
        status: text(ev.strStatus), postponed: text(ev.strPostponed).toLowerCase() === 'yes'
      });
    });
    return out.sort(function (a, b) { return a.ts - b.ts; });
  }

  function involves(ev, team) {
    if (team.id && (ev.homeId === team.id || ev.awayId === team.id)) return true;
    var n = String(team.name || '').toLowerCase();
    return !!n && (ev.home.toLowerCase() === n || ev.away.toLowerCase() === n);
  }

  /* Merge several event lists (team feeds + league feeds), keep the team's matches, no duplicates. */
  function mergeEvents(lists, team) {
    var seen = {}, out = [];
    lists.forEach(function (l) {
      l.forEach(function (ev) {
        var k = ev.id || (ev.home + '|' + ev.away + '|' + ev.ts);
        if (seen[k] || !involves(ev, team)) return;
        seen[k] = 1; out.push(ev);
      });
    });
    return out.sort(function (a, b) { return a.ts - b.ts; });
  }

  /* Finished matches (a score on both sides), most recent first, at most n. */
  function recentResults(events, n) {
    return events.filter(function (e) { return e.homeScore !== null && e.awayScore !== null; }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, n || PAGE_ROWS);
  }
  /* Matches still to play (no score, not before `now` minus 3 h, not postponed), soonest first, at most n. */
  function upcoming(events, nowMs, n) {
    return events.filter(function (e) { return (e.homeScore === null || e.awayScore === null) && !e.postponed && e.ts >= nowMs - 3 * 3600000; })
      .sort(function (a, b) { return a.ts - b.ts; }).slice(0, n || PAGE_ROWS);
  }

  /* Outcome of a finished match for the team: 'W' | 'D' | 'L'. */
  function outcome(ev, team) {
    var isHome = team.id ? ev.homeId === team.id : ev.home.toLowerCase() === String(team.name || '').toLowerCase();
    var mine = isHome ? ev.homeScore : ev.awayScore, theirs = isHome ? ev.awayScore : ev.homeScore;
    return mine > theirs ? 'W' : mine < theirs ? 'L' : 'D';
  }

  /* lookuptable.php -> [{rank, id, name, played, win, draw, loss, gf, ga, gd, points, form}] ordered by rank. */
  function parseTable(data) {
    return list(data, 'table').map(function (r) {
      return { rank: int(r.intRank), id: text(r.idTeam), name: text(r.strTeam), played: int(r.intPlayed), win: int(r.intWin), draw: int(r.intDraw), loss: int(r.intLoss),
        gf: int(r.intGoalsFor), ga: int(r.intGoalsAgainst), gd: int(r.intGoalDifference), points: int(r.intPoints), form: text(r.strForm) };
    }).filter(function (r) { return r.rank !== null && r.name; }).sort(function (a, b) { return a.rank - b.rank; });
  }
  function teamRow(rows, team) {
    for (var i = 0; i < rows.length; i++) if ((team.id && rows[i].id === team.id) || rows[i].name.toLowerCase() === String(team.name || '').toLowerCase()) return rows[i];
    return null;
  }

  // European-style season id ("2026-2027") when the date is from July on, else the one that started the year before
  function seasonCandidates(now) {
    var y = now.getFullYear(), m = now.getMonth() + 1, a = m >= 7 ? y : y - 1;
    return [a + '-' + (a + 1), String(y)];
  }

  /* Top of the table, but always including the team itself (it replaces the last row when it is further down). */
  function tableRows(rows, mine) {
    var top = rows.slice(0, PAGE_ROWS);
    if (mine && top.indexOf(mine) < 0) top[PAGE_ROWS - 1] = mine;
    return top;
  }

  /* Pages shown by the widget for a loaded team: [{kind:'results'|'next'|'table'|'info', ...}] */
  function buildPages(d) {
    var pages = [];
    if (d.results.length) pages.push({ kind: 'results', rows: d.results });
    if (d.next.length) pages.push({ kind: 'next', rows: d.next });
    if (d.table.length) pages.push({ kind: 'table', rows: tableRows(d.table, d.mine), mine: d.mine });
    pages.push({ kind: 'info' });
    return pages;
  }

  var widget = {
    id: 'sports',
    PAGE_SECS: PAGE_SECS,
    sportsKey: sportsKey, baseUrl: baseUrl, sportLabel: sportLabel, parseSports: parseSports, defaultSports: defaultSports, parseTeams: parseTeams, pickTeam: pickTeam,
    parseEvents: parseEvents, mergeEvents: mergeEvents, recentResults: recentResults, upcoming: upcoming, outcome: outcome, parseTable: parseTable, teamRow: teamRow,
    seasonCandidates: seasonCandidates, buildPages: buildPages, formatWhen: formatWhen, eventDate: eventDate,
    teamSearchUrl: function (key, query) { return baseUrl(key) + 'searchteams.php?t=' + encodeURIComponent(String(query).trim()); },
    sportsUrl: function (key) { return baseUrl(key) + 'all_sports.php'; },
    TTL: { sports: SPORTS_TTL },

    /* Load everything for a team through ctx.getJson. Optional pieces that fail are simply missing; only the team lookup
     * failing (with nothing cached) rejects. Returns {team, results, next, table, mine} or null when the team is unknown. */
    load: async function (ctx, cfg) {
      var base = baseUrl(cfg.api_key), team = cfg.team || {}, call = function (path, ttl) { return ctx.abortable(ctx.getJson(base + path, ttl)); };
      var optional = async function (path, ttl) {
        try { return await call(path, ttl); } catch (e) { if (e && e.name === 'AbortError') throw e; return null; }
      };
      var rec = null;
      if (team.id) {
        rec = parseTeams(await call('lookupteam.php?id=' + encodeURIComponent(team.id), TEAM_TTL))[0] || null;
        if (!rec) rec = Object.assign({ stadium: '' }, team);
      } else {
        var picked = pickTeam(await call('searchteams.php?t=' + encodeURIComponent(team.name || ''), TEAM_TTL), team.name);
        if (!picked) return null;
        rec = teamFromRecord(picked);
        cfg.team = { id: rec.id, name: rec.name, sport: rec.sport, league: rec.league, leagueId: rec.leagueId, country: rec.country }; // remember the lookup
        ctx.saveSettings();
      }
      var id = encodeURIComponent(rec.id), lid = rec.leagueId ? encodeURIComponent(rec.leagueId) : '';
      var feeds = [await optional('eventslast.php?id=' + id, EVENT_TTL), await optional('eventsnext.php?id=' + id, EVENT_TTL)];
      if (lid) { feeds.push(await optional('eventspastleague.php?id=' + lid, EVENT_TTL)); feeds.push(await optional('eventsnextleague.php?id=' + lid, EVENT_TTL)); }
      var events = mergeEvents(feeds.map(function (f) { return f ? parseEvents(f) : []; }), rec), table = [];
      if (lid) {
        var seasons = seasonCandidates(ctx.date());
        for (var i = 0; i < seasons.length && !table.length; i++) {
          var td = await optional('lookuptable.php?l=' + lid + '&s=' + encodeURIComponent(seasons[i]), TABLE_TTL);
          table = td ? parseTable(td) : [];
        }
      }
      return { team: rec, results: recentResults(events, PAGE_ROWS), next: upcoming(events, ctx.date().getTime(), PAGE_ROWS), table: table, mine: teamRow(table, rec) };
    },

    run: async function (ctx) {
      var fb = ctx.fb, w = ctx.w, h = ctx.h, cfg = ctx.cfg;
      var msg = async function (lines, color, secs) {
        await ctx.loopFixed(secs || 4, 2, function () {
          fb.clear(0);
          lines.forEach(function (l, i) {
            ctx.drawFit(l, { fonts: ['9x18B', '7x14B'], x: 4, y: 20 + i * 34, w: w - 8, h: 30, align: 'center', color: color, maxScale: 2 });
          });
        });
      };
      var team = cfg.team || {};
      if (!team.name) { await msg(['Sin equipo'], 0xffb020); return; }
      fb.clear(0);
      ctx.drawFit('Cargando deportes…', { fonts: ['9x18B', '7x14B'], x: 4, y: 0, w: w - 8, h: h, align: 'center', valign: 'middle', color: 0x8080a0, maxScale: 2 });
      ctx.present();
      var data;
      try { data = await widget.load(ctx, cfg); }
      catch (e) {
        if (e && e.name === 'AbortError') throw e;
        await ctx.offline('DEPORTES', Math.min(cfg.duration, 6));
        return;
      }
      if (!data) { await msg(['Equipo no', 'encontrado'], 0xffb020); return; }
      var pages = buildPages(data), title = data.team.name.toUpperCase();
      if (pages.length === 1 && !data.team.stadium && !data.team.league) { await msg(['Sin datos', title], 0xffd23c); return; }
      var total = Math.max(cfg.duration, pages.length * PAGE_SECS);
      await ctx.loop(total, 4, function (t) {
        var idx = Math.floor(t / PAGE_SECS) % pages.length;
        widget.drawPage(ctx, data, pages, idx);
      });
    },

    drawPage: function (ctx, data, pages, idx) {
      var fb = ctx.fb, w = ctx.w, h = ctx.h, p = pages[idx], team = data.team, TL = ctx.TL;
      fb.clear(0);
      var ind = pages.length > 1 ? (idx + 1) + '/' + pages.length : '';
      var indW = ind ? ctx.fonts['5x8'].measure(ind) + 6 : 0;
      ctx.drawFit(team.name.toUpperCase(), { fonts: ['9x18B', '7x14B', '6x13'], x: 4, y: 2, w: w - 8 - indW, h: 18, align: 'left', color: 0xffd23c, maxScale: 1 });
      if (ind) ctx.drawText('5x8', ind, w - indW, 7, 0x9090b0, 1); // page indicator
      fb.fillRect(4, 22, w - 8, 1, 0x242436);
      var heads = { results: 'ÚLTIMOS RESULTADOS', next: 'PRÓXIMOS PARTIDOS', table: 'CLASIFICACIÓN' + (team.league ? '  ' + team.league.toUpperCase() : ''), info: 'FICHA DEL EQUIPO' };
      ctx.drawText('5x8', TL.truncate(ctx.fonts['5x8'], heads[p.kind], w - 8, 1), 4, 26, 0x9090b0, 1);
      var top = 38, avail = h - top - 3;
      if (p.kind === 'info') { widget.drawInfo(ctx, data, top, avail); return; }
      var rowH = Math.floor(avail / PAGE_ROWS), fname = rowH >= 14 ? '6x13' : '5x8';
      p.rows.forEach(function (r, i) {
        var y0 = top + i * rowH;
        if (i % 2 === 0) fb.fillRect(2, y0, w - 4, rowH - 1, 0x0c0c14);
        if (p.kind === 'table') widget.drawTableRow(ctx, r, y0, rowH, fname, p.mine && r.rank === p.mine.rank);
        else widget.drawMatchRow(ctx, r, p.kind, team, y0, rowH, fname);
      });
    },

    // One text line vertically centred in a row, truncated to its box.
    cell: function (ctx, fname, text, x, w, y0, rowH, color, align) {
      var font = ctx.fonts[fname], t = ctx.TL.truncate(font, text, w, 1), tw = font.measure(t);
      var tx = align === 'right' ? x + w - tw : align === 'center' ? x + Math.floor((w - tw) / 2) : x;
      ctx.fb.drawText(font, t, tx, y0 + Math.floor((rowH - 1 - font.height) / 2), color, 1);
    },

    drawMatchRow: function (ctx, ev, kind, team, y0, rowH, fname) {
      var w = ctx.w, font = ctx.fonts[fname], dateW = 30, scoreText = kind === 'results' ? ev.homeScore + '-' + ev.awayScore : 'vs';
      var scoreW = font.measure(kind === 'results' ? '88-88' : 'vs') + 8, nameW = Math.floor((w - 8 - dateW - scoreW) / 2), x = 6;
      // date (and kick-off time on fixtures) in the tiny font, one above the other
      if (kind === 'next' && ev.time && rowH >= 13) {
        ctx.drawText('tom-thumb', ev.day, x, y0 + Math.floor((rowH - 1 - 13) / 2), 0x8aa0c0, 1);
        ctx.drawText('tom-thumb', ev.time, x, y0 + Math.floor((rowH - 1 - 13) / 2) + 7, 0x6cd0ff, 1);
      } else ctx.drawText('tom-thumb', ev.day, x, y0 + Math.floor((rowH - 1 - 6) / 2), 0x8aa0c0, 1);
      var mine = ev.homeId === team.id || ev.home.toLowerCase() === String(team.name).toLowerCase();
      var mid = 0xa0a0b8;
      if (kind === 'results') { var o = outcome(ev, team); mid = o === 'W' ? 0x7dffb0 : o === 'L' ? 0xff6a6a : 0xffd23c; }
      widget.cell(ctx, fname, ev.home.toUpperCase(), x + dateW, nameW, y0, rowH, mine ? 0xffffff : 0xb8b8cc, 'right');
      widget.cell(ctx, fname, scoreText, x + dateW + nameW, scoreW, y0, rowH, mid, 'center');
      widget.cell(ctx, fname, ev.away.toUpperCase(), x + dateW + nameW + scoreW, nameW, y0, rowH, mine ? 0xb8b8cc : 0xffffff, 'left');
    },

    drawTableRow: function (ctx, r, y0, rowH, fname, mine) {
      var w = ctx.w, color = mine ? 0x7dffb0 : 0xf0f0ff, font = ctx.fonts[fname];
      var right = r.points + ' pts' + (r.played !== null ? '  J' + r.played : ''), rw = font.measure(right) + 2;
      widget.cell(ctx, fname, r.rank + 'º', 6, 24, y0, rowH, mine ? 0x7dffb0 : 0xffd23c, 'left');
      widget.cell(ctx, fname, r.name.toUpperCase(), 32, w - 32 - 8 - rw - 4, y0, rowH, color, 'left');
      widget.cell(ctx, fname, right, w - 6 - rw, rw, y0, rowH, mine ? 0x7dffb0 : 0x6cd0ff, 'right');
    },

    drawInfo: function (ctx, data, top, avail) {
      var w = ctx.w, t = data.team, lines = [];
      if (t.stadium) lines.push(['ESTADIO', t.stadium]);
      if (t.league) lines.push(['LIGA', t.league]);
      if (t.country) lines.push(['PAÍS', t.country]);
      if (t.sport) lines.push(['DEPORTE', sportLabel(t.sport)]);
      if (data.mine) lines.push(['POSICIÓN', data.mine.rank + 'º · ' + data.mine.points + ' pts']);
      var rowH = Math.min(14, Math.floor(avail / Math.max(1, lines.length))), fname = rowH >= 14 ? '6x13' : '5x8';
      lines.forEach(function (l, i) {
        var y0 = top + i * rowH;
        widget.cell(ctx, '5x8', l[0], 6, 54, y0, rowH, 0x808098, 'left');
        widget.cell(ctx, fname, l[1], 64, w - 70, y0, rowH, 0xf0f0ff, 'left');
      });
    }
  };
  E.widgets.sports = widget;
  if (typeof module !== 'undefined' && module.exports) module.exports = widget;
})(typeof window !== 'undefined' ? window : global);
