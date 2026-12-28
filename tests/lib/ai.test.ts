import { describe, expect, it } from "vitest";
import { type EnemyState, MAX_WALK_TIME_SCALE, hurtEnemy, initialEnemy, stepEnemy, swingOf, walkTimeScale } from "@/lib/ai";
import { length } from "@/lib/input";
import { enemyIds, enemies, rulesOf, sourceOf } from "./content";

type EnemyKind = string;
const ENEMIES = enemies;

const kinds: EnemyKind[] = enemyIds;
/** The ones with only the swing of their sheet. Those with an `attacks` list pick from it instead. */
const swingers = kinds.filter((kind) => !ENEMIES[kind].attacks);
const attackers = kinds.filter((kind) => ENEMIES[kind].attacks);
/** The damage it takes to stop it: enemies with poise shrug off less than that. */
const staggerOf = (kind: EnemyKind) => Math.max(1, ENEMIES[kind].poise ?? 0);
const fixed = (value: number) => () => value;

/** Steps in 16 ms slices until `until` is true or the time runs out. */
function run(
  state: EnemyState,
  kind: EnemyKind,
  target: { x: number; y: number } | null,
  ms: number,
  until: (state: EnemyState) => boolean = () => false,
  rand = fixed(0.5),
) {
  let step = stepEnemy(state, rulesOf(kind), { dtMs: 0, target, rand });
  for (let elapsed = 0; elapsed < ms && !until(step.state); elapsed += 16) {
    step = stepEnemy(step.state, rulesOf(kind), { dtMs: 16, target, rand });
  }
  return step;
}

describe.each(kinds)("%s idle and wander", (kind) => {
  const spec = ENEMIES[kind];
  const far = { x: spec.leash + 200, y: 0 };

  it("starts idle with its hit points", () => {
    const enemy = initialEnemy(rulesOf(kind), fixed(0.5));
    expect(enemy.mode).toBe("idle");
    expect(enemy.hp).toBe(spec.hp);
    expect(enemy.timer).toBeGreaterThanOrEqual(spec.idleMs[0]);
    expect(enemy.timer).toBeLessThanOrEqual(spec.idleMs[1]);
  });

  it("stands still while idle", () => {
    const step = stepEnemy(initialEnemy(rulesOf(kind), fixed(0.5)), rulesOf(kind), { dtMs: 16, target: far, rand: fixed(0.5) });
    expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.anim).toBe("idle");
  });

  it.runIf(spec.behaviour === "guard")("never wanders: a guard stands until the hero comes close", () => {
    const idle = { ...initialEnemy(rulesOf(kind), fixed(0.5)), timer: 10 };
    const after = run(idle, kind, far, 2000, (state) => state.mode !== "idle");
    expect(after.state.mode).toBe("idle");
    expect(after.velocity).toEqual({ x: 0, y: 0 });
  });

  it.runIf(spec.behaviour !== "guard")("wanders after a while, slowly, then rests again", () => {
    const idle = { ...initialEnemy(rulesOf(kind), fixed(0.5)), timer: 10 };
    const wandering = run(idle, kind, far, 200, (state) => state.mode === "wander");
    expect(wandering.state.mode).toBe("wander");
    const step = stepEnemy(wandering.state, rulesOf(kind), { dtMs: 16, target: far, rand: fixed(0.5) });
    expect(step.anim).toBe("walk");
    expect(length(step.velocity)).toBeCloseTo(spec.walkSpeed);
    expect(spec.walkSpeed).toBeLessThan(spec.chaseSpeed);

    const rested = run(wandering.state, kind, far, spec.wanderMs[1] + 200, (state) => state.mode === "idle");
    expect(rested.state.mode).toBe("idle");
  });

  it("faces the way it wanders", () => {
    const wandering = { ...initialEnemy(rulesOf(kind)), mode: "wander" as const, timer: 1000, dir: { x: -1, y: 0 }, facing: "right" as const };
    expect(stepEnemy(wandering, rulesOf(kind), { dtMs: 16, target: null, rand: fixed(0.5) }).state.facing).toBe("left");
  });
});

describe.each(kinds)("%s chasing", (kind) => {
  const spec = ENEMIES[kind];
  /** It attacks from where it grows. */
  const rooted = spec.chaseSpeed === 0;

  it("notices the hero inside the aggro radius and runs at him, faster than it wanders", () => {
    const near = { x: spec.aggroRadius - 5, y: 0 };
    const noticed = stepEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), { dtMs: 16, target: near, rand: fixed(0.5) });
    expect(noticed.state.mode).toBe("chase");
    // Not its turn to attack, so this is only about how it moves: one that can throw from here would otherwise do that.
    const step = stepEnemy(noticed.state, rulesOf(kind), { dtMs: 16, target: near, rand: fixed(0.5), mayAttack: false });
    if (rooted) return expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.anim).toBe("walk");
    expect(length(step.velocity)).toBeCloseTo(spec.chaseSpeed);
    expect(step.velocity.x).toBeGreaterThan(0);
    // One that circles comes nearer in a curve, everybody else in a straight line.
    if (spec.behaviour !== "orbit") expect(step.velocity.y).toBeCloseTo(0);
  });

  it("ignores a hero outside the aggro radius", () => {
    const step = stepEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), { dtMs: 16, target: { x: spec.aggroRadius + 10, y: 0 }, rand: fixed(0.5) });
    expect(step.state.mode).toBe("idle");
  });

  it("only an enemy that shoots all around may be rooted to the spot", () => {
    if (rooted) expect(spec.attacks?.map((attack) => attack.kind)).toEqual(["ring"]);
  });

  it.runIf(spec.behaviour === "orbit")("circles: at its distance it goes sideways, not at him", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const };
    const step = stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: { x: spec.keep!, y: 0 }, rand: fixed(0.5), mayAttack: false });
    expect(Math.abs(step.velocity.x)).toBeLessThan(1);
    expect(Math.abs(step.velocity.y)).toBeCloseTo(spec.chaseSpeed);
  });

  it.runIf(!rooted)("runs toward the hero in any direction and faces him", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const, facing: "right" as const };
    const away = spec.aggroRadius - 5;
    const step = stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: { x: -0.6 * away, y: -0.8 * away }, rand: fixed(0.5), mayAttack: false });
    // Nearer with every step. One that circles does it in a curve, so only the others go down and left at once.
    expect(step.velocity.x * -0.6 + step.velocity.y * -0.8).toBeGreaterThan(0);
    if (spec.behaviour !== "orbit") {
      expect(step.velocity.x).toBeLessThan(0);
      expect(step.velocity.y).toBeLessThan(0);
    }
    expect(step.state.facing).toBe("left");
  });

  it("gives up when the hero gets past the leash, and when there is nobody left", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const };
    expect(stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: { x: spec.leash + 20, y: 0 }, rand: fixed(0.5) }).state.mode).toBe("idle");
    expect(stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: null, rand: fixed(0.5) }).state.mode).toBe("idle");
  });

  it("keeps chasing between the aggro radius and the leash (it does not flicker at the edge)", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const };
    const between = { x: (spec.aggroRadius + spec.leash) / 2, y: 0 };
    expect(stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: between, rand: fixed(0.5), mayAttack: false }).state.mode).toBe("chase");
  });
});

describe.each(swingers)("%s attacking", (kind) => {
  const spec = ENEMIES[kind];
  const swing = swingOf(rulesOf(kind));
  const close = { x: spec.reach.forward - 8, y: 0 };

  it("winds up when the hero is in reach: stops and starts the swing animation", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const, facing: "right" as const };
    const step = stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: close, rand: fixed(0.5) });
    expect(step.state.mode).toBe("windup");
    expect(step.anim).toBe("attack");
    expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.strike).toBe(false);
  });

  it("does not wind up when the hero is near but outside the swing, such as far above", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const, facing: "right" as const };
    const above = { x: 0, y: -60 };
    expect(stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: above, rand: fixed(0.5) }).state.mode).toBe("chase");
  });

  it("hits only after the wind-up, once per attack, then rests", () => {
    const chasing = { ...initialEnemy(rulesOf(kind)), mode: "chase" as const, facing: "right" as const };
    let step = stepEnemy(chasing, rulesOf(kind), { dtMs: 16, target: close, rand: fixed(0.5) });
    const modes: string[] = [step.state.mode];
    let strikeMs = 0;
    let firstStrikeAt = -1;
    for (let elapsed = 0; elapsed < 3000; elapsed += 10) {
      step = stepEnemy(step.state, rulesOf(kind), { dtMs: 10, target: close, rand: fixed(0.5) });
      if (modes[modes.length - 1] !== step.state.mode) modes.push(step.state.mode);
      if (step.strike) {
        strikeMs += 10;
        if (firstStrikeAt < 0) firstStrikeAt = elapsed;
      }
      if (step.state.mode === "cooldown") break;
    }
    expect(modes).toEqual(["windup", "attack", "cooldown"]);
    expect(firstStrikeAt).toBeGreaterThanOrEqual(swing.windupMs - 20);
    expect(strikeMs).toBeGreaterThanOrEqual(swing.activeMs - 20);
    expect(strikeMs).toBeLessThanOrEqual(swing.activeMs + 20);
    expect(step.state.attackId).toBe(1);
  });

  it("rests after the swing, then goes back after the hero", () => {
    const cooling = { ...initialEnemy(rulesOf(kind)), mode: "cooldown" as const, timer: spec.cooldownMs };
    const resting = stepEnemy(cooling, rulesOf(kind), { dtMs: 16, target: close, rand: fixed(0.5) });
    expect(resting.state.mode).toBe("cooldown");
    expect(resting.velocity).toEqual({ x: 0, y: 0 });
    const after = run(cooling, kind, close, spec.cooldownMs + 100, (state) => state.mode !== "cooldown");
    expect(after.state.mode).toBe("chase");
  });

  it("goes idle after the rest when the hero left", () => {
    const cooling = { ...initialEnemy(rulesOf(kind)), mode: "cooldown" as const, timer: 10 };
    const after = run(cooling, kind, { x: spec.leash + 100, y: 0 }, 100, (state) => state.mode !== "cooldown");
    expect(after.state.mode).toBe("idle");
  });

  it("gives a second attack a new id", () => {
    const windup = { ...initialEnemy(rulesOf(kind)), mode: "windup" as const, timer: 1, attackId: 4 };
    expect(stepEnemy(windup, rulesOf(kind), { dtMs: 16, target: close, rand: fixed(0.5) }).state.attackId).toBe(5);
  });
});

describe.each(attackers)("%s attacking", (kind) => {
  const spec = ENEMIES[kind];
  const rules = rulesOf(kind);

  it.each(spec.attacks!.map((attack, index) => [`${attack.kind} (attack ${index + 1})`, attack, index] as const))("can do its %s: warns, does it, then rests", (_, attack, index) => {
    // Somewhere in the attack's range, and for a swing inside the blade's box too.
    const far = attack.kind === "swing" ? Math.max(attack.range[0], Math.min(attack.range[1], spec.reach.forward - 8)) : (attack.range[0] + Math.min(attack.range[1], spec.leash)) / 2;
    expect(far, "in sight").toBeLessThanOrEqual(spec.leash);
    const target = { x: far, y: 0 };
    const chasing = { ...initialEnemy(rules), mode: "chase" as const, facing: "right" as const, phase: attack.phase ?? 0 };
    const started = Array.from({ length: 50 }, (_, roll) => stepEnemy(chasing, rules, { dtMs: 16, target, rand: fixed(roll / 50) })).find((step) => step.state.mode === "windup" && step.state.attack === index);
    expect(started, "it picks this one for some roll").toBeDefined();
    expect(started!.state.timer, "a warning long enough to get away").toBeGreaterThanOrEqual(250);

    let step = started!;
    let did = false;
    for (let elapsed = 0; elapsed < 6000 && step.state.mode !== "cooldown"; elapsed += 16) {
      step = stepEnemy(step.state, rules, { dtMs: 16, target, rand: fixed(0.5) });
      did ||= step.strike || step.contact !== undefined || step.slam !== undefined || step.shots !== undefined || step.summon !== undefined;
    }
    expect(step.state.mode).toBe("cooldown");
    expect(did).toBe(true);
    const rested = run(step.state, kind, target, attack.recoverMs + 100, (state) => state.mode !== "cooldown");
    expect(["chase", "idle"]).toContain(rested.state.mode);
  });
});

describe.each(kinds)("%s taking hits", (kind) => {
  const spec = ENEMIES[kind];
  const stagger = staggerOf(kind);

  it.runIf(spec.hp > stagger)("loses health, is pushed back and plays the hurt animation", () => {
    const result = hurtEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), stagger, { x: 80, y: 0 });
    expect(result).toMatchObject({ applied: true, killed: false });
    expect(result.state.hp).toBe(spec.hp - stagger);
    const step = stepEnemy(result.state, rulesOf(kind), { dtMs: 16, target: { x: -20, y: 0 }, rand: fixed(0.5) });
    expect(step.anim).toBe("hurt");
    expect(step.velocity.x).toBeGreaterThan(0);
  });

  it.runIf(spec.hp > stagger)("is interrupted in the middle of a wind-up", () => {
    const windup = { ...initialEnemy(rulesOf(kind)), mode: "windup" as const, timer: 100 };
    expect(hurtEnemy(windup, rulesOf(kind), stagger, { x: 50, y: 0 }).state.mode).toBe("hurt");
  });

  it.runIf(stagger > 1)("finishes its attack through a hit too light to stop it", () => {
    const windup = { ...initialEnemy(rulesOf(kind)), mode: "windup" as const, timer: 100 };
    const hit = hurtEnemy(windup, rulesOf(kind), stagger - 1, { x: 50, y: 0 });
    expect(hit).toMatchObject({ applied: true, flinched: false, state: { mode: "windup", hp: spec.hp - stagger + 1 } });
  });

  it("fights back after being hit, even one that was idle", () => {
    const hurt = hurtEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), 1, { x: 50, y: 0 }).state;
    if (spec.hp === 1) return expect(hurt.mode).toBe("dead");
    const after = run(hurt, kind, { x: spec.aggroRadius - 10, y: 0 }, spec.hurtMs + 100, (state) => state.mode === "chase" || state.mode === "windup");
    expect(["chase", "windup"]).toContain(after.state.mode);
  });

  it("dies at zero health, plays the death animation, and is removed after the corpse time", () => {
    let state = initialEnemy(rulesOf(kind));
    let killed = false;
    for (let i = 0; i < spec.hp; i++) {
      const result = hurtEnemy(state, rulesOf(kind), 1, { x: 10, y: 0 });
      state = result.state;
      killed = result.killed;
    }
    expect(killed).toBe(true);
    expect(state.mode).toBe("dead");
    const step = stepEnemy(state, rulesOf(kind), { dtMs: 16, target: { x: 10, y: 0 }, rand: fixed(0.5) });
    expect(step.anim).toBe("death");
    expect(step.strike).toBe(false);
    expect(step.removed).toBe(false);
    expect(run(state, kind, null, spec.corpseMs + 100).removed).toBe(true);
  });

  it("ignores hits when dead and hits that do nothing", () => {
    const dead = hurtEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), 99, { x: 1, y: 0 }).state;
    expect(hurtEnemy(dead, rulesOf(kind), 1, { x: 1, y: 0 }).applied).toBe(false);
    expect(hurtEnemy(initialEnemy(rulesOf(kind)), rulesOf(kind), 0, { x: 1, y: 0 }).applied).toBe(false);
  });

  it("does not strike while dead or hurt", () => {
    const hurt = hurtEnemy({ ...initialEnemy(rulesOf(kind)), mode: "attack" as const, timer: 400 }, rulesOf(kind), stagger, { x: 5, y: 0 }).state;
    expect(stepEnemy(hurt, rulesOf(kind), { dtMs: 16, target: { x: 10, y: 0 }, rand: fixed(0.5) }).strike).toBe(false);
  });
});

describe("the enemies of content/enemies.json", () => {
  it("make the skeleton reach further, move slower and take longer to kill than the goblin", () => {
    expect(ENEMIES.skeleton.reach.forward).toBeGreaterThan(ENEMIES.goblin.reach.forward);
    expect(ENEMIES.skeleton.chaseSpeed).toBeLessThan(ENEMIES.goblin.chaseSpeed);
    expect(ENEMIES.skeleton.hp).toBeGreaterThan(ENEMIES.goblin.hp);
  });

  it("never takes more than a heart at once, so three hearts are always at least three mistakes", () => {
    for (const kind of kinds) {
      expect(ENEMIES[kind].damage, kind).toBeLessThanOrEqual(2);
      for (const attack of ENEMIES[kind].attacks ?? []) expect(attack.damage ?? 0, `${kind} ${attack.kind}`).toBeLessThanOrEqual(2);
    }
  });

  it("keeps every body on the ground until its death has played", () => {
    for (const kind of kinds) {
      const death = sourceOf(ENEMIES[kind].character);
      expect(death, kind).toBeDefined();
      expect(ENEMIES[kind].corpseMs, kind).toBeGreaterThanOrEqual(1500);
    }
  });

  it("gives every swing a wind-up of at least a quarter of a second, so it can be dodged", () => {
    for (const kind of kinds) expect(swingOf(rulesOf(kind)).windupMs).toBeGreaterThanOrEqual(250);
  });
});

describe("walkTimeScale", () => {
  it("plays the walk as drawn at the wander speed, or slower, or when it cannot tell", () => {
    expect(walkTimeScale(26, 26)).toBe(1);
    expect(walkTimeScale(10, 26)).toBe(1);
    expect(walkTimeScale(0, 26)).toBe(1);
    expect(walkTimeScale(58, 0)).toBe(1);
    expect(walkTimeScale(Number.NaN, 26)).toBe(1);
  });

  it("speeds up with the enemy, in proportion to how much faster it moves than it wanders", () => {
    expect(walkTimeScale(39, 26)).toBeCloseTo(1.5, 5);
    expect(walkTimeScale(52, 26)).toBeCloseTo(2, 5);
  });

  it("stops speeding up at a cap, so the fastest chaser does not blur its legs", () => {
    expect(walkTimeScale(1000, 14)).toBe(MAX_WALK_TIME_SCALE);
  });

  it.each(kinds)("makes %s chase faster than it wanders, and never by more than the cap", (kind) => {
    const spec = rulesOf(kind);
    if (!spec.walkSpeed) return;
    const scale = walkTimeScale(spec.chaseSpeed, spec.walkSpeed);
    expect(scale).toBeGreaterThan(1);
    expect(scale).toBeLessThanOrEqual(MAX_WALK_TIME_SCALE);
  });
});
