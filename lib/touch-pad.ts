import type { WorldAction } from "./controls";
import { type Vec, length } from "./input";

// The on-screen controls of a phone, as the game sees them: a stick and buttons, filled in by the overlay
// (components/TouchControls.tsx) and read by the world every update, next to the keyboard and the gamepad.

export type TouchPad = {
  /** Where the stick is pushed, at most length 1. */
  readonly move: Vec;
  isDown(action: WorldAction): boolean;
  setMove(move: Vec): void;
  press(action: WorldAction): void;
  release(action: WorldAction): void;
  /** Lets go of everything (an overlay opened, the finger left the screen). */
  clear(): void;
};

/** Below this the stick is a thumb at rest. */
const DEAD_ZONE = 0.18;

export function createTouchPad(): TouchPad {
  let move: Vec = { x: 0, y: 0 };
  const down = new Set<WorldAction>();
  return {
    get move() {
      return move;
    },
    isDown: (action) => down.has(action),
    setMove(next) {
      const size = length(next);
      move = size < DEAD_ZONE ? { x: 0, y: 0 } : size > 1 ? { x: next.x / size, y: next.y / size } : { x: next.x, y: next.y };
    },
    press: (action) => void down.add(action),
    release: (action) => void down.delete(action),
    clear() {
      down.clear();
      move = { x: 0, y: 0 };
    },
  };
}
