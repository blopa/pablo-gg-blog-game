import { describe, expect, it } from "vitest";
import { scatter } from "@/lib/scatter";

describe("scatter", () => {
  it("gives the same number for the same two, from 0 up to 1", () => {
    for (let a = -3; a < 40; a++) {
      const value = scatter(a, 7);
      expect(value).toBe(scatter(a, 7));
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("spreads evenly, and neighbours say nothing about each other", () => {
    const values = Array.from({ length: 4000 }, (_, index) => scatter(index, 3));
    for (let tenth = 0; tenth < 10; tenth++) {
      const share = values.filter((value) => Math.floor(value * 10) === tenth).length / values.length;
      expect(share).toBeGreaterThan(0.08);
      expect(share).toBeLessThan(0.12);
    }
    // A text hash of the slot numbers made it rain every fourth slot for days: no distance may repeat itself.
    for (let step = 1; step <= 12; step++) {
      const both = values.filter((value, index) => index + step < values.length && value < 0.3 && values[index + step] < 0.3).length / values.length;
      expect(both, `${step} apart`).toBeGreaterThan(0.06);
      expect(both, `${step} apart`).toBeLessThan(0.12);
    }
  });
});
