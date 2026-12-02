import os
import sys
import unittest

from _env import DataDirTestCase

import runner
import settings

# base imports rgbmatrix: use the simulated one (the real one needs the Pi build).
sys.path.insert(0, os.path.join(os.path.dirname(runner.__file__), "simulator"))


class HardwareArgsTest(DataDirTestCase):
    def test_widgets_keep_root_so_they_can_read_settings(self):
        # The C++ library drops to the 'daemon' user after init by default; that
        # user cannot traverse /home/<user>, so settings/data reads fail.
        self.assertIn("--led-no-drop-privs", runner.ModeRunner(simulator=False).build_base_args())

    def test_panel_tuning_comes_from_settings(self):
        args = runner.ModeRunner(simulator=False).build_base_args()
        self.assertIn("--led-slowdown-gpio=1", args)
        self.assertIn("--led-pwm-bits=7", args)
        self.assertNotIn("--led-slowdown-gpio=4", args)
        settings.set_global({"gpio_slowdown": 3, "pwm_bits": 5})
        args = runner.ModeRunner(simulator=False).build_base_args()
        self.assertIn("--led-slowdown-gpio=3", args)
        self.assertIn("--led-pwm-bits=5", args)

    def test_chip_flags_only_when_not_default(self):
        args = runner.ModeRunner(simulator=False).build_base_args()
        self.assertFalse([a for a in args if a.startswith("--led-panel-type")])
        self.assertFalse([a for a in args if a.startswith("--led-row-addr-type")])
        settings.set_global({"panel_type": "FM6126A", "row_addr_type": 2})
        args = runner.ModeRunner(simulator=False).build_base_args()
        self.assertIn("--led-panel-type=FM6126A", args)
        self.assertIn("--led-row-addr-type=2", args)

    def test_chip_flags_reach_matrix_options(self):
        import base
        settings.set_global({"panel_type": "FM6126A", "row_addr_type": 3})
        b = base.Base()
        b.args = b.parser.parse_args(runner.ModeRunner(simulator=False).build_base_args())
        o = b.build_options()
        self.assertEqual((o.panel_type, o.row_address_type), ("FM6126A", 3))

    def test_cli_overrides_chip_settings(self):
        import catalog
        settings.set_global({"panel_type": "FM6126A"})
        r = runner.ModeRunner(simulator=False, extra_args=["--led-panel-type="])
        self.assertEqual(_parse(r.build_args(catalog.WIDGETS[0])).led_panel_type, "")

    def test_keeps_other_base_args(self):
        args = runner.ModeRunner(simulator=False).build_base_args()
        for a in ("--led-cols=64", "--led-gpio-mapping=adafruit-hat"):
            self.assertIn(a, args)

    def test_extra_args_override_settings(self):
        import catalog
        r = runner.ModeRunner(simulator=False, extra_args=["--led-slowdown-gpio=4"])
        args = r.build_args(catalog.WIDGETS[0])
        parsed = _parse(args)
        self.assertEqual(parsed.led_slowdown_gpio, 4)
        self.assertEqual(parsed.led_pwm_bits, 7)


def _parse(args):
    import base
    b = base.Base()
    return b.parser.parse_args(args)


class ScanModeTest(unittest.TestCase):
    def _options(self, argv):
        import base
        b = base.Base()
        b.args = b.parser.parse_args(argv)
        return b.build_options()

    def test_scan_mode_flag_is_applied(self):
        self.assertEqual(self._options(["--led-scan-mode=1"]).scan_mode, 1)
        self.assertEqual(self._options(["--led-scan-mode=0"]).scan_mode, 0)

    def test_scan_mode_untouched_without_flag(self):
        import base
        default = base.RGBMatrixOptions().scan_mode
        self.assertEqual(self._options([]).scan_mode, default)


if __name__ == "__main__":
    unittest.main()
