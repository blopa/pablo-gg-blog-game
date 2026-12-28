import { describe, expect, it } from "vitest";
import { Mask } from "@/lib/mapgen/mask";
import { createRng } from "@/lib/mapgen/random";

describe("Mask basics", () => {
  it("builds from rows of text and prints them back", () => {
    const mask = Mask.fromRows([".#.", "#x#", " .#"]);
    expect(mask.width).toBe(3);
    expect(mask.height).toBe(3);
    expect(mask.toRows()).toEqual([".#.", "#.#", "..#"]);
    expect(mask.count()).toBe(4);
  });

  it("handles an empty row list", () => {
    const empty = Mask.fromRows([]);
    expect(empty.width).toBe(0);
    expect(empty.height).toBe(0);
    expect(empty.count()).toBe(0);
    expect(empty.toRows()).toEqual([]);
    expect(empty.list()).toEqual([]);
  });

  it("refuses rows of unequal length", () => {
    expect(() => Mask.fromRows(["##", "###"])).toThrow(/Row 1 is 3 cells long/);
  });

  it("returns outside for cells beyond the grid and ignores out-of-bounds set", () => {
    const closed = new Mask(3, 2);
    expect(closed.get(-1, 0)).toBe(false);
    expect(closed.get(3, 0)).toBe(false);
    expect(closed.get(0, 2)).toBe(false);
    closed.set(-1, 0).set(3, 1).set(1, 5);
    expect(closed.count()).toBe(0);

    const open = new Mask(3, 2, true);
    expect(open.get(-1, 0)).toBe(true);
    expect(open.get(0, 0)).toBe(false);
    open.set(1, 1).set(1, 1, false);
    expect(open.get(1, 1)).toBe(false);
  });

  it("clones independently and visits set cells in row-major order", () => {
    const mask = Mask.fromRows([".#.", "#.#"]);
    const copy = mask.clone(true);
    copy.set(0, 0);
    expect(mask.get(0, 0)).toBe(false);
    expect(copy.outside).toBe(true);
    expect(mask.list()).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 2, y: 1 },
    ]);
  });

  it("fills and clears all cells", () => {
    const mask = new Mask(3, 2).fill();
    expect(mask.count()).toBe(6);
    mask.fill(false);
    expect(mask.count()).toBe(0);
  });
});

describe("Mask shapes", () => {
  it("draws and carves rectangles clipped to bounds", () => {
    const mask = new Mask(5, 4).rect({ x: -1, y: 1, width: 3, height: 2 });
    expect(mask.toRows()).toEqual([".....", "##...", "##...", "....."]);
    mask.rect({ x: 0, y: 1, width: 1, height: 2 }, false);
    expect(mask.toRows()).toEqual([".....", ".#...", ".#...", "....."]);
    mask.rect({ x: 0, y: 0, width: 0, height: 4 });
    expect(mask.count()).toBe(2);
  });

  it("cuts corners of a rectangle in octagon", () => {
    const cut1 = new Mask(5, 5).octagon({ x: 0, y: 0, width: 5, height: 5 }, 1);
    expect(cut1.toRows()).toEqual([".###.", "#####", "#####", "#####", ".###."]);

    const cut2 = new Mask(5, 5).octagon({ x: 0, y: 0, width: 5, height: 5 }, 2);
    expect(cut2.toRows()).toEqual(["..#..", ".###.", "#####", ".###.", "..#.."]);

    const cut0 = new Mask(3, 3).octagon({ x: 0, y: 0, width: 3, height: 3 }, 0);
    expect(cut0.toRows()).toEqual(["###", "###", "###"]);
  });

  it("draws a symmetric ellipse and handles zero radius", () => {
    const mask = new Mask(7, 5).ellipse(3, 2, 2, 1);
    expect(mask.get(3, 2)).toBe(true);
    expect(mask.get(1, 2)).toBe(true);
    expect(mask.get(5, 2)).toBe(true);
    expect(mask.get(3, 1)).toBe(true);
    expect(mask.get(3, 3)).toBe(true);
    expect(mask.get(1, 1)).toBe(false);
    expect(mask.get(5, 3)).toBe(false);

    const zero = new Mask(5, 5).ellipse(2, 2, 0, 2);
    expect(zero.count()).toBe(0);
  });

  it("strokes segments with thickness and tolerates empty or repeated points", () => {
    const empty = new Mask(4, 4).stroke([]);
    expect(empty.count()).toBe(0);

    const single = new Mask(4, 4).stroke([[1, 1]], 2);
    expect(single.toRows()).toEqual(["....", ".##.", ".##.", "...."]);

    const line = new Mask(5, 5).stroke([[0, 0], [0, 0], [4, 4]], 1);
    expect(line.toRows()).toEqual(["#....", ".#...", "..#..", "...#.", "....#"]);

    line.stroke([[1, 1], [3, 3]], 1, false);
    expect(line.toRows()).toEqual(["#....", ".....", ".....", ".....", "....#"]);
  });
});

describe("Mask set operations and morphology", () => {
  it("combines masks with union, subtract and intersect", () => {
    const a = Mask.fromRows(["##.", "##.", "..."]);
    const b = Mask.fromRows(["...", ".##", ".##"]);

    expect(a.clone().union(b).toRows()).toEqual(["##.", "###", ".##"]);
    expect(a.clone().subtract(b).toRows()).toEqual(["##.", "#..", "..."]);
    expect(a.clone().intersect(b).toRows()).toEqual(["...", ".#.", "..."]);
  });

  it("inverts cells and outside without mutating the original", () => {
    const mask = Mask.fromRows(["#.", ".."], false);
    const inv = mask.invert();
    expect(inv.outside).toBe(true);
    expect(inv.toRows()).toEqual([".#", "##"]);
    expect(mask.outside).toBe(false);
    expect(mask.get(0, 0)).toBe(true);
  });

  it("grows set cells by a square radius", () => {
    const dot = Mask.fromRows([".....", ".....", "..#..", ".....", "....."]);
    expect(dot.grow(1).toRows()).toEqual([".....", ".###.", ".###.", ".###.", "....."]);
    expect(dot.grow(2).count()).toBe(25);
  });

  it("shrinks an interior shape by removing cells near unset neighbours", () => {
    const box = Mask.fromRows([".....", ".###.", ".###.", ".###.", "....."]);
    expect(box.shrink(1).toRows()).toEqual([".....", ".....", "..#..", ".....", "....."]);
  });

  // shrink delegates to invert().grow(by).invert(), but grow only iterates interior cells and ignores
  // outside = true, so cells on the map border are not eroded even when outside is false.
  it("shrinks border cells when outside is false", () => {
    const full = Mask.fromRows(["###", "###", "###"], false);
    expect(full.shrink(1).toRows()).toEqual(["...", ".#.", "..."]);
  });
});

describe("Mask neighbours, flood, roughen and settle", () => {
  it("counts four-connected sides respecting outside", () => {
    const closed = Mask.fromRows(["###", "###", "###"], false);
    expect(closed.sides(1, 1)).toBe(4);
    expect(closed.sides(0, 0)).toBe(2);

    const open = Mask.fromRows(["###", "###", "###"], true);
    expect(open.sides(0, 0)).toBe(4);
  });

  it("floods only four-connected cells from a set start", () => {
    const mask = Mask.fromRows(["##...", "##...", "..##.", "..##."]);
    expect(mask.flood({ x: 0, y: 0 }).toRows()).toEqual(["##...", "##...", ".....", "....."]);
    expect(mask.flood({ x: 2, y: 2 }).toRows()).toEqual([".....", ".....", "..##.", "..##."]);
    expect(mask.flood({ x: 4, y: 0 }).count()).toBe(0);
    expect(mask.flood({ x: -1, y: 0 }).count()).toBe(0);
  });

  it("roughens edges deterministically while keeping the border untouched", () => {
    const start = new Mask(10, 10).octagon({ x: 1, y: 1, width: 8, height: 8 }, 2);
    const a = start.clone().roughen(createRng("rough"), 0.5, 2);
    const b = start.clone().roughen(createRng("rough"), 0.5, 2);
    expect(a.toRows()).toEqual(b.toRows());
    expect(a.toRows()).not.toEqual(start.toRows());

    // Border cells stay clear and amount 0 or rounds 0 makes no change.
    for (let x = 0; x < 10; x++) {
      expect(a.get(x, 0)).toBe(false);
      expect(a.get(x, 9)).toBe(false);
    }
    expect(start.clone().roughen(createRng("rough"), 0, 3).toRows()).toEqual(start.toRows());
    expect(start.clone().roughen(createRng("rough"), 1, 0).toRows()).toEqual(start.toRows());
  });

  it("settles thin strips and diagonal touches by growing or carving", () => {
    const thin = Mask.fromRows([".....", ".###.", ".....", "....."]);
    const grown = thin.clone().settle();
    expect(grown.count()).toBeGreaterThanOrEqual(6);
    grown.each((x, y) => {
      expect(grown.get(x - 1, y) || grown.get(x + 1, y)).toBe(true);
      expect(grown.get(x, y - 1) || grown.get(x, y + 1)).toBe(true);
    });

    const carved = thin.clone().settle({ carve: true });
    expect(carved.count()).toBe(0);

    const corners = Mask.fromRows(["##..", "##..", "..##", "..##"]);
    const joined = corners.clone().settle();
    expect(joined.get(2, 1) || joined.get(1, 2)).toBe(true);

    const split = corners.clone().settle({ carve: true });
    expect(split.get(1, 1) && split.get(2, 2) && !split.get(2, 1) && !split.get(1, 2)).toBe(false);
  });

  it("closes vertical gaps up to gap rows and leaves wider gaps open", () => {
    const smallGap = Mask.fromRows(["##", "##", "..", "..", "##", "##"]);
    expect(smallGap.clone().settle({ gap: 2 }).toRows()).toEqual(["##", "##", "##", "##", "##", "##"]);
    expect(smallGap.clone().settle({ gap: 1 }).toRows()).toEqual(["##", "##", "..", "..", "##", "##"]);
  });

  it("leaves a valid block unchanged and finishes on a 1x1 mask", () => {
    const block = Mask.fromRows(["....", ".##.", ".##.", "...."]);
    expect(block.clone().settle().toRows()).toEqual(block.toRows());
    expect(Mask.fromRows(["#"]).settle().toRows()).toEqual(["#"]);
  });
});
