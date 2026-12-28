"""Shared helpers for the enemy-sprite-from-concept scripts. Pillow only: numpy is not installed here.

Run every script with `python3 -I` (isolated mode). Isolated mode does not put the script's folder on
sys.path, so each script adds it itself before `import common`.
"""
import glob
import json
import os
from collections import Counter

from PIL import Image

# The game's character frame: 96x64, feet at (48, 39). The lowest row a standing sprite paints is 38.
FRAME_W, FRAME_H = 96, 64
FEET_X, FEET_Y = 48, 39
GROUND_ROW = FEET_Y - 1

OUTLINE = "#181425"
TRANSPARENT = (0, 0, 0, 0)

# Endesga 32. 31 of these are in the Sunnyside pack with the exact hex (#ff0044 is the one that is not).
# content/assets/PALETTE.md has which folder uses which, and the ramps.
EDG32 = (
    "be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e "
    "124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569"
).split()


def pixels(image):
    """The pixels of an image as a list (Pillow 12 deprecates getdata)."""
    getter = getattr(image, "get_flattened_data", None)
    return list(getter() if getter else image.getdata())


def to_rgb(hex_color):
    h = hex_color.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def to_rgba(hex_color):
    return (*to_rgb(hex_color), 255)


def to_hex(rgb):
    return "#%02x%02x%02x" % tuple(int(round(c)) for c in rgb[:3])


def load_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def pack_colors(assets_dir, exclude_dirs=()):
    """Every fully opaque color of the pack's PNGs, with its pixel count. The example scene is a render, not art."""
    counts = Counter()
    excluded = [os.path.abspath(d) for d in exclude_dirs]
    for path in glob.glob(os.path.join(assets_dir, "**", "*.png"), recursive=True):
        if os.path.basename(path) == "reference_example_scene.png":
            continue
        if any(os.path.abspath(path).startswith(d + os.sep) for d in excluded):
            continue
        for r, g, b, a in pixels(Image.open(path).convert("RGBA")):
            if a == 255:
                counts[to_hex((r, g, b))] += 1
    return counts


def is_green_background(rgb, ratio=1.2, minimum=50):
    """Gemini likes a green checkerboard. Green clearly above red and blue is background (shadows included)."""
    r, g, b = rgb[:3]
    return g > ratio * max(r, b) and g > minimum


def components(cells, diagonal=True):
    """Connected groups of (x, y) cells, biggest first."""
    remaining = set(cells)
    steps = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (dx or dy) and (diagonal or not (dx and dy))]
    groups = []
    while remaining:
        start = remaining.pop()
        stack, group = [start], [start]
        while stack:
            x, y = stack.pop()
            for dx, dy in steps:
                n = (x + dx, y + dy)
                if n in remaining:
                    remaining.remove(n)
                    stack.append(n)
                    group.append(n)
        groups.append(sorted(group))
    return sorted(groups, key=len, reverse=True)


def strips_in(directory, prefix):
    """{anim: (path, frames)} for every `<prefix><anim>_strip<N>.png` in a folder."""
    found = {}
    for path in sorted(glob.glob(os.path.join(directory, f"{prefix}*_strip*.png"))):
        name = os.path.basename(path)[len(prefix):-4]
        anim, _, count = name.rpartition("_strip")
        if anim and count.isdigit():
            found[anim] = (path, int(count))
    return found


def frame_of(strip, index):
    return strip.crop((FRAME_W * index, 0, FRAME_W * (index + 1), FRAME_H))


def interior_dark(frame, outline=OUTLINE, below=GROUND_ROW):
    """Outline-colored pixels with no transparent neighbour: the face (eyes, mouth), not the outline.
    Rows from `below` down are skipped, because dust around the feet can ring the bottom outline."""
    px = frame.load()
    dark = to_rgba(outline)
    found = []
    for y in range(1, min(below, frame.height - 1)):
        for x in range(1, frame.width - 1):
            if px[x, y] != dark:
                continue
            if all(px[x + dx, y + dy][3] == 255 for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy):
                found.append((x, y))
    return found


def classify_face_group(group):
    """What a group of interior dark pixels looks like: the game's eyes are a 1x2 vertical line."""
    if len(group) == 1:
        return "dot"
    if len(group) == 2:
        (x1, y1), (x2, y2) = group
        if x1 == x2 and abs(y1 - y2) == 1:
            return "eye"
        if abs(x1 - x2) == 1 and abs(y1 - y2) == 1:
            return "diagonal"
        if y1 == y2 and abs(x1 - x2) == 1:
            return "flat"
    return f"other({len(group)})"


def on_grass(image, color=(90, 170, 90, 255)):
    canvas = Image.new("RGBA", image.size, color)
    canvas.alpha_composite(image.convert("RGBA"))
    return canvas
