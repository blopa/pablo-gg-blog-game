// The engine's own constants: the ones the code is built around, not the ones a game designer tunes
// (those are in content/game.json, enemies.json and characters.json).

/**
 * The tile size, in game pixels. The depth sorting (depth.ts) and the collision grid assume square tiles
 * of this size, and the build refuses maps and tilesets that use another one.
 */
export const TILE = 16;

/**
 * The view the game is designed for: 24 x 13.5 tiles. The camera zooms by whole numbers around it, and the
 * overlays (HUD, dialogue box) are sized for it, so it is part of the engine and not of a game.
 */
export const VIEW = { width: 384, height: 216 } as const;

/** A box in game pixels, measured from the feet of whoever it belongs to. */
export type Reach = { forward: number; back: number; up: number; down: number };
