import { describe, expect, it } from "vitest";
import { dropAt, dropCount } from "@/lib/rain";

const rules = { speed: 330, slant: 0.2 };
const view = { x: 100, y: 50, width: 400, height: 240 };
const life = (88 / 330) * 1000 + 170;

describe("the rain", () => {
  it("has as many drops as the level and the size of the view ask for", () => {
    const base = { width: 400, height: 200 };
    expect(dropCount({ drops: 100 }, 1, base, base)).toBe(100);
    expect(dropCount({ drops: 100 }, 0.5, base, base)).toBe(50);
    expect(dropCount({ drops: 100 }, 1, { width: 800, height: 400 }, base)).toBe(400);
    expect(dropCount({ drops: 100 }, 0, base, base)).toBe(0);
  });

  it("lets a drop fall down and sideways to a spot, splash there, and start again somewhere else", () => {
    const spots = new Set<string>();
    let before = dropAt(3, 0, view, rules);
    for (let time = 4; time < life * 6; time += 4) {
      const now = dropAt(3, time, view, rules);
      if (now.splash === undefined && before.splash === undefined) {
        expect(now.y).toBeGreaterThanOrEqual(before.y);
        expect(now.x).toBeGreaterThanOrEqual(before.x);
      } else if (now.splash !== undefined) {
        spots.add(`${now.x},${now.y}`);
        // It splashes where it came down.
        if (before.splash === undefined) expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(4);
        else expect(now.splash).toBeGreaterThan(before.splash);
        expect(now.splash).toBeLessThan(1);
      }
      before = now;
    }
    expect(spots.size).toBeGreaterThanOrEqual(5);
  });

  it("lands in view, in whole pixels, all over it", () => {
    const quarters = new Set<number>();
    for (let index = 0; index < 200; index++) {
      for (let time = 0; time < life; time += 40) {
        const { x, y, splash } = dropAt(index, time, view, rules);
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        if (splash === undefined) continue;
        expect(x).toBeGreaterThanOrEqual(view.x);
        expect(x).toBeLessThanOrEqual(view.x + view.width);
        expect(y).toBeGreaterThanOrEqual(view.y);
        expect(y).toBeLessThanOrEqual(view.y + view.height);
        quarters.add(Number(x > view.x + view.width / 2) * 2 + Number(y > view.y + view.height / 2));
      }
    }
    expect(quarters.size).toBe(4);
  });

  it("belongs to the world: a view that moves does not drag the drops along", () => {
    let stayed = 0;
    for (let index = 0; index < 100; index++) {
      const here = dropAt(index, 500, view, rules);
      const there = dropAt(index, 500, { ...view, x: view.x + 7, y: view.y + 3 }, rules);
      if (here.x === there.x && here.y === there.y) stayed++;
    }
    // Only those over the edge come back in on the other side.
    expect(stayed).toBeGreaterThan(90);
  });
});
