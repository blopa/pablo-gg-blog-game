import type { Vec } from "./input";

// Who or what the hero can use: the closest candidate (an NPC, a sign, a chest) whose feet are within
// range of his. Positions are feet.

export type Talkable = { feet: Vec };

/** The nearest of `candidates` within `range` pixels (feet to feet), or null. Ties go to the first. */
export function nearestTalkable<T extends Talkable>(hero: Vec, candidates: readonly T[], range: number): T | null {
  let best: T | null = null;
  let bestDistance = range;
  for (const candidate of candidates) {
    const distance = Math.hypot(candidate.feet.x - hero.x, candidate.feet.y - hero.y);
    if (distance <= bestDistance && (best === null || distance < bestDistance)) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}
