/* Time-zone fallback for engines whose Intl.DateTimeFormat does not support IANA `timeZone`
 * reliably (LG webOS 3.x, Chromium 38). A built-in table of UTC offsets + DST rules covers the
 * common zones. Pure logic: unit tested against Intl in Node. */
(function (g) {
  'use strict';
  var E = g.ELM = g.ELM || {};

  // std = standard offset in minutes east of UTC; dst = rule name ('eu','us','au','nz','cl','il','eg') or null
  var TABLE = {
    'UTC': [0, null], 'Etc/UTC': [0, null], 'GMT': [0, null],
    'Europe/London': [0, 'eu'], 'Europe/Dublin': [0, 'eu'], 'Europe/Lisbon': [0, 'eu'], 'Atlantic/Canary': [0, 'eu'], 'Atlantic/Reykjavik': [0, null],
    'Europe/Madrid': [60, 'eu'], 'Europe/Paris': [60, 'eu'], 'Europe/Berlin': [60, 'eu'], 'Europe/Rome': [60, 'eu'],
    'Europe/Amsterdam': [60, 'eu'], 'Europe/Brussels': [60, 'eu'], 'Europe/Vienna': [60, 'eu'], 'Europe/Zurich': [60, 'eu'],
    'Europe/Stockholm': [60, 'eu'], 'Europe/Oslo': [60, 'eu'], 'Europe/Copenhagen': [60, 'eu'], 'Europe/Prague': [60, 'eu'],
    'Europe/Warsaw': [60, 'eu'], 'Europe/Budapest': [60, 'eu'], 'Europe/Belgrade': [60, 'eu'], 'Europe/Zagreb': [60, 'eu'],
    'Europe/Luxembourg': [60, 'eu'], 'Europe/Monaco': [60, 'eu'], 'Europe/Malta': [60, 'eu'], 'Europe/Andorra': [60, 'eu'],
    'Europe/Tirane': [60, 'eu'], 'Europe/Sarajevo': [60, 'eu'], 'Europe/Skopje': [60, 'eu'], 'Europe/Ljubljana': [60, 'eu'],
    'Europe/Bratislava': [60, 'eu'], 'Europe/Gibraltar': [60, 'eu'],
    'Europe/Athens': [120, 'eu'], 'Europe/Helsinki': [120, 'eu'], 'Europe/Kiev': [120, 'eu'], 'Europe/Bucharest': [120, 'eu'],
    'Europe/Sofia': [120, 'eu'], 'Europe/Riga': [120, 'eu'], 'Europe/Tallinn': [120, 'eu'], 'Europe/Vilnius': [120, 'eu'],
    'Europe/Istanbul': [180, null], 'Europe/Moscow': [180, null], 'Europe/Minsk': [180, null],
    'America/New_York': [-300, 'us'], 'America/Toronto': [-300, 'us'], 'America/Detroit': [-300, 'us'], 'America/Chicago': [-360, 'us'],
    'America/Winnipeg': [-360, 'us'], 'America/Denver': [-420, 'us'], 'America/Edmonton': [-420, 'us'], 'America/Phoenix': [-420, null],
    'America/Los_Angeles': [-480, 'us'], 'America/Vancouver': [-480, 'us'], 'America/Tijuana': [-480, 'us'], 'America/Anchorage': [-540, 'us'],
    'Pacific/Honolulu': [-600, null], 'America/Halifax': [-240, 'us'], 'America/St_Johns': [-210, 'us'],
    'America/Mexico_City': [-360, null], 'America/Monterrey': [-360, null], 'America/Merida': [-360, null], 'America/Cancun': [-300, null],
    'America/Guatemala': [-360, null], 'America/El_Salvador': [-360, null], 'America/Tegucigalpa': [-360, null], 'America/Managua': [-360, null],
    'America/Costa_Rica': [-360, null], 'America/Panama': [-300, null], 'America/Belize': [-360, null], 'America/Santo_Domingo': [-240, null],
    'America/Puerto_Rico': [-240, null], 'America/Jamaica': [-300, null], 'America/Nassau': [-300, 'us'], 'America/Barbados': [-240, null],
    'America/Port_of_Spain': [-240, null],
    'America/Bogota': [-300, null], 'America/Lima': [-300, null], 'America/Guayaquil': [-300, null],
    'America/Caracas': [-240, null], 'America/La_Paz': [-240, null], 'America/Manaus': [-240, null], 'America/Guyana': [-240, null],
    'America/Santiago': [-240, 'cl'],
    'America/Sao_Paulo': [-180, null], 'America/Bahia': [-180, null], 'America/Fortaleza': [-180, null], 'America/Recife': [-180, null],
    'America/Montevideo': [-180, null], 'America/Asuncion': [-180, null], 'America/Paramaribo': [-180, null], 'America/Cayenne': [-180, null],
    'America/Argentina/Buenos_Aires': [-180, null], 'America/Argentina/Cordoba': [-180, null], 'America/Argentina/Mendoza': [-180, null],
    'America/Argentina/Salta': [-180, null], 'America/Argentina/Tucuman': [-180, null], 'America/Argentina/Ushuaia': [-180, null],
    'America/Buenos_Aires': [-180, null],
    'Asia/Tokyo': [540, null], 'Asia/Seoul': [540, null], 'Asia/Shanghai': [480, null], 'Asia/Hong_Kong': [480, null], 'Asia/Macau': [480, null],
    'Asia/Taipei': [480, null], 'Asia/Singapore': [480, null], 'Asia/Kuala_Lumpur': [480, null], 'Asia/Manila': [480, null], 'Asia/Ulaanbaatar': [480, null],
    'Asia/Irkutsk': [480, null], 'Asia/Jakarta': [420, null], 'Asia/Bangkok': [420, null], 'Asia/Ho_Chi_Minh': [420, null], 'Asia/Phnom_Penh': [420, null],
    'Asia/Novosibirsk': [420, null], 'Asia/Yangon': [390, null], 'Asia/Dhaka': [360, null], 'Asia/Kolkata': [330, null], 'Asia/Colombo': [330, null],
    'Asia/Kathmandu': [345, null], 'Asia/Karachi': [300, null], 'Asia/Tashkent': [300, null], 'Asia/Almaty': [300, null], 'Asia/Yekaterinburg': [300, null],
    'Asia/Kabul': [270, null], 'Asia/Vladivostok': [600, null],
    'Asia/Dubai': [240, null], 'Asia/Muscat': [240, null], 'Asia/Baku': [240, null], 'Asia/Yerevan': [240, null], 'Asia/Tbilisi': [240, null],
    'Asia/Qatar': [180, null], 'Asia/Riyadh': [180, null], 'Asia/Kuwait': [180, null], 'Asia/Baghdad': [180, null], 'Asia/Amman': [180, null],
    'Asia/Damascus': [180, null], 'Asia/Tehran': [210, null], 'Asia/Jerusalem': [120, 'il'],
    'Africa/Cairo': [120, 'eg'], 'Africa/Lagos': [60, null], 'Africa/Accra': [0, null], 'Africa/Abidjan': [0, null], 'Africa/Dakar': [0, null],
    'Africa/Nairobi': [180, null], 'Africa/Addis_Ababa': [180, null], 'Africa/Dar_es_Salaam': [180, null], 'Africa/Kampala': [180, null],
    'Africa/Johannesburg': [120, null], 'Africa/Maputo': [120, null], 'Africa/Harare': [120, null], 'Africa/Lusaka': [120, null],
    'Africa/Kinshasa': [60, null], 'Africa/Luanda': [60, null], 'Africa/Algiers': [60, null], 'Africa/Tunis': [60, null],
    'Africa/Tripoli': [120, null], 'Africa/Khartoum': [120, null],
    'Australia/Sydney': [600, 'au'], 'Australia/Melbourne': [600, 'au'], 'Australia/Hobart': [600, 'au'], 'Australia/Adelaide': [570, 'au'],
    'Australia/Brisbane': [600, null], 'Australia/Perth': [480, null], 'Australia/Darwin': [570, null],
    'Pacific/Auckland': [720, 'nz'], 'Pacific/Fiji': [720, null], 'Pacific/Port_Moresby': [600, null], 'Pacific/Guam': [600, null],
    'Pacific/Tahiti': [-600, null], 'Pacific/Apia': [780, null]
  };

  var H = 3600000, D = 86400000;
  function lastWeekday(y, m0, dow) { // UTC midnight of the last `dow` (0=Sun) of month m0
    var d = new Date(Date.UTC(y, m0 + 1, 0));
    return Date.UTC(y, m0, d.getUTCDate() - ((d.getUTCDay() - dow + 7) % 7));
  }
  function lastSunday(y, m0) { return lastWeekday(y, m0, 0); }
  function nthSunday(y, m0, n) {
    var first = new Date(Date.UTC(y, m0, 1)).getUTCDay();
    return Date.UTC(y, m0, 1 + ((7 - first) % 7) + (n - 1) * 7);
  }
  function sundayOnOrAfter(y, m0, day) {
    var wd = new Date(Date.UTC(y, m0, day)).getUTCDay();
    return Date.UTC(y, m0, day + ((7 - wd) % 7));
  }

  // Is DST in effect at UTC instant ms for a rule (std offset in minutes)? Southern rules wrap around the new year.
  function dstActive(rule, std, ms) {
    var y = new Date(ms).getUTCFullYear(), s = std * 60000, start, end;
    if (rule === 'eu') { start = lastSunday(y, 2) + H; end = lastSunday(y, 9) + H; return ms >= start && ms < end; }
    if (rule === 'us') { // 2:00 local standard time -> 2:00 local daylight time
      start = nthSunday(y, 2, 2) + 2 * H - s; end = nthSunday(y, 10, 1) + 1 * H - s;
      return ms >= start && ms < end;
    }
    if (rule === 'au') { // first Sunday of October 2:00 std -> first Sunday of April 3:00 daylight
      start = nthSunday(y, 9, 1) + 2 * H - s; end = nthSunday(y, 3, 1) + 2 * H - s;
      return ms >= start || ms < end;
    }
    if (rule === 'nz') { // last Sunday of September 2:00 std -> first Sunday of April 3:00 daylight
      start = lastSunday(y, 8) + 2 * H - s; end = nthSunday(y, 3, 1) + 2 * H - s;
      return ms >= start || ms < end;
    }
    if (rule === 'cl') { // Chile: first Sunday on/after Sep 2 at 04:00 UTC -> first Sunday on/after Apr 2 at 03:00 UTC
      start = sundayOnOrAfter(y, 8, 2) + 4 * H; end = sundayOnOrAfter(y, 3, 2) + 3 * H;
      return ms >= start || ms < end;
    }
    if (rule === 'il') { // Friday before the last Sunday of March 2:00 -> last Sunday of October 2:00 daylight
      start = lastSunday(y, 2) - 2 * D + 2 * H - s; end = lastSunday(y, 9) + 1 * H - s;
      return ms >= start && ms < end;
    }
    if (rule === 'eg') { // last Friday of April 0:00 -> last Thursday of October 24:00 daylight
      start = lastWeekday(y, 3, 5) - s; end = lastWeekday(y, 9, 4) + D - s - H;
      return ms >= start && ms < end;
    }
    return false;
  }

  function known(zone) { return Object.prototype.hasOwnProperty.call(TABLE, zone); }

  function offsetMinutes(date, zone) {
    var e = TABLE[zone];
    return e[0] + (e[1] && dstActive(e[1], e[0], date.getTime()) ? 60 : 0);
  }

  // Calendar fields of an instant in `zone` using the table.
  function parts(date, zone) {
    var l = new Date(date.getTime() + offsetMinutes(date, zone) * 60000);
    return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate(), h: l.getUTCHours(), mi: l.getUTCMinutes(), s: l.getUTCSeconds() };
  }

  var api = { TABLE: TABLE, known: known, offsetMinutes: offsetMinutes, parts: parts, dstActive: dstActive };
  E.zones = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
