import { blinkVisible, decayKnockback, fullHealth, heal, knockbackVelocity, takeDamage, tickHealth, type Health } from "./combat";
import { type Facing, type Vec, length, nextFacing, normalize } from "./input";
import type { Ability, ComboHit, HeroSpec } from "./manifest";
import { type AttackTiming, type SwingTimes, attackMs } from "./sprites";

// The hero as a pure state machine: input and elapsed time in, velocity and animation out. The
// Phaser layer only applies the result to the sprite and asks the combat module who was hit. Every
// number comes from the rules passed in (content/game.json and the hero's sheet).

export type HeroAnim = "idle" | "walk" | "roll" | "attack" | "hurt" | "death" | "tool";

export type HeroMode = "free" | "roll" | "attack" | "tool" | "hurt" | "dead";

/** What kind of attack `mode: "attack"` is: a swing of the combo, the strike out of a roll, or the charged spin. */
export type HeroMove = "swing" | "dash" | "spin";

/** The share of a tool animation that passes before the tool lands (the gate opens, the ground gives). An engine constant, like the swing's windup. */
export const TOOL_STRIKE_AT = 0.6;

export type HeroState = {
  mode: HeroMode;
  /** Time left in the current roll. */
  rollLeft: number;
  /** Time until the next roll is allowed. */
  cooldown: number;
  /** Time left in the current swing, and the pause before the next one is allowed. */
  attackLeft: number;
  attackCooldown: number;
  /** Counts swings, so the scene can hit each enemy once per swing. */
  swing: number;
  move: HeroMove;
  /** Which swing of the combo this is (or was the last one), and how long the next one still counts as part of it. */
  combo: number;
  comboLeft: number;
  /** The button pressed while the hero was busy, and how long it still counts. */
  buffered: "attack" | "roll" | null;
  bufferLeft: number;
  /** How long the attack button has been held, for the spin. */
  charge: number;
  /** Using a tool: time left, how long the whole animation lasts, which animation, and whether the tool has landed yet. */
  toolLeft: number;
  toolMs: number;
  toolAnim: string;
  toolHit: boolean;
  hurtLeft: number;
  /** Time left until the respawn, while dead. */
  deadLeft: number;
  /** The push from the last hit, fading out. */
  knock: Vec;
  health: Health;
  facing: Facing;
  /** The last direction the hero moved in. Rolls use it when no key is held. */
  aim: Vec;
  rollDir: Vec;
};

export type HeroInput = {
  /** Movement direction, at most length 1. */
  move: Vec;
  /** True on the update the roll button was pressed. */
  roll: boolean;
  /** True on the update the attack button was pressed. */
  attack?: boolean;
  /** True while the attack button is down. */
  holding?: boolean;
  /** The moves the hero has earned. */
  abilities?: ReadonlySet<Ability>;
  /** Set on the update the use-tool button was pressed with a tool to swing: the hero animation it plays and for how long. */
  tool?: { anim: string; ms: number };
};

export type HeroStep = {
  state: HeroState;
  velocity: Vec;
  anim: HeroAnim;
  /** Nothing can hurt the hero now: rolling, or the blink after a hit. */
  invulnerable: boolean;
  /** The blade is out: whatever its box touches is hit (once per `state.swing`). */
  strike: boolean;
  /** False for the dark half of the blink after a hit. */
  visible: boolean;
  /** True on the one update the death animation is over and the hero should come back. */
  respawn: boolean;
  /** The tool lands: true on the one update the animation passes TOOL_STRIKE_AT. */
  toolStrike?: boolean;
  /** While `anim` is "tool": the animation of the character to play. */
  toolAnim?: string;
  /** While `strike`: what the blade does to what it touches. */
  hit?: HeroHit;
  /** How fast the attack animation plays (1 as drawn). */
  attackSpeed?: number;
  /** How far the spin is charged, 0 to 1. */
  charged?: number;
};

export type HeroHit = Omit<ComboHit, "speed" | "lunge"> & { /** Set for the spin: it hits all around, this far. */ radius?: number };

/** The hero's numbers (game.json) with his swing worked out from his character's attack. */
export type HeroRules = HeroSpec & { swing: SwingTimes };

export const heroRules = (spec: HeroSpec, attack: AttackTiming): HeroRules => ({ ...spec, swing: attackMs(attack) });

/** The animations the hero's character sheet must have: the ones stepHero plays. */
export const HERO_ANIMS: readonly HeroAnim[] = ["idle", "walk", "roll", "attack", "hurt", "death"];

/** The swings of the hero's combo. With none in the rules there is one: the plain attack. */
export const comboOf = (hero: HeroRules): readonly ComboHit[] =>
  hero.combo && hero.combo.length > 0 ? hero.combo : [{ damage: hero.attack.damage, speed: 1, lunge: 0, knockback: hero.attack.knockback, hitStopMs: 0 }];

/** The times of one swing of the combo. */
const swingTimes = (hero: HeroRules, hit: ComboHit): SwingTimes => ({ windupMs: hero.swing.windupMs / hit.speed, activeMs: hero.swing.activeMs / hit.speed, totalMs: hero.swing.totalMs / hit.speed });

/** More hearts: the new ones come full. Fewer (another game's rules): what does not fit is lost. */
export function growHero(state: HeroState, max: number): HeroState {
  if (max === state.health.max) return state;
  const gained = Math.max(0, max - state.health.max);
  const hp = state.mode === "dead" ? 0 : Math.max(1, Math.min(max, state.health.hp + gained));
  return { ...state, health: { ...state.health, max, hp } };
}

export const initialHero = (hero: HeroRules): HeroState => ({
  mode: "free",
  rollLeft: 0,
  cooldown: 0,
  attackLeft: 0,
  attackCooldown: 0,
  swing: 0,
  move: "swing",
  combo: 0,
  comboLeft: 0,
  buffered: null,
  bufferLeft: 0,
  charge: 0,
  toolLeft: 0,
  toolMs: 0,
  toolAnim: "",
  toolHit: false,
  hurtLeft: 0,
  deadLeft: 0,
  knock: { x: 0, y: 0 },
  health: fullHealth(hero.maxHp),
  facing: "right",
  aim: { x: 1, y: 0 },
  rollDir: { x: 1, y: 0 },
});

/** The hero as he starts, with `hp` half hearts (a loaded save) instead of all of them. */
export const initialHeroWithHealth = (rules: HeroRules, hp: number): HeroState => {
  const hero = initialHero(rules);
  return { ...hero, health: { ...hero.health, hp: Math.min(hero.health.max, Math.max(1, Math.round(hp))) } };
};

const scale = (v: Vec, factor: number): Vec => ({ x: v.x * factor, y: v.y * factor });

/** Nothing touches the hero in a roll, nor in the strike out of one. */
const dodging = (state: HeroState) => state.mode === "roll" || (state.mode === "attack" && state.move === "dash");

export const isInvulnerable = (state: HeroState) => dodging(state) || state.health.invulnLeft > 0;

/** A dialogue healed the hero (in half hearts, or "full"). A dead hero stays dead. */
export function healHero(state: HeroState, amount: number | "full"): HeroState {
  if (state.mode === "dead") return state;
  const health = heal(state.health, amount);
  return health === state.health ? state : { ...state, health };
}

/** Which way the hero faces to look at something at `x`: toward it, or as he was when it is right above or below. */
export function facingToward(state: HeroState, heroX: number, targetX: number): HeroState["facing"] {
  if (Math.abs(targetX - heroX) < 0.5) return state.facing;
  return targetX < heroX ? "left" : "right";
}

export type HitResult = { state: HeroState; applied: boolean; dead: boolean };

/**
 * An enemy's hit landed. Rolling and the blink after a hit protect; otherwise the hero loses health
 * and is pushed away from `from` (the enemy's feet) at `knockback` pixels per second.
 */
export function hurtHero(state: HeroState, damage: number, from: Vec, feet: Vec, knockback: number, hero: HeroRules): HitResult {
  if (state.mode === "dead") return { state, applied: false, dead: true };
  const result = takeDamage(state.health, damage, { invulnMs: hero.invulnMs, immune: dodging(state) });
  if (!result.applied) return { state, applied: false, dead: false };

  const knock = knockbackVelocity(from, feet, knockback, state.facing === "left" ? "right" : "left");
  const base = { ...state, health: result.health, knock, attackLeft: 0, rollLeft: 0, toolLeft: 0, charge: 0, comboLeft: 0, buffered: null, bufferLeft: 0 };
  if (result.dead) {
    return { state: { ...base, mode: "dead", deadLeft: hero.deathMs, hurtLeft: 0 }, applied: true, dead: true };
  }
  return { state: { ...base, mode: "hurt", hurtLeft: hero.hurtMs }, applied: true, dead: false };
}

export function stepHero(state: HeroState, input: HeroInput, dtMs: number, hero: HeroRules): HeroStep {
  const combo = comboOf(hero);
  const health = tickHealth(state.health, dtMs);
  const visible = blinkVisible(health.invulnLeft);
  const moving = length(input.move) > 0.01;
  const aim = moving ? normalize(input.move) : state.aim;
  let cooldown = Math.max(0, state.cooldown - dtMs);
  let attackCooldown = Math.max(0, state.attackCooldown - dtMs);
  // A press while busy waits here a moment, so the next swing or roll comes out as soon as it can.
  let bufferLeft = Math.max(0, state.bufferLeft - dtMs);
  let buffered = bufferLeft > 0 ? state.buffered : null;
  if (input.attack || input.roll) {
    buffered = input.roll ? "roll" : "attack";
    bufferLeft = hero.bufferMs ?? 0;
  }
  const wantsRoll = input.roll || buffered === "roll";
  const wantsAttack = input.attack === true || buffered === "attack";
  const comboLeft = Math.max(0, state.comboLeft - dtMs);
  state = { ...state, health, buffered, bufferLeft, comboLeft };
  const can = (ability: Ability) => input.abilities?.has(ability) === true;

  if (state.mode === "dead") {
    const deadLeft = Math.max(0, state.deadLeft - dtMs);
    return {
      state: { ...state, deadLeft, knock: decayKnockback(state.knock, dtMs, hero.knockbackDecay) },
      velocity: decayKnockback(state.knock, dtMs, hero.knockbackDecay),
      anim: "death",
      invulnerable: true,
      strike: false,
      visible: true,
      respawn: state.deadLeft > 0 && deadLeft === 0,
    };
  }

  if (state.mode === "hurt") {
    const hurtLeft = state.hurtLeft - dtMs;
    const knock = decayKnockback(state.knock, dtMs, hero.knockbackDecay);
    if (hurtLeft > 0) {
      return {
        state: { ...state, hurtLeft, knock, cooldown, attackCooldown, aim },
        velocity: knock,
        anim: "hurt",
        invulnerable: true,
        strike: false,
        visible,
        respawn: false,
      };
    }
    state = { ...state, mode: "free", hurtLeft: 0, knock: { x: 0, y: 0 } };
  }

  const rollStep = (from: HeroState, facing: Facing): HeroStep => {
    const rollDir = moving ? normalize(input.move) : aim;
    return {
      state: {
        ...from,
        mode: "roll",
        rollLeft: hero.rollMs,
        cooldown: 0,
        attackLeft: 0,
        buffered: null,
        bufferLeft: 0,
        charge: 0,
        facing: nextFacing(facing, rollDir.x),
        aim: rollDir,
        rollDir,
      },
      velocity: scale(rollDir, hero.rollSpeed),
      anim: "roll",
      invulnerable: true,
      strike: false,
      visible,
      respawn: false,
    };
  };

  /** Starts swing `index` of the combo. */
  const swingStep = (from: HeroState, index: number, facing: Facing): HeroStep => {
    const hit = combo[index];
    // The step forward goes where the hero is walking, or the way he faces.
    const dir = moving ? aim : { x: facing === "right" ? 1 : -1, y: 0 };
    return {
      state: {
        ...from,
        mode: "attack",
        move: "swing",
        combo: index,
        comboLeft: 0,
        attackLeft: swingTimes(hero, hit).totalMs,
        swing: from.swing + 1,
        buffered: null,
        bufferLeft: 0,
        charge: 0,
        facing,
        aim: hit.lunge > 0 ? dir : aim,
      },
      velocity: scale(input.move, hero.walkSpeed * hero.attack.moveFactor),
      anim: "attack",
      attackSpeed: hit.speed,
      invulnerable: health.invulnLeft > 0,
      strike: false,
      visible,
      respawn: false,
    };
  };

  /** The strike out of a roll, or the spin: one move of a fixed length whose blade is out all the way. */
  const moveStep = (from: HeroState, move: "dash" | "spin", facing: Facing): HeroStep => {
    const spec = move === "dash" ? hero.dash! : hero.spin!;
    return {
      state: { ...from, mode: "attack", move, attackLeft: spec.ms, swing: from.swing + 1, rollLeft: 0, comboLeft: 0, buffered: null, bufferLeft: 0, charge: 0, cooldown, attackCooldown, facing },
      velocity: move === "dash" ? scale(from.rollDir, hero.dash!.speed) : { x: 0, y: 0 },
      anim: "attack",
      attackSpeed: hero.swing.totalMs / spec.ms,
      invulnerable: move === "dash" || health.invulnLeft > 0,
      strike: false,
      visible,
      respawn: false,
    };
  };

  if (state.mode === "roll") {
    if (wantsAttack && hero.dash && can("dash")) return moveStep(state, "dash", state.facing);
    const rollLeft = state.rollLeft - dtMs;
    if (rollLeft > 0) {
      return {
        state: { ...state, rollLeft, cooldown, attackCooldown, aim },
        velocity: scale(state.rollDir, hero.rollSpeed),
        anim: "roll",
        invulnerable: true,
        strike: false,
        visible,
        respawn: false,
      };
    }
    // The roll ended during this update: back to normal control, with a short pause before the next.
    cooldown = hero.rollCooldownMs;
    state = { ...state, mode: "free", rollLeft: 0 };
  }

  const facing = moving ? nextFacing(state.facing, input.move.x) : state.facing;

  if (state.mode === "attack" && state.move !== "swing") {
    const attackLeft = state.attackLeft - dtMs;
    const spec = state.move === "dash" ? hero.dash! : hero.spin!;
    if (attackLeft > 0) {
      return {
        state: { ...state, attackLeft, cooldown, attackCooldown, aim },
        velocity: state.move === "dash" ? scale(state.rollDir, hero.dash!.speed) : scale(input.move, hero.walkSpeed * hero.attack.moveFactor),
        anim: "attack",
        attackSpeed: hero.swing.totalMs / spec.ms,
        invulnerable: state.move === "dash" || health.invulnLeft > 0,
        strike: true,
        hit: { damage: spec.damage, knockback: spec.knockback, hitStopMs: spec.hitStopMs, ...(state.move === "spin" ? { radius: hero.spin!.radius } : {}) },
        visible,
        respawn: false,
      };
    }
    cooldown = hero.rollCooldownMs;
    attackCooldown = hero.attack.cooldownMs;
    state = { ...state, mode: "free", move: "swing", attackLeft: 0, combo: 0, comboLeft: 0 };
  }

  if (state.mode === "attack") {
    // A roll cancels the follow-through of a swing, which is what makes the roll a way out.
    if (wantsRoll && cooldown === 0) return rollStep({ ...state, attackCooldown }, facing);
    const hit = combo[Math.min(state.combo, combo.length - 1)];
    const times = swingTimes(hero, hit);
    const attackLeft = state.attackLeft - dtMs;
    const elapsed = times.totalMs - attackLeft;
    const landed = elapsed >= times.windupMs + times.activeMs;
    // The next swing of the combo cuts the follow-through short. The last one has to be seen through.
    if (landed && wantsAttack && state.combo + 1 < combo.length) return swingStep({ ...state, cooldown, attackCooldown }, state.combo + 1, facing);
    if (attackLeft > 0) {
      const push = landed ? 0 : hit.lunge;
      const walk = scale(input.move, hero.walkSpeed * hero.attack.moveFactor);
      return {
        state: { ...state, attackLeft, cooldown, attackCooldown, facing: state.facing, aim: push > 0 ? state.aim : aim },
        velocity: push > 0 ? { x: walk.x + state.aim.x * push, y: walk.y + state.aim.y * push } : walk,
        anim: "attack",
        attackSpeed: hit.speed,
        invulnerable: health.invulnLeft > 0,
        strike: elapsed >= times.windupMs && !landed,
        hit: { damage: hit.damage, knockback: hit.knockback, hitStopMs: hit.hitStopMs },
        visible,
        respawn: false,
      };
    }
    attackCooldown = hero.attack.cooldownMs;
    const last = state.combo + 1 >= combo.length;
    state = { ...state, mode: "free", attackLeft: 0, comboLeft: last ? 0 : (hero.comboMs ?? 0) };
  }

  if (state.mode === "tool") {
    const toolLeft = state.toolLeft - dtMs;
    if (toolLeft > 0) {
      const strike = !state.toolHit && state.toolMs - toolLeft >= state.toolMs * TOOL_STRIKE_AT;
      return {
        state: { ...state, toolLeft, toolHit: state.toolHit || strike, cooldown, attackCooldown, aim },
        velocity: { x: 0, y: 0 },
        anim: "tool",
        toolAnim: state.toolAnim,
        toolStrike: strike,
        invulnerable: health.invulnLeft > 0,
        strike: false,
        visible,
        respawn: false,
      };
    }
    state = { ...state, mode: "free", toolLeft: 0 };
  }

  if (wantsRoll && cooldown === 0) return rollStep({ ...state, attackCooldown }, facing);

  if (input.tool && input.tool.ms > 0) {
    return {
      state: { ...state, mode: "tool", toolLeft: input.tool.ms, toolMs: input.tool.ms, toolAnim: input.tool.anim, toolHit: false, cooldown, attackCooldown, facing, aim },
      velocity: { x: 0, y: 0 },
      anim: "tool",
      toolAnim: input.tool.anim,
      invulnerable: health.invulnLeft > 0,
      strike: false,
      visible,
      respawn: false,
    };
  }

  if (wantsAttack && attackCooldown === 0) {
    const next = state.comboLeft > 0 && state.combo + 1 < combo.length ? state.combo + 1 : 0;
    return swingStep({ ...state, cooldown, attackCooldown }, next, facing);
  }

  // Holding the button charges the spin; letting go of a full charge lets it out.
  const spin = hero.spin && can("spin") ? hero.spin : null;
  if (spin && !input.holding && state.charge >= spin.chargeMs) return moveStep(state, "spin", facing);
  const charge = spin && input.holding ? state.charge + dtMs : 0;
  // A tap is not a charge: it only shows, and only slows him down, once the button has been down a moment.
  const charged = spin && charge > spin.chargeMs * 0.3 ? Math.min(1, charge / spin.chargeMs) : 0;

  return {
    state: { ...state, mode: "free", cooldown, attackCooldown, facing, aim, charge },
    velocity: scale(input.move, hero.walkSpeed * (charged > 0 ? 0.6 : 1)),
    anim: moving ? "walk" : "idle",
    invulnerable: health.invulnLeft > 0,
    strike: false,
    visible,
    respawn: false,
    ...(charged > 0 ? { charged } : {}),
  };
}
