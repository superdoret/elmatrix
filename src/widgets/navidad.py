"""Navidad: animated Christmas scenes redrawn for the 64x32 panel, with a cross-fade between them.

Scenes draw into a Frame (a plain RGB buffer), so they are pure and testable;
the widget only mixes/dims frames and pushes them with Canvas.SetImage.
Inspired by the TV gallery (webos/js/widgets/navidad), redesigned for 64x32.
"""
import math
import random
from collections import namedtuple

from PIL import Image

from widget_base import Widget, run_widget

FADE = 1.5   # seconds of cross-fade between scenes (and fade in/out of a visit)
FPS = 12

BLACK = (0, 0, 0)
SNOW = (235, 240, 255)
SNOW_SHADE = (170, 185, 225)
GOLD = (255, 205, 60)
LIGHT_COLORS = ((255, 50, 50), (255, 210, 60), (70, 140, 255), (255, 80, 220), (90, 255, 120))


# ---- frame buffer (pure) --------------------------------------------------------

class Frame(object):
    """A w x h RGB buffer with clipped drawing primitives."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.data = bytearray(w * h * 3)

    def px(self, x, y, rgb):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 3
            self.data[i:i + 3] = bytes(max(0, min(255, int(c))) for c in rgb)

    def get(self, x, y):
        i = (y * self.w + x) * 3
        return tuple(self.data[i:i + 3])

    def rect(self, x, y, w, h, rgb):
        for yy in range(int(y), int(y) + int(h)):
            for xx in range(int(x), int(x) + int(w)):
                self.px(xx, yy, rgb)

    def line(self, x0, y0, x1, y1, rgb):
        x0, y0, x1, y1 = int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))
        steps = max(abs(x1 - x0), abs(y1 - y0), 1)
        for i in range(steps + 1):
            self.px(x0 + (x1 - x0) * i / float(steps) + 0.5, y0 + (y1 - y0) * i / float(steps) + 0.5, rgb)

    def disc(self, cx, cy, r, rgb):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if dx * dx + dy * dy <= r * r + r * 0.6:
                    self.px(cx + dx, cy + dy, rgb)

    def vgradient(self, y0, y1, top, bottom):
        span = max(1, y1 - y0 - 1)
        for y in range(y0, y1):
            self.rect(0, y, self.w, 1, lerp(top, bottom, (y - y0) / float(span)))


def lerp(a, b, f):
    return tuple(int(round(a[i] + (b[i] - a[i]) * f)) for i in range(3))


def scale(rgb, f):
    return tuple(int(round(c * f)) for c in rgb)


def mix(a, b, f):
    """Cross-fade: f=0 -> a, f=1 -> b."""
    out = Frame(a.w, a.h)
    if f <= 0:
        out.data[:] = a.data
    elif f >= 1:
        out.data[:] = b.data
    else:
        out.data = bytearray(int(round(x + (y - x) * f)) for x, y in zip(a.data, b.data))
    return out


def dim(frame, f):
    out = Frame(frame.w, frame.h)
    if f >= 1:
        out.data[:] = frame.data
    elif f > 0:
        out.data = bytearray(int(round(x * f)) for x in frame.data)
    return out


# ---- timing (pure) -----------------------------------------------------------------

def scene_count(total, scene_seconds):
    return max(1, int(math.ceil(total / float(scene_seconds) - 1e-9)))


def scene_order(count, n, rng=random):
    """Shuffle-bag: every scene once before any repeats, never the same scene twice in a row."""
    order = []
    while len(order) < count:
        bag = list(range(n))
        rng.shuffle(bag)
        if order and n > 1 and bag[0] == order[-1]:
            bag[0], bag[-1] = bag[-1], bag[0]
        order.extend(bag)
    return order[:count]


def timeline(t, total, scene_seconds, fade):
    """-> (slot, local_t, next_mix, brightness) at visit time t.

    Slot k plays during [k*S, (k+1)*S); in its last `fade` seconds the next slot
    is mixed in (its own clock is local_t - S, so it continues seamlessly). The
    visit fades in from black and the last slot fades out to black.
    """
    n = scene_count(total, scene_seconds)
    k = min(int(t // scene_seconds), n - 1)
    local = t - k * scene_seconds
    next_mix = 0.0
    if k + 1 < n and local > scene_seconds - fade:
        next_mix = min(1.0, (local - (scene_seconds - fade)) / fade)
    brightness = max(0.0, min(1.0, t / fade, (total - t) / fade))
    return k, local, next_mix, brightness


# ---- shared animation helpers (pure) -------------------------------------------

def make_snow(rng, n, w, h):
    return [(rng.uniform(0, w), rng.uniform(0, h), rng.uniform(3.0, 7.0), rng.uniform(0, 6.3))
            for _ in range(n)]


def snow_positions(flakes, t, w, h):
    out = []
    for x0, y0, speed, phase in flakes:
        x = int(x0 + math.sin(t * 1.3 + phase) * 1.5) % w
        y = int(y0 + t * speed) % h
        out.append((x, y))
    return out


def make_stars(rng, n, w, h):
    return [(rng.randrange(w), rng.randrange(h), rng.uniform(0, 6.3)) for _ in range(n)]


def twinkle(phase, t, speed=2.5):
    """0..1 brightness of a twinkling light."""
    return 0.5 + 0.5 * math.sin(t * speed + phase)


def draw_stars(frame, stars, t, rgb=(220, 225, 255)):
    for x, y, phase in stars:
        frame.px(x, y, scale(rgb, 0.25 + 0.75 * twinkle(phase, t, 1.7)))


def draw_snow(frame, flakes, t):
    for x, y in snow_positions(flakes, t, frame.w, frame.h):
        frame.px(x, y, SNOW)


def draw_ground(frame, top, wave=0.0):
    for x in range(frame.w):
        y0 = top + int(round(math.sin(x / 6.0 + wave)))
        frame.rect(x, y0, 1, frame.h - y0, SNOW_SHADE)
        frame.px(x, y0, SNOW)


# ---- scenes ----------------------------------------------------------------------------------

Scene = namedtuple("Scene", "id name make draw")


def render_scene(scene, t, w, h, seed=0):
    frame = Frame(w, h)
    scene.draw(frame, scene.make(random.Random(seed), w, h), t)
    return frame


# 1. Christmas tree with twinkling lights, a star and presents.
TREE_TIERS = ((6, 13, 1, 6), (11, 19, 2, 9), (16, 26, 3, 13))  # (top, bottom, half width top, bottom)


def _tree_cells(cx):
    cells = []
    for top, bottom, w0, w1 in TREE_TIERS:
        for y in range(top, bottom):
            half = int(round(w0 + (w1 - w0) * (y - top) / float(bottom - top - 1)))
            cells.extend((x, y, abs(x - cx) == half) for x in range(cx - half, cx + half + 1))
    return cells


def _arbol_make(rng, w, h):
    cx = w // 2
    cells = _tree_cells(cx)
    inner = [(x, y) for x, y, edge in cells if not edge and y > 7]
    lights = [(x, y, LIGHT_COLORS[i % len(LIGHT_COLORS)], rng.uniform(0, 6.3))
              for i, (x, y) in enumerate(rng.sample(inner, 16))]
    return {"cx": cx, "cells": cells, "lights": lights, "stars": make_stars(rng, 14, w, 12),
            "snow": make_snow(rng, 16, w, h)}


def _arbol_draw(f, st, t):
    cx = st["cx"]
    f.vgradient(0, f.h, (3, 6, 28), (20, 30, 70))
    draw_stars(f, st["stars"], t)
    draw_ground(f, 27)
    f.rect(cx - 2, 25, 4, 4, (90, 55, 25))  # trunk
    for x, y, edge in st["cells"]:
        f.px(x, y, (20, 110, 40) if edge else (30, 150, 55))
    for x, y, rgb, phase in st["lights"]:
        f.px(x, y, scale(rgb, 0.3 + 0.7 * (twinkle(phase, t, 3.0) > 0.35)))
    glow = 0.6 + 0.4 * twinkle(0, t, 4.0)
    for dx, dy in ((0, 0), (-1, 0), (1, 0), (0, -1), (0, 1)):
        f.px(cx + dx, 4 + dy, scale(GOLD, glow if (dx or dy) else 1.0))
    for x, rgb, ribbon in ((cx - 13, (220, 40, 50), GOLD), (cx + 8, (60, 110, 230), SNOW),
                           (cx - 7, (150, 60, 200), GOLD)):
        f.rect(x, 25, 5, 4, rgb)
        f.rect(x + 2, 25, 1, 4, ribbon)
        f.rect(x, 26, 5, 1, ribbon)
    draw_snow(f, st["snow"], t)


# 2. Snowman waving under the moon.
def _muneco_make(rng, w, h):
    return {"stars": make_stars(rng, 12, w, 14), "snow": make_snow(rng, 22, w, h)}


def _muneco_draw(f, st, t):
    f.vgradient(0, f.h, (20, 18, 70), (110, 70, 140))
    draw_stars(f, st["stars"], t)
    f.disc(56, 6, 4, (245, 238, 205))
    f.disc(58, 5, 3, lerp((20, 18, 70), (110, 70, 140), 5 / 31.0))  # crescent
    for i, (px, top) in enumerate(((40, 14), (47, 11), (53, 15), (60, 12))):
        for y in range(top, 27):
            half = (y - top) // 3
            f.rect(px - half, y, 2 * half + 1, 1, (25, 75, 60) if (y - top) % 3 else (220, 230, 255))
    draw_ground(f, 27, wave=1.0)
    sx = 20
    for cy, r in ((22, 5), (14, 4), (7, 3)):
        f.disc(sx, cy, r, (205, 215, 245))
        f.disc(sx - 1, cy - 1, max(1, r - 1), SNOW)
    f.rect(sx - 4, 3, 9, 1, (25, 25, 30))       # hat brim
    f.rect(sx - 2, 0, 5, 3, (30, 30, 36))       # hat
    f.rect(sx - 2, 2, 5, 1, (200, 40, 40))      # hat band
    f.px(sx - 1, 6, (20, 20, 25))
    f.px(sx + 1, 6, (20, 20, 25))
    f.rect(sx + 1, 7, 3, 1, (255, 140, 30))     # carrot
    f.rect(sx - 3, 10, 7, 1, (210, 40, 40))     # scarf
    sway = int(round(math.sin(t * 3.0)))
    f.rect(sx + 2, 11, 1, 3, (210, 40, 40))
    f.px(sx + 3 + sway, 14, (210, 40, 40))
    for y in (13, 15, 20):
        f.px(sx, y, (30, 30, 35))
    f.line(sx - 4, 14, sx - 10, 10, (110, 70, 35))
    wave = math.sin(t * 2.4) * 3
    f.line(sx + 4, 14, sx + 10, 9 + wave, (110, 70, 35))
    f.px(sx + 11, 8 + wave, (110, 70, 35))
    draw_snow(f, st["snow"], t)


# 3. Snowy village: houses with lit windows and smoking chimneys.
HOUSES = ((1, 14, 9, (120, 70, 50)), (18, 12, 12, (80, 95, 130)), (33, 14, 8, (140, 60, 55)),
          (50, 13, 11, (100, 80, 120)))


def _pueblo_make(rng, w, h):
    return {"stars": make_stars(rng, 18, w, 12), "snow": make_snow(rng, 18, w, h),
            "phases": [rng.uniform(0, 6.3) for _ in HOUSES]}


def _pueblo_draw(f, st, t):
    f.vgradient(0, f.h, (4, 8, 30), (30, 45, 90))
    draw_stars(f, st["stars"], t)
    f.disc(8, 5, 3, (240, 235, 200))
    base = 28
    for (x, w, h, wall), phase in zip(HOUSES, st["phases"]):
        top = base - h
        f.rect(x, top, w, h, wall)
        roof = (w + 3) // 2
        for r in range(roof):
            f.rect(x - 1 + r, top - 1 - r, w + 2 - 2 * r, 1, SNOW if r < 2 or r == roof - 1 else (60, 40, 45))
        chimney = x + w - 4
        ctop = top - roof + 1
        f.rect(chimney, ctop, 2, 4, (70, 45, 45))
        f.rect(chimney, ctop - 1, 2, 1, SNOW)
        for i in range(4):  # smoke puffs rising and drifting
            k = (t * 0.5 + phase + i * 0.25) % 1.0
            f.px(chimney + int(math.sin(t + i + phase) * 1.5 + k * 3), ctop - 2 - int(k * 7),
                 scale((150, 160, 185), 1.0 - k))
        lit = 0.75 + 0.25 * twinkle(phase, t, 2.0)
        for wx in (x + 2, x + w - 4):
            f.rect(wx, top + 2, 2, 2, scale((255, 200, 90), lit))
        f.rect(x + w // 2 - 1, base - 3, 2, 3, (60, 35, 25))  # door
    draw_ground(f, base, wave=2.0)
    draw_snow(f, st["snow"], t)


# 4. Santa's sleigh crossing the moon over the rooftops.
SLEIGH_SPEED = 9.0   # px per second
SLEIGH_SPAN = 40     # sprite width plus margin


def sleigh_x(t, w):
    """Left x of the sleigh group: enters from the left edge and loops."""
    return (t * SLEIGH_SPEED) % (w + SLEIGH_SPAN) - SLEIGH_SPAN + 4


def _reindeer(f, x, y, t, nose):
    step = int(t * 6) % 2
    f.rect(x, y, 5, 2, (140, 90, 45))
    f.rect(x + 4, y - 2, 2, 2, (140, 90, 45))
    f.px(x + 4, y - 3, (90, 60, 30))
    f.px(x + 6, y - 3, (90, 60, 30))
    f.px(x + (1 if step else 0), y + 2, (90, 60, 30))
    f.px(x + (3 if step else 4), y + 2, (90, 60, 30))
    if nose:
        f.px(x + 6, y - 1, scale((255, 40, 40), 0.6 + 0.4 * twinkle(0, t, 8.0)))


def _trineo_make(rng, w, h):
    roofs, x = [], -2
    while x < w:
        rw = rng.randrange(8, 14)
        roofs.append((x, rw, rng.randrange(4, 9), rng.random() < 0.7))
        x += rw + 1
    return {"stars": make_stars(rng, 20, w, 18), "snow": make_snow(rng, 12, w, h), "roofs": roofs}


def _trineo_draw(f, st, t):
    f.vgradient(0, f.h, (2, 6, 26), (25, 55, 95))
    draw_stars(f, st["stars"], t)
    f.disc(44, 10, 7, (245, 240, 210))
    f.px(42, 8, (220, 215, 190))
    f.px(47, 12, (220, 215, 190))
    x = sleigh_x(t, f.w)
    y = 11 + int(round(math.sin(t * 1.5) * 2))
    for i in range(10):  # sparkle trail
        k = (t * 3 + i * 0.1) % 1.0
        f.px(x - 2 - i * 2, y + 3 + int(math.sin(i + t * 4) * 1.5), scale((255, 235, 150), 1.0 - k))
    f.rect(x, y + 1, 7, 3, (200, 30, 40))                 # sleigh
    f.rect(x - 1, y + 4, 9, 1, GOLD)                      # runner
    f.rect(x + 3, y - 2, 2, 3, (210, 30, 30))             # santa
    f.px(x + 4, y - 3, (240, 200, 170))
    f.px(x + 3, y - 1, SNOW)
    f.rect(x + 1, y - 1, 2, 2, (60, 160, 70))             # sack
    f.line(x + 7, y + 2, x + 9, y + 1, GOLD)              # reins
    _reindeer(f, x + 10, y + 1, t, False)
    _reindeer(f, x + 18, y, t, True)
    for rx, rw, rh, lit in st["roofs"]:
        top = f.h - rh
        f.rect(rx, top, rw, rh, (14, 20, 40))
        f.rect(rx, top - 1, rw, 1, SNOW)
        if lit:
            f.rect(rx + rw // 2 - 1, top + 2, 2, 2, scale((255, 190, 80), 0.8 + 0.2 * twinkle(rx, t)))
    draw_snow(f, st["snow"], t)


SCENES = (
    Scene("arbol", "Árbol de Navidad", _arbol_make, _arbol_draw),
    Scene("muneco", "Muñeco de nieve", _muneco_make, _muneco_draw),
    Scene("pueblo", "Pueblo nevado", _pueblo_make, _pueblo_draw),
    Scene("trineo", "Trineo de Papá Noel", _trineo_make, _trineo_draw),
)


# ---- widget ------------------------------------------------------------------------------------

class Navidad(Widget):
    widget_id = "navidad"

    def render(self):
        try:
            scene_seconds = max(4.0, float(self.cfg().get("scene_seconds", 12)))
        except (TypeError, ValueError):
            scene_seconds = 12.0
        total = max(2.0, self.remaining())
        fade = min(FADE, scene_seconds / 3.0, total / 3.0)
        w, h = self.canvas.width, self.canvas.height
        order = scene_order(scene_count(total, scene_seconds), len(SCENES))
        states = {}

        def frame_for(slot, local):
            scene = SCENES[order[slot]]
            if slot not in states:
                states[slot] = scene.make(random.Random(), w, h)
            frame = Frame(w, h)
            scene.draw(frame, states[slot], local)
            return frame

        def draw(canvas, t):
            slot, local, next_mix, brightness = timeline(t, total, scene_seconds, fade)
            frame = frame_for(slot, local)
            if next_mix > 0:
                frame = mix(frame, frame_for(slot + 1, local - scene_seconds), next_mix)
            if brightness < 1:
                frame = dim(frame, brightness)
            canvas.SetImage(Image.frombytes("RGB", (w, h), bytes(frame.data)))

        self.play(total, draw, fps=FPS)


if __name__ == "__main__":
    run_widget(Navidad)
