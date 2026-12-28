import { describe, expect, it, vi } from "vitest";
import {
  STATE_VERSION,
  addCounter,
  addItem,
  createState,
  createStore,
  deserializeState,
  getCounter,
  hasFlag,
  isUsed,
  itemCount,
  markUsed,
  objectKey,
  removeItem,
  serializeState,
  setFlag,
} from "@/lib/state";

describe("flags", () => {
  it("start unset, can be set and cleared", () => {
    let state = createState();
    expect(hasFlag(state, "met")).toBe(false);
    state = setFlag(state, "met");
    expect(hasFlag(state, "met")).toBe(true);
    state = setFlag(state, "met", false);
    expect(hasFlag(state, "met")).toBe(false);
    expect(state.flags).toEqual({});
  });

  it("never mutates the state it was given, and returns it when nothing changes", () => {
    const state = createState();
    const next = setFlag(state, "met");
    expect(state.flags).toEqual({});
    expect(next).not.toBe(state);
    expect(setFlag(next, "met")).toBe(next);
    expect(setFlag(state, "never", false)).toBe(state);
  });
});

describe("counters", () => {
  it("add and remove, and a counter at zero is not stored", () => {
    let state = createState();
    expect(getCounter(state, "talks")).toBe(0);
    state = addCounter(state, "talks", 3);
    state = addCounter(state, "talks", -1);
    expect(getCounter(state, "talks")).toBe(2);
    state = addCounter(state, "talks", -2);
    expect(state.counters).toEqual({});
  });

  it("may go negative", () => {
    expect(getCounter(addCounter(createState(), "debt", -5), "debt")).toBe(-5);
  });
});

describe("inventory", () => {
  it("adds, stacks and removes", () => {
    let state = addItem(createState(), "herb", 2);
    state = addItem(state, "herb");
    expect(itemCount(state, "herb")).toBe(3);
    state = removeItem(state, "herb", 2);
    expect(itemCount(state, "herb")).toBe(1);
    state = removeItem(state, "herb");
    expect(state.inventory).toEqual({});
  });

  it("caps a stack at max, which is how a non-stackable item stays at one", () => {
    let state = addItem(createState(), "basket", 1, 1);
    const same = addItem(state, "basket", 1, 1);
    expect(same).toBe(state);
    state = addItem(state, "basket", 5, 3);
    expect(itemCount(state, "basket")).toBe(3);
  });

  it("takes up to what there is, and nothing from an empty stack", () => {
    const state = addItem(createState(), "herb", 2);
    expect(itemCount(removeItem(state, "herb", 9), "herb")).toBe(0);
    expect(removeItem(state, "stone")).toBe(state);
  });
});

describe("serialization", () => {
  const sample = () => {
    let state = createState();
    state = setFlag(state, "met_elder");
    state = addCounter(state, "talks", 4);
    return addItem(state, "herb", 3);
  };

  it("round trips through JSON", () => {
    const state = sample();
    expect(deserializeState(serializeState(state))).toEqual(state);
    expect(JSON.parse(serializeState(state)).version).toBe(STATE_VERSION);
  });

  it("is plain data: JSON.stringify of a store's state needs no help", () => {
    expect(JSON.parse(JSON.stringify(sample()))).toEqual(sample());
  });

  it.each([
    ["not JSON", "{nope"],
    ["not an object", "[]"],
    ["a null", "null"],
    ["a future version", JSON.stringify({ ...sample(), version: STATE_VERSION + 1 })],
    ["a missing part", JSON.stringify({ version: STATE_VERSION, flags: {}, counters: {}, world: {} })],
    ["a counter that is not a number", JSON.stringify({ ...sample(), counters: { a: "x" } })],
    ["a fractional item count", JSON.stringify({ ...sample(), inventory: { herb: 1.5 } })],
    ["a negative item count", JSON.stringify({ ...sample(), inventory: { herb: -1 } })],
  ])("gives null for %s", (_name, json) => {
    expect(deserializeState(json)).toBeNull();
  });

  it("drops flags that are not true and zero entries", () => {
    const loaded = deserializeState(
      JSON.stringify({ version: STATE_VERSION, flags: { a: true, b: false }, counters: { c: 0, d: 2 }, inventory: { e: 0, f: 1 }, world: {} }),
    );
    expect(loaded).toEqual({ version: STATE_VERSION, flags: { a: true }, counters: { d: 2 }, inventory: { f: 1 }, world: {} });
  });
});

describe("createStore", () => {
  it("holds the state, tells subscribers, and lets them leave", () => {
    const store = createStore();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const next = setFlag(store.get(), "a");
    store.set(next);
    expect(store.get()).toBe(next);
    expect(listener).toHaveBeenCalledWith(next);

    store.set(next);
    expect(listener).toHaveBeenCalledTimes(1);

    off();
    store.set(setFlag(next, "b"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("starts from a given state", () => {
    const initial = setFlag(createState(), "x");
    expect(createStore(initial).get()).toBe(initial);
  });
});

describe("used-up map objects (world)", () => {
  it("keys an object by its map and its Tiled object id", () => {
    expect(objectKey("sandbox", 12)).toBe("sandbox:12");
    expect(objectKey("cabin", 12)).not.toBe(objectKey("sandbox", 12));
  });

  it("marks an object used without touching the old state", () => {
    const before = createState();
    const after = markUsed(before, objectKey("cabin", 4));
    expect(isUsed(after, "cabin:4")).toBe(true);
    expect(isUsed(before, "cabin:4")).toBe(false);
    expect(markUsed(after, "cabin:4")).toBe(after);
  });

  it("round trips through serialization", () => {
    const state = markUsed(createState(), "cabin:4");
    expect(deserializeState(serializeState(state))?.world).toEqual({ "cabin:4": true });
  });

  it("reads a version 1 state as one with nothing used up, and refuses a broken world", () => {
    const v1 = JSON.stringify({ version: 1, flags: { a: true }, counters: {}, inventory: {} });
    expect(deserializeState(v1)).toEqual({ version: STATE_VERSION, flags: { a: true }, counters: {}, inventory: {}, world: {} });
    expect(deserializeState(JSON.stringify({ version: 2, flags: {}, counters: {}, inventory: {}, world: 3 }))).toBeNull();
    expect(deserializeState(JSON.stringify({ version: 2, flags: {}, counters: {}, inventory: {}, world: { "a:1": true, "b:2": false } }))?.world).toEqual({ "a:1": true });
  });
});
