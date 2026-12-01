import unittest

from _env import DataDirTestCase

import runner


class HardwareArgsTest(DataDirTestCase):
    def test_widgets_keep_root_so_they_can_read_settings(self):
        # The C++ library drops to the 'daemon' user after init by default; that
        # user cannot traverse /home/<user>, so settings/data reads fail.
        self.assertIn("--led-no-drop-privs", runner.ModeRunner(simulator=False).build_base_args())


if __name__ == "__main__":
    unittest.main()
