import { describe, expect, it } from "vitest";
import { type HeroInput, type HeroState, facingToward, healHero, hurtHero, initialHero, isInvulnerable, stepHero } from "@/lib/hero";
import { length } from "@/lib/input";
import { hero as rules } from "./content";

const HERO = rules;
const SWING = rules.swing;

const still: HeroInput = { move: { x: 0, y: 0 }, roll: false };
const move = (x: number, y: number, roll = false): HeroInput => ({ move: { x, y }, roll });

/** Steps repeatedly with the same input, returning the last step. */
function run(state: HeroState, input: HeroInput, ms: number, dt = 16) {
  let step = stepHero(state, input, 0, rules);
  for (let elapsed = 0; elapsed < ms; elapsed += dt) step = stepHero(step.state, input, dt, rules);
  return step;
}

/** The hero's first swing: the sheet's, played as fast as the first step of his combo says. */
const FIRST = (() => {
  const speed = rules.combo?.[0]?.speed ?? 1;
  return { windupMs: SWING.windupMs / speed, activeMs: SWING.activeMs / speed, totalMs: SWING.totalMs / speed };
})();

describe("stepHero walking", () => {
  it("stands still and plays idle without input", () => {
    const step = stepHero(initialHero(rules), still, 16, rules);
    expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.anim).toBe("idle");
    expect(step.invulnerable).toBe(false);
  });

  it("walks at the walk speed and plays the walk animation", () => {
    const step = stepHero(initialHero(rules), move(1, 0), 16, rules);
    expect(step.velocity).toEqual({ x: HERO.walkSpeed, y: 0 });
    expect(step.anim).toBe("walk");
  });

  it("scales walking with a half-pushed stick", () => {
    expect(stepHero(initialHero(rules), move(0.5, 0), 16, rules).velocity.x).toBeCloseTo(HERO.walkSpeed / 2);
  });

  it("turns to face the way it walks", () => {
    expect(stepHero(initialHero(rules), move(-1, 0), 16, rules).state.facing).toBe("left");
    expect(stepHero({ ...initialHero(rules), facing: "left" }, move(1, 0), 16, rules).state.facing).toBe("right");
  });

  it("keeps its side when walking up or down", () => {
    const left = stepHero({ ...initialHero(rules), facing: "left" }, move(0, -1), 16, rules);
    expect(left.state.facing).toBe("left");
    expect(left.anim).toBe("walk");
  });

  it("remembers the last direction as its aim", () => {
    const walked = stepHero(initialHero(rules), move(0, -1), 16, rules);
    expect(walked.state.aim).toEqual({ x: 0, y: -1 });
    expect(stepHero(walked.state, still, 16, rules).state.aim).toEqual({ x: 0, y: -1 });
  });
});

describe("stepHero rolling", () => {
  it("starts a roll in the direction held, faster than walking and without being hit", () => {
    const step = stepHero(initialHero(rules), move(0, 1, true), 16, rules);
    expect(step.anim).toBe("roll");
    expect(step.state.mode).toBe("roll");
    expect(step.velocity).toEqual({ x: 0, y: HERO.rollSpeed });
    expect(step.invulnerable).toBe(true);
    expect(HERO.rollSpeed).toBeGreaterThan(HERO.walkSpeed);
  });

  it("rolls along the aim when no direction is held", () => {
    const aimed = stepHero(initialHero(rules), move(-1, 0), 16, rules).state;
    const step = stepHero(aimed, { move: { x: 0, y: 0 }, roll: true }, 16, rules);
    expect(step.velocity).toEqual({ x: -HERO.rollSpeed, y: 0 });
    expect(step.state.facing).toBe("left");
  });

  it("rolls diagonally at the same speed as straight", () => {
    const step = stepHero(initialHero(rules), move(1, 1, true), 16, rules);
    expect(length(step.velocity)).toBeCloseTo(HERO.rollSpeed);
  });

  it("cannot be steered mid-roll", () => {
    const first = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    const steered = stepHero(first.state, move(-1, 0), 16, rules);
    expect(steered.velocity).toEqual({ x: HERO.rollSpeed, y: 0 });
    expect(steered.state.facing).toBe("right");
  });

  it("ignores another roll press while rolling", () => {
    const first = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    const again = stepHero(first.state, move(0, 1, true), 16, rules);
    expect(again.velocity).toEqual({ x: HERO.rollSpeed, y: 0 });
    expect(again.state.rollLeft).toBeLessThan(first.state.rollLeft);
  });

  it("lasts the roll duration, then returns control", () => {
    const first = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    const during = run(first.state, still, HERO.rollMs - 100);
    expect(during.anim).toBe("roll");
    expect(during.invulnerable).toBe(true);

    const after = run(first.state, still, HERO.rollMs + 50);
    expect(after.state.mode).toBe("free");
    expect(after.invulnerable).toBe(false);
    expect(after.anim).toBe("idle");
  });

  it("has to wait before the next roll", () => {
    const first = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    const ended = run(first.state, still, HERO.rollMs + 20);
    expect(ended.state.cooldown).toBeGreaterThan(0);

    const tooSoon = stepHero(ended.state, move(1, 0, true), 16, rules);
    expect(tooSoon.state.mode).toBe("free");

    const waited = run(ended.state, still, HERO.rollCooldownMs + 50);
    expect(stepHero(waited.state, move(1, 0, true), 16, rules).state.mode).toBe("roll");
  });

  it("does not change the state it is given", () => {
    const state = initialHero(rules);
    const copy = structuredClone(state);
    stepHero(state, move(1, 0, true), 16, rules);
    expect(state).toEqual(copy);
  });
});

const swing = (move = { x: 0, y: 0 }): HeroInput => ({ move, roll: false, attack: true });

describe("stepHero attacking", () => {
  it("starts a swing on the button, and counts it", () => {
    const step = stepHero(initialHero(rules), swing(), 16, rules);
    expect(step.state.mode).toBe("attack");
    expect(step.anim).toBe("attack");
    expect(step.state.swing).toBe(1);
    expect(step.strike).toBe(false);
  });

  it("only hits during the middle of the swing, when the arc is out", () => {
    let step = stepHero(initialHero(rules), swing(), 0, rules);
    const strikes: boolean[] = [];
    for (let elapsed = 0; elapsed < FIRST.totalMs + 50; elapsed += 10) {
      step = stepHero(step.state, still, 10, rules);
      if (step.state.mode !== "attack") break;
      strikes.push(step.strike);
    }
    const first = strikes.indexOf(true);
    const last = strikes.lastIndexOf(true);
    expect(first * 10).toBeGreaterThanOrEqual(FIRST.windupMs - 10);
    expect(first * 10).toBeLessThanOrEqual(FIRST.windupMs + 10);
    expect(Math.abs((last - first + 1) * 10 - FIRST.activeMs)).toBeLessThanOrEqual(10);
    expect(strikes.slice(first, last + 1).every(Boolean)).toBe(true);
  });

  it("goes back to free control when the swing is over, with a short pause before the next", () => {
    let step = stepHero(initialHero(rules), swing(), 16, rules);
    let elapsed = 0;
    for (; step.state.mode === "attack" && elapsed < 1000; elapsed += 16) step = stepHero(step.state, still, 16, rules);
    expect(step.state.mode).toBe("free");
    expect(Math.abs(elapsed - FIRST.totalMs)).toBeLessThanOrEqual(32);
    expect(stepHero(step.state, swing(), 16, rules).state.swing).toBe(1);
  });

  it("allows a second swing after the pause, which counts as a new one", () => {
    let step = stepHero(initialHero(rules), swing(), 16, rules);
    step = run(step.state, still, SWING.totalMs + 200);
    expect(stepHero(step.state, swing(), 16, rules).state.swing).toBe(2);
  });

  it("does not restart the swing while it is going on", () => {
    const first = stepHero(initialHero(rules), swing(), 16, rules);
    const again = stepHero(first.state, swing(), 16, rules);
    expect(again.state.swing).toBe(1);
  });

  it("slows the hero down while swinging and keeps the side it faces", () => {
    const step = stepHero(initialHero(rules), swing({ x: 0, y: 1 }), 16, rules);
    expect(step.velocity.y).toBeCloseTo(HERO.walkSpeed * HERO.attack.moveFactor);
    expect(step.state.facing).toBe("right");
  });

  it("turns toward the side held when the swing starts", () => {
    expect(stepHero(initialHero(rules), swing({ x: -1, y: 0 }), 16, rules).state.facing).toBe("left");
  });

  it("can be cancelled with a roll", () => {
    const first = stepHero(initialHero(rules), swing(), 16, rules);
    const rolled = stepHero(first.state, move(1, 0, true), 16, rules);
    expect(rolled.state.mode).toBe("roll");
    expect(rolled.invulnerable).toBe(true);
  });

  it("cannot start a swing in the middle of a roll", () => {
    const rolling = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    const step = stepHero(rolling.state, swing(), 16, rules);
    expect(step.state.mode).toBe("roll");
    expect(step.state.swing).toBe(0);
  });
});

describe("hurtHero", () => {
  const enemy = { x: 0, y: 0 };
  const feet = { x: 20, y: 0 };

  it("takes health, pushes the hero away and starts the invulnerability", () => {
    const result = hurtHero(initialHero(rules), 2, enemy, feet, 100, rules);
    expect(result.applied).toBe(true);
    expect(result.state.health.hp).toBe(HERO.maxHp - 2);
    expect(result.state.mode).toBe("hurt");
    expect(result.state.knock.x).toBeGreaterThan(0);
    expect(isInvulnerable(result.state)).toBe(true);
  });

  it("plays the hurt animation, slides with the push, then gives control back", () => {
    const hit = hurtHero(initialHero(rules), 1, enemy, feet, 100, rules).state;
    const first = stepHero(hit, move(-1, 0), 16, rules);
    expect(first.anim).toBe("hurt");
    expect(first.velocity.x).toBeGreaterThan(0);
    const later = run(hit, still, HERO.hurtMs + 50);
    expect(later.state.mode).toBe("free");
    expect(later.state.health.hp).toBe(HERO.maxHp - 1);
  });

  it("is ignored while rolling", () => {
    const rolling = stepHero(initialHero(rules), move(1, 0, true), 16, rules).state;
    const result = hurtHero(rolling, 2, enemy, feet, 100, rules);
    expect(result.applied).toBe(false);
    expect(result.state.health.hp).toBe(HERO.maxHp);
  });

  it("is ignored during the blink after a hit, and counts again once it is over", () => {
    const hit = hurtHero(initialHero(rules), 1, enemy, feet, 100, rules).state;
    expect(hurtHero(hit, 1, enemy, feet, 100, rules).applied).toBe(false);
    const recovered = run(hit, still, HERO.invulnMs + 50).state;
    expect(isInvulnerable(recovered)).toBe(false);
    expect(hurtHero(recovered, 1, enemy, feet, 100, rules).applied).toBe(true);
  });

  it("interrupts a swing", () => {
    const swinging = stepHero(initialHero(rules), swing(), 16, rules).state;
    expect(hurtHero(swinging, 1, enemy, feet, 100, rules).state.mode).toBe("hurt");
  });

  it("blinks while invulnerable", () => {
    const hit = hurtHero(initialHero(rules), 1, enemy, feet, 100, rules).state;
    const seen = new Set<boolean>();
    let step = stepHero(hit, still, 0, rules);
    for (let i = 0; i < 20; i++) {
      step = stepHero(step.state, still, 30, rules);
      seen.add(step.visible);
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});

describe("a dead hero", () => {
  const dead = () => hurtHero({ ...initialHero(rules), health: { hp: 1, max: HERO.maxHp, invulnLeft: 0 } }, 2, { x: 0, y: 0 }, { x: 10, y: 0 }, 100, rules);

  it("dies at zero health", () => {
    const result = dead();
    expect(result.dead).toBe(true);
    expect(result.state.mode).toBe("dead");
    expect(result.state.health.hp).toBe(0);
  });

  it("plays the death animation and ignores input", () => {
    const step = stepHero(dead().state, { move: { x: 1, y: 0 }, roll: true, attack: true }, 16, rules);
    expect(step.anim).toBe("death");
    expect(step.state.mode).toBe("dead");
    expect(step.strike).toBe(false);
  });

  it("asks for the respawn exactly once, when the time is up", () => {
    let step = stepHero(dead().state, still, 0, rules);
    let respawns = 0;
    for (let elapsed = 0; elapsed < HERO.deathMs + 500; elapsed += 16) {
      step = stepHero(step.state, still, 16, rules);
      if (step.respawn) respawns++;
    }
    expect(respawns).toBe(1);
  });

  it("cannot be hurt again", () => {
    expect(hurtHero(dead().state, 1, { x: 0, y: 0 }, { x: 10, y: 0 }, 100, rules).applied).toBe(false);
  });
});

describe("healHero", () => {
  const wounded = (): HeroState => ({ ...initialHero(rules), health: { hp: 2, max: HERO.maxHp, invulnLeft: 0 } });

  it("adds health, or fills it", () => {
    expect(healHero(wounded(), 2).health.hp).toBe(4);
    expect(healHero(wounded(), "full").health.hp).toBe(HERO.maxHp);
  });

  it("changes nothing else and returns the same state when nothing healed", () => {
    expect(healHero(wounded(), 2)).toMatchObject({ mode: "free", facing: "right" });
    const full = initialHero(rules);
    expect(healHero(full, "full")).toBe(full);
  });

  it("does not bring the dead back", () => {
    const dead: HeroState = { ...initialHero(rules), mode: "dead", health: { hp: 0, max: HERO.maxHp, invulnLeft: 0 } };
    expect(healHero(dead, "full")).toBe(dead);
  });
});

describe("facingToward", () => {
  it("faces the target's side", () => {
    expect(facingToward(initialHero(rules), 100, 120)).toBe("right");
    expect(facingToward(initialHero(rules), 100, 80)).toBe("left");
  });

  it("keeps the facing when the target is straight above or below", () => {
    expect(facingToward({ ...initialHero(rules), facing: "left" }, 100, 100.2)).toBe("left");
  });
});

describe("stepHero using a tool", () => {
  const tool = { anim: "dig", ms: 1000 };
  const start = () => stepHero(initialHero(rules), { ...still, tool }, 16, rules);

  it("starts the swing: the tool animation, standing still, facing where he faced", () => {
    const step = stepHero({ ...initialHero(rules), facing: "left" }, { move: { x: 1, y: 0 }, roll: false, tool }, 16, rules);
    expect(step.anim).toBe("tool");
    expect(step.toolAnim).toBe("dig");
    expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.state.mode).toBe("tool");
    expect(step.state.facing).toBe("right");
    expect(step.toolStrike).toBeFalsy();
  });

  it("freezes him for the length of the animation, whatever he presses", () => {
    let step = start();
    for (let elapsed = 0; elapsed < 900; elapsed += 100) {
      step = stepHero(step.state, { move: { x: 1, y: 0 }, roll: true, attack: true, tool: { anim: "mining", ms: 300 } }, 100, rules);
      expect(step.state.mode).toBe("tool");
      expect(step.anim).toBe("tool");
      expect(step.toolAnim).toBe("dig");
      expect(step.velocity).toEqual({ x: 0, y: 0 });
    }
  });

  it("lands the tool once, 60% into the animation", () => {
    let step = start();
    const strikes: number[] = [];
    for (let elapsed = 16; elapsed < 1100; elapsed += 16) {
      step = stepHero(step.state, still, 16, rules);
      if (step.toolStrike) strikes.push(elapsed);
    }
    expect(strikes).toHaveLength(1);
    expect(strikes[0]).toBeGreaterThanOrEqual(600);
    expect(strikes[0]).toBeLessThan(640);
  });

  it("is free again when the animation is over, with the same update walking", () => {
    const after = run(start().state, move(1, 0), 1100);
    expect(after.state.mode).toBe("free");
    expect(after.anim).toBe("walk");
  });

  it("is cut short by a hit, and then the tool never lands", () => {
    let step = run(start().state, still, 300);
    const hit = hurtHero(step.state, 1, { x: 30, y: 0 }, { x: 0, y: 0 }, 90, rules);
    expect(hit.state.mode).toBe("hurt");
    expect(hit.state.toolLeft).toBe(0);
    step = run(hit.state, still, 1500);
    expect(step.toolStrike).toBeFalsy();
  });

  it("ignores a tool with no length (an animation the sheet does not have)", () => {
    expect(stepHero(initialHero(rules), { ...still, tool: { anim: "dig", ms: 0 } }, 16, rules).state.mode).toBe("free");
  });

  it("does not start while rolling or swinging the sword", () => {
    const rolling = stepHero(initialHero(rules), move(1, 0, true), 16, rules);
    expect(stepHero(rolling.state, { ...still, tool }, 16, rules).state.mode).toBe("roll");
    const swinging = stepHero(initialHero(rules), { ...still, attack: true }, 16, rules);
    expect(stepHero(swinging.state, { ...still, tool }, 16, rules).state.mode).toBe("attack");
  });
});
