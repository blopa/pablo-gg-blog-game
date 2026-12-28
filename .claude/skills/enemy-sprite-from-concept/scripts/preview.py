#!/usr/bin/env python3
"""Show a monster's strips at a size a person can judge: every frame on grass, next to the goblin and skeleton.

    python3 -I preview.py DIR --prefix slime_ --out preview.png [--zoom 4] [--compare OLD_DIR]
           [--assets content/assets]

One row per animation, each frame cropped around the feet. The first two tiles of the first row are the
goblin and the skeleton at the same zoom, for scale. With --compare, every row is followed by the same strip
from OLD_DIR (before/after a change). Read the image with the Read tool and look at it: the scripts check the
rules, only eyes can tell whether it looks good.
"""
import argparse
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageDraw  # noqa: E402

import common  # noqa: E402

CROP = (14, 12, 94, 44)  # around the feet, wide enough for a lunge and its sparks: 80x32


def tiles_of(strip, count):
    return [common.on_grass(common.frame_of(strip, i)).crop(CROP) for i in range(count)]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dir")
    parser.add_argument("--prefix", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--zoom", type=int, default=4)
    parser.add_argument("--compare")
    parser.add_argument("--assets", default="content/assets")
    args = parser.parse_args()

    tw, th = CROP[2] - CROP[0], CROP[3] - CROP[1]
    rows = []
    refs = []
    for path in ("characters/goblin/spr_idle_strip8.png", "characters/skeleton/skeleton_idle_strip6.png"):
        full = os.path.join(args.assets, path)
        if os.path.exists(full):
            refs.append(tiles_of(Image.open(full).convert("RGBA"), 1)[0])
    for anim, (path, count) in common.strips_in(args.dir, args.prefix).items():
        rows.append((anim, refs + tiles_of(Image.open(path).convert("RGBA"), count)))
        refs = []
        if args.compare:
            old = common.strips_in(args.compare, args.prefix).get(anim)
            if old:
                rows.append((anim + " (before)", tiles_of(Image.open(old[0]).convert("RGBA"), old[1])))
    label_h = 10
    width = max(len(t) for _, t in rows) * (tw + 2)
    sheet = Image.new("RGBA", (width, len(rows) * (th + label_h + 2)), (40, 40, 40, 255))
    draw = ImageDraw.Draw(sheet)
    for r, (anim, tiles) in enumerate(rows):
        y = r * (th + label_h + 2)
        draw.text((2, y), anim, fill=(255, 255, 255, 255))
        for i, t in enumerate(tiles):
            sheet.paste(t, (i * (tw + 2), y + label_h))
    sheet = sheet.resize((sheet.width * args.zoom, sheet.height * args.zoom), Image.NEAREST)
    sheet.save(args.out)
    print(f"{args.out}: {sheet.width}x{sheet.height} (first row starts with the goblin and the skeleton for scale)")


if __name__ == "__main__":
    main()
