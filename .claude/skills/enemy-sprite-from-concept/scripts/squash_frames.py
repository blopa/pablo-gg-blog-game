#!/usr/bin/env python3
"""Draw extra frames for a soft-bodied monster (slime, blob, jelly): squashes, puddles, droplets.

Generators are bad at in-between frames and at deaths: the slime's death was three frames, the last a
translucent splash with no outline. This draws frames from a silhouette, row by row, in the pack's style:
a 1px outline, a body color, a shade band near the bottom and down the left edge, a highlight top right,
optional 1x2 eyes, optional one-pixel outlined droplets. It can also copy frames from an existing strip, so a
sequence can start with the generator's own frames and continue with drawn ones.

    python3 -I squash_frames.py spec.json --dir STRIPS_DIR [--preview death_preview.png]

spec.json (see references/slime-example/death.json; the // notes are for reading, JSON has none):

    {
      "out": "slime_death_strip8.png",
      "colors": {"outline": "#181425", "body": "#0099db", "shade": "#124e89", "highlight": "#2ce8f5"},
      "frames": [
        {"from": "slime_death_strip3.png", "frame": 0},           // copied as is
        {"widths": [8, 14, 18, 20, 20, 18, 12], "eyes": [-4, -3]}, // rows top to bottom, standing on y=38
        {"widths": [12, 22, 24, 16], "drops": [[-8, -6], [7, -8]], "flecks": [[3, -2]]}
      ]
    }

- widths: the silhouette, top row first; each row is centred on x=48 and the last row sits on y=38.
- eyes: the two rows of the 1x2 eyes, relative to y=38 (-4 = y 34); placed at x=48-3 and x=48+3 ("eyes_dx").
- drops: [dx, dy] from (48, 38): a droplet, an outlined plus around one body pixel.
- flecks: [dx, dy] from (48, 38): extra highlight pixels on the body.
"""
import argparse
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402

CX, GROUND = common.FEET_X, common.GROUND_ROW


def blob(widths, colors, eyes=None, eyes_dx=3, drops=(), flecks=()):
    D, B, SH, HI = (common.to_rgba(colors[k]) for k in ("outline", "body", "shade", "highlight"))
    top = GROUND - len(widths) + 1
    mask = set()
    for r, w in enumerate(widths):
        x0 = CX - w // 2
        for x in range(x0, x0 + w):
            mask.add((x, top + r))
    img = Image.new("RGBA", (common.FRAME_W, common.FRAME_H), common.TRANSPARENT)
    px = img.load()
    for x, y in mask:
        inner = all(n in mask for n in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))
        px[x, y] = B if inner else D
    interior = [(x, y) for x, y in mask if px[x, y] == B]
    rows = sorted({y for _, y in interior})
    if len(rows) >= 3:  # the shade: the row above the lowest inner row, and the left edge low down
        band = rows[-2]
        left = min(x for x, _ in interior)
        for x, y in interior:
            if y == band or (y in rows[-3:-1] and x <= left + 1):
                px[x, y] = SH
    if len(rows) >= 2:  # the highlight, top right
        for x in (CX + 2, CX + 3, CX + 4):
            if px[x, rows[0]] == B:
                px[x, rows[0]] = HI
        if len(rows) >= 3 and px[CX + 5, rows[1]] == B:
            px[CX + 5, rows[1]] = HI
    for dx, dy in flecks:
        if px[CX + dx, GROUND + dy] == B:
            px[CX + dx, GROUND + dy] = HI
    if eyes:
        for ex in (CX - eyes_dx, CX + eyes_dx):
            for dy in eyes:
                px[ex, GROUND + dy] = D
    for dx, dy in drops:
        x, y = CX + dx, GROUND + dy
        for ox, oy in ((0, -1), (-1, 0), (1, 0), (0, 1)):
            px[x + ox, y + oy] = D
        px[x, y] = B
    return img


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("spec")
    parser.add_argument("--dir", required=True, help="where `from` strips are read and `out` is written")
    parser.add_argument("--preview")
    args = parser.parse_args()

    spec = common.load_json(args.spec)
    frames = []
    for entry in spec["frames"]:
        if "from" in entry:
            strip = Image.open(os.path.join(args.dir, entry["from"])).convert("RGBA")
            frames.append(common.frame_of(strip, entry["frame"]))
        else:
            frames.append(blob(entry["widths"], spec["colors"], entry.get("eyes"), entry.get("eyes_dx", 3),
                               entry.get("drops", ()), entry.get("flecks", ())))
    out = Image.new("RGBA", (common.FRAME_W * len(frames), common.FRAME_H), common.TRANSPARENT)
    for i, f in enumerate(frames):
        out.paste(f, (common.FRAME_W * i, 0))
    path = os.path.join(args.dir, spec["out"])
    out.save(path)
    print(f"{path}: {len(frames)} frames")
    if args.preview:
        tiles = [common.on_grass(f).crop((24, 14, 72, 44)) for f in frames]
        sheet = Image.new("RGBA", (48 * len(tiles), 30))
        for i, t in enumerate(tiles):
            sheet.paste(t, (48 * i, 0))
        sheet.resize((sheet.width * 6, sheet.height * 6), Image.NEAREST).save(args.preview)
        print(f"preview: {args.preview}")


if __name__ == "__main__":
    main()
