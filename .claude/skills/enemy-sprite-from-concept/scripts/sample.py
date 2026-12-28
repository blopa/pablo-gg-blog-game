#!/usr/bin/env python3
"""Turn an upscaled, JPEG-blurred concept into its real pixels: one pixel per grid cell.

Each cell's color is the median of the middle of the cell (`--inner`, 50% by default), which skips the JPEG
ringing at the edges of the art and tolerates a pixel of drift in the generator's grid.

    python3 -I sample.py concept.jpg --pitch 12 --ox 11.5 --oy 11 --out cells.png [--preview cells_preview.png]

`cells.png` is tiny (the slime sheet became 239x119). Everything after this works in its coordinates:
column = x, row = y of a cell. The preview is the same image zoomed with nearest neighbour, to look at.
"""
import argparse
import os
import statistics
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("image")
    parser.add_argument("--pitch", type=float, required=True, help="grid pitch in image pixels (grid.py)")
    parser.add_argument("--ox", type=float, required=True, help="x where a cell starts")
    parser.add_argument("--oy", type=float, required=True, help="y where a cell starts")
    parser.add_argument("--inner", type=float, default=0.5, help="part of the cell read for its color")
    parser.add_argument("--out", required=True)
    parser.add_argument("--preview")
    parser.add_argument("--zoom", type=int, default=5)
    args = parser.parse_args()

    image = Image.open(args.image).convert("RGB")
    w, h = image.size
    p = args.pitch
    cols, rows = int((w - args.ox) // p), int((h - args.oy) // p)
    half = max(1, int(round(p * args.inner / 2)))
    out = Image.new("RGB", (cols, rows))
    put = out.load()
    for j in range(rows):
        for i in range(cols):
            cx = int(args.ox + p * i + p / 2)
            cy = int(args.oy + p * j + p / 2)
            block = common.pixels(image.crop((cx - half, cy - half, cx + half, cy + half)))
            put[i, j] = tuple(int(round(statistics.median(px[c] for px in block))) for c in range(3))
    out.save(args.out)
    print(f"{args.out}: {cols}x{rows} cells")
    if args.preview:
        out.resize((cols * args.zoom, rows * args.zoom), Image.NEAREST).save(args.preview)
        print(f"preview: {args.preview}")


if __name__ == "__main__":
    main()
