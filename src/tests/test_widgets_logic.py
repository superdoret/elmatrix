"""Pure-logic tests for the new widgets and net.py (no network, no display)."""
import io
import json
import os
import random
import sys
import unittest
import urllib.error
from datetime import date, datetime, timezone

from tests import _env  # noqa: F401  (src/ on sys.path)
from tests._env import DataDirTestCase, SRC

# The widgets import rgbmatrix: use the simulated one (the real one needs the Pi build).
sys.path.insert(0, os.path.join(SRC, "simulator"))

import net
import paths
import places
import rgbmatrix
import widget_base
from widgets import (countdown, forecast, navidad, news, notify, pixelart, rates, sports, sysinfo,
                     weather, worldclock)


class FakeResponse(object):
    def __init__(self, body):
        self._body = body if isinstance(body, bytes) else body.encode("utf-8")

    def read(self, n=-1):
        return self._body

    def close(self):
        pass


def opener_returning(body, calls=None):
    def opener(request, timeout=None):
        if calls is not None:
            calls.append(request)
        return FakeResponse(body)
    return opener


def opener_failing(exc, calls=None):
    def opener(request, timeout=None):
        if calls is not None:
            calls.append(request)
        raise exc
    return opener


class NetTests(DataDirTestCase):
    URL = "http://example.invalid/x?key=secret"

    def test_fetch_sets_user_agent_and_caches_to_disk(self):
        calls = []
        data = net.get_json(self.URL, opener=opener_returning('{"a": 1}', calls))
        self.assertEqual(data, {"a": 1})
        self.assertIn("elmatrix", calls[0].get_header("User-agent"))
        cache = os.path.join(paths.data_dir(), "cache")
        files = os.listdir(cache)
        self.assertEqual(len(files), 1)
        self.assertNotIn("secret", files[0])  # file names must not leak API keys

    def test_fresh_cache_skips_network(self):
        net.get_json(self.URL, cache_seconds=60, opener=opener_returning('{"a": 1}'))
        calls = []
        data = net.get_json(self.URL, cache_seconds=60, opener=opener_failing(OSError("x"), calls))
        self.assertEqual(data, {"a": 1})
        self.assertEqual(calls, [])

    def test_stale_cache_used_on_error(self):
        path = net._cache_file(self.URL)
        net._write_cache(path, {"old": True}, ts=1.0)
        for exc in (urllib.error.URLError("down"), OSError("boom"), TimeoutError("slow")):
            self.assertEqual(net.get_json(self.URL, cache_seconds=60, opener=opener_failing(exc)),
                             {"old": True})

    def test_stale_cache_used_on_invalid_json(self):
        net._write_cache(net._cache_file(self.URL), {"old": 1})
        self.assertEqual(net.get_json(self.URL, opener=opener_returning("<html>")), {"old": 1})

    def test_error_without_cache_raises_neterror(self):
        with self.assertRaises(net.NetError):
            net.get_json(self.URL, opener=opener_failing(urllib.error.URLError("down")))
        with self.assertRaises(net.NetError):
            net.get_json(self.URL, opener=opener_returning(b"\xff\xfe not json"))
        http_error = urllib.error.HTTPError(self.URL, 500, "err", {}, io.BytesIO(b""))
        self.addCleanup(http_error.close)
        with self.assertRaises(net.NetError):
            net.get_json(self.URL, opener=opener_failing(http_error))

    def test_get_text_returns_body_and_caches_separately_from_json(self):
        calls = []
        text = net.get_text(self.URL, opener=opener_returning("<rss>ñ</rss>", calls))
        self.assertEqual(text, "<rss>\u00f1</rss>")
        self.assertIn("elmatrix", calls[0].get_header("User-agent"))
        self.assertNotEqual(net._cache_file(self.URL), net._text_cache_file(self.URL))

    def test_get_text_fresh_cache_and_stale_fallback(self):
        net.get_text(self.URL, cache_seconds=60, opener=opener_returning("<a/>"))
        calls = []
        self.assertEqual(net.get_text(self.URL, cache_seconds=60,
                                      opener=opener_failing(OSError("x"), calls)), "<a/>")
        self.assertEqual(calls, [])
        net._write_cache(net._text_cache_file(self.URL), "<old/>", ts=1.0)
        self.assertEqual(net.get_text(self.URL, cache_seconds=60,
                                      opener=opener_failing(urllib.error.URLError("down"))), "<old/>")

    def test_get_text_without_cache_raises_neterror(self):
        with self.assertRaises(net.NetError):
            net.get_text(self.URL, opener=opener_failing(urllib.error.URLError("down")))


class WidgetBaseTests(unittest.TestCase):
    def test_ascii_fold(self):
        self.assertEqual(widget_base.ascii_fold("Año nuevo Málaga"), "Ano nuevo Malaga")
        self.assertEqual(widget_base.ascii_fold("a\tb\nc"), "a b c")
        self.assertEqual(widget_base.ascii_fold("東京"), "??")

    def test_page_plan_shows_every_page(self):
        # enough time: the duration is split evenly
        self.assertEqual(widget_base.page_plan(2, 10, 3), (5.0, 10.0))
        # too many pages for the duration: each gets the minimum and the visit grows
        self.assertEqual(widget_base.page_plan(5, 8, 3), (3.0, 15.0))
        self.assertEqual(widget_base.page_plan(1, 0.5, 3), (3.0, 3.0))
        self.assertEqual(widget_base.page_plan(0, 10, 3), (10.0, 10.0))

    def test_parse_color(self):
        self.assertEqual(widget_base.parse_color("#ff8000"), (255, 128, 0))
        self.assertEqual(widget_base.parse_color("zzz", (1, 2, 3)), (1, 2, 3))
        self.assertEqual(widget_base.parse_color((300, -5, 7)), (255, 0, 7))


class RatesTests(unittest.TestCase):
    def test_clean_ids(self):
        self.assertEqual(rates.clean_ids(["Bitcoin", " bitcoin ", "bad id!", "", "ethereum"]),
                         ["bitcoin", "ethereum"])

    def test_format_price_is_short(self):
        for value in (0.0123456, 1.5, 99.999, 2543.2, 67234.5, 123456.7, 1405):
            self.assertLessEqual(len(rates.format_price(value)), 6, value)
        self.assertEqual(rates.format_price(67234.5), "67234")
        self.assertEqual(rates.format_price(123456.7), "123k")

    def test_parse_crypto(self):
        data = {"bitcoin": {"usd": 67234.5, "usd_24h_change": 1.2},
                "ethereum": {"usd": 3000.0, "usd_24h_change": -0.5},
                "weird": {"usd": "n/a"}}
        rows = rates.parse_crypto(data, ["bitcoin", "ethereum", "weird", "missing"], "usd")
        self.assertEqual(rows, [("BTC", "67234", 1.2), ("ETH", "3000", -0.5)])
        self.assertEqual(rates.parse_crypto(None, ["bitcoin"], "usd"), [])
        self.assertEqual(rates.parse_crypto({"bitcoin": {"usd": 1.0}}, ["bitcoin"], "usd"),
                         [("BTC", "1.00", None)])

    def test_parse_dolar(self):
        data = {"casa": "blue", "compra": 1380, "venta": 1405, "fechaActualizacion": "x"}
        self.assertEqual(rates.parse_dolar(data, "blue"), ("BLUE", "1405", None))
        self.assertIsNone(rates.parse_dolar({"venta": None}, "blue"))
        self.assertIsNone(rates.parse_dolar([], "blue"))

    def test_arrow_and_pages(self):
        self.assertEqual(rates.arrow_for(2.0)[0], 1)
        self.assertEqual(rates.arrow_for(-2.0)[0], -1)
        self.assertEqual(rates.arrow_for(None)[0], 0)
        self.assertEqual(rates.paginate(list(range(9))), [[0, 1, 2, 3], [4, 5, 6, 7], [8]])


class SysinfoTests(unittest.TestCase):
    def test_parse_thermal_text(self):
        self.assertEqual(sysinfo.parse_thermal_text("54321\n"), 54.321)
        self.assertEqual(sysinfo.parse_thermal_text("48"), 48.0)
        self.assertIsNone(sysinfo.parse_thermal_text("garbage"))

    def test_parse_host_port(self):
        self.assertEqual(sysinfo.parse_host_port("example.com"), ("example.com", 443))
        self.assertEqual(sysinfo.parse_host_port("example.com:80"), ("example.com", 80))
        self.assertEqual(sysinfo.parse_host_port("[::1]:8080"), ("::1", 8080))
        self.assertEqual(sysinfo.parse_host_port("::1"), ("::1", 443))
        self.assertIsNone(sysinfo.parse_host_port(""))
        self.assertIsNone(sysinfo.parse_host_port("host:abc"))
        self.assertIsNone(sysinfo.parse_host_port("host:99999"))

    def test_build_lines_with_na(self):
        cfg = {"show_cpu": True, "show_temp": True, "show_ram": True, "show_disk": False}
        lines = sysinfo.build_lines({"cpu": 12.4, "temp": None, "ram": 50.0}, cfg, 23.4, True)
        self.assertEqual([l[0] for l in lines], ["CPU", "TMP", "RAM", "PNG"])
        self.assertEqual(lines[0][1], "12%")
        self.assertEqual(lines[1][1:], ("N/A", None))
        self.assertEqual(lines[3][1], "23ms")
        failed = sysinfo.build_lines({}, {"show_cpu": False}, None, True)
        self.assertEqual(failed, [("PNG", "ERR", None)])

    def test_tcp_ping_unreachable_returns_none(self):
        self.assertIsNone(sysinfo.tcp_ping("127.0.0.1", 1, timeout=0.3))


class SportsTests(unittest.TestCase):
    def test_pick_team(self):
        data = {"teams": [{"strTeam": "Barcelona SC", "idTeam": "1"},
                          {"strTeam": "Barcelona", "idTeam": "2"}]}
        self.assertEqual(sports.pick_team(data, "barcelona")["idTeam"], "2")
        self.assertEqual(sports.pick_team(data, "nothing")["idTeam"], "1")
        self.assertIsNone(sports.pick_team({"teams": None}, "x"))
        self.assertIsNone(sports.pick_team(None, "x"))

    def test_sports_key_maps_the_disabled_free_key(self):
        for value in ("3", " 3 ", "", None):
            self.assertEqual(sports.sports_key(value), "123")
        self.assertEqual(sports.sports_key("123"), "123")
        self.assertEqual(sports.sports_key("mykey"), "mykey")

    def test_parse_last_and_next(self):
        last = {"results": [
            {"strHomeTeam": "A", "strAwayTeam": "B", "intHomeScore": "1", "intAwayScore": "0",
             "dateEvent": "2024-01-01", "strTimestamp": "2024-01-01T20:00:00"},
            {"strHomeTeam": "Atlético", "strAwayTeam": "C", "intHomeScore": "3", "intAwayScore": None,
             "dateEvent": "2024-02-01", "strTimestamp": "2024-02-01T20:00:00"}]}
        parsed = sports.parse_last(last)
        self.assertEqual(parsed["home"], "Atletico")
        self.assertEqual((parsed["home_score"], parsed["away_score"]), ("3", "-"))
        nxt = {"events": [{"strHomeTeam": "X", "strAwayTeam": "Y", "dateEvent": "2030-05-02"},
                          {"strHomeTeam": "P", "strAwayTeam": "Q", "dateEvent": "2030-05-01"}]}
        self.assertEqual(sports.parse_next(nxt)["home"], "P")
        self.assertEqual(sports.parse_next(nxt)["when"], "01/05")  # date only, no time

    def test_missing_or_empty_data(self):
        for empty in (None, {}, {"results": None}, {"events": []}, {"events": "bad"}):
            self.assertIsNone(sports.parse_last(empty))
            self.assertIsNone(sports.parse_next(empty))

    def test_format_when_without_data(self):
        self.assertEqual(sports.format_when({}), "--/--")
        dt, has_time = sports.event_datetime({"strTimestamp": "2024-01-01T20:00:00"})
        self.assertTrue(has_time)
        self.assertEqual(dt.astimezone(timezone.utc).hour, 20)


class WorldclockTests(unittest.TestCase):
    def test_parse_zones(self):
        self.assertEqual(worldclock.parse_zones(["Tokyo|Asia/Tokyo", "", "America/New_York", " A | B "]),
                         [("Tokyo", "Asia/Tokyo"), ("New York", "America/New_York"), ("A", "B")])

    def test_format_time(self):
        now = datetime(2024, 1, 15, 15, 30, tzinfo=timezone.utc)
        self.assertEqual(worldclock.format_time(now, "Asia/Tokyo", True), "00:30")
        self.assertEqual(worldclock.format_time(now, "UTC", False), "3:30p")
        self.assertEqual(worldclock.format_time(now.replace(hour=0), "UTC", False), "12:30a")

    def test_every_page_of_cities_is_shown(self):
        # 14 cities = 4 pages of 4; a 10 s visit used to show only 3 of them
        page_seconds, total = worldclock.visit_plan(4, 10)
        self.assertEqual((page_seconds, total), (3.0, 12.0))

    def test_invalid_zone_is_none_not_a_crash(self):
        now = datetime(2024, 1, 15, 15, 30, tzinfo=timezone.utc)
        for bad in ("Nowhere/City", "", "../../etc/passwd", "Europe/"):
            self.assertIsNone(worldclock.format_time(now, bad), bad)


class CountdownTests(unittest.TestCase):
    TODAY = date(2026, 11, 10)

    def test_parse_events_skips_invalid(self):
        lines = ["Navidad|2026-12-25", "bad", "x|2026-13-40", "|2026-01-01", "Ano|2027-01-01"]
        self.assertEqual([e[0] for e in countdown.parse_events(lines)], ["Navidad", "Ano"])

    def test_days_left(self):
        self.assertEqual(countdown.days_left(date(2026, 11, 10), self.TODAY), 0)
        self.assertEqual(countdown.days_left(date(2026, 12, 25), self.TODAY), 45)
        self.assertEqual(countdown.days_left(date(2026, 11, 9), self.TODAY), -1)
        self.assertEqual(countdown.days_left(date(2028, 3, 1), date(2028, 2, 28)), 2)  # leap year

    def test_build_rows_and_show_past(self):
        events = [("past", date(2026, 1, 1), False, False), ("far", date(2026, 12, 10), False, False),
                  ("today", self.TODAY, False, False), ("soon", date(2026, 11, 12), False, False)]
        self.assertEqual(countdown.build_rows(events, self.TODAY),
                         [("today", 0, False), ("soon", 2, False), ("far", 30, False)])
        with_past = countdown.build_rows(events, self.TODAY, show_past=True)
        self.assertEqual(with_past[-1][0], "past")

    def test_parse_events_reads_the_yearly_flag(self):
        lines = ["Ana|1990-03-07|yearly", "Boda|2027-06-05", "x|2027-01-01|monthly", "y|2027-02-31|yearly"]
        self.assertEqual(countdown.parse_events(lines),
                         [("Ana", date(1990, 3, 7), True, False), ("Boda", date(2027, 6, 5), False, False)])

    def test_yearly_events_count_to_the_next_occurrence_and_are_never_past(self):
        events = countdown.parse_events(["Hoy|1990-11-10|yearly", "Ayer|1985-11-09|yearly",
                                         "Manana|2000-11-11|yearly", "Vieja|2026-11-09"])
        self.assertEqual(countdown.build_rows(events, self.TODAY),
                         [("Hoy", 0, False), ("Manana", 1, False)])

    def test_yearly_feb_29_event_falls_on_feb_28_in_non_leap_years(self):
        for today, days in ((date(2027, 2, 28), 0), (date(2027, 3, 1), 365),
                            (date(2028, 2, 28), 1), (date(2028, 2, 29), 0)):
            with self.subTest(today=today):
                self.assertEqual((countdown.next_yearly(date(2000, 2, 29), today) - today).days, days)

    def test_screen_order_upcoming_then_recent_past_with_ties_in_list_order(self):
        events = countdown.parse_events(["Old|2026-01-01", "Far|2026-12-09", "Recent A|2026-11-01",
                                         "Tie A|2026-12-01", "Recent B|2026-11-01",
                                         "Tie B|1990-12-01|yearly"])
        self.assertEqual([r[0] for r in countdown.build_rows(events, self.TODAY, show_past=True)],
                         ["Tie A", "Tie B", "Far", "Recent A", "Recent B", "Old"])

    def test_screen_shows_up_to_the_same_day_next_month(self):
        events = countdown.parse_events(["Hoy|2026-11-10", "Limite|2026-12-10", "Fuera|2026-12-11",
                                         "Anual|2000-12-05|yearly", "Lejos|2000-12-11|yearly",
                                         "Vieja|2020-01-01"])
        self.assertEqual([r[0] for r in countdown.build_rows(events, self.TODAY)], ["Hoy", "Anual", "Limite"])
        self.assertEqual([r[0] for r in countdown.build_rows(events, self.TODAY, show_past=True)],
                         ["Hoy", "Anual", "Limite", "Vieja"])

    def test_window_clamps_to_the_end_of_shorter_months(self):
        for today, last in ((date(2027, 1, 31), date(2027, 2, 28)), (date(2028, 1, 31), date(2028, 2, 29)),
                            (date(2026, 12, 15), date(2027, 1, 15)), (date(2026, 11, 10), date(2026, 12, 10))):
            with self.subTest(today=today):
                self.assertEqual(countdown.window_end(today), last)

    def test_empty_message_names_later_events_as_this_month(self):
        later = countdown.parse_events(["Lejos|2027-06-01"])
        self.assertEqual(countdown.empty_lines(later, self.TODAY), ["Sin eventos", "este mes"])
        self.assertEqual(countdown.empty_lines(countdown.parse_events(["V|2020-01-01"]), self.TODAY),
                         ["Sin eventos"])
        self.assertEqual(countdown.empty_lines([], self.TODAY), ["Sin eventos"])

    def test_star_flag_combines_with_yearly_in_any_order(self):
        events = countdown.parse_events(["A|2026-11-20|star", "B|2000-11-12|yearly|star",
                                         "C|2000-11-12|star|yearly", "D|2026-11-11",
                                         "Far|2027-06-01|star", "Bad|2026-11-11|star|gold"])
        self.assertEqual([(e[0], e[2], e[3]) for e in events],
                         [("A", False, True), ("B", True, True), ("C", True, True),
                          ("D", False, False), ("Far", False, True)])
        self.assertEqual(countdown.build_rows(events, self.TODAY),
                         [("D", 1, False), ("B", 2, True), ("C", 2, True), ("A", 10, True)])

    def _frame(self, name, days, star, t):
        canvas = rgbmatrix.FrameCanvas(64, 32)
        countdown.Countdown().draw_event(canvas, t, name, days, star)
        return {(x, y): canvas._px[y * 64 + x] for y in range(32) for x in range(64)
                if canvas._px[y * 64 + x] != (0, 0, 0)}

    def test_highlighted_event_adds_gold_and_sparkles_without_touching_the_text(self):
        for name, days in (("Navidad", 18), ("Un nombre muy largo", 0), ("Viaje", 365)):
            for t in (0.0, 0.3, 0.9, 1.7, 2.6):
                with self.subTest(name=name, days=days, t=t):
                    plain, star = self._frame(name, days, False, t), self._frame(name, days, True, t)
                    self.assertTrue(set(plain) <= set(star), "no text pixel is erased")
                    extra = set(star) - set(plain)
                    self.assertTrue(extra, "something sparkles")
                    near = [(x, y) for x, y in extra
                            if any((x + dx, y + dy) in plain for dx in (-1, 0, 1) for dy in (-1, 0, 1))]
                    self.assertEqual(near, [], "decoration touches the text")
                    self.assertNotEqual({star[p] for p in plain}, {plain[p] for p in plain})

    def test_highlighted_event_today_celebrates_and_animates(self):
        later, today = self._frame("Navidad", 18, True, 0.3), self._frame("Navidad", 0, True, 0.3)
        extra = lambda frame, days: len(set(frame) - set(self._frame("Navidad", days, False, 0.3)))
        self.assertGreater(extra(today, 0), extra(later, 18) + 5)
        self.assertNotEqual(later, self._frame("Navidad", 18, True, 0.9))

    def test_confetti_and_sparkles_never_land_on_the_led_stars(self):
        for tenth in range(40):
            frame = self._frame("Concierto", 0, True, tenth / 10.0)
            for left in (2, 64 - 7):
                lit = [frame[(left + x, 15 + y)] for y, line in enumerate(countdown.STAR)
                       for x, c in enumerate(line) if (left + x, 15 + y) in frame]
                with self.subTest(t=tenth / 10.0, left=left):
                    self.assertEqual(len(set(lit)), 1, "a star has a single colour")
                    self.assertEqual(len(lit), sum(line.count("X") for line in countdown.STAR))
                    box = [(left + x, 15 + y) for x in range(5) for y in range(5)]
                    self.assertEqual(sum(p in frame for p in box), len(lit), "nothing else inside the star box")

    def test_every_event_gets_a_page_in_one_visit(self):
        # 5 events in an 8 s visit used to show only the first 2-3 of them
        page_seconds, total = countdown.visit_plan(5, 8)
        self.assertGreaterEqual(page_seconds, countdown.MIN_PAGE)
        shown = {countdown.row_index(t / 10.0, page_seconds, 5) for t in range(int(total * 10))}
        self.assertEqual(shown, {0, 1, 2, 3, 4})
        self.assertEqual(countdown.visit_plan(2, 8), (4.0, 8.0))  # fits: duration split evenly

    def test_row_index_never_runs_past_the_last_event(self):
        self.assertEqual(countdown.row_index(99.0, 3.0, 4), 3)

    def test_describe(self):
        self.assertEqual(countdown.describe(0)[0], "HOY")
        self.assertEqual(countdown.describe(1)[:2], ("1", "dia"))
        self.assertEqual(countdown.describe(5)[:2], ("5", "dias"))
        self.assertEqual(countdown.describe(-3)[:2], ("3", "dias atras"))


class WeatherTests(unittest.TestCase):
    def test_parse_current(self):
        data = {"current": {"temperature_2m": 21.6, "weather_code": 3}}
        self.assertEqual(weather.parse_current(data), {"temp": 21.6, "code": 3})
        self.assertEqual(weather.parse_current({"current": {"weather_code": 3}}),
                         {"temp": None, "code": 3})
        self.assertIsNone(weather.parse_current({}))
        self.assertIsNone(weather.parse_current("x"))

    def test_current_url_uses_coordinates(self):
        url = weather.current_url(39.9863, -0.0513)
        self.assertIn("latitude=39.9863", url)
        self.assertIn("longitude=-0.0513", url)
        self.assertIn("current=temperature_2m,weather_code", url)

    def test_items_to_show_falls_back_to_a_random_city(self):
        self.assertEqual(weather.items_to_show(["A|1|2", "B"]), ["A|1|2", "B"])
        picked = weather.items_to_show([])
        self.assertEqual(len(picked), 1)
        self.assertIsNotNone(places.parse_geo_item(picked[0])[1])


class ForecastTests(unittest.TestCase):
    def test_every_mapped_icon_exists(self):
        for code in list(forecast.WMO_ICONS) + [None, "x", 1234]:
            name = forecast.icon_for_code(code)
            self.assertTrue(os.path.exists(os.path.join(paths.WEATHER_DIR, name + ".PNG")), name)

    def test_unknown_code_falls_back(self):
        self.assertEqual(forecast.icon_for_code(1234), "NONE")
        self.assertEqual(forecast.icon_for_code(None), "NONE")
        self.assertEqual(forecast.icon_for_code(0), "SUNNY")

    def test_parse_daily(self):
        data = {"daily": {"time": ["a", "b", "c"], "weather_code": [0, 61, None],
                          "temperature_2m_max": [20.4, 18.0, 17.0],
                          "temperature_2m_min": [10.0, None]}}
        days = forecast.parse_daily(data, 2)
        self.assertEqual(len(days), 2)
        self.assertEqual(days[1]["code"], 61)
        self.assertIsNone(days[1]["tmin"])
        self.assertEqual(forecast.parse_daily({}, 3), [])
        self.assertEqual(forecast.fmt_temp(20.6), "21")
        self.assertEqual(forecast.fmt_temp(None), "--")


class NotifyTests(unittest.TestCase):
    def test_sanitize_message(self):
        self.assertEqual(notify.sanitize_message("  Hola\x00\x07 mundo\n\tlinea  "), "Hola mundo linea")
        self.assertEqual(notify.sanitize_message("ñandú ✓"), "nandu ?")
        self.assertEqual(len(notify.sanitize_message("x" * 1000)), notify.MAX_LENGTH)
        self.assertEqual(notify.sanitize_message(None), "")

    def test_clamp_seconds(self):
        self.assertEqual(notify.clamp_seconds("abc", 7), 7)
        self.assertEqual(notify.clamp_seconds("0"), 1.0)
        self.assertEqual(notify.clamp_seconds("9999"), 120.0)

    def test_plan_scroll_always_scrolls_fully(self):
        speed, total = notify.plan_scroll(1800, 64, 10)
        self.assertLessEqual(speed, notify.MAX_SPEED)
        self.assertGreaterEqual(total * speed, 1800 + 64 - 1e-6)
        speed, total = notify.plan_scroll(70, 64, 60)
        self.assertEqual(speed, notify.MIN_SPEED)
        self.assertEqual(total, 60)


class PixelartTests(unittest.TestCase):
    def test_sky_and_night(self):
        self.assertTrue(pixelart.is_night(2))
        self.assertTrue(pixelart.is_night(22))
        self.assertFalse(pixelart.is_night(12))
        for hour in (0, 3.3, 6.5, 12, 19, 23.99, 24, 30):
            self.assertTrue(all(0 <= c <= 255 for c in pixelart.sky_color(hour)))
        self.assertGreater(sum(pixelart.sky_color(12)), sum(pixelart.sky_color(1)))

    def test_body_arc_stays_on_screen(self):
        for tenth in range(0, 240):
            hour = tenth / 10.0
            kind, x, y = pixelart.body_position(hour, 64, 25, 11)
            self.assertIn(kind, ("sun", "moon"))
            self.assertTrue(0 <= x <= 63 and 11 <= y <= 25, (hour, x, y))
        self.assertEqual(pixelart.body_position(12, 64, 25, 11)[0], "sun")
        self.assertEqual(pixelart.body_position(12, 64, 25, 11)[2], 11)
        self.assertEqual(pixelart.body_position(0, 64, 25, 11)[0], "moon")

    def test_advance_rules(self):
        body = [(1, 0), (0, 0)]
        self.assertIsNone(pixelart.advance(body, (0, -1), None, 3, 1))   # wall
        self.assertEqual(pixelart.advance(body, (1, 0), None, 3, 1), ([(2, 0), (1, 0)], False))
        grown, ate = pixelart.advance(body, (1, 0), (2, 0), 3, 1)
        self.assertTrue(ate)
        self.assertEqual(len(grown), 3)
        loop = [(1, 1), (1, 0), (0, 0), (0, 1)]
        self.assertIsNotNone(pixelart.advance(loop, (-1, 0), None, 3, 3))  # into the vacating tail

    def test_ai_never_moves_into_itself_on_tiny_boards(self):
        for cols, rows in ((3, 1), (3, 2), (2, 2), (4, 3)):
            for seed in range(30):
                rng = random.Random(seed)
                game = pixelart.SnakeGame(cols, rows, rng)
                for _ in range(200):
                    if game.over:
                        game.reset()
                    d = pixelart.choose_direction(game.body, game.food, cols, rows, rng)
                    if d is None:
                        game.over = True
                        continue
                    head = game.body[0]
                    cell = (head[0] + d[0], head[1] + d[1])
                    self.assertTrue(0 <= cell[0] < cols and 0 <= cell[1] < rows)
                    ate = cell == game.food
                    blocked = game.body if ate else game.body[:-1]
                    self.assertNotIn(cell, blocked)
                    game.step()
                    self.assertEqual(len(set(game.body)), len(game.body))  # never overlaps

    def test_ai_reaches_food_on_open_board(self):
        rng = random.Random(1)
        game = pixelart.SnakeGame(32, 16, rng)
        for _ in range(400):
            if game.over:
                break
            game.step()
        self.assertGreater(len(game.body), 3)

    def test_stuck_snake_is_game_over(self):
        game = pixelart.SnakeGame(3, 1)
        game.body, game.food = [(0, 0)], (2, 0)
        game.step()
        game.step()   # eats the food (length 2 on a 3x1 board)
        game.step()
        game.step()
        self.assertTrue(game.over)

    def test_place_food_on_full_board(self):
        self.assertIsNone(pixelart.place_food([(0, 0), (1, 0)], 2, 1))


RSS_SAMPLE = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Google News</title>
<item><title>Castell&#243;n abre el mercado de Navidad - Diario &amp; Cia</title>
<link>https://news.google.com/x</link>
<pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate>
<source url="https://diario.example">Diario &amp; Cia</source></item>
<item><title><![CDATA[Rosario: <b>lluvias</b> y   tormentas]]></title>
<source url="https://x.example">La Capital</source></item>
<item><title>   </title><source url="https://y">Nadie</source></item>
<item><title>Sin fuente &quot;citada&quot; &#x41;</title></item>
</channel></rss>"""


class NewsTests(unittest.TestCase):
    def test_parse_topics(self):
        topics = news.parse_topics(["Espa\u00f1a||ES", "Rosario|Rosario Santa Fe|ar", "|nada|ES",
                                    "Mal|x|FR", "Solo etiqueta", None])
        self.assertEqual(topics, [
            {"label": "Espa\u00f1a", "query": "", "country": "ES"},
            {"label": "Rosario", "query": "Rosario Santa Fe", "country": "AR"},
            {"label": "Solo etiqueta", "query": "", "country": "ES"},
        ])
        self.assertEqual(news.parse_topics("nope"), [])

    def test_normalize_base(self):
        self.assertEqual(news.normalize_base(" 192.168.1.10:8080/ "), "http://192.168.1.10:8080")
        self.assertEqual(news.normalize_base("https://nas.local//media//"), "https://nas.local/media")
        self.assertEqual(news.normalize_base("nas.local"), "http://nas.local")
        for bad in ("", "   ", "ftp://nas", "http://", "http://bad host"):
            self.assertEqual(news.normalize_base(bad), "", bad)

    def test_feed_url_matches_tv_app(self):
        base = "http://nas:8080"
        self.assertEqual(news.feed_url(base, {"label": "E", "query": "", "country": "ES"}),
                         "http://nas:8080/news/rss?hl=es&gl=ES&ceid=ES:es")
        self.assertEqual(
            news.feed_url(base, {"label": "S", "query": '"Sant Jordi" Castell\u00f3n', "country": "ES"}),
            "http://nas:8080/news/rss/search?q=%22Sant%20Jordi%22%20Castell%C3%B3n&hl=es&gl=ES&ceid=ES:es")
        self.assertEqual(news.feed_url(base, {"label": "A", "query": "", "country": "AR"}),
                         "http://nas:8080/news/rss?hl=es-419&gl=AR&ceid=AR:es-419")

    def test_parse_rss(self):
        items = news.parse_rss(RSS_SAMPLE)
        self.assertEqual([i["title"] for i in items], [
            "Castell\u00f3n abre el mercado de Navidad",
            "Rosario: <b>lluvias</b> y tormentas",
            'Sin fuente "citada" A',
        ])
        self.assertEqual(items[0]["source"], "Diario & Cia")
        self.assertEqual(items[1]["source"], "La Capital")
        self.assertEqual(items[2]["source"], "")

    def test_parse_rss_broken_or_empty(self):
        for bad in ("", None, "<html>oops", "<item><title>unclosed"):
            self.assertEqual(news.parse_rss(bad), [])

    def test_build_slides_respects_per_topic_and_skips_failed_feeds(self):
        topics = [{"label": "A", "query": "", "country": "ES"},
                  {"label": "B", "query": "", "country": "ES"},
                  {"label": "C", "query": "", "country": "AR"}]
        feed = lambda n: [{"title": "t%d" % i, "source": "s"} for i in range(n)]  # noqa: E731
        slides = news.build_slides(topics, [feed(5), None, feed(1)], per_topic=2)
        self.assertEqual([(s["label"], s["title"], s["n"], s["of"]) for s in slides],
                         [("A", "t0", 1, 2), ("A", "t1", 2, 2), ("C", "t0", 1, 1)])

    def test_marquee_text_is_ascii_folded(self):
        text = news.marquee_text({"title": "Ma\u00f1ana \u00e9xito \u201cya\u201d", "source": "El Pa\u00eds"})
        self.assertEqual(text, "Manana exito ?ya? - El Pais")
        self.assertEqual(news.marquee_text({"title": "Solo", "source": ""}), "Solo")

    def test_slide_seconds_scrolls_fully_once_and_honours_minimum(self):
        self.assertAlmostEqual(news.slide_seconds(300, 64, speed=30, minimum=4), 364 / 30.0)
        self.assertEqual(news.slide_seconds(10, 64, speed=30, minimum=4), 4)

    def test_marquee_x(self):
        self.assertEqual(news.marquee_x(40, 64, 0.0, speed=30), 12)    # fits: centred, static
        self.assertEqual(news.marquee_x(40, 64, 5.0, speed=30), 12)
        self.assertEqual(news.marquee_x(300, 64, 0.0, speed=30), 64)   # enters from the right edge
        self.assertEqual(news.marquee_x(300, 64, 1.0, speed=30), 34)
        self.assertEqual(news.marquee_x(300, 64, 100.0, speed=30), -300)  # stays off panel at the end

    def test_slide_at(self):
        durations = [4.0, 6.0, 2.0]
        self.assertEqual(news.slide_at(durations, 0.0), (0, 0.0))
        self.assertEqual(news.slide_at(durations, 5.0), (1, 1.0))
        self.assertEqual(news.slide_at(durations, 11.5), (2, 1.5))
        self.assertEqual(news.slide_at(durations, 13.0), (0, 1.0))  # loops

    def test_rotation_index_persists_between_visits(self):
        self.assertEqual(news.start_index(None, 5), 0)
        self.assertEqual(news.start_index(7, 5), 2)
        self.assertEqual(news.start_index("x", 5), 0)
        self.assertEqual(news.start_index(3, 0), 0)


class NavidadTest(unittest.TestCase):
    W, H = 64, 32

    @staticmethod
    def lit(frame):
        data = frame.data
        return sum(1 for i in range(0, len(data), 3) if data[i] or data[i + 1] or data[i + 2])

    def test_four_scenes(self):
        self.assertEqual([s.id for s in navidad.SCENES], ["arbol", "muneco", "pueblo", "trineo"])
        for s in navidad.SCENES:
            self.assertTrue(s.name)

    def test_every_scene_draws_a_full_panel_frame(self):
        for scene in navidad.SCENES:
            with self.subTest(scene=scene.id):
                frame = navidad.render_scene(scene, 1.0, self.W, self.H, seed=3)
                self.assertEqual((frame.w, frame.h), (self.W, self.H))
                self.assertEqual(len(frame.data), self.W * self.H * 3)
                self.assertGreater(self.lit(frame), self.W * self.H // 2)  # backgrounds fill the panel

    def test_every_scene_is_animated(self):
        for scene in navidad.SCENES:
            with self.subTest(scene=scene.id):
                a = navidad.render_scene(scene, 2.0, self.W, self.H, seed=3)
                b = navidad.render_scene(scene, 2.7, self.W, self.H, seed=3)
                self.assertNotEqual(a.data, b.data)

    def test_rendering_is_deterministic(self):
        scene = navidad.SCENES[0]
        self.assertEqual(navidad.render_scene(scene, 1.3, self.W, self.H, seed=5).data,
                         navidad.render_scene(scene, 1.3, self.W, self.H, seed=5).data)

    def test_frame_clips_out_of_bounds_drawing(self):
        frame = navidad.Frame(4, 3)
        frame.px(-1, 0, (255, 0, 0))
        frame.px(4, 0, (255, 0, 0))
        frame.rect(2, 1, 10, 10, (0, 255, 0))
        self.assertEqual(frame.get(2, 1), (0, 255, 0))
        self.assertEqual(frame.get(3, 2), (0, 255, 0))
        self.assertEqual(frame.get(0, 0), (0, 0, 0))
        self.assertEqual(len(frame.data), 4 * 3 * 3)

    def test_mix_and_dim(self):
        a, b = navidad.Frame(2, 1), navidad.Frame(2, 1)
        a.px(0, 0, (200, 100, 0))
        b.px(0, 0, (0, 100, 200))
        self.assertEqual(navidad.mix(a, b, 0.0).data, a.data)
        self.assertEqual(navidad.mix(a, b, 1.0).data, b.data)
        self.assertEqual(navidad.mix(a, b, 0.5).get(0, 0), (100, 100, 100))
        self.assertEqual(navidad.dim(a, 0.5).get(0, 0), (100, 50, 0))
        self.assertEqual(navidad.dim(a, 1.0).data, a.data)

    def test_timeline_cross_fades_between_scenes(self):
        tl = lambda t: navidad.timeline(t, total=30.0, scene_seconds=10.0, fade=2.0)  # noqa: E731
        self.assertEqual(tl(0.0), (0, 0.0, 0.0, 0.0))           # fades in from black
        self.assertEqual(tl(5.0), (0, 5.0, 0.0, 1.0))           # steady
        k, local, mix, bright = tl(9.0)                          # halfway through the cross-fade
        self.assertEqual((k, local, bright), (0, 9.0, 1.0))
        self.assertAlmostEqual(mix, 0.5)
        self.assertEqual(tl(10.5)[:3], (1, 0.5, 0.0))           # next scene continues its own clock
        k, local, mix, bright = tl(29.0)                         # last scene: no next one, fades out
        self.assertEqual((k, mix), (2, 0.0))
        self.assertAlmostEqual(bright, 0.5)

    def test_scene_count(self):
        self.assertEqual(navidad.scene_count(30, 10), 3)
        self.assertEqual(navidad.scene_count(31, 10), 4)
        self.assertEqual(navidad.scene_count(5, 10), 1)

    def test_scene_order_shows_every_scene_and_never_repeats_back_to_back(self):
        for seed in range(20):
            order = navidad.scene_order(10, 4, random.Random(seed))
            self.assertEqual(len(order), 10)
            self.assertEqual(sorted(order[:4]), [0, 1, 2, 3])
            self.assertEqual(sorted(order[4:8]), [0, 1, 2, 3])
            self.assertTrue(all(a != b for a, b in zip(order, order[1:])), order)
        self.assertEqual(navidad.scene_order(3, 1, random.Random(1)), [0, 0, 0])

    def test_snow_stays_on_the_panel(self):
        flakes = navidad.make_snow(random.Random(2), 30, self.W, self.H)
        for t in (0.0, 1.7, 55.3, 1000.1):
            for x, y in navidad.snow_positions(flakes, t, self.W, self.H):
                self.assertTrue(0 <= x < self.W and 0 <= y < self.H, (t, x, y))
        self.assertNotEqual(navidad.snow_positions(flakes, 0.0, self.W, self.H),
                            navidad.snow_positions(flakes, 0.5, self.W, self.H))


if __name__ == "__main__":
    unittest.main()
