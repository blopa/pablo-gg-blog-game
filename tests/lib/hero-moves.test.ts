import { describe, expect, it } from "vitest";
import { type HeroInput, type HeroRules, type HeroState, comboOf, growHero, heroRules, hurtHero, initialHero, isInvulnerable, stepHero } from "@/lib/hero";
import type { Ability, HeroSpec } from "@/lib/manifest";

const baseSpec: HeroSpec = {
  character: "hero",
  walkSpeed: 60,
  rollSpeed: 140,
  rollMs: 300,
  rollCooldownMs: 150,
  maxHp: 6,
  hurtbox: { width: 10, height: 20 },
  attack: {
    damage: 1,
    reach: { forward: 40, back: 4, up: 20, down: 8 },
    moveFactor: 0.25,
    cooldownMs: 50,
    knockback: 80,
  },
  hurtMs: 200,
  invulnMs: 500,
  knockbackDecay: 9,
  deathMs: 1000,
  combo: [
    { damage: 1, speed: 1, lunge: 40, knockback: 60, hitStopMs: 20 },
    { damage: 1, speed: 1, lunge: 50, knockback: 70, hitStopMs: 25 },
    { damage: 3, speed: 1, lunge: 80, knockback: 160, hitStopMs: 80 },
  ],
  comboMs: 300,
  bufferMs: 150,
  dash: { ms: 200, speed: 240, damage: 2, knockback: 140, hitStopMs: 60 },
  spin: { chargeMs: 400, ms: 300, damage: 2, radius: 36, knockback: 150, hitStopMs: 70 },
};

// 6 frames at 20 fps: windup 100ms (frames 0-1), active 100ms (frames 2-3), follow-through 100ms (frames 4-5).
const timing = { frames: 6, frameRate: 20, strikeFrom: 2, strikeTo: 3 };
const makeRules = (patch: Partial<HeroSpec> = {}): HeroRules => heroRules({ ...baseSpec, ...patch }, timing);
const rules = makeRules();

const still: HeroInput = { move: { x: 0, y: 0 }, roll: false };
const withAbilities = (...list: Ability[]): ReadonlySet<Ability> => new Set(list);

function advance(state: HeroState, input: HeroInput, totalMs: number, dt = 20, custom = rules) {
  let step = stepHero(state, input, 0, custom);
  for (let elapsed = 0; elapsed < totalMs; elapsed += dt) step = stepHero(step.state, input, dt, custom);
  return step;
}

describe("combo", () => {
  it("falls back to the plain attack when no combo is defined", () => {
    const plain = makeRules({ combo: undefined });
    expect(comboOf(plain)).toEqual([{ damage: 1, speed: 1, lunge: 0, knockback: 80, hitStopMs: 0 }]);
  });

  it("chains swings within comboMs and finishes with the stronger hit", () => {
    // First swing finishes naturally (300ms), then attackCooldown (50ms) runs out while comboLeft > 0.
    let step = stepHero(initialHero(rules), { ...still, attack: true }, 16, rules);
    expect(step.state.combo).toBe(0);
    step = advance(step.state, still, 300, 20);
    expect(step.state.mode).toBe("free");
    expect(step.state.comboLeft).toBe(rules.comboMs);

    // Wait out attackCooldown (50ms), still well inside comboMs (300ms).
    step = advance(step.state, still, 60, 20);
    step = stepHero(step.state, { ...still, attack: true }, 16, rules);
    expect(step.state.mode).toBe("attack");
    expect(step.state.combo).toBe(1);
    expect(step.state.swing).toBe(2);

    // Third swing within comboMs deals the finisher damage during its active window.
    step = advance(step.state, still, 360, 20);
    step = stepHero(step.state, { ...still, attack: true }, 16, rules);
    expect(step.state.combo).toBe(2);
    const active = stepHero(step.state, still, 120, rules);
    expect(active.strike).toBe(true);
    expect(active.hit).toEqual({ damage: 3, knockback: 160, hitStopMs: 80 });

    // After the last swing of the combo, comboLeft is 0 so the next starts over.
    const done = advance(active.state, still, 260, 20);
    expect(done.state.mode).toBe("free");
    expect(done.state.comboLeft).toBe(0);
    expect(stepHero(done.state, { ...still, attack: true }, 16, rules).state.combo).toBe(0);
  });

  it("starts over at hit 0 once comboMs has run out", () => {
    let step = stepHero(initialHero(rules), { ...still, attack: true }, 16, rules);
    step = advance(step.state, still, 300, 20);
    step = advance(step.state, still, 320, 20);
    expect(step.state.comboLeft).toBe(0);

    const fresh = stepHero(step.state, { ...still, attack: true }, 16, rules);
    expect(fresh.state.combo).toBe(0);
  });

  it("cuts follow-through short on a non-final hit, but not on the last hit", () => {
    let step = stepHero(initialHero(rules), { ...still, attack: true }, 16, rules);
    // Past windup (100) + active (100) = 200ms: in follow-through, attack launches hit 1 immediately.
    step = stepHero(step.state, { ...still, attack: true }, 220, rules);
    expect(step.state.mode).toBe("attack");
    expect(step.state.combo).toBe(1);

    // Jump into hit 2 (the last one): pressing attack in follow-through does not cut it short.
    step = stepHero(step.state, { ...still, attack: true }, 220, rules);
    expect(step.state.combo).toBe(2);
    const late = stepHero(step.state, { ...still, attack: true }, 220, rules);
    expect(late.state.mode).toBe("attack");
    expect(late.state.combo).toBe(2);
    expect(late.state.swing).toBe(3);
  });
});

describe("input buffering", () => {
  it("fires a buffered attack as soon as the current swing lands", () => {
    // Start swing 0 (windup 100, active 100, follow-through 100). Press attack at 150ms (50ms before landing).
    let step = stepHero(initialHero(rules), { ...still, attack: true }, 16, rules);
    step = stepHero(step.state, { ...still, attack: true }, 150, rules);
    expect(step.state.combo).toBe(0);
    expect(step.state.buffered).toBe("attack");

    // Without pressing attack again, once elapsed passes 200ms the buffered hit starts combo 1.
    step = stepHero(step.state, still, 60, rules);
    expect(step.state.mode).toBe("attack");
    expect(step.state.combo).toBe(1);
    expect(step.state.buffered).toBeNull();
  });

  it("drops a buffered attack if bufferMs expires before the hero can act", () => {
    // Press attack near the start of a 300ms roll (more than bufferMs = 150ms left).
    let step = stepHero(initialHero(rules), { move: { x: 1, y: 0 }, roll: true }, 16, rules);
    step = stepHero(step.state, { ...still, attack: true }, 20, rules);
    expect(step.state.buffered).toBe("attack");

    step = advance(step.state, still, 300, 20);
    expect(step.state.mode).toBe("free");
    expect(step.state.swing).toBe(0);
  });

  it("fires a buffered roll as soon as roll cooldown finishes", () => {
    // Finish a roll so cooldown = 150ms.
    let step = stepHero(initialHero(rules), { move: { x: 1, y: 0 }, roll: true }, 16, rules);
    step = advance(step.state, still, 300, 20);
    expect(step.state.mode).toBe("free");
    expect(step.state.cooldown).toBeGreaterThan(0);

    // Press roll with 100ms of cooldown left (inside bufferMs = 150ms).
    step = stepHero(step.state, still, 50, rules);
    step = stepHero(step.state, { move: { x: 0, y: 1 }, roll: true }, 16, rules);
    expect(step.state.mode).toBe("free");
    expect(step.state.buffered).toBe("roll");

    // Once cooldown runs out, the buffered roll starts without pressing roll again.
    step = advance(step.state, { move: { x: 0, y: 1 }, roll: false }, 120, 20);
    expect(step.state.mode).toBe("roll");
    expect(step.state.buffered).toBeNull();
  });
});

describe("dash out of a roll", () => {
  it("ignores attack during a roll without the dash ability", () => {
    const rolling = stepHero(initialHero(rules), { move: { x: 1, y: 0 }, roll: true }, 16, rules);
    const kept = stepHero(rolling.state, { ...still, attack: true }, 16, rules);
    expect(kept.state.mode).toBe("roll");
    expect(kept.state.move).toBe("swing");

    // Even with a different ability, dash stays locked.
    const other = stepHero(rolling.state, { ...still, attack: true, abilities: withAbilities("spin") }, 16, rules);
    expect(other.state.mode).toBe("roll");
  });

  it("dashes out of a roll with the dash ability, stays invulnerable, strikes and returns to free", () => {
    const rolling = stepHero(initialHero(rules), { move: { x: 1, y: 0 }, roll: true }, 16, rules);
    const start = stepHero(rolling.state, { ...still, attack: true, abilities: withAbilities("dash") }, 16, rules);
    expect(start.state.mode).toBe("attack");
    expect(start.state.move).toBe("dash");
    expect(start.velocity).toEqual({ x: rules.dash!.speed, y: 0 });
    expect(start.invulnerable).toBe(true);
    expect(start.state.swing).toBe(1);

    const mid = stepHero(start.state, still, 50, rules);
    expect(mid.strike).toBe(true);
    expect(mid.invulnerable).toBe(true);
    expect(mid.hit).toEqual({ damage: 2, knockback: 140, hitStopMs: 60 });
    expect(mid.hit).not.toHaveProperty("radius");

    const end = stepHero(mid.state, still, 200, rules);
    expect(end.state.mode).toBe("free");
    expect(end.state.move).toBe("swing");
  });
});

describe("spin attack", () => {
  const spinInput = (holding: boolean, move = { x: 0, y: 0 }): HeroInput => ({ move, roll: false, holding, abilities: withAbilities("spin") });

  it("does not charge or spin without the spin ability", () => {
    let step = advance(initialHero(rules), { move: { x: 1, y: 0 }, roll: false, holding: true }, 500, 50);
    expect(step.state.charge).toBe(0);
    expect(step.charged).toBeUndefined();
    expect(step.velocity.x).toBeCloseTo(rules.walkSpeed);

    step = stepHero(step.state, still, 16, rules);
    expect(step.state.mode).toBe("free");
  });

  it("charges while holding, slows once past the tap window, and spins on release at chargeMs", () => {
    // Brief hold (<= 30% of 400ms = 120ms) does not show charge or slow movement.
    let step = stepHero(initialHero(rules), spinInput(true, { x: 1, y: 0 }), 100, rules);
    expect(step.state.charge).toBe(100);
    expect(step.charged).toBeUndefined();
    expect(step.velocity.x).toBeCloseTo(rules.walkSpeed);

    // Past 30% shows charge progress and slows to 60% walk speed.
    step = stepHero(step.state, spinInput(true, { x: 1, y: 0 }), 100, rules);
    expect(step.charged).toBeCloseTo(0.5);
    expect(step.velocity.x).toBeCloseTo(rules.walkSpeed * 0.6);

    // Releasing before chargeMs cancels the charge without spinning.
    const early = stepHero(step.state, spinInput(false), 16, rules);
    expect(early.state.mode).toBe("free");
    expect(early.state.charge).toBe(0);

    // Holding to full chargeMs and releasing starts the spin.
    step = stepHero(initialHero(rules), spinInput(true), 400, rules);
    expect(step.charged).toBe(1);
    const spin = stepHero(step.state, spinInput(false), 16, rules);
    expect(spin.state.mode).toBe("attack");
    expect(spin.state.move).toBe("spin");
    expect(spin.state.charge).toBe(0);

    const active = stepHero(spin.state, still, 50, rules);
    expect(active.strike).toBe(true);
    expect(active.invulnerable).toBe(false);
    expect(active.hit).toEqual({ damage: 2, knockback: 150, hitStopMs: 70, radius: 36 });

    const done = stepHero(active.state, still, 300, rules);
    expect(done.state.mode).toBe("free");
  });
});

describe("growHero", () => {
  it("returns the same state when the maximum does not change", () => {
    const state = initialHero(rules);
    expect(growHero(state, state.health.max)).toBe(state);
  });

  it("adds new hearts full, and adds the gain to a wounded hero", () => {
    const full = growHero(initialHero(rules), 8);
    expect(full.health).toMatchObject({ max: 8, hp: 8 });

    const wounded: HeroState = { ...initialHero(rules), health: { hp: 3, max: 6, invulnLeft: 0 } };
    expect(growHero(wounded, 10).health).toMatchObject({ max: 10, hp: 7 });
  });

  it("clamps excess health when shrinking and keeps a dead hero at zero", () => {
    expect(growHero(initialHero(rules), 4).health).toMatchObject({ max: 4, hp: 4 });

    const dead: HeroState = { ...initialHero(rules), mode: "dead", health: { hp: 0, max: 6, invulnLeft: 0 } };
    expect(growHero(dead, 8).health).toMatchObject({ max: 8, hp: 0 });
  });
});

describe("invulnerability across modes", () => {
  const hitFrom = { x: 0, y: 0 };
  const feet = { x: 20, y: 0 };

  it("protects during a roll, a dash, hurt blink, and death", () => {
    const rolling = stepHero(initialHero(rules), { move: { x: 1, y: 0 }, roll: true }, 16, rules);
    expect(isInvulnerable(rolling.state)).toBe(true);
    expect(rolling.invulnerable).toBe(true);
    expect(hurtHero(rolling.state, 1, hitFrom, feet, 80, rules).applied).toBe(false);

    const dashing = stepHero(rolling.state, { ...still, attack: true, abilities: withAbilities("dash") }, 16, rules);
    expect(isInvulnerable(dashing.state)).toBe(true);
    expect(dashing.invulnerable).toBe(true);
    expect(hurtHero(dashing.state, 1, hitFrom, feet, 80, rules).applied).toBe(false);

    const hurt = hurtHero(initialHero(rules), 1, hitFrom, feet, 80, rules).state;
    expect(isInvulnerable(hurt)).toBe(true);
    expect(stepHero(hurt, still, 16, rules).invulnerable).toBe(true);

    // After hurt finishes, the remaining invulnLeft blink still protects even while free or swinging.
    const blinking = advance(hurt, still, rules.hurtMs + 20, 20).state;
    expect(blinking.mode).toBe("free");
    expect(isInvulnerable(blinking)).toBe(true);
    expect(stepHero(blinking, { ...still, attack: true }, 16, rules).invulnerable).toBe(true);

    const dead = hurtHero({ ...initialHero(rules), health: { hp: 1, max: 6, invulnLeft: 0 } }, 2, hitFrom, feet, 80, rules).state;
    expect(stepHero(dead, still, 16, rules).invulnerable).toBe(true);
  });

  it("leaves the hero open while free, swinging, spinning or using a tool without blink", () => {
    const free = initialHero(rules);
    expect(isInvulnerable(free)).toBe(false);
    expect(stepHero(free, still, 16, rules).invulnerable).toBe(false);

    const swinging = stepHero(free, { ...still, attack: true }, 16, rules);
    expect(isInvulnerable(swinging.state)).toBe(false);
    expect(swinging.invulnerable).toBe(false);
    expect(hurtHero(swinging.state, 1, hitFrom, feet, 80, rules).applied).toBe(true);

    const charged = stepHero(free, { move: { x: 0, y: 0 }, roll: false, holding: true, abilities: withAbilities("spin") }, 400, rules);
    const spinning = stepHero(charged.state, { ...still, holding: false, abilities: withAbilities("spin") }, 16, rules);
    expect(isInvulnerable(spinning.state)).toBe(false);
    expect(spinning.invulnerable).toBe(false);
    expect(hurtHero(spinning.state, 1, hitFrom, feet, 80, rules).applied).toBe(true);

    const tooling = stepHero(free, { ...still, tool: { anim: "dig", ms: 400 } }, 16, rules);
    expect(isInvulnerable(tooling.state)).toBe(false);
    expect(tooling.invulnerable).toBe(false);
    expect(hurtHero(tooling.state, 1, hitFrom, feet, 80, rules).applied).toBe(true);
  });
});
