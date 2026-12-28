import type { Reach } from "./config";
import type { Facing, Vec } from "./input";
import { length } from "./input";

// The numbers behind a hit: where the boxes are, who gets pushed which way, and how health and the
// invulnerability after a hit work. Positions are feet positions in game pixels, y down.

export type Rect = { x: number; y: number; width: number; height: number };

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The box a character can be hurt in: centered on the feet and standing on them. */
export function hurtRect(feet: Vec, box: { width: number; height: number }): Rect {
  return { x: feet.x - box.width / 2, y: feet.y - box.height, width: box.width, height: box.height };
}

/**
 * The box a swing hits. The art faces left or right, so the box reaches `forward` that way and `back`
 * behind, and `up` / `down` from the feet, which is what lets a swing hit something above or below.
 */
export function attackRect(feet: Vec, facing: Facing, reach: Reach): Rect {
  const width = reach.forward + reach.back;
  return {
    x: facing === "right" ? feet.x - reach.back : feet.x - reach.forward,
    y: feet.y - reach.up,
    width,
    height: reach.up + reach.down,
  };
}

/** Where the target stands relative to the attacker would put it inside the swing. */
export function inReach(
  offset: Vec,
  facing: Facing,
  reach: Reach,
  targetBox: { width: number; height: number },
): boolean {
  return rectsOverlap(attackRect({ x: 0, y: 0 }, facing, reach), hurtRect(offset, targetBox));
}

/**
 * The push from `source` to `target` at `strength` pixels per second. Standing on top of each other
 * there is no direction, so `fallback` (the attacker's facing) decides.
 */
export function knockbackVelocity(source: Vec, target: Vec, strength: number, fallback: Facing = "right"): Vec {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const size = Math.hypot(dx, dy);
  if (size < 0.001) return { x: fallback === "right" ? strength : -strength, y: 0 };
  return { x: (dx / size) * strength, y: (dy / size) * strength };
}

/** A push that fades out: exponential, so it is the same at any frame rate. */
export function decayKnockback(velocity: Vec, dtMs: number, rate: number): Vec {
  const factor = Math.exp((-rate * dtMs) / 1000);
  const next = { x: velocity.x * factor, y: velocity.y * factor };
  return length(next) < 1 ? { x: 0, y: 0 } : next;
}

export type Health = { hp: number; max: number; invulnLeft: number };

export const fullHealth = (max: number): Health => ({ hp: max, max, invulnLeft: 0 });

export type DamageResult = { health: Health; applied: boolean; dead: boolean };

/**
 * Applies a hit unless something protects against it: the invulnerability after the last hit, or an
 * `immune` flag from outside (the roll). Health never goes below 0.
 */
export function takeDamage(
  health: Health,
  amount: number,
  options: { invulnMs: number; immune?: boolean },
): DamageResult {
  if (health.hp <= 0) return { health, applied: false, dead: true };
  if (options.immune || health.invulnLeft > 0 || amount <= 0) return { health, applied: false, dead: false };
  const hp = Math.max(0, health.hp - amount);
  return { health: { ...health, hp, invulnLeft: options.invulnMs }, applied: true, dead: hp === 0 };
}

export function tickHealth(health: Health, dtMs: number): Health {
  if (health.invulnLeft <= 0) return health;
  return { ...health, invulnLeft: Math.max(0, health.invulnLeft - dtMs) };
}

/** Adds health, up to the maximum. `"full"` fills it. The same object comes back when nothing changed. */
export function heal(health: Health, amount: number | "full"): Health {
  const hp = amount === "full" ? health.max : Math.min(health.max, health.hp + amount);
  return hp === health.hp ? health : { ...health, hp };
}

/** Whether to draw a character during its invulnerability: on and off every 90 ms, solid when it is over. */
export function blinkVisible(invulnLeft: number, periodMs = 90): boolean {
  if (invulnLeft <= 0) return true;
  return Math.floor(invulnLeft / periodMs) % 2 === 0;
}
