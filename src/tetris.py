#!/usr/bin/env python
from base import Base
import tetris_led as tetris
from PIL import Image

import time
import sys
import asyncio
import os

CLOCK_XPOS = 1   # block column of the first digit
CLOCK_SCALE = 2  # LED pixels per Tetris block


class RunText(Base):
    def __init__(self, *args, **kwargs):
        super(RunText, self).__init__(*args, **kwargs)

    async def run(self):

        try:
            double_buffer = self.matrix.CreateFrameCanvas()

            print('Canvas size W[%d] H[%d]'%(self.matrix.width, self.matrix.height))

            tetris.make_canvas(self.matrix.height, self.matrix.width , 0)

            now = time.strftime('%H:%M', time.localtime(time.time()))

            tetris.set_scale(CLOCK_SCALE)
            tetris.set_bottom_shift(0)
            tetris_str2 = tetris.TetrisString(CLOCK_XPOS, -4, now)
            tetris_str2.animate(self.matrix, double_buffer)

            # Hold the finished clock for 10 s with the colon blinking once per second.
            final = tetris.canvas.copy()
            end = time.time() + 10
            while time.time() < end:
                frame = tetris.blink_colon(final, CLOCK_XPOS, now, CLOCK_SCALE, tetris.colon_visible(time.time()))
                double_buffer.SetImage(Image.fromarray(frame))
                double_buffer = self.matrix.SwapOnVSync(double_buffer)
                time.sleep(0.05)
        except Exception as ex:
            print("Error in Tetris Clock: " + str(ex))
            return

        time.sleep(2)   # show display for 2 seconds before exit
        sys.exit(0)

# Main function# Main function
if __name__ == "__main__":
    if os.name == 'nt':
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    mainModule = RunText()
    if (not asyncio.run(mainModule.process())):
        mainModule.print_help()
