#!/usr/bin/env python3
"""Cut frames out of the recolored cells and lay them on the game's frame grid: one strip per animation.

    python3 -I build_strips.py mapped.png frames.json --out DIR [--preview strips_preview.png]

Writes DIR/<prefix><anim>_strip<N>.png: N frames of 96x64 side by side, which is what characters.json loads.

frames.json (see references/slime-example/frames.json; the // notes are for reading, JSON has none):

    {
      "prefix": "slime_",
      "anims": {
        "idle": {
          "rows": [19, 31],          // the band of cell rows this animation's frames live in (inclusive)
          "baseline": 30,            // the cell row the RESTING body stands on (its lowest row in frame 1)
          "frames": [[50, 66], [70, 86], ...],        // a frame = its column range in that band
          "order": [0, 1, 2, 3, 4, 3, 2, 1]           // optional: replay frames (ping-pong, reuse)
        },
        "attack": {
          "rows": [58, 75], "baseline": 73,
          "frames": [
            [50, 67],
            {"parts": [{"cols": [118, 156], "keep": "all", "left": 41}]},               // a dash: rear stays put
            {"parts": [{"cols": [118, 156], "keep": "all", "left": 41},
                       {"cols": [156, 171], "keep": "all", "follow": 0}]}               // sparks where they were
          ]
        }
      }
    }

How a part is placed:
- "keep": "main" (default) keeps only the biggest blob of the box (drops labels, "!" marks, stray dust);
  "all" keeps everything in the box (particles, trails).
- Horizontally the main blob is centred on the feet (x=48), or its left edge goes to "left" (a lunge that should
  grow forward, not from its middle; the game flips the frame around x=48 for facing left).
- Vertically the main blob keeps its height above the band's baseline: a hop stays in the air, a resting frame
  stands with its lowest row on y=38.
- "follow": i places the part with the same offset as part i, so things keep their position relative to it.
- "rows" on a frame or part overrides the band.
- "baseline" on a part overrides the band's baseline, for a frame the generator drew one row higher or lower than the
  others (a squashed hurt frame): the part's lowest row then counts as standing on that cell row.
"""
import argparse
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

import common  # noqa: E402


def cut(cells, rows, cols, keep):
    """The box (inclusive), with only its biggest blob when keep == 'main'. Returns image and main blob info."""
    r0, r1 = rows
    c0, c1 = cols
    box = cells.crop((c0, r0, c1 + 1, r1 + 1))
    px = box.load()
    filled = [(x, y) for y in range(box.height) for x in range(box.width) if px[x, y][3]]
    if not filled:
        raise SystemExit(f"nothing in rows {rows} cols {cols}")
    groups = common.components(filled)
    main = groups[0]
    if keep == "main":
        keep_set = set(main)
        for x, y in filled:
            if (x, y) not in keep_set:
                px[x, y] = common.TRANSPARENT
    xs, ys = [x for x, _ in main], [y for _, y in main]
    return box, {"minx": min(xs), "maxx": max(xs), "bottom": max(ys)}


def place_frame(cells, anim, entry):
    parts = entry["parts"] if isinstance(entry, dict) and "parts" in entry else [entry]
    frame = Image.new("RGBA", (common.FRAME_W, common.FRAME_H), common.TRANSPARENT)
    placed = []
    for part in parts:
        if isinstance(part, list):
            part = {"cols": part}
        rows = part.get("rows", anim["rows"])
        box, main = cut(cells, rows, part["cols"], part.get("keep", "main"))
        if "follow" in part:
            ref = placed[part["follow"]]
            dx = ref["dx"] + (part["cols"][0] - ref["c0"])
            dy = ref["dy"] + (rows[0] - ref["r0"])
        else:
            lift = part.get("baseline", anim["baseline"]) - (rows[0] + main["bottom"])
            dy = common.GROUND_ROW - main["bottom"] - lift
            if "left" in part:
                dx = part["left"] - main["minx"]
            else:
                # +0.01 so a centre on .5 rounds the same way every time (Python rounds .5 to even).
                dx = common.FEET_X - int(round((main["minx"] + main["maxx"]) / 2 + 0.01))
        src = box.load()
        dst = frame.load()
        for y in range(box.height):
            for x in range(box.width):
                if src[x, y][3]:
                    fx, fy = dx + x, dy + y
                    if not (0 <= fx < common.FRAME_W and 0 <= fy < common.FRAME_H):
                        raise SystemExit(f"cols {part['cols']}: a pixel lands outside the 96x64 frame at ({fx}, {fy})")
                    dst[fx, fy] = src[x, y]
        placed.append({"dx": dx, "dy": dy, "c0": part["cols"][0], "r0": rows[0]})
    return frame


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mapped")
    parser.add_argument("frames")
    parser.add_argument("--out", required=True)
    parser.add_argument("--preview")
    args = parser.parse_args()

    spec = common.load_json(args.frames)
    cells = Image.open(args.mapped).convert("RGBA")
    os.makedirs(args.out, exist_ok=True)
    strips = []
    for name, anim in spec["anims"].items():
        frames = [place_frame(cells, anim, entry) for entry in anim["frames"]]
        order = anim.get("order", list(range(len(frames))))
        strip = Image.new("RGBA", (common.FRAME_W * len(order), common.FRAME_H), common.TRANSPARENT)
        for i, index in enumerate(order):
            strip.paste(frames[index], (common.FRAME_W * i, 0))
        path = os.path.join(args.out, f"{spec['prefix']}{name}_strip{len(order)}.png")
        strip.save(path)
        boxes = [common.frame_of(strip, i).getbbox() for i in range(len(order))]
        print(f"{path}: {len(order)} frames, boxes {boxes}")
        strips.append(strip)

    if args.preview:
        rows = [common.on_grass(s).crop((0, 14, s.width, 46)) for s in strips]
        width = max(r.width for r in rows)
        sheet = Image.new("RGBA", (width, 32 * len(rows)), (60, 60, 70, 255))
        for i, r in enumerate(rows):
            sheet.paste(r, (0, 32 * i))
        px = sheet.load()
        for i, r in enumerate(rows):
            for f in range(0, r.width, common.FRAME_W):
                px[f, 32 * i] = (255, 0, 255, 255)
                px[f + common.FEET_X, 32 * i + common.FEET_Y - 14] = (255, 0, 255, 255)
        sheet.resize((width * 3, sheet.height * 3), Image.NEAREST).save(args.preview)
        print(f"preview (magenta dot = feet): {args.preview}")


if __name__ == "__main__":
    main()
