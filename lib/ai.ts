import { decayKnockback, inReach } from "./combat";
import type { EnemyAttack, EnemySpec } from "./enemies";
import { type Facing, type Vec, nextFacing, normalize } from "./input";
import { type AttackTiming, type SwingTimes, attackMs } from "./sprites";

// An enemy as a pure state machine, like the hero: what it sees and how much time passed in,
// velocity, animation and "is the blade out" out. The Phaser layer moves the sprite and asks the
// combat module whether the hero was in the swing.
//
//   idle <-> wander --(hero inside aggro radius)--> chase --(hero in reach)--> windup -> attack -> cooldown -> chase
//   any state --(hit)--> hurt -> chase,   any state --(hit at 0 hp)--> dead -> removed
//
// The machine is the same for every enemy; the numbers come from its entry in enemies.json. Behaviours:
//   melee   all of the above.
//   guard   never wanders: it stands idle until the hero comes inside its aggro radius.
//   ranged  stays about `keep` away: closer it backs off, further it comes nearer.
//   orbit   circles the hero at `keep`.
//
// An enemy with `attacks` picks one of those that fit the distance instead of the plain swing (enemies.ts says
// what each kind does). What an attack throws, calls or hits comes out of the step for the scene to act on.

export type EnemyMode = "idle" | "wander" | "chase" | "windup" | "attack" | "cooldown" | "hurt" | "dead";

export type EnemyAnim = "idle" | "walk" | "attack" | "hurt" | "death";

export type EnemyState = {
  mode: EnemyMode;
  /** Time left in the current mode. */
  timer: number;
  hp: number;
  facing: Facing;
  /** Where a wandering enemy walks. */
  dir: Vec;
  /** Counts attacks, so the scene hurts the hero at most once per swing. */
  attackId: number;
  /** The push from the last hit, fading out. */
  knock: Vec;
  /** Which of its `attacks` is going on or was last, or -1 for the plain swing. */
  attack: number;
  /** Where a charge or a leap goes: a direction, or the way to the spot, fixed when it starts. */
  aim: Vec;
  /** Damage taken since the last hit that stopped it. */
  strain: number;
  /** A boss's phase, and an attack it owes: the first thing it does in a new one. */
  phase: number;
  owed: number | null;
  /** Which way round it circles. */
  turn: 1 | -1;
};

export type EnemyInput = {
  dtMs: number;
  /** The hero's feet minus the enemy's feet, or null when there is nobody to fight (the hero is dead). */
  target: Vec | null;
  /** A random number in [0, 1). A parameter so tests can control it. */
  rand: () => number;
  /** False while enough others are attacking: it waits its turn. Left out: true. */
  mayAttack?: boolean;
  /** Set when something solid stands between it and the hero: the way round (a direction), or null when there is none. */
  detour?: Vec | null;
  /** True while somebody who was called is still standing: nobody calls for more help until then. Left out: false. */
  helped?: boolean;
};

/** Something thrown: which way and how fast. */
export type Shot = { dir: Vec; speed: number; damage: number };

/** The warning before an attack, for the scene to draw. */
export type Telegraph = { attack: EnemyAttack | null; /** 0 when it starts, 1 when it comes. */ progress: number; /** Where it will land, from the enemy's feet. */ at: Vec };

export type EnemyStep = {
  state: EnemyState;
  velocity: Vec;
  anim: EnemyAnim;
  /** The blade is out: if the hero is in the swing's box now, he is hit (once per `state.attackId`). */
  strike: boolean;
  /** The body has been lying there long enough: take it away. */
  removed: boolean;
  /** How fast to play the animation (1 as drawn), so a long warning is a slow one. */
  animSpeed?: number;
  telegraph?: Telegraph;
  /** Whatever touches it now is hurt this much (a charge, a leap). */
  contact?: number;
  /** Everything within `radius` of its feet is hit, now. */
  slam?: { radius: number; damage: number };
  shots?: Shot[];
  summon?: { enemy: string; count: number };
};

/**
 * An enemy's spec (enemies.json) with what the state machine also needs: its swing (from its
 * character's attack), the box it aims at (the hero's hurtbox) and how fast a push on it fades.
 */
export type EnemyRules = EnemySpec & { swing: SwingTimes; targetHurtbox: { width: number; height: number }; knockbackDecay: number };

export const enemyRules = (spec: EnemySpec, attack: AttackTiming, hero: { hurtbox: { width: number; height: number }; knockbackDecay: number }): EnemyRules => ({
  ...spec,
  swing: attackMs(attack),
  targetHurtbox: hero.hurtbox,
  knockbackDecay: hero.knockbackDecay,
});

/** The animations an enemy's character sheet must have: the ones stepEnemy plays. */
export const ENEMY_ANIMS: readonly EnemyAnim[] = ["idle", "walk", "attack", "hurt", "death"];

const between = ([min, max]: readonly [number, number], rand: () => number) => min + (max - min) * rand();

export function initialEnemy(spec: EnemyRules, rand: () => number = Math.random): EnemyState {
  return {
    mode: "idle",
    timer: between(spec.idleMs, rand),
    hp: spec.hp,
    facing: rand() < 0.5 ? "left" : "right",
    dir: { x: 0, y: 0 },
    attackId: 0,
    knock: { x: 0, y: 0 },
    attack: -1,
    aim: { x: 0, y: 0 },
    strain: 0,
    phase: 0,
    owed: null,
    turn: rand() < 0.5 ? 1 : -1,
  };
}

/** The phase of a boss with this share of its health left: how many of its marks it has gone under. */
export const phaseAt = (spec: Pick<EnemySpec, "phases">, share: number) => (spec.phases ?? []).filter((mark) => share <= mark).length;

/** The attacks that cross the ground between the two: with something solid in it they would end against that. */
const NEEDS_WAY: ReadonlySet<EnemyAttack["kind"]> = new Set(["charge", "leap", "shoot"]);

/** What can be done now at all: nothing is in the way of what crosses the ground, and the last help is gone before more is called. */
const possible = ({ kind }: EnemyAttack, clear: boolean, helped: boolean) => (clear || !NEEDS_WAY.has(kind)) && !(helped && kind === "summon");

/**
 * How long an enemy goes after the hero without getting to attack before it loses patience. Until then it is
 * particular about its distance, and next to a corner that has no end: a step closer it is too close and backs
 * off, a step back the corner is in the way and it comes closer.
 */
export const PATIENCE_MS = 1200;

/** The attacks that fit: the phase has them, the hero is at their distance (not too close is for the patient) and they can be done now. */
const fitting = (spec: EnemyRules, state: EnemyState, away: number, clear: boolean, helped: boolean, restless: boolean) =>
  (spec.attacks ?? [])
    .map((attack, index) => ({ attack, index }))
    .filter(({ attack }) => (attack.phase ?? 0) <= state.phase && (restless || away >= attack.range[0]) && away <= attack.range[1] && possible(attack, clear, helped));

function pickAttack(options: readonly { attack: EnemyAttack; index: number }[], last: number, rand: () => number): number {
  // Not the same one twice in a row when there is a choice.
  const others = options.filter(({ index }) => index !== last);
  const list = others.length > 0 ? others : options;
  let roll = rand() * list.reduce((sum, { attack }) => sum + (attack.weight ?? 1), 0);
  for (const { attack, index } of list) {
    roll -= attack.weight ?? 1;
    if (roll < 0) return index;
  }
  return list[list.length - 1].index;
}

const turned = ({ x, y }: Vec, degrees: number): Vec => {
  const angle = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};

/** What a `shoot` or a `ring` throws. */
export function shotsOf(attack: EnemyAttack, dir: Vec, damage: number): Shot[] {
  const count = attack.count ?? 1;
  const speed = attack.speed ?? 0;
  if (attack.kind === "ring") return Array.from({ length: count }, (_, index) => ({ dir: turned(dir, (360 / count) * index), speed, damage }));
  const spread = count > 1 ? (attack.spread ?? 0) : 0;
  return Array.from({ length: count }, (_, index) => ({ dir: turned(dir, count > 1 ? -spread / 2 + (spread / (count - 1)) * index : 0), speed, damage }));
}

const still: Vec = { x: 0, y: 0 };
const scale = (v: Vec, factor: number): Vec => ({ x: v.x * factor, y: v.y * factor });
const distance = (v: Vec) => Math.hypot(v.x, v.y);

/** The most the walk plays faster than it was drawn for: past this the legs blur, so a very fast chaser still slips. */
export const MAX_WALK_TIME_SCALE = 2.5;

/**
 * How fast the walk animation plays for an enemy moving at `speed`. The walk is drawn and timed for the wander
 * speed; an enemy that chases at two or three times that would glide over the ground on legs that move as if it
 * were strolling, so its feet speed up with it. Never slower than drawn, and capped.
 */
export function walkTimeScale(speed: number, walkSpeed: number): number {
  if (!(walkSpeed > 0) || !(speed > walkSpeed)) return 1;
  return Math.min(MAX_WALK_TIME_SCALE, speed / walkSpeed);
}

/** The times of this enemy's swing: the wind-up is the telegraph, the hit is a short window. */
export const swingOf = (spec: EnemyRules) => spec.swing;

export function stepEnemy(state: EnemyState, spec: EnemyRules, input: EnemyInput): EnemyStep {
  const swing = spec.swing;
  const { dtMs, target, rand } = input;
  const timer = state.timer - dtMs;
  const aggro = target !== null && distance(target) <= spec.aggroRadius;
  const hunting = target !== null && distance(target) <= spec.leash;

  const done = (patch: Partial<EnemyState>, velocity: Vec, anim: EnemyAnim, strike = false): EnemyStep => ({
    state: { ...state, timer, ...patch },
    velocity,
    anim,
    strike,
    removed: false,
  });
  const toIdle = (): EnemyStep =>
    done({ mode: "idle", timer: between(spec.idleMs, rand), knock: still }, still, "idle");

  /** A swing cannot come before the sprite has lifted its blade; one that takes longer lifts it slower. */
  const windupOf = (attack: EnemyAttack | null) => (!attack ? swing.windupMs : attack.kind === "swing" ? Math.max(swing.windupMs, attack.windupMs) : attack.windupMs);

  switch (state.mode) {
    case "dead":
      return {
        state: { ...state, timer, knock: decayKnockback(state.knock, dtMs, spec.knockbackDecay) },
        velocity: decayKnockback(state.knock, dtMs, spec.knockbackDecay),
        anim: "death",
        strike: false,
        removed: timer <= 0,
      };

    case "hurt": {
      const knock = decayKnockback(state.knock, dtMs, spec.knockbackDecay);
      if (timer > 0) return done({ knock }, knock, "hurt");
      // Being hit wakes the enemy up, wherever the hero is inside its leash.
      return hunting ? done({ mode: "chase", timer: 0, knock: still }, still, "idle") : toIdle();
    }

    case "windup": {
      const attack = spec.attacks?.[state.attack] ?? null;
      const total = windupOf(attack);
      if (timer > 0) {
        // It follows the hero with its eyes until the last third, and then it is committed.
        const committed = timer < total / 3;
        const aim = attack && !committed && target ? target : state.aim;
        const facing = attack && !committed && target ? nextFacing(state.facing, target.x) : state.facing;
        return {
          ...done({ aim, facing }, still, "attack"),
          animSpeed: total > 0 ? Math.min(1, swing.windupMs / total) : 1,
          telegraph: { attack, progress: total > 0 ? 1 - timer / total : 1, at: attack?.kind === "leap" ? aim : still },
        };
      }
      const attackId = state.attackId + 1;
      if (!attack || attack.kind === "swing") return done({ mode: "attack", timer: swing.totalMs - swing.windupMs, attackId }, still, "attack");
      const damage = attack.damage ?? spec.damage;
      const ahead: Vec = distance(state.aim) > 0.001 ? normalize(state.aim) : { x: state.facing === "right" ? 1 : -1, y: 0 };
      if (attack.kind === "charge") return done({ mode: "attack", timer: attack.activeMs!, attackId, aim: ahead }, scale(ahead, attack.speed!), "walk");
      if (attack.kind === "leap") return done({ mode: "attack", timer: attack.activeMs!, attackId }, scale(state.aim, 1000 / attack.activeMs!), "attack");
      // The rest happen at once, and then it stands there.
      const over = done({ mode: "cooldown", timer: attack.recoverMs, attackId }, still, "attack");
      if (attack.kind === "slam") return { ...over, slam: { radius: attack.radius!, damage } };
      if (attack.kind === "summon") return { ...over, summon: { enemy: attack.enemy!, count: attack.count! } };
      return { ...over, shots: shotsOf(attack, ahead, damage) };
    }

    case "attack": {
      const attack = spec.attacks?.[state.attack];
      if (attack && attack.kind !== "swing") {
        const damage = attack.damage ?? spec.damage;
        const leap = attack.kind === "leap";
        if (timer > 0) {
          const velocity = leap ? scale(state.aim, 1000 / attack.activeMs!) : scale(state.aim, attack.speed!);
          // In the air it goes over the hero: only the landing hurts.
          return { ...done({ facing: nextFacing(state.facing, state.aim.x) }, velocity, leap ? "attack" : "walk"), ...(leap ? {} : { contact: damage }) };
        }
        return { ...done({ mode: "cooldown", timer: attack.recoverMs }, still, "idle"), ...(leap ? { slam: { radius: attack.radius!, damage } } : {}) };
      }
      // The first part of the attack is the hit window, the rest is the follow-through.
      const strike = state.timer > swing.totalMs - swing.windupMs - swing.activeMs;
      if (timer > 0) return done({}, still, "attack", strike);
      return done({ mode: "cooldown", timer: attack ? attack.recoverMs : spec.cooldownMs }, still, "idle", strike);
    }

    case "cooldown":
      if (timer > 0) return done({}, still, "idle");
      return aggro ? done({ mode: "chase", timer: 0 }, still, "idle") : toIdle();

    case "chase": {
      if (!hunting || !target) return toIdle();
      const facing = nextFacing(state.facing, target.x);
      const away = distance(target);
      const toward = normalize(target);
      const ready = input.mayAttack !== false;
      const near = inReach(target, facing, spec.reach, spec.targetHurtbox);
      const clear = input.detour === undefined;
      const helped = input.helped === true;
      // The timer goes on below zero for as long as it is after him.
      const restless = ready && timer < -PATIENCE_MS;

      if (spec.attacks) {
        const owed = state.owed;
        if (owed !== null && possible(spec.attacks[owed], clear, helped)) return done({ mode: "windup", timer: windupOf(spec.attacks[owed]), attack: owed, owed: null, facing, aim: target }, still, "attack");
        const options = fitting(spec, state, away, clear, helped, restless).filter(({ attack }) => attack.kind !== "swing" || near);
        if (ready && options.length > 0) {
          const index = pickAttack(options, state.attack, rand);
          const attack = spec.attacks[index];
          return done({ mode: "windup", timer: windupOf(attack), attack: index, facing, aim: target }, still, "attack");
        }
      } else if (near && ready) return done({ mode: "windup", timer: swing.windupMs, facing }, still, "attack");

      // Something is in the way: round it first, whatever it would do from here.
      if (input.detour && (restless || !near)) return done({ facing: nextFacing(state.facing, input.detour.x) }, scale(input.detour, spec.chaseSpeed), "walk");

      const around: Vec = { x: -toward.y * state.turn, y: toward.x * state.turn };
      const keep = spec.keep ?? 0;
      if (spec.behaviour === "orbit") {
        // Round and round, drifting back to its distance.
        const drift = Math.max(-1, Math.min(1, (away - keep) / keep));
        return done({ facing }, scale(normalize({ x: around.x + toward.x * drift * 1.5, y: around.y + toward.y * drift * 1.5 }), spec.chaseSpeed), "walk");
      }
      if (spec.behaviour === "ranged") {
        if (away < keep * 0.7) return done({ facing }, scale(toward, -spec.chaseSpeed), "walk");
        if (away > keep * 1.2) return done({ facing }, scale(toward, spec.chaseSpeed), "walk");
        return done({ facing }, scale(around, spec.walkSpeed), "walk");
      }
      // Close, but it is somebody else's turn: it paces about instead of standing on the hero's toes.
      if (!ready && away < Math.max(40, spec.reach.forward * 1.5)) return done({ facing }, scale(around, spec.walkSpeed), "walk");
      if (near) return done({ facing }, still, "idle");
      return done({ facing }, scale(toward, spec.chaseSpeed), "walk");
    }

    case "wander": {
      if (aggro) return done({ mode: "chase", timer: 0 }, still, "idle");
      if (timer <= 0) return toIdle();
      return done({ facing: nextFacing(state.facing, state.dir.x) }, scale(state.dir, spec.walkSpeed), "walk");
    }

    case "idle": {
      if (aggro) return done({ mode: "chase", timer: 0 }, still, "idle");
      if (timer > 0 || spec.behaviour === "guard") return done({}, still, "idle");
      const angle = rand() * Math.PI * 2;
      return done(
        { mode: "wander", timer: between(spec.wanderMs, rand), dir: { x: Math.cos(angle), y: Math.sin(angle) } },
        still,
        "idle",
      );
    }
  }
}

export type EnemyHit = {
  state: EnemyState;
  applied: boolean;
  killed: boolean;
  /** The hit stopped what it was doing. False for one with poise left. */
  flinched?: boolean;
  /** A boss went under one of its marks. */
  phaseUp?: boolean;
};

/** The hero's sword landed. `knock` is the push in pixels per second. A dead enemy cannot be hit. */
export function hurtEnemy(state: EnemyState, spec: EnemyRules, damage: number, knock: Vec): EnemyHit {
  if (state.mode === "dead" || damage <= 0) return { state, applied: false, killed: false };
  const hp = Math.max(0, state.hp - damage);
  if (hp === 0) {
    return { state: { ...state, mode: "dead", hp, timer: spec.corpseMs, knock }, applied: true, killed: true, flinched: true };
  }
  const phase = Math.max(state.phase, phaseAt(spec, hp / spec.hp));
  if (phase > state.phase) {
    const owed = (spec.attacks ?? []).findIndex((attack) => attack.phase === phase);
    return { state: { ...state, mode: "hurt", hp, timer: spec.hurtMs, knock, strain: 0, phase, owed: owed === -1 ? null : owed }, applied: true, killed: false, flinched: true, phaseUp: true };
  }
  const strain = state.strain + damage;
  // Wide awake now, but not stopped: an idle one still turns on the hero.
  if (strain < (spec.poise ?? 0)) return { state: { ...state, hp, strain, ...(state.mode === "idle" || state.mode === "wander" ? { mode: "chase", timer: 0 } : {}) }, applied: true, killed: false, flinched: false };
  return { state: { ...state, mode: "hurt", hp, timer: spec.hurtMs, knock, strain: 0 }, applied: true, killed: false, flinched: true };
}

/** Further than any room is wide. */
const ANYWHERE = 100_000;

/** `spec` for a fight behind shut gates: it knows where the hero is and never gives up, so nobody has to go looking for the last one. */
export const inArena = <T extends EnemySpec>(spec: T): T => ({ ...spec, aggroRadius: ANYWHERE, leash: ANYWHERE });

/** `spec` made harder for `level` (1 is as written): more health, and from level 4 a harder hit. */
export function levelled<T extends EnemySpec>(spec: T, level: number): T {
  if (level <= 1) return spec;
  return { ...spec, hp: Math.round(spec.hp * (1 + 0.35 * (level - 1))), damage: spec.damage + (level >= 4 ? 1 : 0) };
}
