import { describe, expect, it } from "vitest";
import { SAFE_ENEMY_DISTANCE, SafeSpotTracker, isSafeSpot } from "@/lib/safe-spot";

const open = () => false;

describe("isSafeSpot", () => {
  it("is safe on open ground with nobody near", () => {
    expect(isSafeSpot({ x: 50, y: 50 }, { blocked: open, enemies: [{ x: 200, y: 200 }] })).toBe(true);
  });

  it("is not safe inside a wall", () => {
    expect(isSafeSpot({ x: 50, y: 50 }, { blocked: (p) => p.x === 50, enemies: [] })).toBe(false);
  });

  it("is not safe on top of an enemy, or close enough that the load starts mid-swing", () => {
    expect(isSafeSpot({ x: 50, y: 50 }, { blocked: open, enemies: [{ x: 50, y: 50 }] })).toBe(false);
    expect(isSafeSpot({ x: 50, y: 50 }, { blocked: open, enemies: [{ x: 50 + SAFE_ENEMY_DISTANCE, y: 50 }] })).toBe(false);
    expect(isSafeSpot({ x: 50, y: 50 }, { blocked: open, enemies: [{ x: 50 + SAFE_ENEMY_DISTANCE + 1, y: 50 }] })).toBe(true);
  });

  it("respects a custom distance", () => {
    expect(isSafeSpot({ x: 0, y: 0 }, { blocked: open, enemies: [{ x: 10, y: 0 }], distance: 5 })).toBe(true);
  });

  it("is not safe at a point that is not a point", () => {
    expect(isSafeSpot({ x: Number.NaN, y: 1 }, { blocked: open, enemies: [] })).toBe(false);
    expect(isSafeSpot({ x: 1, y: Number.POSITIVE_INFINITY }, { blocked: open, enemies: [] })).toBe(false);
  });
});

describe("isSafeSpot in a room whose gates shut", () => {
  const options = { blocked: () => false, enemies: [], traps: [{ x: 100, y: 100, width: 50, height: 50 }] };

  it("is never safe inside, not even on the first step in, and is at the door", () => {
    expect(isSafeSpot({ x: 120, y: 120 }, options)).toBe(false);
    expect(isSafeSpot({ x: 120, y: 149.9 }, options)).toBe(false);
    expect(isSafeSpot({ x: 120, y: 150 }, options)).toBe(true);
  });
});

describe("SafeSpotTracker", () => {
  it("starts at the spawn", () => {
    expect(new SafeSpotTracker({ x: 5, y: 6 }).get()).toEqual({ x: 5, y: 6 });
  });

  it("follows the hero while it is safe and holds the last safe spot when it is not", () => {
    const tracker = new SafeSpotTracker({ x: 0, y: 0 });
    tracker.update({ x: 10, y: 10 }, true);
    tracker.update({ x: 20, y: 20 }, false);
    tracker.update({ x: 30, y: 30 }, false);
    expect(tracker.get()).toEqual({ x: 10, y: 10 });
    tracker.update({ x: 40, y: 40 }, true);
    expect(tracker.get()).toEqual({ x: 40, y: 40 });
  });

  it("can be put somewhere on purpose, and hands out copies", () => {
    const tracker = new SafeSpotTracker({ x: 0, y: 0 });
    tracker.reset({ x: 7, y: 8 });
    const spot = tracker.get();
    spot.x = 99;
    expect(tracker.get()).toEqual({ x: 7, y: 8 });
  });
});
