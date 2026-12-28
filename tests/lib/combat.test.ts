import { describe, expect, it } from "vitest";
import {
  attackRect,
  blinkVisible,
  decayKnockback,
  fullHealth,
  heal,
  hurtRect,
  inReach,
  knockbackVelocity,
  rectsOverlap,
  takeDamage,
  tickHealth,
} from "@/lib/combat";
import { hero as HERO } from "./content";

const reach = { forward: 40, back: 4, up: 22, down: 8 };
const box = { width: 10, height: 20 };

describe("rectsOverlap", () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };

  it("is true for boxes that share area", () => {
    expect(rectsOverlap(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
    expect(rectsOverlap(a, { x: 2, y: 2, width: 2, height: 2 })).toBe(true);
  });

  it("is false for boxes that only touch or are apart", () => {
    expect(rectsOverlap(a, { x: 10, y: 0, width: 5, height: 5 })).toBe(false);
    expect(rectsOverlap(a, { x: 0, y: 10, width: 5, height: 5 })).toBe(false);
    expect(rectsOverlap(a, { x: 30, y: 30, width: 5, height: 5 })).toBe(false);
  });
});

describe("hurtRect", () => {
  it("stands on the feet and is centered on them", () => {
    expect(hurtRect({ x: 100, y: 50 }, box)).toEqual({ x: 95, y: 30, width: 10, height: 20 });
  });
});

describe("attackRect", () => {
  it("reaches forward to the right and a little behind", () => {
    expect(attackRect({ x: 100, y: 50 }, "right", reach)).toEqual({ x: 96, y: 28, width: 44, height: 30 });
  });

  it("mirrors to the left", () => {
    expect(attackRect({ x: 100, y: 50 }, "left", reach)).toEqual({ x: 60, y: 28, width: 44, height: 30 });
  });
});

describe("inReach with the hero's sword", () => {
  const sword = HERO.attack.reach;
  const goblin = { width: 10, height: 18 };

  it("hits something in front, up to the sword's reach", () => {
    expect(inReach({ x: 30, y: 0 }, "right", sword, goblin)).toBe(true);
    expect(inReach({ x: 44, y: 0 }, "right", sword, goblin)).toBe(true);
    expect(inReach({ x: 50, y: 0 }, "right", sword, goblin)).toBe(false);
  });

  it("does not hit something behind", () => {
    expect(inReach({ x: -30, y: 0 }, "right", sword, goblin)).toBe(false);
    expect(inReach({ x: -30, y: 0 }, "left", sword, goblin)).toBe(true);
  });

  it("hits something directly above or below when it is close", () => {
    expect(inReach({ x: 0, y: -16 }, "right", sword, goblin)).toBe(true);
    expect(inReach({ x: 0, y: 14 }, "right", sword, goblin)).toBe(true);
  });

  it("misses something too far above or below", () => {
    expect(inReach({ x: 0, y: -45 }, "right", sword, goblin)).toBe(false);
    expect(inReach({ x: 0, y: 40 }, "right", sword, goblin)).toBe(false);
  });
});

describe("knockbackVelocity", () => {
  it("pushes the target away from the source at the given speed", () => {
    expect(knockbackVelocity({ x: 0, y: 0 }, { x: 10, y: 0 }, 100)).toEqual({ x: 100, y: 0 });
    const diagonal = knockbackVelocity({ x: 0, y: 0 }, { x: -3, y: -4 }, 100);
    expect(diagonal.x).toBeCloseTo(-60);
    expect(diagonal.y).toBeCloseTo(-80);
  });

  it("falls back to the facing when both stand on the same spot", () => {
    expect(knockbackVelocity({ x: 5, y: 5 }, { x: 5, y: 5 }, 80, "left")).toEqual({ x: -80, y: 0 });
    expect(knockbackVelocity({ x: 5, y: 5 }, { x: 5, y: 5 }, 80)).toEqual({ x: 80, y: 0 });
  });
});

describe("decayKnockback", () => {
  it("fades the push out, the same over one long step as over many short ones", () => {
    const once = decayKnockback({ x: 100, y: 0 }, 160, 9);
    let stepped = { x: 100, y: 0 };
    for (let i = 0; i < 10; i++) stepped = decayKnockback(stepped, 16, 9);
    expect(once.x).toBeLessThan(100);
    expect(once.x).toBeCloseTo(stepped.x, 5);
  });

  it("stops completely once it is tiny", () => {
    expect(decayKnockback({ x: 1.2, y: 0 }, 1000, 9)).toEqual({ x: 0, y: 0 });
  });
});

describe("takeDamage", () => {
  const options = { invulnMs: 1000 };

  it("takes health and starts the invulnerability", () => {
    const result = takeDamage(fullHealth(6), 2, options);
    expect(result).toMatchObject({ applied: true, dead: false, health: { hp: 4, invulnLeft: 1000 } });
  });

  it("ignores hits while invulnerable", () => {
    const hit = takeDamage(fullHealth(6), 1, options).health;
    const again = takeDamage(hit, 1, options);
    expect(again.applied).toBe(false);
    expect(again.health.hp).toBe(5);
  });

  it("ignores hits the caller says are immune, such as during a roll", () => {
    const result = takeDamage(fullHealth(6), 1, { ...options, immune: true });
    expect(result.applied).toBe(false);
    expect(result.health.hp).toBe(6);
  });

  it("dies at zero and never goes below it", () => {
    const result = takeDamage({ hp: 1, max: 6, invulnLeft: 0 }, 5, options);
    expect(result).toMatchObject({ applied: true, dead: true, health: { hp: 0 } });
  });

  it("does nothing to someone already dead, and ignores no-damage hits", () => {
    expect(takeDamage({ hp: 0, max: 6, invulnLeft: 0 }, 1, options)).toMatchObject({ applied: false, dead: true });
    expect(takeDamage(fullHealth(6), 0, options).applied).toBe(false);
  });
});

describe("tickHealth and heal", () => {
  it("counts the invulnerability down to zero", () => {
    const health = { hp: 3, max: 6, invulnLeft: 100 };
    expect(tickHealth(health, 40).invulnLeft).toBe(60);
    expect(tickHealth(health, 500).invulnLeft).toBe(0);
  });

  it("returns the same object when nothing changes", () => {
    const health = fullHealth(6);
    expect(tickHealth(health, 16)).toBe(health);
  });

  it("heals up to the maximum", () => {
    expect(heal({ hp: 5, max: 6, invulnLeft: 0 }, 4).hp).toBe(6);
    expect(heal({ hp: 1, max: 6, invulnLeft: 0 }, 2).hp).toBe(3);
  });

  it("fills the health for full, keeping the rest of it", () => {
    expect(heal({ hp: 1, max: 6, invulnLeft: 300 }, "full")).toEqual({ hp: 6, max: 6, invulnLeft: 300 });
  });

  it("returns the same health when nothing changes", () => {
    const full = fullHealth(6);
    expect(heal(full, "full")).toBe(full);
    expect(heal(full, 3)).toBe(full);
  });
});

describe("blinkVisible", () => {
  it("is always visible without invulnerability", () => {
    expect(blinkVisible(0)).toBe(true);
  });

  it("flashes on and off while it lasts", () => {
    const seen = new Set([1000, 910, 820, 730].map((left) => blinkVisible(left)));
    expect(seen).toEqual(new Set([true, false]));
  });
});
