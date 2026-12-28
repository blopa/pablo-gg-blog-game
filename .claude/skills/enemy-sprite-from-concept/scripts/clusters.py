#!/usr/bin/env python3
"""List the colors the generator actually used, so each one can be given a role and a pack color.

Works on the sampled cells (sample.py). Background cells are left out (green-dominant by default, the checker
board Gemini likes). Use `--region` to look at one animation row at a time: a "hurt" row tinted purple has its
own colors that need their own mapping.

    python3 -I clusters.py cells.png [--region c0,r0,c1,r1] [--colors 8] [--assets content/assets]

For each cluster it prints the hex, how many cells, and the nearest Endesga 32 colors that are in the pack.
Nearest is only a hint: map by ROLE (outline, shade, body, highlight...), not by distance. A light Gemini blue
is the highlight even if it is closer to a grey.
"""
import argparse
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cells")
    parser.add_argument("--region", help="c0,r0,c1,r1 inclusive, in cell coordinates")
    parser.add_argument("--colors", type=int, default=8)
    parser.add_argument("--keep-green", action="store_true", help="do not drop green-dominant cells (a green monster)")
    parser.add_argument("--assets", default="content/assets")
    args = parser.parse_args()

    cells = Image.open(args.cells).convert("RGB")
    if args.region:
        c0, r0, c1, r1 = (int(v) for v in args.region.split(","))
        cells = cells.crop((c0, r0, c1 + 1, r1 + 1))
    picked = [px for px in common.pixels(cells) if args.keep_green or not common.is_green_background(px)]
    if not picked:
        print("no cells left: everything looked like background (try --keep-green)")
        return
    strip = Image.new("RGB", (len(picked), 1))
    strip.putdata(picked)
    quantized = strip.quantize(colors=min(args.colors, len(set(picked))), method=Image.Quantize.MEDIANCUT)
    palette = quantized.getpalette()
    counts = sorted(quantized.getcolors(), reverse=True)

    in_pack = set(common.pack_colors(args.assets)) if os.path.isdir(args.assets) else set()
    choices = [h for h in ("#" + e for e in common.EDG32) if not in_pack or h in in_pack]

    def distance(a, b):
        return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5

    print(f"{len(picked)} non-background cells")
    for count, index in counts:
        rgb = tuple(palette[index * 3:index * 3 + 3])
        near = sorted(choices, key=lambda h: distance(rgb, common.to_rgb(h)))[:3]
        print(f"  {common.to_hex(rgb)}  {count:5} cells   nearest pack EDG32: {', '.join(near)}")


if __name__ == "__main__":
    main()
