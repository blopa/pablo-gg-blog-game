import { VIEW } from "./config";
import { type Binding, padHeld } from "./controls";

export type Vec = { x: number; y: number };
export type Facing = "left" | "right";

/** Below this the stick counts as centered: sticks never rest at exactly zero. */
export const DEAD_ZONE = 0.3;

const ZERO: Vec = { x: 0, y: 0 };

export const length = (v: Vec) => Math.hypot(v.x, v.y);

export function normalize(v: Vec): Vec {
  const size = length(v);
  return size === 0 ? { ...ZERO } : { x: v.x / size, y: v.y / size };
}

/**
 * Radial dead zone: inside it nothing moves, outside it the range is stretched so the hero
 * starts slowly instead of jumping to 30% speed.
 */
export function applyDeadZone(v: Vec, zone = DEAD_ZONE): Vec {
  const size = length(v);
  if (size < zone) return { ...ZERO };
  const scaled = Math.min(1, (size - zone) / (1 - zone));
  return { x: (v.x / size) * scaled, y: (v.y / size) * scaled };
}

export type Keys = { left: boolean; right: boolean; up: boolean; down: boolean };

/** Four keys to a direction. Opposite keys cancel out and diagonals are not faster. */
export function keyboardVector(keys: Keys): Vec {
  return normalize({
    x: Number(keys.right) - Number(keys.left),
    y: Number(keys.down) - Number(keys.up),
  });
}

/** Keys win over the stick, so a nudged stick never fights the keyboard. */
export function combineMove(keyboard: Vec, stick: Vec): Vec {
  return length(keyboard) > 0 ? keyboard : stick;
}

export type PadSnapshot = {
  axes: readonly number[];
  buttons: readonly { pressed: boolean }[];
};

/** The four actions that move, in a set of bindings (the world's move_*, the menus' menu_*). */
export type Directions<A extends string> = { up: A; down: A; left: A; right: A };

export type PadState<A extends string> = {
  /** The d-pad (the buttons bound to the four directions) or else the left stick, at most length 1. */
  move: Vec;
  /** Which actions have one of their buttons held. */
  held: Record<A, boolean>;
};

/**
 * Reads the first gamepad in the shape of the browser's `Gamepad` through a set of bindings
 * (controls.json), or an idle pad when there is none.
 */
export function readPad<A extends string>(pad: PadSnapshot | null | undefined, bindings: Readonly<Record<A, Binding>>, directions: Directions<A>): PadState<A> {
  const held = {} as Record<A, boolean>;
  for (const action of Object.keys(bindings) as A[]) held[action] = padHeld(bindings[action], pad?.buttons);
  if (!pad) return { move: { ...ZERO }, held };

  const dpad = keyboardVector({ left: held[directions.left], right: held[directions.right], up: held[directions.up], down: held[directions.down] });
  const stick = applyDeadZone({ x: pad.axes[0] ?? 0, y: pad.axes[1] ?? 0 });
  return { move: combineMove(dpad, stick), held };
}

export type MenuDirection = "up" | "down" | "left" | "right";

/** Past this the stick or d-pad counts as pushed in a menu. */
const MENU_THRESHOLD = 0.5;

/** The direction a menu should move for a pad's movement vector: the stronger axis, or null when centered. */
export function menuDirection(move: Vec): MenuDirection | null {
  if (Math.max(Math.abs(move.x), Math.abs(move.y)) < MENU_THRESHOLD) return null;
  if (Math.abs(move.x) > Math.abs(move.y)) return move.x < 0 ? "left" : "right";
  return move.y < 0 ? "up" : "down";
}

/** Turns a held button into one event per press. */
export class EdgeDetector {
  private wasDown = false;

  /** Counts a button that is already held as pressed already, so it does not fire when someone starts listening. */
  constructor(held = false) {
    this.wasDown = held;
  }

  /** True on the update where `down` went from false to true. */
  pressed(down: boolean): boolean {
    const result = down && !this.wasDown;
    this.wasDown = down;
    return result;
  }
}

/**
 * The sprites only face left or right, so walking up or down keeps the last side. A tiny
 * horizontal component (a slightly off-center stick) does not flip the hero.
 */
export function nextFacing(current: Facing, dx: number): Facing {
  if (Math.abs(dx) < 0.1) return current;
  return dx < 0 ? "left" : "right";
}

/**
 * The biggest whole zoom that still shows the designed view, never below 1. Whole numbers keep
 * every game pixel the same size on screen, which is what makes pixel art look sharp.
 */
export function integerZoom(width: number, height: number, target: { width: number; height: number } = VIEW): number {
  return Math.max(1, Math.floor(Math.min(width / target.width, height / target.height)));
}
