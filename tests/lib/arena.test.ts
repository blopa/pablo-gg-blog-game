import { describe, expect, it } from "vitest";
import { ARENA_INSET, type ArenaState, WAVE_PAUSE_MS, arenaFlag, fightOn, initialArena, stepArena, wavesOf, wellInside } from "@/lib/arena";

const zone = { rect: { x: 100, y: 100, width: 200, height: 160 } };
const center = { x: 200, y: 180 };

describe("arenaFlag", () => {
  it("names the flag after the map and the arena", () => {
    expect(arenaFlag("world", "courtyard")).toBe("arena.world.courtyard");
  });
});

describe("wavesOf", () => {
  it("lists an arena's wave numbers once, in numeric order, defaulting to 1", () => {
    const spawns = [
      { arena: "hall", wave: 10 },
      { arena: "hall", wave: 2 },
      { arena: "hall" },
      { arena: "hall", wave: 2 },
      { arena: "other", wave: 3 },
      { arena: undefined, wave: 4 },
    ];
    expect(wavesOf(spawns, "hall")).toEqual([1, 2, 10]);
  });

  it("is empty when no spawn belongs to the arena", () => {
    expect(wavesOf([{ arena: "other", wave: 1 }], "hall")).toEqual([]);
    expect(wavesOf([], "hall")).toEqual([]);
  });
});

describe("wellInside", () => {
  const rect = { x: 10, y: 20, width: 100, height: 100 };

  it("requires the feet to be at least the inset inside every edge", () => {
    expect(wellInside({ x: 10 + ARENA_INSET, y: 20 + ARENA_INSET }, rect)).toBe(true);
    expect(wellInside({ x: 110 - ARENA_INSET, y: 120 - ARENA_INSET }, rect)).toBe(true);
    expect(wellInside({ x: 10 + ARENA_INSET - 1, y: 70 }, rect)).toBe(false);
    expect(wellInside({ x: 110 - ARENA_INSET + 1, y: 70 }, rect)).toBe(false);
    expect(wellInside({ x: 60, y: 20 + ARENA_INSET - 1 }, rect)).toBe(false);
    expect(wellInside({ x: 60, y: 120 - ARENA_INSET + 1 }, rect)).toBe(false);
  });

  it("shrinks the inset on a small room so the middle is still reachable", () => {
    const small = { x: 0, y: 0, width: 32, height: 32 };
    expect(wellInside({ x: 16, y: 16 }, small)).toBe(true);
    expect(wellInside({ x: 8, y: 8 }, small)).toBe(true);
    expect(wellInside({ x: 7, y: 16 }, small)).toBe(false);
  });

  it("respects a custom inset", () => {
    expect(wellInside({ x: 20, y: 30 }, rect, 10)).toBe(true);
    expect(wellInside({ x: 19, y: 30 }, rect, 10)).toBe(false);
  });
});

describe("stepArena", () => {
  it("waits while the hero is outside, on the edge, or missing", () => {
    const start = initialArena(false);
    expect(stepArena(start, { dtMs: 16, feet: null, zone, alive: 0, waves: 2 })).toEqual({ state: start });
    expect(stepArena(start, { dtMs: 16, feet: { x: 50, y: 180 }, zone, alive: 0, waves: 2 })).toEqual({ state: start });
    expect(stepArena(start, { dtMs: 16, feet: { x: 110, y: 180 }, zone, alive: 0, waves: 2 })).toEqual({ state: start });
  });

  it("does nothing when the arena has no waves", () => {
    const start = initialArena(false);
    expect(stepArena(start, { dtMs: 16, feet: center, zone, alive: 0, waves: 0 })).toEqual({ state: start });
  });

  it("begins when the hero is well inside, runs waves with pauses, and wins after the last", () => {
    const begun = stepArena(initialArena(false), { dtMs: 16, feet: center, zone, alive: 0, waves: 2 });
    expect(begun.begun).toBe(true);
    expect(begun.enter).toBeUndefined();
    expect(begun.state).toEqual({ phase: "fighting", wave: 0, pause: WAVE_PAUSE_MS });

    // Counts down the breath before the first wave.
    const waiting = stepArena(begun.state, { dtMs: 200, feet: center, zone, alive: 0, waves: 2 });
    expect(waiting.enter).toBeUndefined();
    expect(waiting.state.pause).toBe(WAVE_PAUSE_MS - 200);

    // First wave enters (index 0) when the pause finishes.
    const first = stepArena(waiting.state, { dtMs: WAVE_PAUSE_MS, feet: center, zone, alive: 0, waves: 2 });
    expect(first.enter).toBe(0);
    expect(first.state).toEqual({ phase: "fighting", wave: 1, pause: 0 });

    // Stays on wave 1 while enemies remain alive.
    const mid = stepArena(first.state, { dtMs: 100, feet: center, zone, alive: 2, waves: 2 });
    expect(mid).toEqual({ state: first.state });

    // Clearing wave 1 starts the pause before wave 2.
    const between = stepArena(first.state, { dtMs: 16, feet: center, zone, alive: 0, waves: 2 });
    expect(between.enter).toBeUndefined();
    expect(between.won).toBeUndefined();
    expect(between.state).toEqual({ phase: "fighting", wave: 1, pause: WAVE_PAUSE_MS });

    // Second wave enters (index 1).
    const second = stepArena(between.state, { dtMs: WAVE_PAUSE_MS, feet: center, zone, alive: 0, waves: 2 });
    expect(second.enter).toBe(1);
    expect(second.state).toEqual({ phase: "fighting", wave: 2, pause: 0 });

    // Still fighting while the last enemy stands.
    expect(stepArena(second.state, { dtMs: 16, feet: center, zone, alive: 1, waves: 2 }).won).toBeUndefined();

    // Clearing the last wave wins the arena.
    const won = stepArena(second.state, { dtMs: 16, feet: center, zone, alive: 0, waves: 2 });
    expect(won.won).toBe(true);
    expect(won.state.phase).toBe("won");
  });

  it("stays won once beaten or loaded as won", () => {
    const won = initialArena(true);
    expect(won.phase).toBe("won");
    const next = stepArena(won, { dtMs: 100, feet: center, zone, alive: 0, waves: 3 });
    expect(next).toEqual({ state: won });
    expect(next.begun).toBeUndefined();
    expect(next.enter).toBeUndefined();
    expect(next.won).toBeUndefined();
  });
});

describe("fightOn", () => {
  it("returns the name of the active fight, or null when none is fighting", () => {
    const idle = new Map<string, ArenaState>([
      ["a", initialArena(false)],
      ["b", initialArena(true)],
    ]);
    expect(fightOn(new Map())).toBeNull();
    expect(fightOn(idle)).toBeNull();

    const active = new Map<string, ArenaState>([
      ["a", initialArena(true)],
      ["b", { phase: "fighting", wave: 1, pause: 0 }],
    ]);
    expect(fightOn(active)).toBe("b");
  });
});
