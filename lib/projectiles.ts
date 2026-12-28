import type { Shot } from "./ai";
import type { Rect } from "./combat";
import type { Vec } from "./input";

// Things that fly: what the enemies throw and what the hero throws back. Positions are where the shadow is, on
// the ground, so they hit walls and people where they seem to; the scene draws them a bit above it.

export type Side = "hero" | "enemy";

export type Projectile = {
  id: number;
  at: Vec;
  velocity: Vec;
  damage: number;
  knockback: number;
  /** Whose it is: it only hurts the others. */
  side: Side;
  lifeMs: number;
  /** What it is drawn as (a slot of game.json effects). */
  look: "enemyShot" | "heroShot";
  /** Set once the sword sent it back. */
  returned?: boolean;
};

/** How big a shot is for hitting people. */
export const SHOT_SIZE = 8;
/** How long an enemy's shot flies before it falls. */
export const SHOT_LIFE_MS = 2600;
/** How high above its shadow a shot is drawn. */
export const SHOT_HEIGHT = 9;

/** How much faster a shot goes back than it came. */
const RETURN_SPEED = 1.6;

export const enemyShot = (id: number, from: Vec, shot: Shot, knockback: number): Projectile => ({
  id,
  at: { ...from },
  velocity: { x: shot.dir.x * shot.speed, y: shot.dir.y * shot.speed },
  damage: shot.damage,
  knockback,
  side: "enemy",
  lifeMs: SHOT_LIFE_MS,
  look: "enemyShot",
});

export const shotRect = ({ at }: Pick<Projectile, "at">): Rect => ({ x: at.x - SHOT_SIZE / 2, y: at.y - SHOT_HEIGHT - SHOT_SIZE / 2, width: SHOT_SIZE, height: SHOT_SIZE });

export type FlightEnv = { blocked: (at: Vec) => boolean };

/** Moves every shot on. `gone` are the ones that hit a wall or ran out. */
export function flyShots(shots: readonly Projectile[], dtMs: number, env: FlightEnv): { flying: Projectile[]; gone: Projectile[] } {
  const flying: Projectile[] = [];
  const gone: Projectile[] = [];
  for (const shot of shots) {
    const at = { x: shot.at.x + (shot.velocity.x * dtMs) / 1000, y: shot.at.y + (shot.velocity.y * dtMs) / 1000 };
    const next = { ...shot, at, lifeMs: shot.lifeMs - dtMs };
    (next.lifeMs <= 0 || env.blocked(at) ? gone : flying).push(next);
  }
  return { flying, gone };
}

/** The sword met a shot: it turns round and is the hero's now, straight at whoever is `toward`. */
export function returnShot(shot: Projectile, toward: Vec | null): Projectile {
  if (shot.side === "hero") return shot;
  const speed = Math.hypot(shot.velocity.x, shot.velocity.y) * RETURN_SPEED;
  const back = toward ? { x: toward.x - shot.at.x, y: toward.y - shot.at.y } : { x: -shot.velocity.x, y: -shot.velocity.y };
  const size = Math.hypot(back.x, back.y) || 1;
  return { ...shot, side: "hero", returned: true, damage: Math.max(2, shot.damage), lifeMs: SHOT_LIFE_MS, velocity: { x: (back.x / size) * speed, y: (back.y / size) * speed } };
}
