#!/usr/bin/env python3
"""Report the faces of a monster's strips, and suggest how to make every eye the game's 1x2 line.

In this game an eye is two pixels of the outline color, one on top of the other. Generators draw one-pixel dot
eyes, or mix dots, lines and diagonals between frames. This lists, for every frame, the dark pixels inside the
outline (the face) grouped and labelled:

    eye       a 1x2 vertical pair: right
    dot       a single pixel: a one-pixel eye to grow, or a mouth (leave it)
    diagonal  two pixels corner to corner: a squint (fine on a hurt face) or a sloppy eye
    flat      two pixels side by side
    other(n)  anything bigger: a brow, a mouth line...

    python3 -I faces.py DIR --prefix slime_ [--suggest edits.json]

--suggest writes an edits file for edit_pixels.py: for each frame with exactly two dots on the same row, 3 to 8
pixels apart (a pair of eyes), it grows each one down by a pixel, or up when another dot sits right under the
pair (a mouth), and only into a pixel that is not dark already. It is a starting point: read it, fix the frames
it could not decide (a squint, a lone eye, an eye next to the outline) by hand, then run edit_pixels.py.
"""
import argparse
import json
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dir")
    parser.add_argument("--prefix", required=True)
    parser.add_argument("--outline", default=common.OUTLINE)
    parser.add_argument("--suggest", help="write suggested eye edits (edit_pixels.py format) here")
    args = parser.parse_args()

    dark = common.to_rgba(args.outline)
    suggestions = {}
    dots_total = 0
    for anim, (path, count) in common.strips_in(args.dir, args.prefix).items():
        strip = Image.open(path).convert("RGBA")
        name = os.path.basename(path)
        for i in range(count):
            frame = common.frame_of(strip, i)
            groups = common.components(common.interior_dark(frame, args.outline))
            groups.sort(key=lambda g: (g[0][1], g[0][0]))
            labels = [(common.classify_face_group(g), g) for g in groups]
            dots_total += sum(1 for kind, _ in labels if kind == "dot")
            text = "  ".join(f"{kind}{g}" for kind, g in labels) or "(no face)"
            print(f"{name} frame {i}: {text}")

            dots = [g[0] for kind, g in labels if kind == "dot"]
            px = frame.load()
            by_row = {}
            for x, y in dots:
                by_row.setdefault(y, []).append(x)
            for y, xs in by_row.items():
                if len(xs) != 2 or not 3 <= abs(xs[0] - xs[1]) <= 8:
                    continue
                lo, hi = sorted(xs)
                mouth_below = any(lo < mx < hi and my in (y + 1, y + 2) for mx, my in dots)
                grow = -1 if mouth_below else 1
                if any(px[x, y + grow] == dark or px[x, y + grow][3] == 0 for x in xs):
                    grow = -grow
                if any(px[x, y + grow] == dark or px[x, y + grow][3] == 0 for x in xs):
                    continue
                suggestions.setdefault(name, []).append({"frame": i, "grow": [[x, y, grow] for x in sorted(xs)]})

    print(f"\n{dots_total} single-pixel dots in all (eyes to grow, or mouths to leave).")
    if args.suggest:
        with open(args.suggest, "w", encoding="utf-8") as handle:
            json.dump(suggestions, handle, indent=2)
        frames = sum(len(v) for v in suggestions.values())
        print(f"suggested eye edits for {frames} frames: {args.suggest}")


if __name__ == "__main__":
    main()
