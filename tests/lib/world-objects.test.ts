import { describe, expect, it } from "vitest";
import { RegionTracker, ZoneTracker, gateFlag, inRect, isBarrierShut, isGateOpen, isPresent, openGate, regionAt, rollDrops, scrapsLeft } from "@/lib/world-objects";
import { addItem, createState, hasFlag, isUsed, markUsed, objectKey, setFlag } from "@/lib/state";

describe("isPresent", () => {
  it("is always there with no conditions", () => {
    expect(isPresent({}, createState())).toBe(true);
  });

  it("is there only while if_flag is set", () => {
    expect(isPresent({ ifFlag: "met" }, createState())).toBe(false);
    expect(isPresent({ ifFlag: "met" }, setFlag(createState(), "met"))).toBe(true);
  });

  it("is gone once unless_flag is set", () => {
    expect(isPresent({ unlessFlag: "done" }, createState())).toBe(true);
    expect(isPresent({ unlessFlag: "done" }, setFlag(createState(), "done"))).toBe(false);
  });

  it("needs every condition it has to hold", () => {
    const when = { ifFlag: "a", unlessFlag: "b" };
    expect(isPresent(when, setFlag(createState(), "a"))).toBe(true);
    expect(isPresent(when, setFlag(setFlag(createState(), "a"), "b"))).toBe(false);
    expect(isPresent(when, createState())).toBe(false);
  });

  it("follows a named condition of conditions.json, including complex ones", () => {
    const ctx = { conditions: { rich: { and: [{ item: "coin", atLeast: 3 }, { not: { flag: "robbed" } }] } } };
    expect(isPresent({ condition: "rich" }, createState(), ctx)).toBe(false);
    expect(isPresent({ condition: "rich" }, addItem(createState(), "coin", 3), ctx)).toBe(true);
    expect(isPresent({ condition: "rich" }, setFlag(addItem(createState(), "coin", 3), "robbed"), ctx)).toBe(false);
    expect(isPresent({ ifFlag: "a", condition: "rich" }, addItem(createState(), "coin", 3), ctx)).toBe(false);
  });
});

describe("inRect", () => {
  const rect = { x: 10, y: 20, width: 16, height: 8 };

  it("holds the left and top edges and not the right and bottom ones", () => {
    expect(inRect({ x: 10, y: 20 }, rect)).toBe(true);
    expect(inRect({ x: 25.9, y: 27.9 }, rect)).toBe(true);
    expect(inRect({ x: 26, y: 20 }, rect)).toBe(false);
    expect(inRect({ x: 10, y: 28 }, rect)).toBe(false);
    expect(inRect({ x: 9.9, y: 20 }, rect)).toBe(false);
  });
});

describe("ZoneTracker", () => {
  const zones = [
    { id: 1, rect: { x: 0, y: 0, width: 10, height: 10 } },
    { id: 2, rect: { x: 20, y: 0, width: 10, height: 10 } },
  ];

  it("fires a zone once when the hero walks in, not while he stands in it", () => {
    const tracker = new ZoneTracker();
    expect(tracker.update({ x: 50, y: 5 }, zones)).toEqual([]);
    expect(tracker.update({ x: 5, y: 5 }, zones)).toEqual([1]);
    expect(tracker.update({ x: 6, y: 5 }, zones)).toEqual([]);
  });

  it("fires again after he leaves and comes back", () => {
    const tracker = new ZoneTracker();
    tracker.update({ x: 5, y: 5 }, zones);
    tracker.update({ x: 15, y: 5 }, zones);
    expect(tracker.update({ x: 5, y: 5 }, zones)).toEqual([1]);
  });

  it("fires both zones he enters at once, in the order given", () => {
    const tracker = new ZoneTracker();
    expect(tracker.update({ x: 5, y: 5 }, [zones[1], zones[0], { id: 3, rect: zones[0].rect }])).toEqual([1, 3]);
  });

  it("does not fire a zone he arrives inside (a door that leads onto another) until he has left it", () => {
    const tracker = new ZoneTracker();
    tracker.arrive({ x: 5, y: 5 }, zones);
    expect(tracker.update({ x: 5, y: 5 }, zones)).toEqual([]);
    tracker.update({ x: 15, y: 5 }, zones);
    expect(tracker.update({ x: 5, y: 5 }, zones)).toEqual([1]);
  });

  it("forgets a zone that is gone while he stands in it, and fires it when it comes back", () => {
    const tracker = new ZoneTracker();
    tracker.update({ x: 5, y: 5 }, zones);
    tracker.update({ x: 5, y: 5 }, [zones[1]]);
    expect(tracker.update({ x: 5, y: 5 }, zones)).toEqual([1]);
  });
});

describe("rollDrops", () => {
  const drops = [{ item: "herb" }, { item: "coin", count: 3, chance: 0.5 }, { item: "gem", chance: 0.1 }];

  it("always drops what has no chance, and the count defaults to one", () => {
    expect(rollDrops([{ item: "herb" }], () => 0.99)).toEqual([{ item: "herb", count: 1 }]);
  });

  it("rolls each chance separately: it drops when the roll is under it", () => {
    expect(rollDrops(drops, () => 0.3)).toEqual([{ item: "herb", count: 1 }, { item: "coin", count: 3 }]);
    expect(rollDrops(drops, () => 0.7)).toEqual([{ item: "herb", count: 1 }]);
    expect(rollDrops(drops, () => 0.05).map((drop) => drop.item)).toEqual(["herb", "coin", "gem"]);
  });

  it("drops nothing for no drops", () => {
    expect(rollDrops(undefined, () => 0)).toEqual([]);
    expect(rollDrops([], () => 0)).toEqual([]);
  });
});

describe("gates", () => {
  const gate = { id: 12, name: "forest_gate" };

  it("derives its flag from the map and its name, or its Tiled id when it has none, unless it names one", () => {
    expect(gateFlag("island", gate)).toBe("gate.island.forest_gate");
    expect(gateFlag("island", { id: 12, name: "" })).toBe("gate.island.12");
    expect(gateFlag("island", { ...gate, flag: "road_open" })).toBe("road_open");
  });

  it("is shut in a fresh game", () => {
    expect(isGateOpen(createState(), "island", gate)).toBe(false);
  });

  it("opening it marks it used by its Tiled id (like a chest) and sets its flag", () => {
    const opened = openGate(createState(), "island", gate);
    expect(isUsed(opened, objectKey("island", 12))).toBe(true);
    expect(hasFlag(opened, "gate.island.forest_gate")).toBe(true);
    expect(isGateOpen(opened, "island", gate)).toBe(true);
  });

  it("is open when only the used-up key is in the save (an old save), or only the flag is set (a script)", () => {
    expect(isGateOpen(markUsed(createState(), objectKey("island", 12)), "island", gate)).toBe(true);
    expect(isGateOpen(setFlag(createState(), "gate.island.forest_gate"), "island", gate)).toBe(true);
  });

  it("does not open the gate of another map with the same id, or another gate", () => {
    const opened = openGate(createState(), "island", gate);
    expect(isGateOpen(opened, "mine", gate)).toBe(false);
    expect(isGateOpen(opened, "island", { id: 13, name: "other" })).toBe(false);
  });

  it("opens every gate that shares a flag when one of them opens", () => {
    const left = { id: 20, name: "left", flag: "wall" };
    const right = { id: 21, name: "right", flag: "wall" };
    const opened = openGate(createState(), "island", left);
    expect(isGateOpen(opened, "island", right)).toBe(true);
  });
});

describe("regionAt", () => {
  const big = { id: 1, rect: { x: 0, y: 0, width: 200, height: 200 } };
  const small = { id: 2, rect: { x: 50, y: 50, width: 40, height: 40 } };

  it("finds the Region that holds a point", () => {
    expect(regionAt({ x: 10, y: 10 }, [big, small])).toBe(big);
    expect(regionAt({ x: 300, y: 10 }, [big, small])).toBeUndefined();
    expect(regionAt({ x: 10, y: 10 }, [])).toBeUndefined();
  });

  it("takes the smallest one where they overlap, whatever the order", () => {
    expect(regionAt({ x: 60, y: 60 }, [big, small])).toBe(small);
    expect(regionAt({ x: 60, y: 60 }, [small, big])).toBe(small);
  });
});

describe("RegionTracker", () => {
  const a = { id: 1, rect: { x: 0, y: 0, width: 100, height: 100 } };
  const b = { id: 2, rect: { x: 100, y: 0, width: 100, height: 100 } };

  it("tells once when the hero walks into a region, and not again while he stays", () => {
    const tracker = new RegionTracker();
    tracker.arrive({ x: 500, y: 500 }, [a, b]);
    expect(tracker.update({ x: 50, y: 50 }, [a, b])).toBe(a);
    expect(tracker.update({ x: 60, y: 50 }, [a, b])).toBeNull();
    expect(tracker.update({ x: 150, y: 50 }, [a, b])).toBe(b);
  });

  it("does not tell about the region he arrives in", () => {
    const tracker = new RegionTracker();
    tracker.arrive({ x: 50, y: 50 }, [a, b]);
    expect(tracker.update({ x: 50, y: 50 }, [a, b])).toBeNull();
    expect(tracker.update({ x: 150, y: 50 }, [a, b])).toBe(b);
  });

  it("tells again after he left every region and came back", () => {
    const tracker = new RegionTracker();
    tracker.arrive({ x: 50, y: 50 }, [a]);
    expect(tracker.update({ x: 500, y: 50 }, [a])).toBeNull();
    expect(tracker.update({ x: 50, y: 50 }, [a])).toBe(a);
  });

  it("tells when he goes from a big region into a small one inside it", () => {
    const inner = { id: 3, rect: { x: 10, y: 10, width: 20, height: 20 } };
    const tracker = new RegionTracker();
    tracker.arrive({ x: 80, y: 80 }, [a, inner]);
    expect(tracker.update({ x: 15, y: 15 }, [a, inner])).toBe(inner);
    expect(tracker.update({ x: 80, y: 80 }, [a, inner])).toBe(a);
  });
});

describe("isBarrierShut", () => {
  const calm = { fight: null, scrapsLeft: 0, near: false };

  it("shuts an arena barrier only while that arena's fight is on", () => {
    expect(isBarrierShut(createState(), { arena: "hall" }, { ...calm, fight: "hall" })).toBe(true);
    expect(isBarrierShut(createState(), { arena: "hall" }, { ...calm, fight: "yard" })).toBe(false);
    expect(isBarrierShut(createState(), { arena: "hall" }, calm)).toBe(false);
  });

  it("shuts a scraps barrier while any scrap is still left", () => {
    expect(isBarrierShut(createState(), { scraps: true }, { ...calm, scrapsLeft: 2 })).toBe(true);
    expect(isBarrierShut(createState(), { scraps: true }, { ...calm, scrapsLeft: 0 })).toBe(false);
  });

  it("opens a plain flag barrier as soon as its flag is set", () => {
    expect(isBarrierShut(createState(), { flag: "done" }, calm)).toBe(true);
    expect(isBarrierShut(setFlag(createState(), "done"), { flag: "done" }, calm)).toBe(false);
    expect(isBarrierShut(createState(), {}, calm)).toBe(true);
  });

  it("keeps a lock shut until the hero has the flag and walks up, then stays open", () => {
    const lock = { flag: "key", lock: true };
    const unlocked = setFlag(createState(), "key");
    expect(isBarrierShut(createState(), lock, { ...calm, near: true }, true)).toBe(true);
    expect(isBarrierShut(unlocked, lock, { ...calm, near: false }, true)).toBe(true);
    expect(isBarrierShut(unlocked, lock, { ...calm, near: true }, true)).toBe(false);
    expect(isBarrierShut(unlocked, lock, { ...calm, near: false }, false)).toBe(false);
  });
});

describe("scrapsLeft", () => {
  const scraps = [{ id: 10 }, { id: 11 }, { id: 12 }];

  it("counts scraps not yet picked up on that map", () => {
    expect(scrapsLeft(createState(), "chamber", [])).toBe(0);
    expect(scrapsLeft(createState(), "chamber", scraps)).toBe(3);

    const one = markUsed(createState(), objectKey("chamber", 10));
    expect(scrapsLeft(one, "chamber", scraps)).toBe(2);
    // A used scrap with the same id on another map does not count here.
    expect(scrapsLeft(one, "vault", scraps)).toBe(3);

    const all = markUsed(markUsed(one, objectKey("chamber", 11)), objectKey("chamber", 12));
    expect(scrapsLeft(all, "chamber", scraps)).toBe(0);
  });
});
