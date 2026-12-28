import { describe, expect, it } from "vitest";
import { SHOT_HEIGHT, SHOT_LIFE_MS, SHOT_SIZE, enemyShot, flyShots, returnShot, shotRect } from "@/lib/projectiles";

const open = { blocked: () => false };

describe("enemyShot", () => {
  it("builds an enemy projectile from a shot spec and copies the origin", () => {
    const from = { x: 10, y: 20 };
    const shot = enemyShot(7, from, { dir: { x: 0.6, y: 0.8 }, speed: 100, damage: 2 }, 75);
    from.x = 999;

    expect(shot).toEqual({
      id: 7,
      at: { x: 10, y: 20 },
      velocity: { x: 60, y: 80 },
      damage: 2,
      knockback: 75,
      side: "enemy",
      lifeMs: SHOT_LIFE_MS,
      look: "enemyShot",
    });
  });
});

describe("shotRect", () => {
  it("centers the hit box on x and lifts it above the ground shadow", () => {
    expect(shotRect({ at: { x: 50, y: 40 } })).toEqual({
      x: 50 - SHOT_SIZE / 2,
      y: 40 - SHOT_HEIGHT - SHOT_SIZE / 2,
      width: SHOT_SIZE,
      height: SHOT_SIZE,
    });
  });
});

describe("flyShots", () => {
  const make = (id: number, x = 0, vx = 100, lifeMs = SHOT_LIFE_MS) =>
    ({ ...enemyShot(id, { x, y: 0 }, { dir: { x: 1, y: 0 }, speed: vx, damage: 1 }, 40), lifeMs });

  it("moves shots by velocity and subtracts elapsed time", () => {
    const { flying, gone } = flyShots([make(1, 10, 100, 500)], 250, open);
    expect(gone).toEqual([]);
    expect(flying).toHaveLength(1);
    expect(flying[0].at).toEqual({ x: 35, y: 0 });
    expect(flying[0].lifeMs).toBe(250);
  });

  it("puts a shot in gone when it hits a wall", () => {
    const wall = { blocked: ({ x }: { x: number; y: number }) => x >= 30 };
    const { flying, gone } = flyShots([make(1, 0, 100), make(2, 25, 100)], 100, wall);
    expect(flying.map((shot) => shot.id)).toEqual([1]);
    expect(gone.map((shot) => shot.id)).toEqual([2]);
    expect(gone[0].at).toEqual({ x: 35, y: 0 });
  });

  it("puts a shot in gone when its life reaches zero or below", () => {
    const { flying, gone } = flyShots([make(1, 0, 100, 100), make(2, 0, 100, 50), make(3, 0, 100, 101)], 100, open);
    expect(flying.map((shot) => shot.id)).toEqual([3]);
    expect(gone.map((shot) => shot.id)).toEqual([1, 2]);
  });
});

describe("returnShot", () => {
  it("flips to the hero side, flies 1.6x faster toward the target, boosts low damage to 2 and resets life", () => {
    const shot = { ...enemyShot(1, { x: 10, y: 10 }, { dir: { x: 1, y: 0 }, speed: 100, damage: 1 }, 50), lifeMs: 300 };
    const back = returnShot(shot, { x: 10, y: 50 });

    expect(back.side).toBe("hero");
    expect(back.returned).toBe(true);
    expect(back.damage).toBe(2);
    expect(back.lifeMs).toBe(SHOT_LIFE_MS);
    expect(back.velocity.x).toBeCloseTo(0);
    expect(back.velocity.y).toBeCloseTo(160);
  });

  it("flies straight back when no target is given and keeps higher damage", () => {
    const shot = enemyShot(2, { x: 0, y: 0 }, { dir: { x: 0.6, y: 0.8 }, speed: 100, damage: 3 }, 50);
    const back = returnShot(shot, null);

    expect(back.side).toBe("hero");
    expect(back.damage).toBe(3);
    expect(back.velocity.x).toBeCloseTo(-96);
    expect(back.velocity.y).toBeCloseTo(-128);
  });

  it("leaves a shot that already belongs to the hero untouched", () => {
    const heroShot = returnShot(enemyShot(3, { x: 0, y: 0 }, { dir: { x: 1, y: 0 }, speed: 100, damage: 1 }, 40), null);
    expect(returnShot(heroShot, { x: 50, y: 50 })).toBe(heroShot);
  });
});
