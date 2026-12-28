import { describe, expect, it } from "vitest";
import { createRng } from "@/lib/mapgen/random";

describe("createRng", () => {
  it("gives the same sequence for the same string or number seed", () => {
    const sample = (seed: string | number) => {
      const rng = createRng(seed);
      return {
        floats: Array.from({ length: 5 }, () => rng.next()),
        ints: Array.from({ length: 5 }, () => rng.int(-3, 7)),
        chances: Array.from({ length: 5 }, () => rng.chance(0.4)),
        picks: Array.from({ length: 5 }, () => rng.pick(["a", "b", "c", "d"])),
        weighted: Array.from({ length: 5 }, () => rng.weighted(["x", "y", "z"], (v) => (v === "x" ? 1 : v === "y" ? 3 : 6))),
        shuffled: rng.shuffle([1, 2, 3, 4, 5, 6]),
      };
    };

    expect(sample("coding/my-post")).toEqual(sample("coding/my-post"));
    expect(sample(42)).toEqual(sample(42));
    expect(sample(-1)).toEqual(sample(-1));
    expect(sample("coding/my-post")).not.toEqual(sample("coding/other-post"));
    expect(sample(0)).not.toEqual(sample(1));
  });

  it("keeps next in [0, 1) and spreads across the range", () => {
    const rng = createRng("spread");
    let low = 0;
    let high = 0;
    for (let i = 0; i < 400; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      if (value < 0.5) low++;
      else high++;
    }
    expect(low).toBeGreaterThan(140);
    expect(high).toBeGreaterThan(140);
  });

  it("keeps int inside [min, max] inclusive and hits both ends", () => {
    const rng = createRng("ints");
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const value = rng.int(-2, 2);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThanOrEqual(2);
      seen.add(value);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    expect(rng.int(5, 5)).toBe(5);
  });

  it("handles extreme and middle probabilities in chance", () => {
    const rng = createRng("chance");
    for (let i = 0; i < 100; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(-0.5)).toBe(false);
      expect(rng.chance(1)).toBe(true);
      expect(rng.chance(2)).toBe(true);
    }
    let hits = 0;
    for (let i = 0; i < 400; i++) if (rng.chance(0.5)) hits++;
    expect(hits).toBeGreaterThan(140);
    expect(hits).toBeLessThan(260);
  });

  it("picks members of the list, including a list of one", () => {
    const rng = createRng("pick");
    expect(rng.pick(["only"])).toBe("only");
    const items = ["a", "b", "c"];
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const chosen = rng.pick(items);
      expect(items).toContain(chosen);
      seen.add(chosen);
    }
    expect(seen.size).toBe(3);
  });

  it("favours heavier entries in weighted and skips zero or negative weights", () => {
    const rng = createRng("weights");
    const counts = { heavy: 0, light: 0, zero: 0, negative: 0 };
    const entries = [
      { id: "zero" as const, w: 0 },
      { id: "negative" as const, w: -5 },
      { id: "light" as const, w: 1 },
      { id: "heavy" as const, w: 9 },
    ];
    for (let i = 0; i < 500; i++) {
      counts[rng.weighted(entries, (entry) => entry.w).id]++;
    }
    expect(counts.zero).toBe(0);
    expect(counts.negative).toBe(0);
    expect(counts.heavy).toBeGreaterThan(counts.light * 4);
    expect(counts.light).toBeGreaterThan(10);
  });

  it("still returns an entry when all weights are zero", () => {
    const rng = createRng("zero-weights");
    const list = ["first", "second", "third"];
    expect(list).toContain(rng.weighted(list, () => 0));
  });

  it("shuffles a copy without changing the input", () => {
    const rng = createRng("shuffle");
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const copy = rng.shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(copy).not.toBe(input);
    expect(copy.toSorted((a, b) => a - b)).toEqual(input);
    expect(copy).not.toEqual(input);
    expect(rng.shuffle([])).toEqual([]);
    expect(rng.shuffle(["solo"])).toEqual(["solo"]);
  });

  it("forks an independent stream that does not move the parent", () => {
    const plain = createRng("map-seed");
    const withFork = createRng("map-seed");
    const child = withFork.fork("flowers");
    for (let i = 0; i < 20; i++) child.next();

    const parentRest = Array.from({ length: 10 }, () => withFork.next());
    const plainRest = Array.from({ length: 10 }, () => plain.next());
    expect(parentRest).toEqual(plainRest);

    // Forking after drawing from the parent still produces the same child stream.
    const lateChild = plain.fork("flowers");
    const earlyChild = createRng("map-seed").fork("flowers");
    expect(Array.from({ length: 6 }, () => lateChild.next())).toEqual(Array.from({ length: 6 }, () => earlyChild.next()));
  });

  it("gives distinct streams for distinct fork names and stays deterministic when nested", () => {
    const root = createRng("post-1");
    const a = root.fork("walls");
    const b = root.fork("trees");
    expect(Array.from({ length: 5 }, () => a.next())).not.toEqual(Array.from({ length: 5 }, () => b.next()));

    const nestedA = createRng("post-1").fork("room").fork("loot");
    const nestedB = createRng("post-1").fork("room").fork("loot");
    expect(Array.from({ length: 5 }, () => nestedA.next())).toEqual(Array.from({ length: 5 }, () => nestedB.next()));
  });
});
