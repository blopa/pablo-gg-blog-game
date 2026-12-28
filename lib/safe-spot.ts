import type { Rect } from "./combat";
import type { Vec } from "./input";
import { inRect } from "./world-objects";

// Where a save may put the hero. A save made while he is in a wall (a tile painted over a path) or
// standing on an enemy would load him into a fight or a trap, so the autosave uses the last spot that
// passed these checks, not wherever he happens to be.

/** An enemy this close (feet to feet) makes a spot unsafe: loading there would start mid-swing. */
export const SAFE_ENEMY_DISTANCE = 28;

export type SafeSpotOptions = {
  /** True when the point is inside something solid (a collision tile). */
  blocked: (point: Vec) => boolean;
  /** Feet of every enemy that is alive. */
  enemies: readonly Vec[];
  distance?: number;
  /** Rooms whose gates shut when the hero walks in: loaded in one, he would be locked in with the fight that beat him. */
  traps?: readonly Rect[];
};

export function isSafeSpot(point: Vec, { blocked, enemies, distance = SAFE_ENEMY_DISTANCE, traps = [] }: SafeSpotOptions): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (blocked(point) || traps.some((rect) => inRect(point, rect))) return false;
  return enemies.every((enemy) => Math.hypot(enemy.x - point.x, enemy.y - point.y) > distance);
}

/** Remembers the last safe spot the hero stood on, starting from where the level puts him. */
export class SafeSpotTracker {
  private spot: Vec;

  constructor(initial: Vec) {
    this.spot = { ...initial };
  }

  /** Call every frame with where the hero is; the spot only moves when `safe` is true. */
  update(point: Vec, safe: boolean) {
    if (safe) this.spot = { x: point.x, y: point.y };
  }

  /** The last safe spot. */
  get(): Vec {
    return { ...this.spot };
  }

  /** The hero was put somewhere on purpose (a respawn, a loaded save). */
  reset(point: Vec) {
    this.spot = { ...point };
  }
}
