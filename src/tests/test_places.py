"""City picker data and helpers (src/places.py): curated cities + Open-Meteo geocoding."""
import json
import unittest
from zoneinfo import ZoneInfo

from tests import _env  # noqa: F401  (src/ on sys.path)
from tests._env import DataDirTestCase

import net
import places


class FakeResponse(object):
    def __init__(self, body):
        self._body = body.encode("utf-8")

    def read(self, n=-1):
        return self._body

    def close(self):
        pass


class CuratedCitiesTest(unittest.TestCase):
    def test_list_is_large_and_valid(self):
        self.assertGreaterEqual(len(places.CITIES), 150)
        seen = set()
        for name, country, tz, lat, lon in places.CITIES:
            with self.subTest(city=name):
                self.assertTrue(name and country)
                self.assertNotIn("|", name)
                ZoneInfo(tz)  # raises on an unknown zone
                self.assertTrue(-90 <= lat <= 90 and -180 <= lon <= 180)
                self.assertNotIn((name, country), seen)
                seen.add((name, country))

    def test_search_is_accent_and_case_insensitive(self):
        names = [r["name"] for r in places.search_cities("castellon")]
        self.assertIn("Castellón de la Plana", names)
        self.assertEqual(places.search_cities("ROSARIO")[0]["name"], "Rosario")

    def test_prefix_matches_come_first_and_limit_applies(self):
        results = places.search_cities("san", limit=5)
        self.assertLessEqual(len(results), 5)
        self.assertTrue(results[0]["name"].lower().startswith("san"))

    def test_short_or_empty_query_returns_nothing(self):
        self.assertEqual(places.search_cities(""), [])
        self.assertEqual(places.search_cities(" "), [])

    def test_tz_result_shape_matches_worldclock_value(self):
        r = places.search_cities("Tokio")[0]
        self.assertEqual(r["value"], "Tokio|Asia/Tokyo")
        self.assertEqual(r["tz"], "Asia/Tokyo")
        self.assertIn("Japón", r["label"])

    def test_tz_result_can_be_used_as_a_weather_point(self):
        r = places.search_cities("Rosario")[0]
        self.assertEqual(places.parse_geo_item(r["geo_value"])[0], "Rosario")
        self.assertIsNotNone(places.parse_geo_item(r["geo_value"])[1])

    def test_random_city_has_coordinates(self):
        label, lat, lon = places.random_city()
        self.assertTrue(label)
        self.assertIsInstance(lat, float)
        self.assertIsInstance(lon, float)


class GeoItemTest(unittest.TestCase):
    def test_format_and_parse_round_trip(self):
        value = places.format_geo_item("Castellón", 39.98634, -0.05132)
        self.assertEqual(value, "Castellón|39.9863|-0.0513")
        self.assertEqual(places.parse_geo_item(value), ("Castellón", 39.9863, -0.0513))

    def test_plain_name_from_old_settings_has_no_coordinates(self):
        self.assertEqual(places.parse_geo_item(" Rosario "), ("Rosario", None, None))

    def test_invalid_items(self):
        for bad in ("", "x|91|0", "x|0|181", "x|a|b", "|1|2", "x|1"):
            with self.subTest(item=bad):
                self.assertIsNone(places.parse_geo_item(bad))


class GeocodeTest(DataDirTestCase):
    SAMPLE = {"results": [
        {"name": "Castellón de la Plana", "latitude": 39.98567, "longitude": -0.04935,
         "country": "España", "admin1": "Comunidad Valenciana", "admin2": "Castellón"},
        {"name": "Nowhere", "latitude": "bad", "longitude": 1},
        {"name": "Rosario", "latitude": -32.94682, "longitude": -60.63932, "country": "Argentina",
         "admin1": "Santa Fe"},
    ]}

    def test_parse_geocode_results(self):
        results = places.parse_geocode_results(self.SAMPLE)
        self.assertEqual(len(results), 2)
        first = results[0]
        self.assertEqual(first["name"], "Castellón de la Plana")
        self.assertEqual(first["label"], "Castellón de la Plana, Comunidad Valenciana, España")
        self.assertEqual(first["value"], "Castellón de la Plana|39.9857|-0.0493")
        self.assertEqual(places.parse_geocode_results({}), [])
        self.assertEqual(places.parse_geocode_results({"results": "x"}), [])

    def test_geo_search_calls_open_meteo_and_caches(self):
        calls = []

        def opener(request, timeout=None):
            calls.append((request.full_url, timeout))
            return FakeResponse(json.dumps(self.SAMPLE))

        results = places.geo_search("Castellón", opener=opener)
        self.assertEqual(results[1]["name"], "Rosario")
        url, timeout = calls[0]
        self.assertIn("geocoding-api.open-meteo.com", url)
        self.assertIn("name=Castell%C3%B3n", url)
        self.assertIn("language=es", url)
        self.assertLessEqual(timeout, 8)
        places.geo_search("Castellón", opener=opener)
        self.assertEqual(len(calls), 1)  # second answer from the cache

    def test_locate_uses_stored_coordinates_without_network(self):
        def opener(request, timeout=None):
            raise AssertionError("no network expected")

        self.assertEqual(places.locate("Castellón|39.9863|-0.0513", opener=opener),
                         ("Castellón", 39.9863, -0.0513))

    def test_locate_geocodes_old_free_text_names(self):
        calls = []

        def opener(request, timeout=None):
            calls.append(request.full_url)
            return FakeResponse(json.dumps(self.SAMPLE))

        self.assertEqual(places.locate("Castellón", opener=opener),
                         ("Castellón de la Plana", 39.98567, -0.04935))
        self.assertIn("count=1", calls[0])
        self.assertIsNone(places.locate("x|99|0", opener=opener))

    def test_locate_unknown_name_is_none(self):
        def opener(request, timeout=None):
            return FakeResponse("{}")

        self.assertIsNone(places.locate("Qwxzy", opener=opener))

    def test_geo_search_offline_raises_neterror(self):
        def opener(request, timeout=None):
            raise OSError("offline")

        with self.assertRaises(net.NetError):
            places.geo_search("Madrid", opener=opener)


if __name__ == "__main__":
    unittest.main()
