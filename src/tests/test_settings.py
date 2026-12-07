import json
import os

from _env import DataDirTestCase

import settings
from settings import SettingsError


class SettingsTest(DataDirTestCase):
    def test_panel_tuning_validation(self):
        for bad in ({"gpio_slowdown": 5}, {"gpio_slowdown": -1}, {"gpio_slowdown": 1.5},
                    {"pwm_bits": 0}, {"pwm_bits": 12}, {"pwm_bits": "x"}):
            with self.assertRaises(settings.SettingsError):
                settings.set_global(bad)
        out = settings.set_global({"gpio_slowdown": 0, "pwm_bits": 11})
        self.assertEqual((out["gpio_slowdown"], out["pwm_bits"]), (0, 11))

    def test_panel_chip_settings(self):
        g = settings.get_global()
        self.assertEqual((g["panel_type"], g["row_addr_type"]), ("", 0))
        out = settings.set_global({"panel_type": "FM6126A", "row_addr_type": 3})
        self.assertEqual((out["panel_type"], out["row_addr_type"]), ("FM6126A", 3))
        out = settings.set_global({"row_addr_type": "2"})
        self.assertEqual(out["row_addr_type"], 2)
        for bad in ({"panel_type": "foo"}, {"row_addr_type": 4}, {"row_addr_type": "x"}):
            with self.assertRaises(settings.SettingsError):
                settings.set_global(bad)

    def test_panel_tuning_defaults_for_old_settings_file(self):
        with open(os.path.join(self.data_dir, "settings.json"), "w") as fh:
            json.dump({"global": {"brightness": 40}}, fh)
        g = settings.get_global()
        self.assertEqual((g["gpio_slowdown"], g["pwm_bits"]), (1, 7))

    def test_defaults(self):
        self.assertEqual(settings.get_global(),
                         {"pause_seconds": 2, "brightness": 30, "order": "shuffle",
                          "gpio_slowdown": 1, "pwm_bits": 7,
                          "panel_type": "", "row_addr_type": 0})
        self.assertTrue(settings.is_enabled("word"))
        self.assertFalse(settings.is_enabled("notifications"))
        self.assertFalse(settings.is_enabled("nope"))
        self.assertEqual(settings.widget_cfg("images"), {"duration": 30})
        self.assertEqual(settings.widget_cfg("rates")["assets"], ["bitcoin", "ethereum"])

    def test_no_file_until_first_write(self):
        settings.get_global()
        self.assertFalse(os.path.exists(os.path.join(self.data_dir, "settings.json")))

    def test_coercion(self):
        settings.set_widget_cfg("images", {"duration": "45"})
        self.assertEqual(settings.widget_cfg("images")["duration"], 45)
        cfg = settings.set_widget_cfg("forecast", {"days": "2", "city": "  Rosario "})
        self.assertEqual(cfg["days"], 2)
        self.assertEqual(cfg["city"], ["Rosario"])
        cfg = settings.set_widget_cfg("rates", {"assets": "bitcoin\n\n solana \n", "show_dolar": "false"})
        self.assertEqual(cfg["assets"], ["bitcoin", "solana"])
        self.assertIs(cfg["show_dolar"], False)
        cfg = settings.set_widget_cfg("notifications", {"default_color": "#FF00AA"})
        self.assertEqual(cfg["default_color"], "#ff00aa")

    def test_invalid_input(self):
        bad = [
            ("images", {"duration": 1}),            # below min
            ("images", {"duration": 9999}),         # above max
            ("images", {"duration": "abc"}),
            ("images", {"duration": True}),
            ("images", {"duration": 10.5}),         # integer field
            ("images", {"nope": 1}),                # unknown key
            ("forecast", {"days": 5}),              # not an option
            ("rates", {"show_dolar": "maybe"}),
            ("rates", {"assets": 5}),
            ("notifications", {"default_color": "red"}),
            ("word", "not a dict"),
            ("weather", {"city": ["Madrid|95|0"]}),           # latitude out of range
            ("forecast", {"city": ["Madrid|abc|1"]}),         # not a number
            ("worldclock", {"zones": ["Madrid|Europe/Nowhere"]}),  # unknown time zone
            ("worldclock", {"zones": [5]}),
        ]
        for widget_id, values in bad:
            with self.subTest(widget=widget_id, values=values):
                with self.assertRaises(SettingsError):
                    settings.set_widget_cfg(widget_id, values)
        with self.assertRaises(SettingsError):
            settings.set_global({"brightness": 0})
        with self.assertRaises(SettingsError):
            settings.set_global({"order": "random"})
        with self.assertRaises(SettingsError):
            settings.set_global({"unknown": 1})
        with self.assertRaises(SettingsError):
            settings.set_enabled("nope", True)
        with self.assertRaises(SettingsError):
            settings.update_widget("word", enabled="yes")
        self.assertIsInstance(SettingsError("x"), ValueError)

    def test_failed_update_changes_nothing(self):
        with self.assertRaises(SettingsError):
            settings.update_widget("images", enabled=False, config={"duration": 1})
        self.assertTrue(settings.is_enabled("images"))
        self.assertEqual(settings.widget_cfg("images")["duration"], 30)

    def test_persistence_and_atomic_write(self):
        settings.set_enabled("word", False)
        settings.set_global({"pause_seconds": 7, "order": "sequence"})
        settings.set_widget_cfg("weather", {"city": "Madrid"})
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, encoding="utf-8") as fh:
            stored = json.load(fh)
        self.assertEqual(stored["global"]["pause_seconds"], 7)
        self.assertEqual(stored["widgets"]["word"]["enabled"], False)
        self.assertEqual(settings.widget_cfg("weather")["city"], ["Madrid"])
        # no temp files left behind
        self.assertEqual(os.listdir(self.data_dir), ["settings.json"])

    def test_places_values_saved_before_the_city_picker_still_load(self):
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"widgets": {"weather": {"config": {"city": "Rosario"}},
                                   "forecast": {"config": {"city": ""}}}}, fh)
        self.assertEqual(settings.widget_cfg("weather")["city"], ["Rosario"])
        self.assertEqual(settings.widget_cfg("forecast")["city"], [])

    def test_stored_places_drop_only_the_invalid_items(self):
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"widgets": {"worldclock": {"config": {"zones": ["A|Europe/Nowhere", "B|UTC"]}}}}, fh)
        self.assertEqual(settings.widget_cfg("worldclock")["zones"], ["B|UTC"])

    def test_places_accepts_picker_values(self):
        cfg = settings.set_widget_cfg("weather", {"city": ["Castellón|39.9863|-0.0513", "Rosario"]})
        self.assertEqual(cfg["city"], ["Castellón|39.9863|-0.0513", "Rosario"])
        cfg = settings.set_widget_cfg("worldclock", {"zones": ["Castellón|Europe/Madrid", "UTC"]})
        self.assertEqual(cfg["zones"], ["Castellón|Europe/Madrid", "UTC"])

    def test_events_accept_one_time_and_yearly_entries(self):
        lines = ["Boda|2027-06-05", "Ana|1990-03-07|yearly", "Xmas|2026-12-25|yearly|star",
                 "Yo|2026-12-25|star|yearly", "Fin|2026-12-31|star"]
        self.assertEqual(settings.set_widget_cfg("countdown", {"events": lines})["events"], lines)

    def test_events_reject_invalid_entries_on_save(self):
        for bad in ("sin fecha", "x|2027-02-31", "|2027-01-01", "x|2027-01-01|monthly", "x|2027-01-01|star|gold",
                    "a|b|2027-01-01"):
            with self.subTest(line=bad):
                with self.assertRaises(settings.SettingsError) as ctx:
                    settings.set_widget_cfg("countdown", {"events": [bad]})
                self.assertIn("Eventos: ", str(ctx.exception))
                self.assertIn(bad, str(ctx.exception))

    def test_stored_invalid_events_are_kept_on_load(self):
        lines = ["Roto|2027-02-31", "sin fecha", "x" * 300, "Bueno|2027-03-04"]
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"widgets": {"countdown": {"config": {"events": lines + [5, " "],
                                                            "show_past": True}}}}, fh)
        cfg = settings.widget_cfg("countdown")
        self.assertEqual(cfg["events"], lines)
        self.assertTrue(cfg["show_past"])
        # changing another setting leaves the stored lines untouched
        settings.set_widget_cfg("countdown", {"show_past": False})
        self.assertEqual(settings.widget_cfg("countdown")["events"], lines)

    def test_external_edit_is_seen(self):
        settings.set_global({"pause_seconds": 3})
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"global": {"pause_seconds": 11}}, fh)
        self.assertEqual(settings.get_global()["pause_seconds"], 11)

    def test_corrupt_file_falls_back_to_defaults(self):
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("{not json")
        self.assertEqual(settings.get_global()["pause_seconds"], 2)
        settings.set_global({"pause_seconds": 4})  # recovers by rewriting
        self.assertEqual(settings.get_global()["pause_seconds"], 4)

    def test_stored_garbage_is_ignored(self):
        path = os.path.join(self.data_dir, "settings.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"global": {"brightness": 5000, "bogus": 1},
                       "widgets": {"images": {"enabled": "x", "config": {"duration": "zzz"}}}}, fh)
        self.assertEqual(settings.get_global()["brightness"], 30)
        self.assertEqual(settings.widget_cfg("images")["duration"], 30)
        self.assertTrue(settings.is_enabled("images"))

    def test_snapshot(self):
        snap = settings.snapshot()
        self.assertIn("global", snap)
        self.assertEqual(set(snap["widgets"]), {w.id for w in __import__("catalog").WIDGETS})


if __name__ == "__main__":
    import unittest
    unittest.main()
