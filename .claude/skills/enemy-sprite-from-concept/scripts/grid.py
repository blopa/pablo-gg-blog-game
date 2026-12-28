#!/usr/bin/env python3
"""Measure the hidden pixel grid of an AI "pixel art" image.

Generators draw a small image and upscale it (Gemini drew the slime at 240x120 and scaled it 12x), then blur
it with JPEG. Every edge of the art lies on that grid, so the luminance edges summed per column (and per row)
repeat with the grid's pitch. Step 1 scans pitches for how strongly the edges line up.

Edges every 12px also line up every 6px, and text labels or JPEG blocks can make the half pitch score higher
than the real one. So step 2 decides between a pitch and its multiples by looking at the cells themselves: at
the real pitch (or a finer one) the four quadrants of a cell are one art pixel and agree; at a bigger pitch they
often disagree. The suggestion is the largest pitch whose cells still agree.

    python3 -I grid.py concept.jpg [--min 6 --max 24]

Prints a suggested `--pitch --ox --oy` for sample.py. Check it in sample.py's preview anyway: crisp blocks
mean right, doubled or smeared pixels mean wrong.
"""
import argparse
import math
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageChops, ImageStat  # noqa: E402

import common  # noqa: E402


def edge_profiles(gray):
    w, h = gray.size
    # Column x of dx is the edge between pixel x and x+1, so a cell boundary there means a cell starts at x+1.
    dx = ImageChops.difference(gray.crop((1, 0, w, h)), gray.crop((0, 0, w - 1, h))).convert("F")
    dy = ImageChops.difference(gray.crop((0, 1, w, h)), gray.crop((0, 0, w, h - 1))).convert("F")
    return common.pixels(dx.resize((w - 1, 1), Image.BOX)), common.pixels(dy.resize((1, h - 1), Image.BOX))


def coherence(profile, pitch):
    """How well the edges line up with a pitch (0..1), and where: the cell start, in image pixels."""
    total = sum(profile) or 1.0
    k = 2 * math.pi / pitch
    c = s = 0.0
    for x, v in enumerate(profile):
        if v:
            c += v * math.cos(k * x)
            s += v * math.sin(k * x)
    edge = (math.atan2(s, c) / k) % pitch
    return math.hypot(c, s) / total, (edge + 1) % pitch


def split_rate(image, pitch, ox, oy, threshold=24, samples=1500):
    """How often the four quadrants of a cell have clearly different colors (0..1).

    At the real pitch, or any finer one, a cell is one art pixel and its quadrants agree. At a pitch bigger than
    the real one a cell spans several art pixels and they often disagree. Each quadrant is read in its middle
    (40% of its size), which keeps JPEG ringing at the art's edges out of it."""
    w, h = image.size
    cols, rows = int((w - ox) // pitch), int((h - oy) // pitch)
    if cols < 2 or rows < 2:
        return 1.0
    stride = max(1, int(cols * rows / samples))
    q = pitch / 2
    half = max(0.5, q * 0.2)
    split = total = 0
    for n in range(0, cols * rows, stride):
        i, j = n % cols, n // cols
        x0, y0 = ox + pitch * i, oy + pitch * j
        means = []
        for a in (0, 1):
            for b in (0, 1):
                cx, cy = x0 + q * (a + 0.5), y0 + q * (b + 0.5)
                box = (int(cx - half), int(cy - half), max(int(cx - half) + 1, int(math.ceil(cx + half))), max(int(cy - half) + 1, int(math.ceil(cy + half))))
                means.append(ImageStat.Stat(image.crop(box)).mean)
        spread = max(max(m[c] for m in means) - min(m[c] for m in means) for c in range(3))
        total += 1
        if spread > threshold:
            split += 1
    return split / total if total else 1.0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("image")
    parser.add_argument("--min", type=float, default=6.0, help="smallest pitch to try, in image pixels")
    parser.add_argument("--max", type=float, default=24.0, help="largest pitch to try")
    parser.add_argument("--step", type=float, default=0.01)
    args = parser.parse_args()

    image = Image.open(args.image).convert("RGB")
    gray = image.convert("L")
    w, h = image.size
    px, py = edge_profiles(gray)
    print(f"{args.image}: {w}x{h}")

    scored = []
    pitch = args.min
    while pitch <= args.max + 1e-9:
        sx, ox = coherence(px, pitch)
        sy, oy = coherence(py, pitch)
        scored.append(((sx + sy) / 2, round(pitch, 2), ox, oy))
        pitch += args.step
    scored.sort(reverse=True)
    print("edge scan, best: " + ", ".join(f"{p:.2f} ({s:.2f})" for s, p, _, _ in scored[:5]))

    # Candidates: the best distinct pitches and their whole multiples, each refined to its own best nearby pitch.
    by_pitch = {p: (s, ox, oy) for s, p, ox, oy in scored}
    seeds = []
    for s, p, _, _ in scored:
        if all(abs(p - q) > 0.5 for q in seeds):
            seeds.append(p)
        if len(seeds) == 4:
            break
    candidates = set()
    for p in seeds:
        for k in (1, 2, 3, 4):
            target = p * k
            if target <= args.max + 1e-9:
                near = [q for q in by_pitch if abs(q - target) <= 0.05 * k]
                candidates.add(max(near, key=lambda q: by_pitch[q][0]) if near else round(target, 2))
    rows = []
    for p in sorted(candidates):
        s, ox, oy = by_pitch.get(p) or (coherence(px, p)[0], coherence(px, p)[1], coherence(py, p)[1])
        rows.append((p, s, ox, oy, split_rate(image, p, ox, oy)))
    cleanest = min(r[4] for r in rows)
    print("\ncandidate   edge score   split cells (lower = one art pixel per cell)")
    for p, s, _, _, f in rows:
        print(f"  {p:6.2f}       {s:.2f}          {100 * f:5.1f}%")
    flat = [r for r in rows if r[4] <= 2.5 * cleanest + 0.01]
    p, s, ox, oy, f = max(flat, key=lambda r: r[0])
    cols, rows_n = int((w - ox) // p), int((h - oy) // p)
    print(f"\nsuggested: --pitch {p} --ox {ox:.1f} --oy {oy:.1f}   ({cols}x{rows_n} art pixels)")
    if s < 0.2:
        print("warning: weak grid (edge score under 0.2). The image may not be on a pixel grid at all: look at it first.")


if __name__ == "__main__":
    main()
