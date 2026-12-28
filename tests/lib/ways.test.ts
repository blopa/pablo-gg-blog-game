import { describe, expect, it } from "vitest";
import { TILE } from "@/lib/config";
import { cellAt, isClear, wayFrom, waysTo } from "@/lib/ways";

/** A room drawn with letters: # is solid. Outside of it everything is. */
const room = (rows: string[]) => ({ x, y }: { x: number; y: number }) => (rows[y]?.[x] ?? "#") === "#";
const at = (x: number, y: number) => ({ x: x * TILE + 8, y: y * TILE + 11 });

const wall = room(["........", "...#....", "...#....", "...#....", "........"]);

describe("cellAt", () => {
  it("goes by the box at the feet, so standing on the bottom edge of a cell is still being in it", () => {
    expect(cellAt({ x: 8, y: 16 })).toEqual({ x: 0, y: 0 });
    expect(cellAt({ x: 17, y: 20 })).toEqual({ x: 1, y: 1 });
  });
});

describe("isClear", () => {
  it("is clear over open floor and shut through a wall, both ways", () => {
    expect(isClear(at(0, 0), at(7, 0), wall)).toBe(true);
    expect(isClear(at(1, 2), at(5, 2), wall)).toBe(false);
    expect(isClear(at(5, 2), at(1, 2), wall)).toBe(false);
  });

  it("minds how wide a body is, not only its middle", () => {
    const post = room(["......", "..#...", "......"]);
    expect(isClear({ x: 8, y: 17 }, { x: 88, y: 17 }, post)).toBe(false);
    expect(isClear({ x: 8, y: 14 }, { x: 88, y: 14 }, post)).toBe(true);
  });

  it("minds the size of this body: what a small one passes, a wide one may not", () => {
    const post = room(["......", "..#...", "......"]);
    const [from, to] = [{ x: 28, y: 0 + 40 }, { x: 28, y: 10 }];
    expect(isClear(from, to, post, { width: 6, height: 6 })).toBe(true);
    expect(isClear(from, to, post, { width: 14, height: 6 })).toBe(false);
  });

  it("lets go of whoever a hit pushed against something", () => {
    // Touching the wall on the right, and the hero is on the left.
    expect(isClear({ x: 3 * TILE - 3, y: 2 * TILE + 11 }, at(0, 2), wall)).toBe(true);
  });
});

describe("waysTo and wayFrom", () => {
  it("leads round the wall, step by step, to the hero", () => {
    const hero = at(5, 2);
    const ways = waysTo(hero, wall);
    let feet = at(1, 2);
    for (let step = 0; step < 400 && Math.hypot(feet.x - hero.x, feet.y - hero.y) > TILE; step++) {
      const way = wayFrom(ways, feet)!;
      expect(way).not.toBeNull();
      feet = { x: feet.x + way.x * 2, y: feet.y + way.y * 2 };
      expect(wall(cellAt(feet)), `walked into the wall at ${feet.x},${feet.y}`).toBe(false);
    }
    expect(Math.hypot(feet.x - hero.x, feet.y - hero.y)).toBeLessThanOrEqual(TILE);
  });

  it("does not cut the corner of something solid", () => {
    const corner = room([".#", ".."]);
    expect(wayFrom(waysTo(at(1, 1), corner), at(0, 0))).toEqual({ x: 0, y: 1 });
  });

  it("has no way out of a closed room, nor from further than it looks", () => {
    const shut = room(["..#..", "..#.."]);
    expect(wayFrom(waysTo(at(4, 0), shut), at(0, 0))).toBeNull();
    const hall = room([".".repeat(30)]);
    expect(wayFrom(waysTo(at(0, 0), hall, 5), at(20, 0))).toBeNull();
  });
});
