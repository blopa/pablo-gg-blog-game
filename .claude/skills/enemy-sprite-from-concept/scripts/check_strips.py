#!/usr/bin/env python3
"""Check a monster's strips against the game's art rules before they go into content/assets.

    python3 -I check_strips.py DIR --prefix slime_ [--assets content/assets]
           [--anims idle,walk,attack,hurt,death] [--resting idle,hurt,death]

Fails (exit 1) on:
- a missing animation, a bad file name, a strip that is not whole 96x64 frames;
- a color that is not in the pack (every opaque color must already exist in the other art), listed with counts;
- a half-transparent pixel (pack characters have none; generators and resizes make them);
- an empty frame, or art on the first or last column of a frame (it would bleed into the next frame);
- a resting frame (idle, hurt, death) whose lowest pixel is not on row 38 (the feet are at y=39), or any frame
  with art below row 39.
Warns on:
- a single-pixel dark dot inside the outline (a one-pixel eye: eyes are 1x2 here; mouths are dots too, so
  look at faces.py's report and decide);
- an idle frame whose body is not centred on x=48 (the game flips the frame around it for facing left).
It also prints the monster's size next to the goblin's and the skeleton's.
"""
import argparse
import os
import sys
from collections import Counter

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dir")
    parser.add_argument("--prefix", required=True)
    parser.add_argument("--assets", default="content/assets")
    parser.add_argument("--anims", default="idle,walk,attack,hurt,death")
    parser.add_argument("--resting", default="idle,hurt,death")
    args = parser.parse_args()

    failures, warnings = [], []
    strips = common.strips_in(args.dir, args.prefix)
    for anim in args.anims.split(","):
        if anim not in strips:
            failures.append(f"no {args.prefix}{anim}_strip<N>.png")

    pack = common.pack_colors(args.assets, exclude_dirs=[args.dir])
    used = Counter()
    resting = set(args.resting.split(","))
    for anim, (path, count) in strips.items():
        name = os.path.basename(path)
        strip = Image.open(path).convert("RGBA")
        if strip.height != common.FRAME_H or strip.width != count * common.FRAME_W:
            failures.append(f"{name}: {strip.width}x{strip.height}, expected {count * common.FRAME_W}x{common.FRAME_H} ({count} frames of 96x64)")
            continue
        soft = 0
        for r, g, b, a in common.pixels(strip):
            if a == 255:
                used[common.to_hex((r, g, b))] += 1
            elif a:
                soft += 1
        if soft:
            failures.append(f"{name}: {soft} half-transparent pixels")
        for i in range(count):
            frame = common.frame_of(strip, i)
            box = frame.getbbox()
            where = f"{name} frame {i}"
            if not box:
                failures.append(f"{where}: empty")
                continue
            if box[0] == 0 or box[2] == common.FRAME_W:
                failures.append(f"{where}: art touches the frame's edge {box}")
            lowest = box[3] - 1
            if anim in resting and lowest != common.GROUND_ROW:
                failures.append(f"{where}: lowest row {lowest}, a resting frame stands on row {common.GROUND_ROW}")
            if lowest > common.GROUND_ROW + 1:
                failures.append(f"{where}: art down to row {lowest}, below the feet")
            face = [(common.classify_face_group(g), g) for g in common.components(common.interior_dark(frame))]
            eyes = [g for kind, g in face if kind in ("eye", "diagonal")]
            for kind, group in face:
                if kind != "dot":
                    continue
                x, y = group[0]
                # A dot between and not above two proper eyes is a mouth.
                if len(eyes) >= 2 and min(p[0] for g in eyes for p in g) < x < max(p[0] for g in eyes for p in g) and y >= min(p[1] for g in eyes for p in g):
                    continue
                warnings.append(f"{where}: one-pixel dark dot at {group[0]}: eyes are 1x2 here (run faces.py)")
            if anim == "idle":
                filled = [(x, y) for y in range(common.FRAME_H) for x in range(common.FRAME_W) if frame.getpixel((x, y))[3]]
                main = common.components(filled)[0]
                xs = [x for x, _ in main]
                middle = (min(xs) + max(xs)) / 2
                if abs(middle - common.FEET_X) > 1.5:
                    warnings.append(f"{where}: body centred on x={middle}, not on the feet (48)")

    foreign = {c: n for c, n in used.items() if c not in pack}
    if foreign:
        failures.append("colors that are not in the pack: " + ", ".join(f"{c} ({n} px)" for c, n in sorted(foreign.items(), key=lambda kv: -kv[1])))
    print("colors used: " + ", ".join(f"{c} ({n})" for c, n in used.most_common()))

    sizes = []
    for label, path in (("goblin", "characters/goblin/spr_idle_strip8.png"), ("skeleton", "characters/skeleton/skeleton_idle_strip6.png")):
        full = os.path.join(args.assets, path)
        if os.path.exists(full):
            b = common.frame_of(Image.open(full).convert("RGBA"), 0).getbbox()
            sizes.append(f"{label} {b[2] - b[0]}x{b[3] - b[1]}")
    if "idle" in strips:
        b = common.frame_of(Image.open(strips["idle"][0]).convert("RGBA"), 0).getbbox()
        if b:
            sizes.append(f"this one {b[2] - b[0]}x{b[3] - b[1]}")
    print("idle sizes: " + ", ".join(sizes))

    for w in warnings:
        print("WARN " + w)
    for f in failures:
        print("FAIL " + f)
    print(f"\n{len(failures)} failures, {len(warnings)} warnings")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
