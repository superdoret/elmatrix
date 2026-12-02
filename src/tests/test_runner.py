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
