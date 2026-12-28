#!/usr/bin/env python3
"""Recolor the sampled cells into pack colors, by role, and list every blob with its cell coordinates.

    python3 -I classify.py cells.png anchors.json --out mapped.png --preview mapped_preview.png
           [--assets content/assets]

anchors.json (see references/slime-example/anchors.json; the // notes below are for reading, JSON has none):

    {
      "background": {"rule": "green", "ratio": 1.2, "min": 50},     // or {"rule": "colors", "colors": [...], "tolerance": 40}
      "blank": [[0, 0, 238, 19], [0, 0, 44, 118]],                // c0, r0, c1, r1 boxes to wipe: titles, row labels
      "anchors": [
        ["#22061c", "#181425", "outline and eyes"],              // generator color -> pack color, and its role
        ["#0c56ad", "#124e89", "shade"], ...
      ]
    }

Every non-background cell takes the pack color of its nearest anchor (nearest in the generator's colors, which
is why the anchors list the generator's colors and not the pack's). So: one anchor per tone the generator used,
including tinted variants (a purple "hurt" body is just another anchor to the body color). Every target must be
a color the pack already has; the script refuses targets it cannot find in `--assets`.

Output: mapped.png (RGBA, one pixel per cell, transparent background), a zoomed preview on grey with a magenta
line every 10 cells, and the blobs (8-connected) with their boxes: those boxes are what frames.json points at.
"""
import argparse
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageDraw  # noqa: E402

import common  # noqa: E402


def background_test(spec):
    rule = (spec or {}).get("rule", "green")
    if rule == "green":
        ratio, minimum = spec.get("ratio", 1.2), spec.get("min", 50)
        return lambda rgb: common.is_green_background(rgb, ratio, minimum)
    if rule == "colors":
        colors = [common.to_rgb(c) for c in spec["colors"]]
        tolerance = spec.get("tolerance", 40)
        return lambda rgb: any(sum((a - b) ** 2 for a, b in zip(rgb, c)) ** 0.5 <= tolerance for c in colors)
    raise SystemExit(f"unknown background rule {rule!r}: use green or colors")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cells")
    parser.add_argument("anchors")
    parser.add_argument("--out", required=True)
    parser.add_argument("--preview")
    parser.add_argument("--zoom", type=int, default=5)
    parser.add_argument("--assets", default="content/assets")
    parser.add_argument("--min-blob", type=int, default=1, help="hide blobs smaller than this in the listing")
    args = parser.parse_args()

    spec = common.load_json(args.anchors)
    anchors = [(common.to_rgb(src), dst, role) for src, dst, *rest in spec["anchors"] for role in [rest[0] if rest else ""]]
    if os.path.isdir(args.assets):
        pack = common.pack_colors(args.assets)
        missing = sorted({dst.lower() for _, dst, _ in anchors if dst.lower() not in pack})
        if missing:
            raise SystemExit(f"these targets are not colors of the pack: {', '.join(missing)} (see content/assets/PALETTE.md)")
    is_background = background_test(spec.get("background"))

    cells = Image.open(args.cells).convert("RGB")
    w, h = cells.size
    src = cells.load()
    out = Image.new("RGBA", (w, h), common.TRANSPARENT)
    dst = out.load()
    used = {}
    for y in range(h):
        for x in range(w):
            rgb = src[x, y]
            if is_background(rgb):
                continue
            best = min(anchors, key=lambda a: sum((p - q) ** 2 for p, q in zip(rgb, a[0])))
            dst[x, y] = common.to_rgba(best[1])
            used[best[2] or best[1]] = used.get(best[2] or best[1], 0) + 1
    for c0, r0, c1, r1 in spec.get("blank", []):
        for y in range(max(0, r0), min(h, r1 + 1)):
            for x in range(max(0, c0), min(w, c1 + 1)):
                dst[x, y] = common.TRANSPARENT
    out.save(args.out)
    print(f"{args.out}: {w}x{h}; cells per role: " + ", ".join(f"{k} {v}" for k, v in sorted(used.items(), key=lambda kv: -kv[1])))

    blobs = common.components([(x, y) for y in range(h) for x in range(w) if dst[x, y][3]])
    blobs.sort(key=lambda g: (min(y for _, y in g), min(x for x, _ in g)))
    print("blobs (c0-c1 = columns, r0-r1 = rows, inclusive):")
    for g in blobs:
        if len(g) < args.min_blob:
            continue
        xs, ys = [x for x, _ in g], [y for _, y in g]
        print(f"  rows {min(ys):3}-{max(ys):3}  cols {min(xs):3}-{max(xs):3}  {len(g):4} cells")

    if args.preview:
        z = args.zoom
        pv = Image.new("RGBA", (w, h), (110, 110, 120, 255))
        pv.alpha_composite(out)
        pv = pv.resize((w * z, h * z), Image.NEAREST)
        draw = ImageDraw.Draw(pv)
        for x in range(0, w, 10):
            draw.line([(x * z, 0), (x * z, h * z)], fill=(255, 0, 255, 255))
            draw.text((x * z + 2, 1), str(x), fill=(255, 255, 255, 255))
        for y in range(0, h, 10):
            draw.line([(0, y * z), (w * z, y * z)], fill=(255, 0, 255, 255))
            draw.text((2, y * z + 2), str(y), fill=(255, 255, 255, 255))
        pv.save(args.preview)
        print(f"preview: {args.preview}")


if __name__ == "__main__":
    main()
