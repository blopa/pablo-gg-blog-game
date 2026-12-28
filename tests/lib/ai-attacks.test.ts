import { describe, expect, it } from "vitest";
import { type EnemyRules, type EnemyState, PATIENCE_MS, enemyRules, hurtEnemy, inArena, initialEnemy, levelled, phaseAt, shotsOf, stepEnemy } from "@/lib/ai";
import type { EnemyAttack, EnemySpec } from "@/lib/enemies";
import { length } from "@/lib/input";
import { isClear, wayFrom, waysTo } from "@/lib/ways";

const fixed = (value: number) => () => value;

const baseSpec: EnemySpec = {
  id: "foe",
  character: "foe",
  behaviour: "melee",
  hp: 10,
  walkSpeed: 20,
  chaseSpeed: 50,
  aggroRadius: 120,
  leash: 200,
  damage: 1,
  reach: { forward: 26, back: 2, up: 18, down: 8 },
  knockback: 90,
  hurtMs: 250,
  cooldownMs: 600,
  corpseMs: 900,
  idleMs: [600, 1200],
  wanderMs: [400, 800],
  hurtbox: { width: 10, height: 18 },
};

// 10 frames at 20 fps: windup 200ms (frames 0-3), active 100ms (frames 4-5), total 500ms.
const timing = { frames: 10, frameRate: 20, strikeFrom: 4, strikeTo: 5 };
const heroBox = { hurtbox: { width: 10, height: 20 }, knockbackDecay: 9 };
const makeRules = (patch: Partial<EnemySpec> = {}): EnemyRules => enemyRules({ ...baseSpec, ...patch }, timing, heroBox);

const chasing = (rules: EnemyRules, extra: Partial<EnemyState> = {}): EnemyState => ({
  ...initialEnemy(rules, fixed(0.5)),
  mode: "chase",
  facing: "right",
  turn: 1,
  ...extra,
});

describe("enemy attack kinds", () => {
  it("runs a swing attack: windup telegraph, blade strike window, then recoverMs cooldown", () => {
    const attack: EnemyAttack = { kind: "swing", range: [0, 50], windupMs: 200, recoverMs: 750 };
    const rules = makeRules({ attacks: [attack] });

    // Start windup in reach.
    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(start.state.mode).toBe("windup");
    expect(start.state.timer).toBe(200);

    // Mid windup reports telegraph progress.
    const mid = stepEnemy(start.state, rules, { dtMs: 100, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(mid.telegraph).toEqual({ attack, progress: 0.5, at: { x: 0, y: 0 } });

    // Windup finishes into attack mode (totalMs - windupMs = 300ms).
    const hitStart = stepEnemy(mid.state, rules, { dtMs: 100, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(hitStart.state.mode).toBe("attack");
    expect(hitStart.state.attackId).toBe(1);

    // During active window (first 100ms of the 300ms attack), strike is true.
    const striking = stepEnemy(hitStart.state, rules, { dtMs: 50, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(striking.strike).toBe(true);

    // After follow-through, enters cooldown with attack.recoverMs (not spec.cooldownMs).
    const recovered = stepEnemy(striking.state, rules, { dtMs: 300, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(recovered.state.mode).toBe("cooldown");
    expect(recovered.state.timer).toBe(750);
  });

  it("keeps telegraph progress in [0, 1] when a swing attack's windupMs differs from the sheet's windupMs", () => {
    const attack: EnemyAttack = { kind: "swing", range: [0, 50], windupMs: 100, recoverMs: 700 };
    const rules = makeRules({ attacks: [attack] });
    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    const next = stepEnemy(start.state, rules, { dtMs: 20, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(next.telegraph!.progress).toBeGreaterThanOrEqual(0);
    expect(next.telegraph!.progress).toBeLessThanOrEqual(1);
  });

  it("lifts the blade slower for a swing that takes longer than its sheet", () => {
    const attack: EnemyAttack = { kind: "swing", range: [0, 50], windupMs: 900, recoverMs: 700 };
    const rules = makeRules({ attacks: [attack] });
    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(start.state.timer).toBe(900);
    const next = stepEnemy(start.state, rules, { dtMs: 450, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(next.telegraph!.progress).toBeCloseTo(0.5);
    expect(next.animSpeed).toBeLessThan(1);
  });

  it("runs a charge attack: winds up, locks aim in the last third, deals contact damage while charging, then recovers", () => {
    const attack: EnemyAttack = { kind: "charge", range: [20, 100], windupMs: 600, activeMs: 300, recoverMs: 850, speed: 200, damage: 2 };
    const rules = makeRules({ attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 60, y: 0 }, rand: fixed(0.5) });
    expect(start.state.mode).toBe("windup");
    expect(start.state.timer).toBe(600);

    // Tracks target while more than a third of windup remains (timer 450 >= 200).
    const tracking = stepEnemy(start.state, rules, { dtMs: 150, target: { x: 0, y: 60 }, rand: fixed(0.5) });
    expect(tracking.state.aim).toEqual({ x: 0, y: 60 });
    expect(tracking.telegraph).toEqual({ attack, progress: 0.25, at: { x: 0, y: 0 } });
    expect(tracking.animSpeed).toBeCloseTo(200 / 600);

    // In the last third (timer 150 < 200), aim is committed and ignores target moving away.
    const committed = stepEnemy(tracking.state, rules, { dtMs: 300, target: { x: -80, y: 0 }, rand: fixed(0.5) });
    expect(committed.state.aim).toEqual({ x: 0, y: 60 });

    // Windup finishes: starts charging along committed aim at attack.speed.
    const launch = stepEnemy(committed.state, rules, { dtMs: 150, target: { x: -80, y: 0 }, rand: fixed(0.5) });
    expect(launch.state.mode).toBe("attack");
    expect(launch.state.timer).toBe(300);
    expect(launch.velocity.x).toBeCloseTo(0);
    expect(launch.velocity.y).toBeCloseTo(200);

    // During charge, emits contact damage.
    const charging = stepEnemy(launch.state, rules, { dtMs: 100, target: { x: -80, y: 0 }, rand: fixed(0.5) });
    expect(charging.contact).toBe(2);
    expect(charging.velocity.y).toBeCloseTo(200);

    // End of charge enters cooldown with recoverMs and stops moving.
    const done = stepEnemy(charging.state, rules, { dtMs: 200, target: { x: -80, y: 0 }, rand: fixed(0.5) });
    expect(done.state.mode).toBe("cooldown");
    expect(done.state.timer).toBe(850);
    expect(done.velocity).toEqual({ x: 0, y: 0 });
    expect(done.contact).toBeUndefined();
  });

  it("runs a leap attack: telegraphs the landing spot, has no contact in mid-air, slams on landing and recovers", () => {
    const attack: EnemyAttack = { kind: "leap", range: [20, 90], windupMs: 400, activeMs: 400, recoverMs: 700, radius: 24, damage: 2 };
    const rules = makeRules({ attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 80, y: 0 }, rand: fixed(0.5) });
    const mid = stepEnemy(start.state, rules, { dtMs: 100, target: { x: 80, y: 40 }, rand: fixed(0.5) });
    expect(mid.telegraph).toEqual({ attack, progress: 0.25, at: { x: 80, y: 40 } });

    // Launch into the air: velocity covers `aim` in `activeMs`.
    const jump = stepEnemy(mid.state, rules, { dtMs: 300, target: { x: 80, y: 40 }, rand: fixed(0.5) });
    expect(jump.state.mode).toBe("attack");
    expect(jump.velocity.x).toBeCloseTo(200);
    expect(jump.velocity.y).toBeCloseTo(100);

    // Mid-air: no contact and no slam yet.
    const airborne = stepEnemy(jump.state, rules, { dtMs: 200, target: { x: 0, y: 0 }, rand: fixed(0.5) });
    expect(airborne.contact).toBeUndefined();
    expect(airborne.slam).toBeUndefined();

    // Landing emits slam and enters cooldown.
    const landed = stepEnemy(airborne.state, rules, { dtMs: 200, target: { x: 0, y: 0 }, rand: fixed(0.5) });
    expect(landed.slam).toEqual({ radius: 24, damage: 2 });
    expect(landed.state.mode).toBe("cooldown");
    expect(landed.state.timer).toBe(700);
  });

  it("runs a slam attack: winds up, slams immediately on release, then recovers", () => {
    const attack: EnemyAttack = { kind: "slam", range: [0, 40], windupMs: 500, recoverMs: 900, radius: 34 };
    const rules = makeRules({ damage: 3, attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(start.state.timer).toBe(500);
    const wind = stepEnemy(start.state, rules, { dtMs: 250, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(wind.telegraph?.progress).toBeCloseTo(0.5);

    const boom = stepEnemy(wind.state, rules, { dtMs: 250, target: { x: 20, y: 0 }, rand: fixed(0.5) });
    expect(boom.slam).toEqual({ radius: 34, damage: 3 });
    expect(boom.state.mode).toBe("cooldown");
    expect(boom.state.timer).toBe(900);
  });

  it("runs a shoot attack: fans shots over spread and recovers", () => {
    const attack: EnemyAttack = { kind: "shoot", range: [30, 120], windupMs: 400, recoverMs: 1100, count: 3, speed: 90, spread: 60 };
    const rules = makeRules({ damage: 2, attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 80, y: 0 }, rand: fixed(0.5) });
    const fired = stepEnemy(start.state, rules, { dtMs: 400, target: { x: 80, y: 0 }, rand: fixed(0.5) });

    expect(fired.state.mode).toBe("cooldown");
    expect(fired.state.timer).toBe(1100);
    expect(fired.shots).toHaveLength(3);
    expect(fired.shots![1].dir.x).toBeCloseTo(1);
    expect(fired.shots![1].dir.y).toBeCloseTo(0);
    expect(fired.shots![0].dir.y).toBeCloseTo(-0.5);
    expect(fired.shots![2].dir.y).toBeCloseTo(0.5);
    expect(fired.shots!.every((shot) => shot.speed === 90 && shot.damage === 2)).toBe(true);
  });

  it("runs a ring attack: fires evenly all around and recovers", () => {
    const attack: EnemyAttack = { kind: "ring", range: [0, 100], windupMs: 600, recoverMs: 1200, count: 4, speed: 70, damage: 1 };
    const rules = makeRules({ attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 50, y: 0 }, rand: fixed(0.5) });
    const fired = stepEnemy(start.state, rules, { dtMs: 600, target: { x: 50, y: 0 }, rand: fixed(0.5) });

    expect(fired.state.mode).toBe("cooldown");
    expect(fired.state.timer).toBe(1200);
    expect(fired.shots).toHaveLength(4);
    expect(fired.shots!.map((shot) => [Math.round(shot.dir.x) + 0, Math.round(shot.dir.y) + 0])).toEqual([
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]);
    // Also verify shotsOf directly for a single unspread shot.
    expect(shotsOf({ kind: "shoot", range: [0, 50], windupMs: 100, recoverMs: 100, count: 1, speed: 50 }, { x: 0, y: 1 }, 2)).toEqual([
      { dir: { x: 0, y: 1 }, speed: 50, damage: 2 },
    ]);
  });

  it("runs a summon attack: emits the enemy kind and count, then recovers", () => {
    const attack: EnemyAttack = { kind: "summon", range: [0, 180], windupMs: 700, recoverMs: 950, enemy: "minion", count: 2 };
    const rules = makeRules({ attacks: [attack] });

    const start = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 60, y: 0 }, rand: fixed(0.5) });
    const called = stepEnemy(start.state, rules, { dtMs: 700, target: { x: 60, y: 0 }, rand: fixed(0.5) });

    expect(called.summon).toEqual({ enemy: "minion", count: 2 });
    expect(called.state.mode).toBe("cooldown");
    expect(called.state.timer).toBe(950);
  });
});

describe("ranged and orbit movement", () => {
  it("makes a ranged enemy back off when too close, approach when far, and strafe in its band", () => {
    const rules = makeRules({ behaviour: "ranged", keep: 100, attacks: [{ kind: "shoot", range: [200, 300], windupMs: 500, recoverMs: 500, count: 1, speed: 80 }] });

    const close = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 50, y: 0 }, rand: fixed(0.5) });
    expect(close.velocity.x).toBeCloseTo(-rules.chaseSpeed);
    expect(close.velocity.y).toBeCloseTo(0);

    const far = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 140, y: 0 }, rand: fixed(0.5) });
    expect(far.velocity.x).toBeCloseTo(rules.chaseSpeed);
    expect(far.velocity.y).toBeCloseTo(0);

    const band = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 100, y: 0 }, rand: fixed(0.5) });
    expect(band.velocity.x).toBeCloseTo(0);
    expect(Math.abs(band.velocity.y)).toBeCloseTo(rules.walkSpeed);
  });

  it("makes an orbit enemy circle at its keep distance and drift back toward it when closer or further", () => {
    const rules = makeRules({ behaviour: "orbit", keep: 60, attacks: [{ kind: "charge", range: [200, 300], windupMs: 500, activeMs: 200, recoverMs: 500, speed: 150 }] });

    const exact = stepEnemy(chasing(rules, { turn: 1 }), rules, { dtMs: 16, target: { x: 60, y: 0 }, rand: fixed(0.5) });
    expect(exact.velocity.x).toBeCloseTo(0);
    expect(exact.velocity.y).toBeCloseTo(rules.chaseSpeed);

    const closer = stepEnemy(chasing(rules, { turn: 1 }), rules, { dtMs: 16, target: { x: 30, y: 0 }, rand: fixed(0.5) });
    expect(closer.velocity.x).toBeLessThan(0);
    expect(closer.velocity.y).toBeGreaterThan(0);
    expect(length(closer.velocity)).toBeCloseTo(rules.chaseSpeed);

    const further = stepEnemy(chasing(rules, { turn: 1 }), rules, { dtMs: 16, target: { x: 120, y: 0 }, rand: fixed(0.5) });
    expect(further.velocity.x).toBeGreaterThan(0);
    expect(further.velocity.y).toBeGreaterThan(0);
    expect(length(further.velocity)).toBeCloseTo(rules.chaseSpeed);
  });
});

describe("mayAttack", () => {
  it("holds back attacks and paces around when it is not its turn", () => {
    const melee = makeRules();
    const close = stepEnemy(chasing(melee), melee, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5), mayAttack: false });
    expect(close.state.mode).toBe("chase");
    expect(close.velocity.x).toBeCloseTo(0);
    expect(Math.abs(close.velocity.y)).toBeCloseTo(melee.walkSpeed);

    const armed = makeRules({ attacks: [{ kind: "slam", range: [0, 50], windupMs: 400, recoverMs: 500, radius: 30 }] });
    const waited = stepEnemy(chasing(armed), armed, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.5), mayAttack: false });
    expect(waited.state.mode).toBe("chase");
  });
});

describe("poise", () => {
  it("absorbs hits below poise without flinching, wakes an idle enemy, and flinches once strain reaches poise", () => {
    const rules = makeRules({ hp: 10, poise: 4 });

    // Idle enemy hit below poise wakes into chase without flinching.
    const idle = initialEnemy(rules, fixed(0.5));
    const wake = hurtEnemy(idle, rules, 1, { x: 80, y: 0 });
    expect(wake).toMatchObject({ applied: true, killed: false, flinched: false });
    expect(wake.state.mode).toBe("chase");
    expect(wake.state.strain).toBe(1);

    // Mid-windup hit below poise keeps winding up.
    const winding: EnemyState = { ...wake.state, mode: "windup", timer: 200 };
    const tough = hurtEnemy(winding, rules, 2, { x: 80, y: 0 });
    expect(tough.flinched).toBe(false);
    expect(tough.state.mode).toBe("windup");
    expect(tough.state.strain).toBe(3);

    // Reaching poise (3 + 1 >= 4) flinches and resets strain.
    const broken = hurtEnemy(tough.state, rules, 1, { x: 80, y: 0 });
    expect(broken.flinched).toBe(true);
    expect(broken.state.mode).toBe("hurt");
    expect(broken.state.strain).toBe(0);
    expect(broken.state.knock).toEqual({ x: 80, y: 0 });
  });
});

describe("phases and owed attacks", () => {
  it("computes the boss phase from health share", () => {
    const spec = { phases: [0.6, 0.3] };
    expect(phaseAt(spec, 1)).toBe(0);
    expect(phaseAt(spec, 0.61)).toBe(0);
    expect(phaseAt(spec, 0.6)).toBe(1);
    expect(phaseAt(spec, 0.3)).toBe(2);
    expect(phaseAt({}, 0.1)).toBe(0);
  });

  it("does not call for more help while the last help is standing, and calls the help it owes once it is gone", () => {
    const rules = makeRules({ attacks: [
      { kind: "summon", range: [0, 180], windupMs: 700, recoverMs: 950, enemy: "minion", count: 3 },
      { kind: "slam", range: [0, 180], windupMs: 400, recoverMs: 500, radius: 30 },
    ] });
    const step = (state: EnemyState, helped: boolean, roll: number) => stepEnemy(state, rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(roll), helped }).state;
    expect(step(chasing(rules), false, 0).attack).toBe(0);
    for (const roll of [0, 0.5, 0.99]) expect(step(chasing(rules), true, roll)).toMatchObject({ mode: "windup", attack: 1 });
    expect(step({ ...chasing(rules), owed: 0 }, true, 0)).toMatchObject({ mode: "windup", attack: 1, owed: 0 });
    expect(step({ ...chasing(rules), owed: 0 }, false, 0)).toMatchObject({ mode: "windup", attack: 0, owed: null });
  });

  it("flinches on a phase mark despite poise, owes the phase's attack, and uses it first on chase", () => {
    const rules = makeRules({
      hp: 10,
      poise: 20,
      phases: [0.5],
      attacks: [
        { kind: "slam", range: [0, 40], windupMs: 400, recoverMs: 500, radius: 30 },
        { kind: "summon", range: [0, 40], windupMs: 800, recoverMs: 600, enemy: "minion", count: 2, phase: 1 },
      ],
    });

    // Phase 1 attack is unavailable at phase 0.
    const phase0 = stepEnemy(chasing(rules), rules, { dtMs: 16, target: { x: 20, y: 0 }, rand: fixed(0.99) });
    expect(phase0.state.attack).toBe(0);

    // Drop HP from 10 to 5 (share = 0.5 <= 0.5): phase rises to 1, flinches despite poise 20, owes attack 1.
    const hit = hurtEnemy(chasing(rules), rules, 5, { x: 60, y: 0 });
    expect(hit).toMatchObject({ applied: true, killed: false, flinched: true, phaseUp: true });
    expect(hit.state.phase).toBe(1);
    expect(hit.state.owed).toBe(1);
    expect(hit.state.mode).toBe("hurt");

    // Once back in chase, the owed attack starts immediately even out of range and with mayAttack false.
    const back = stepEnemy({ ...hit.state, mode: "chase", timer: 0 }, rules, { dtMs: 16, target: { x: 150, y: 0 }, rand: fixed(0), mayAttack: false });
    expect(back.state.mode).toBe("windup");
    expect(back.state.attack).toBe(1);
    expect(back.state.owed).toBeNull();
    expect(back.state.timer).toBe(800);
  });
});

describe("inArena", () => {
  const far = (spec: EnemyRules) => stepEnemy(initialEnemy(spec, () => 0.5), spec, { dtMs: 16, target: { x: 400, y: 0 }, rand: () => 0.5 }).state.mode;

  it("wakes an enemy up from across the room, which would not notice the hero otherwise", () => {
    expect(far(makeRules())).not.toBe("chase");
    expect(far(inArena(makeRules()))).toBe("chase");
  });

  it("changes nothing else about it", () => {
    const { aggroRadius, leash, ...rest } = baseSpec;
    expect(aggroRadius).toBeLessThan(leash);
    expect(inArena(baseSpec)).toMatchObject(rest);
  });
});

describe("something solid in between", () => {
  const leap: EnemyAttack = { kind: "leap", range: [10, 100], windupMs: 500, recoverMs: 500, activeMs: 300, radius: 20 };
  const ring: EnemyAttack = { kind: "ring", range: [0, 100], windupMs: 500, recoverMs: 500, count: 4, speed: 60 };
  const chasing = (rules: EnemyRules, patch: Partial<EnemyState> = {}) => ({ ...initialEnemy(rules, () => 0.5), mode: "chase" as const, ...patch });
  const input = { dtMs: 16, target: { x: 50, y: 0 }, rand: () => 0.5 };

  it("walks the way round instead of leaping into the wall", () => {
    const rules = makeRules({ attacks: [leap] });
    expect(stepEnemy(chasing(rules), rules, input).state.mode).toBe("windup");
    const step = stepEnemy(chasing(rules), rules, { ...input, detour: { x: 0, y: 1 } });
    expect(step.state.mode).toBe("chase");
    expect(step.velocity).toEqual({ x: 0, y: rules.chaseSpeed });
  });

  it("still does what does not cross the ground in between", () => {
    const rules = makeRules({ attacks: [leap, ring] });
    expect(stepEnemy(chasing(rules), rules, { ...input, detour: { x: 0, y: 1 } }).state).toMatchObject({ mode: "windup", attack: 1 });
  });

  it("keeps the attack it owes for when the way is clear", () => {
    const rules = makeRules({ attacks: [leap] });
    const held = stepEnemy(chasing(rules, { owed: 0 }), rules, { ...input, detour: { x: 0, y: 1 } }).state;
    expect(held).toMatchObject({ mode: "chase", owed: 0 });
    expect(stepEnemy(held, rules, input).state).toMatchObject({ mode: "windup", attack: 0, owed: null });
  });

  it("walks straight at the hero when there is no way round either", () => {
    const rules = makeRules({ attacks: [leap] });
    expect(stepEnemy(chasing(rules), rules, { ...input, detour: null }).velocity.x).toBeGreaterThan(0);
  });
});

describe("levelled", () => {
  it("leaves level 1 and below unchanged", () => {
    expect(levelled(baseSpec, 1)).toBe(baseSpec);
    expect(levelled(baseSpec, 0)).toBe(baseSpec);
  });

  it("scales health by 35% per level above 1 and adds 1 damage from level 4", () => {
    expect(levelled(baseSpec, 2)).toMatchObject({ hp: 14, damage: 1 });
    expect(levelled(baseSpec, 3)).toMatchObject({ hp: 17, damage: 1 });
    expect(levelled(baseSpec, 4)).toMatchObject({ hp: 21, damage: 2 });
    expect(levelled(baseSpec, 5)).toMatchObject({ hp: 24, damage: 2 });
  });
});

describe("losing patience", () => {
  const shoot: EnemyAttack = { kind: "shoot", range: [40, 130], windupMs: 700, recoverMs: 900, count: 1, speed: 90 };
  const leap: EnemyAttack = { kind: "leap", range: [20, 130], windupMs: 520, recoverMs: 700, activeMs: 380, radius: 20 };
  const tooClose = { dtMs: 16, target: { x: 25, y: 0 }, rand: fixed(0.5) };

  it("keeps an attack to its distance at first, and does it from too close after a while without one", () => {
    const rules = makeRules({ behaviour: "ranged", keep: 80, attacks: [shoot] });
    expect(stepEnemy(chasing(rules, { timer: -PATIENCE_MS + 100 }), rules, tooClose).state.mode).toBe("chase");
    expect(stepEnemy(chasing(rules, { timer: -PATIENCE_MS }), rules, tooClose).state.mode).toBe("windup");
  });

  it("never does one from too far, or out of its turn", () => {
    const rules = makeRules({ behaviour: "ranged", keep: 80, attacks: [shoot] });
    expect(stepEnemy(chasing(rules, { timer: -9000 }), rules, { ...tooClose, target: { x: 150, y: 0 } }).state.mode).toBe("chase");
    expect(stepEnemy(chasing(rules, { timer: -9000 }), rules, { ...tooClose, mayAttack: false }).state.mode).toBe("chase");
  });

  // Found by a bot: a spider and an archer trembling for ever beside a hero in the corner under a rock.
  it.each([
    ["an archer", { behaviour: "ranged", keep: 86, attacks: [shoot] }, { x: 35, y: 26 }, { width: 10, height: 6 }],
    ["a big spider", { behaviour: "orbit", keep: 70, chaseSpeed: 64, attacks: [leap] }, { x: 62, y: 28 }, { width: 16, height: 6 }],
  ] as const)("gets %s round a corner to a hero who hides behind it", (_name, patch, start, body) => {
    // The hero stands under the left end of a rock; they are above it, to his left.
    const rock = ["4,2", "3,3", "4,3", "5,3", "4,4"];
    const solid = ({ x, y }: { x: number; y: number }) => rock.includes(`${x},${y}`) || x < 0 || y < 0 || x > 9 || y > 9;
    const hero = { x: 3 * 16 + 6, y: 4 * 16 + 6 };
    const ways = waysTo(hero, solid);
    const rules = makeRules({ ...patch, attacks: [...patch.attacks] } as Partial<EnemySpec>);
    let at: { x: number; y: number } = { ...start };
    let state = chasing(rules);
    let waited = 0;
    for (; state.mode === "chase" && waited < 8000; waited += 16) {
      const detour = isClear(at, hero, solid, body) ? undefined : wayFrom(ways, at);
      const step = stepEnemy(state, rules, { dtMs: 16, target: { x: hero.x - at.x, y: hero.y - at.y }, rand: fixed(0.5), detour });
      state = step.state;
      const to = { x: at.x + step.velocity.x * 0.016, y: at.y + step.velocity.y * 0.016 };
      const free = (x: number, y: number) => ![x - body.width / 2, x + body.width / 2 - 0.01].some((px) => [y - body.height, y - 0.01].some((py) => solid({ x: Math.floor(px / 16), y: Math.floor(py / 16) })));
      at = { x: free(to.x, at.y) ? to.x : at.x, y: free(at.x, to.y) ? to.y : at.y };
    }
    expect(state.mode).toBe("windup");
    expect(waited).toBeLessThan(PATIENCE_MS + 2000);
  });
});
