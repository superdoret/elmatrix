import unittest

import _env  # noqa: F401

import catalog
import settings

LEGACY = ["phrases", "word", "clock", "weather", "commands", "images", "tetris"]
NEW = ["rates", "sysinfo", "sports", "worldclock", "countdown", "forecast",
       "notifications", "pixelart", "news", "navidad"]


class CatalogTest(unittest.TestCase):
    def test_ids_unique_and_complete(self):
        ids = [w.id for w in catalog.WIDGETS]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(ids, LEGACY + NEW)

    def test_runnable_target(self):
        for w in catalog.WIDGETS:
            with self.subTest(widget=w.id):
                self.assertTrue(bool(w.script) != bool(w.module), "exactly one of script/module")
                if w.id in NEW:
                    self.assertTrue(w.module.startswith("widgets."))
                self.assertTrue(w.name and w.description and w.category)

    def test_field_integrity(self):
        for w in catalog.WIDGETS:
            keys = [f.key for f in w.settings]
            self.assertEqual(len(keys), len(set(keys)), w.id)
            for f in w.settings:
                with self.subTest(widget=w.id, field=f.key):
                    self.assertIn(f.type, catalog.FIELD_TYPES)
                    self.assertTrue(f.label)
                    if f.type == "select":
                        self.assertTrue(f.options)

    def test_defaults_satisfy_own_schema(self):
        fields = [f for w in catalog.WIDGETS for f in w.settings] + list(settings.GLOBAL_FIELDS)
        for f in fields:
            with self.subTest(field=f.key):
                self.assertEqual(settings.coerce(f, f.default, strict=True), f.default)

    def test_notifications_not_in_rotation(self):
        w = catalog.get("notifications")
        self.assertFalse(w.rotation)
        self.assertFalse(w.default_enabled)

    def test_news_is_an_opt_in_network_widget(self):
        w = catalog.get("news")
        self.assertEqual(w.module, "widgets.news")
        self.assertEqual(w.category, "Información")
        self.assertTrue(w.uses_network)
        self.assertFalse(w.default_enabled)
        defaults = w.defaults()
        self.assertEqual(defaults["nas_url"], "")
        self.assertEqual(defaults["topics"][0], "España||ES")
        self.assertEqual(len(defaults["topics"]), 5)

    def test_navidad_is_an_offline_entertainment_widget(self):
        w = catalog.get("navidad")
        self.assertEqual(w.module, "widgets.navidad")
        self.assertEqual(w.category, "Entretenimiento")
        self.assertFalse(w.uses_network)
        self.assertTrue(w.default_enabled)
        defaults = w.defaults()
        self.assertEqual(defaults["scene_seconds"], 12)
        self.assertEqual(defaults["duration"], 48)

    def test_countdown_events_have_their_own_editor(self):
        f = catalog.get("countdown").settings[0]
        self.assertEqual((f.key, f.type), ("events", "events"))
        self.assertIn("«Cada año»", f.help)
        self.assertNotIn("umplea", f.help)
        self.assertIn("próximo mes", f.help)
        self.assertIn("«Destacado»", f.help)

    def test_places_fields_name_their_source(self):
        for w in catalog.WIDGETS:
            for f in w.settings:
                with self.subTest(widget=w.id, field=f.key):
                    if f.type == "places":
                        self.assertIn(f.source, catalog.PLACE_SOURCES)
                    else:
                        self.assertEqual(f.source, "")

    def test_city_pickers(self):
        fields = {(w.id, f.key): f for w in catalog.WIDGETS for f in w.settings}
        self.assertEqual(fields[("worldclock", "zones")].type, "places")
        self.assertEqual(fields[("worldclock", "zones")].source, "tz")
        for wid in ("weather", "forecast"):
            f = fields[(wid, "city")]
            self.assertEqual((f.type, f.source), ("places", "geo"), wid)
        self.assertEqual(catalog.get("weather").module, "widgets.weather")
        self.assertTrue(catalog.get("weather").uses_network)

    def test_weather_and_forecast_are_clearly_different(self):
        weather, forecast = catalog.get("weather"), catalog.get("forecast")
        self.assertEqual(weather.name, "Clima actual")
        self.assertEqual(forecast.name, "Pronóstico de varios días")
        self.assertIn("ahora", weather.description)
        self.assertIn("próximos", forecast.description)
        self.assertIn("Pronóstico", weather.description)  # each points to the other one
        self.assertIn("Clima actual", forecast.description)

    def test_news_nas_url_is_an_obvious_required_field(self):
        f = catalog.get("news").settings[0]
        self.assertEqual(f.key, "nas_url")
        self.assertEqual(f.label, "URL del NAS")  # the same words the panel shows on the LEDs
        self.assertTrue(f.required)
        self.assertIn("8099", f.placeholder)
        d = f.to_dict()
        self.assertEqual((d["required"], d["placeholder"]), (True, f.placeholder))

    def test_to_dict_is_json_serialisable(self):
        import json
        data = json.loads(json.dumps(catalog.to_dict()))
        self.assertEqual(len(data["widgets"]), len(catalog.WIDGETS))
        self.assertEqual(catalog.get("nope"), None)


if __name__ == "__main__":
    unittest.main()
