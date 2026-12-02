"""Layout tests for the Tetris clock string (tetris_led.TetrisString)."""
import unittest

from tests import _env  # noqa: F401  (src/ and libs/ on sys.path)

import numpy as np

import tetris_led

PANEL_WIDTH = 64
CLOCK_SCALE = 2   # tetris.py renders with set_scale(2)
CLOCK_XPOS = 1    # tetris.py: TetrisString(1, -4, now)


def glyph_columns(ch):
    """Block columns (relative to the char origin) painted by the final glyph of `ch`."""
    old = tetris_led.scale
    tetris_led.set_scale(1)
    try:
        canvas = np.zeros((40, 20, 3), dtype=np.uint8)
        for shape, _color, x, y, rot in tetris_led.get_tetris_char(ch):
            canvas, _ = tetris_led.draw_shape(canvas, x, y, (255, 255, 255), shape, rot, 0)
        return sorted(set(np.nonzero(canvas[:, :, 0])[1].tolist()))
    finally:
        tetris_led.set_scale(old)


class TetrisClockLayoutTest(unittest.TestCase):
    def placed(self, text):
        """[(char, sorted absolute block columns)] for `text` laid out like the clock."""
        return [(ch, [x + c for c in glyph_columns(ch)])
                for ch, x in tetris_led.layout(CLOCK_XPOS, text)]

    def test_colon_is_laid_out(self):
        chars = [ch for ch, _ in tetris_led.layout(CLOCK_XPOS, "12:34")]
        self.assertEqual(chars, ["1", "2", ":", "3", "4"])

    def test_hh_mm_fits_the_panel(self):
        for text in ("12:34", "00:00", "23:59", "08:08"):
            for ch, cols in self.placed(text):
                self.assertGreaterEqual(cols[0] * CLOCK_SCALE, 0, (text, ch))
                self.assertLessEqual((cols[-1] + 1) * CLOCK_SCALE, PANEL_WIDTH, (text, ch))

    def test_colon_sits_between_the_digits_without_overlap(self):
        placed = self.placed("12:34")
        left, colon, right = placed[1][1], placed[2][1], placed[3][1]
        self.assertGreater(colon[0], left[-1])
        self.assertLess(colon[-1], right[0])
        # Centered in the gap (at most one block off).
        gap_left, gap_right = left[-1] + 1, right[0] - 1
        self.assertLessEqual(abs((colon[0] - gap_left) - (gap_right - colon[-1])), 1)

    def test_digits_keep_their_positions(self):
        # The colon must not shift the digits: same columns as the old "HH MM" layout.
        with_colon = [x for ch, x in tetris_led.layout(CLOCK_XPOS, "12:34") if ch != ":"]
        with_space = [x for _, x in tetris_led.layout(CLOCK_XPOS, "12 34")]
        self.assertEqual(with_colon, with_space)

    def test_blink_off_clears_only_the_colon_columns(self):
        frame = np.full((32, PANEL_WIDTH, 3), 255, dtype=np.uint8)
        colon_px = set()
        for ch, cols in self.placed("12:34"):
            if ch == ":":
                for c in cols:
                    colon_px.update(range(c * CLOCK_SCALE, (c + 1) * CLOCK_SCALE))
        off = tetris_led.blink_colon(frame, CLOCK_XPOS, "12:34", CLOCK_SCALE, on=False)
        lit = set(np.nonzero(off[:, :, 0].any(axis=0))[0].tolist())
        self.assertEqual(lit, set(range(PANEL_WIDTH)) - colon_px)
        self.assertTrue(frame.all(), "input frame must not be modified")

    def test_blink_on_keeps_the_frame(self):
        frame = np.full((32, PANEL_WIDTH, 3), 7, dtype=np.uint8)
        on = tetris_led.blink_colon(frame, CLOCK_XPOS, "12:34", CLOCK_SCALE, on=True)
        self.assertTrue((on == frame).all())

    def test_colon_is_on_during_the_first_half_of_each_second(self):
        self.assertTrue(tetris_led.colon_visible(100.2))
        self.assertFalse(tetris_led.colon_visible(100.7))

    def test_string_uses_the_layout(self):
        s = tetris_led.TetrisString(CLOCK_XPOS, -4, "12:34")
        self.assertEqual([c.xpos for c in s.string],
                         [x for _, x in tetris_led.layout(CLOCK_XPOS, "12:34")])


if __name__ == "__main__":
    unittest.main()
