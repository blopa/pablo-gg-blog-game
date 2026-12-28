#!/usr/bin/env python3
"""Apply small, explicit pixel edits to strips: grow eyes, fix a face, clear a stray pixel.

    python3 -I edit_pixels.py DIR edits.json [--out OUTDIR]

Edits the strips in DIR in place, or copies every strip it touches to OUTDIR first. Coordinates are inside the
96x64 frame (x 0-95, y 0-63), not the whole strip. edits.json (see references/slime-example/eyes.json):

    {
      "slime_idle_strip8.png": [
        {"frame": 0, "grow": [[46, 34, 1], [52, 34, 1]]},   // copy the dark pixel at (x, y) to (x, y + dir)
        {"frame": 4, "grow": [[46, 35, -1], [51, 35, -1]]}  // dir -1: grow up (a mouth sits below)
      ],
      "slime_attack_strip7.png": [
        {"frame": 3, "clear": [[65, 31]], "set": [[66, 31, "#181425"], [70, 31, "#181425"]]}
      ]
    }

- grow: the pixel at (x, y) must be the outline color and the target must be opaque and not dark yet, or the
  edit stops with an error (a wrong coordinate should not silently paint the background).
- set: paints any color; check_strips.py will refuse it later if it is not a pack color.
- clear: gives the pixel the most common color of its opaque, non-outline neighbours (removes a dark pixel
  inside the body without leaving a hole).
"""
import argparse
import os
import shutil
import sys
from collections import Counter

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dir")
    parser.add_argument("edits")
    parser.add_argument("--out")
    parser.add_argument("--outline", default=common.OUTLINE)
    args = parser.parse_args()

    dark = common.to_rgba(args.outline)
    edits = common.load_json(args.edits)
    target_dir = args.out or args.dir
    os.makedirs(target_dir, exist_ok=True)
    for name, entries in edits.items():
        src = os.path.join(args.dir, name)
        dst = os.path.join(target_dir, name)
        if os.path.abspath(src) != os.path.abspath(dst):
            shutil.copyfile(src, dst)
        strip = Image.open(dst).convert("RGBA")
        px = strip.load()
        changed = 0
        for entry in entries:
            base = common.FRAME_W * entry["frame"]
            where = f"{name} frame {entry['frame']}"
            for x, y, direction in entry.get("grow", []):
                if px[base + x, y] != dark:
                    raise SystemExit(f"{where}: ({x}, {y}) is not the outline color, nothing to grow")
                target = px[base + x, y + direction]
                if target[3] != 255 or target == dark:
                    raise SystemExit(f"{where}: ({x}, {y + direction}) is transparent or already dark")
                px[base + x, y + direction] = dark
                changed += 1
            for x, y in entry.get("clear", []):
                around = Counter(
                    px[base + x + dx, y + dy]
                    for dx in (-1, 0, 1)
                    for dy in (-1, 0, 1)
                    if (dx or dy) and px[base + x + dx, y + dy][3] == 255 and px[base + x + dx, y + dy] != dark
                )
                if not around:
                    raise SystemExit(f"{where}: ({x}, {y}) has no body around it to take a color from")
                px[base + x, y] = around.most_common(1)[0][0]
                changed += 1
            for x, y, color in entry.get("set", []):
                px[base + x, y] = common.to_rgba(color)
                changed += 1
        strip.save(dst)
        print(f"{dst}: {changed} pixels changed")


if __name__ == "__main__":
    main()
