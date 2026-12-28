import type { Rect } from "./combat";
import { scatter } from "./scatter";
import type { WeatherRules } from "./sky";

// Where every drop of rain is at a moment, as a pure function of the time: nothing to keep, nothing to move. A drop
// falls to a spot on the ground and splashes there, and then it is another drop somewhere else. The spots belong to
// the world and not to the screen, so walking through the rain does not drag it along.

/** How far above its spot a drop is first seen, and how long the splash lasts. */
const FALL = 88;
const SPLASH_MS = 170;

export type Drop = {
  x: number;
  y: number;
  /** How far on the splash is, 0 to 1, once it has landed. */
  splash?: number;
};

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** How many drops there are on a view of this size at this level (0 to 1). `base` is the size `drops` is meant for. */
export const dropCount = (rules: Pick<WeatherRules, "drops">, level: number, view: { width: number; height: number }, base: { width: number; height: number }) =>
  Math.round((rules.drops * level * view.width * view.height) / (base.width * base.height));

/** Drop number `index` at `time` (ms), over the part of the world in `view`. In whole pixels. */
export function dropAt(index: number, time: number, view: Rect, { speed, slant }: Pick<WeatherRules, "speed" | "slant">): Drop {
  const fallMs = (FALL / speed) * 1000;
  const life = fallMs + SPLASH_MS;
  const at = time + scatter(index, -1) * life;
  const round = Math.floor(at / life);
  const age = at - round * life;
  // The spot: the same one of the world for as long as it stays in view.
  const x = view.x + mod(scatter(index, round * 2) * view.width - view.x, view.width);
  const y = view.y + mod(scatter(index, round * 2 + 1) * view.height - view.y, view.height);
  if (age >= fallMs) return { x: Math.round(x), y: Math.round(y), splash: (age - fallMs) / SPLASH_MS };
  const height = FALL * (1 - age / fallMs);
  return { x: Math.round(x - height * slant), y: Math.round(y - height) };
}
