import { hashString } from "../quests/hash";

// Randomness that comes out the same every time. The places the posts leave behind are generated, and a save
// remembers things inside them (a chest that was opened, where the hero stood), so building the game twice
// must give the same map twice. Everything the generators choose goes through one of these, seeded with the
// post's id.

export type Rng = {
  /** A number in [0, 1). */
  next(): number;
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number;
  /** True this share of the time. */
  chance(share: number): boolean;
  /** One of the list. The list must not be empty. */
  pick<T>(list: readonly T[]): T;
  /** One of the list, `weight(entry)` times as likely as an entry of weight 1. */
  weighted<T>(list: readonly T[], weight: (entry: T) => number): T;
  /** A shuffled copy. */
  shuffle<T>(list: readonly T[]): T[];
  /** An independent stream: using it does not move this one, so adding a flower does not move a wall. */
  fork(name: string): Rng;
};

/** mulberry32: small, fast, and good enough to scatter bushes. */
export function createRng(seed: string | number): Rng {
  const start = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  let state = start;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (share) => next() < share,
    pick: (list) => list[Math.floor(next() * list.length)],
    weighted(list, weight) {
      const total = list.reduce((sum, entry) => sum + Math.max(0, weight(entry)), 0);
      let left = next() * total;
      for (const entry of list) {
        left -= Math.max(0, weight(entry));
        if (left < 0) return entry;
      }
      return list[list.length - 1];
    },
    shuffle(list) {
      const copy = [...list];
      for (let index = copy.length - 1; index > 0; index--) {
        const other = Math.floor(next() * (index + 1));
        [copy[index], copy[other]] = [copy[other], copy[index]];
      }
      return copy;
    },
    fork: (name) => createRng(hashString(`${start}:${name}`)),
  };
  return rng;
}
