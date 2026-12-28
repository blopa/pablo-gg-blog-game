import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postFlag } from "@/lib/post-ids";
import {
  Autosaver,
  type KeyValueStorage,
  SAVE_DEBOUNCE_MS,
  SAVE_IDLE_MS,
  SAVE_KEY,
  SAVE_VERSION,
  type SaveData,
  type Snapshot,
  browserStorage,
  createSaveStore,
  formatPlayTime,
  migrate,
  saveNotice,
  savedMap,
  startFrom,
} from "@/lib/save";
import { addItem, createState, hasFlag, itemCount, markUsed, objectKey, serializeState, setFlag } from "@/lib/state";
import { gateFlag, isGateOpen, openGate } from "@/lib/world-objects";
import { game, hero } from "./content";

/** An in-memory stand-in for localStorage. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: KeyValueStorage & { data: Map<string, string> } = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
  return storage;
}

const blocked = (): KeyValueStorage => ({
  getItem: () => {
    throw new DOMException("denied", "SecurityError");
  },
  setItem: () => {
    throw new DOMException("denied", "SecurityError");
  },
  removeItem: () => {
    throw new DOMException("denied", "SecurityError");
  },
});

const full = (): KeyValueStorage => ({
  ...fakeStorage(),
  setItem: () => {
    throw new DOMException("full", "QuotaExceededError");
  },
});

const MAX_HP = hero.maxHp;
const rules = { startMap: game.startMap, maxHp: MAX_HP };

const stateWith = () => setFlag(addItem(addItem(createState(), "herb", 3), "basket", 1, 1), postFlag("coding/musclog"));

const sample = (over: Partial<SaveData> = {}): SaveData => ({
  version: SAVE_VERSION,
  state: stateWith(),
  hp: 4,
  map: "sandbox",
  position: { x: 120, y: 80.5 },
  playedMs: 65_000,
  posts: ["coding/musclog"],
  savedAt: 1_700_000_000_000,
  ...over,
});

describe("the save store", () => {
  it("round trips a save through storage", () => {
    const storage = fakeStorage();
    const store = createSaveStore(() => storage);
    expect(store.load()).toBeNull();
    expect(store.save(sample())).toBe("saved");
    expect(storage.data.has(SAVE_KEY)).toBe(true);

    const loaded = store.load()!;
    expect(loaded).toEqual(sample());
    expect(itemCount(loaded.state, "herb")).toBe(3);
    expect(hasFlag(loaded.state, postFlag("coding/musclog"))).toBe(true);
  });

  it("uses the key pablogg_game_v2", () => {
    expect(SAVE_KEY).toBe("pablogg_game_v2");
  });

  it("clears the save from storage and from memory", () => {
    const storage = fakeStorage();
    const store = createSaveStore(() => storage);
    store.save(sample());
    store.clear();
    expect(storage.data.size).toBe(0);
    expect(store.load()).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["a string", '"hello"'],
    ["null", "null"],
    ["an array", "[1,2]"],
    ["an unknown version", JSON.stringify({ ...sample(), version: 99 })],
    ["a version from the future", JSON.stringify({ ...sample(), version: SAVE_VERSION + 1 })],
    ["a broken state", JSON.stringify({ ...sample(), state: { version: 1, flags: 3 } })],
    ["a negative inventory", JSON.stringify({ ...sample(), state: { version: 1, flags: {}, counters: {}, inventory: { herb: -2 } } })],
    ["no map", JSON.stringify({ ...sample(), map: undefined })],
    ["a position that is not a point", JSON.stringify({ ...sample(), position: { x: "a", y: 1 } })],
    ["NaN time", JSON.stringify({ ...sample(), playedMs: "soon" })],
    ["posts that are not a list", JSON.stringify({ ...sample(), posts: "all" })],
  ])("treats %s as no save instead of crashing", (_name, text) => {
    const store = createSaveStore(() => fakeStorage({ [SAVE_KEY]: text }));
    expect(() => store.load()).not.toThrow();
    expect(store.load()).toBeNull();
  });

  it("never loads a dead hero; the most health he can have is capped when the game starts (startFrom)", () => {
    const high = createSaveStore(() => fakeStorage({ [SAVE_KEY]: JSON.stringify(sample({ hp: 99 })) })).load();
    const dead = createSaveStore(() => fakeStorage({ [SAVE_KEY]: JSON.stringify(sample({ hp: 0 })) })).load();
    expect(dead?.hp).toBe(1);
    expect(startFrom(high, { map: "sandbox", spawn: { x: 0, y: 0 } }, rules).hp).toBe(MAX_HP);
  });

  it("drops post ids that are not post ids and keeps the rest, in both the list and the flags", () => {
    const text = JSON.stringify({ ...sample({ state: createState() }), posts: ["coding/a", "../etc/passwd", 7, "coding/a", "games/b"] });
    const loaded = createSaveStore(() => fakeStorage({ [SAVE_KEY]: text })).load()!;
    expect(loaded.posts).toEqual(["coding/a", "games/b"]);
    expect(hasFlag(loaded.state, postFlag("coding/a"))).toBe(true);
    expect(hasFlag(loaded.state, postFlag("games/b"))).toBe(true);
  });

  describe("when storage is blocked", () => {
    it("reports unavailable instead of throwing, and loads nothing", () => {
      const store = createSaveStore(blocked);
      expect(store.save(sample())).toBe("unavailable");
      expect(() => store.clear()).not.toThrow();
    });

    it("keeps the save of this visit in memory, so dying still reloads it", () => {
      const store = createSaveStore(blocked);
      expect(store.load()).toBeNull();
      store.save(sample({ hp: 3 }));
      expect(store.load()?.hp).toBe(3);
      store.clear();
      expect(store.load()).toBeNull();
    });

    it("copes with no storage object at all", () => {
      const store = createSaveStore(() => null);
      expect(store.save(sample())).toBe("unavailable");
      expect(store.load()?.map).toBe("sandbox");
    });

    it("browserStorage gives null when touching localStorage throws", () => {
      const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
        throw new DOMException("denied", "SecurityError");
      });
      expect(browserStorage()).toBeNull();
      expect(createSaveStore().save(sample())).toBe("unavailable");
      spy.mockRestore();
      expect(browserStorage()).toBe(window.localStorage);
    });
  });

  it("reports unavailable when storage is full, and keeps the save in memory", () => {
    const store = createSaveStore(full);
    expect(store.save(sample())).toBe("unavailable");
    expect(store.load()).toEqual(sample());
  });

  it("prefers what is in storage over memory, and reads it again every time", () => {
    const storage = fakeStorage();
    const store = createSaveStore(() => storage);
    store.save(sample({ hp: 2 }));
    storage.data.set(SAVE_KEY, JSON.stringify(sample({ hp: 5 })));
    expect(store.load()?.hp).toBe(5);
    // Cleared by the browser under us: the memory copy of this visit is what is left.
    storage.data.clear();
    expect(store.load()?.hp).toBe(5);
  });
});

/** The very first thing the game kept: only the state, with version 1 and no `world`. */
const asVersion1 = (state: ReturnType<typeof createState>) => {
  const rest = JSON.parse(serializeState(state));
  delete rest.world;
  return { ...rest, version: 1 };
};

describe("migrate", () => {
  it("brings a version 1 save (just the game state) to the current version, at the start map's spawn, at full health", () => {
    const v1 = asVersion1(setFlag(addItem(createState(), "herb", 2), postFlag("tips/a-tip")));
    expect(v1.version).toBe(1);

    const migrated = migrate(v1)!;
    expect(migrated).toMatchObject({
      version: SAVE_VERSION,
      // 0 and "" are what a migrated save says for "full health" and "the start map": the game fills them in.
      hp: 0,
      map: "",
      position: null,
      playedMs: 0,
      savedAt: 0,
      posts: ["tips/a-tip"],
    });
    expect(itemCount(migrated.state, "herb")).toBe(2);
  });

  it("loads a version 1 save found in storage", () => {
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(asVersion1(addItem(createState(), "herb", 2))) });
    const loaded = createSaveStore(() => storage).load()!;
    expect(loaded.version).toBe(SAVE_VERSION);
    expect(itemCount(loaded.state, "herb")).toBe(2);
  });

  it("brings a version 2 save (no used-up map objects in its state) to the current version, with nothing used up", () => {
    const v2 = JSON.parse(JSON.stringify({ ...sample(), version: 2, state: { version: 1, flags: { met_elder: true }, counters: {}, inventory: { herb: 2 } } }));
    const migrated = migrate(v2)!;
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.state.version).toBe(2);
    expect(migrated.state.world).toEqual({});
    expect(migrated.state.flags).toMatchObject({ met_elder: true });
    expect(migrated).toMatchObject({ hp: 4, map: "sandbox", position: { x: 120, y: 80.5 }, playedMs: 65_000 });
  });

  it("keeps the used-up map objects of a current save", () => {
    const used = markUsed(createState(), objectKey("sandbox", 7));
    const loaded = migrate(JSON.parse(JSON.stringify(sample({ state: used }))))!;
    expect(loaded.state.world).toEqual({ "sandbox:7": true });
  });

  it("passes a current save through unchanged", () => {
    expect(migrate(JSON.parse(JSON.stringify(sample())))).toEqual(sample());
  });

  it("refuses what it does not know", () => {
    expect(migrate(null)).toBeNull();
    expect(migrate(undefined)).toBeNull();
    expect(migrate(5)).toBeNull();
    expect(migrate({ version: 0 })).toBeNull();
    expect(migrate({ version: 1, flags: "no" })).toBeNull();
    expect(migrate({ ...sample(), version: SAVE_VERSION + 1 })).toBeNull();
  });
});

describe("startFrom", () => {
  const where = { map: "sandbox", spawn: { x: 10, y: 20 } };

  it("starts a fresh game at the spawn with no save", () => {
    const start = startFrom(null, where, rules);
    expect(start).toMatchObject({ hp: MAX_HP, position: { x: 10, y: 20 }, playedMs: 0, loaded: false });
    expect(start.state).toEqual(createState());
  });

  it("continues where the save was, with its health and time", () => {
    const start = startFrom(sample(), where, rules);
    expect(start).toMatchObject({ hp: 4, position: { x: 120, y: 80.5 }, playedMs: 65_000, loaded: true });
    expect(itemCount(start.state, "herb")).toBe(3);
  });

  it("gives full health when coming back from death", () => {
    expect(startFrom(sample({ hp: 1 }), where, rules, true).hp).toBe(MAX_HP);
    expect(startFrom(sample({ hp: 0 }), where, rules).hp).toBe(MAX_HP);
  });

  it("uses the spawn when the save has no position or was made in another map", () => {
    expect(startFrom(sample({ position: null }), where, rules).position).toEqual({ x: 10, y: 20 });
    expect(startFrom(sample({ map: "cave" }), where, rules).position).toEqual({ x: 10, y: 20 });
  });

  it("does not hand out the save's own position object", () => {
    const save = sample();
    const start = startFrom(save, where, rules);
    start.position.x = 0;
    expect(save.position?.x).toBe(120);
  });
});

describe("savedMap", () => {
  const maps = ["sandbox", "cabin"];

  it("goes back to the map the save was made in", () => {
    expect(savedMap(sample({ map: "cabin" }), rules, maps)).toBe("cabin");
  });

  it("falls back to the start map with no save, for a migrated save, and when the map does not exist any more", () => {
    expect(savedMap(null, rules, maps)).toBe(rules.startMap);
    expect(savedMap(sample({ map: "" }), rules, maps)).toBe(rules.startMap);
    expect(savedMap(sample({ map: "removed_map" }), rules, maps)).toBe(rules.startMap);
  });

  it("puts the hero at the spawn of the map he is put in when the save was made elsewhere", () => {
    const where = { map: "sandbox", spawn: { x: 5, y: 6 } };
    expect(startFrom(sample({ map: "cabin" }), where, rules).position).toEqual({ x: 5, y: 6 });
  });
});

describe("formatPlayTime", () => {
  it.each([
    [0, "0:00"],
    [59_999, "0:59"],
    [65_000, "1:05"],
    [3_599_000, "59:59"],
    [3_909_000, "1:05:09"],
    [-5, "0:00"],
  ])("%i ms is %s", (ms, text) => {
    expect(formatPlayTime(ms)).toBe(text);
  });
});

describe("Autosaver", () => {
  const snap = (over: Partial<Snapshot> = {}): Snapshot => ({ state: stateWith(), hp: 4, map: "sandbox", position: { x: 1, y: 2 }, playedMs: 1234.6, ...over });

  function setup(snapshot: () => Snapshot | null = () => snap()) {
    const storage = fakeStorage();
    const store = createSaveStore(() => storage);
    const results: [string, string[]][] = [];
    const saver = new Autosaver({ store, snapshot, now: () => 42, onResult: (status, reasons) => results.push([status, reasons]) });
    saver.start();
    return { storage, store, saver, results };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes after a quiet moment, not at once", () => {
    const { saver, store } = setup();
    saver.request("dialog");
    expect(store.load()).toBeNull();
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 1);
    expect(store.load()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.load()).toMatchObject({ hp: 4, map: "sandbox", position: { x: 1, y: 2 }, playedMs: 1235, savedAt: 42, posts: ["coding/musclog"] });
  });

  it("debounces a burst of requests into one write that knows every reason", () => {
    const { saver, results } = setup();
    saver.request("item");
    vi.advanceTimersByTime(200);
    saver.request("post");
    vi.advanceTimersByTime(200);
    saver.request("item");
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    expect(results).toEqual([["saved", ["item", "post"]]]);
  });

  it("writes the idle save every 30 s of nothing happening", () => {
    const { results } = setup();
    vi.advanceTimersByTime(SAVE_IDLE_MS + SAVE_DEBOUNCE_MS);
    expect(results).toEqual([["saved", ["idle"]]]);
    vi.advanceTimersByTime(SAVE_IDLE_MS + SAVE_DEBOUNCE_MS);
    expect(results).toHaveLength(2);
  });

  it("restarts the idle timer after any write", () => {
    const { saver, results } = setup();
    vi.advanceTimersByTime(SAVE_IDLE_MS - 1000);
    saver.request("map");
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    expect(results).toHaveLength(1);
    vi.advanceTimersByTime(SAVE_IDLE_MS - 1000);
    expect(results).toHaveLength(1);
  });

  it("does not save while dead: the snapshot says no", () => {
    let dead = true;
    const { saver, results, store, storage } = setup(() => (dead ? null : snap()));
    saver.request("dialog");
    vi.advanceTimersByTime(SAVE_IDLE_MS * 2);
    expect(results).toEqual([]);
    expect(store.load()).toBeNull();
    expect(storage.data.size).toBe(0);
    expect(saver.saveNow()).toBe("skipped");

    dead = false;
    saver.request("dialog");
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    expect(results).toEqual([["saved", ["dialog"]]]);
  });

  it("keeps the idle timer running while a save is refused, so it saves once the hero is alive again", () => {
    let dead = true;
    const { results } = setup(() => (dead ? null : snap()));
    vi.advanceTimersByTime(SAVE_IDLE_MS + SAVE_DEBOUNCE_MS);
    dead = false;
    vi.advanceTimersByTime(SAVE_IDLE_MS + SAVE_DEBOUNCE_MS);
    expect(results).toHaveLength(1);
  });

  it("flush writes what is waiting right away, and does nothing when nothing is", () => {
    const { saver, results } = setup();
    saver.flush();
    expect(results).toEqual([]);
    saver.request("dialog");
    saver.flush();
    expect(results).toEqual([["saved", ["dialog"]]]);
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    expect(results).toHaveLength(1);
  });

  it("saveNow writes at once and reports how it went", () => {
    const { saver, results } = setup();
    expect(saver.saveNow()).toBe("saved");
    expect(results).toEqual([["saved", ["manual"]]]);
  });

  it("reports unavailable when storage is blocked, and the game goes on", () => {
    const results: string[] = [];
    const saver = new Autosaver({ store: createSaveStore(blocked), snapshot: () => snap(), onResult: (status) => results.push(status) });
    saver.start();
    expect(saver.saveNow()).toBe("unavailable");
    saver.request("item");
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    expect(results).toEqual(["unavailable", "unavailable"]);
  });

  it("never saves an out-of-range health", () => {
    const { saver, store } = setup(() => snap({ hp: 0 }));
    saver.saveNow();
    expect(store.load()?.hp).toBe(1);
  });

  it("stops everything when disposed, and ignores requests after that", () => {
    const { saver, results } = setup();
    saver.request("dialog");
    saver.dispose();
    vi.advanceTimersByTime(SAVE_IDLE_MS * 2);
    saver.request("item");
    vi.advanceTimersByTime(SAVE_IDLE_MS * 2);
    expect(results).toEqual([]);
    saver.flush();
    expect(results).toEqual([]);
  });

  it("ignores requests before it is started", () => {
    const results: string[] = [];
    const saver = new Autosaver({ store: createSaveStore(() => fakeStorage()), snapshot: () => snap(), onResult: (status) => results.push(status) });
    saver.request("dialog");
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2);
    expect(results).toEqual([]);
  });
});

describe("saveNotice", () => {
  it("always tells about a manual save, and how it went", () => {
    expect(saveNotice("saved", ["manual"], false)).toBe("saved");
    expect(saveNotice("unavailable", ["manual"], true)).toBe("unavailable");
  });

  it("says Saved after something the player did, and stays quiet for the timer and for entering a map", () => {
    expect(saveNotice("saved", ["dialog"], false)).toBe("saved");
    expect(saveNotice("saved", ["item", "idle"], false)).toBe("saved");
    expect(saveNotice("saved", ["post"], false)).toBe("saved");
    expect(saveNotice("saved", ["idle"], false)).toBeNull();
    expect(saveNotice("saved", ["map"], false)).toBeNull();
  });

  it("warns about a failing autosave only once", () => {
    expect(saveNotice("unavailable", ["dialog"], false)).toBe("unavailable");
    expect(saveNotice("unavailable", ["dialog"], true)).toBeNull();
  });
});

describe("saves with gates and dug spots", () => {
  const forestGate = { id: 7, name: "forest_gate" };
  const opened = () => markUsed(openGate(createState(), "island", forestGate), objectKey("island", 21));

  it("keeps an opened gate and a dug spot through a save and a load, keyed by map and Tiled id", () => {
    const storage = fakeStorage();
    const store = createSaveStore(() => storage);
    expect(store.save(sample({ map: "island", state: opened() }))).toBe("saved");
    const loaded = createSaveStore(() => storage).load()!;
    expect(isGateOpen(loaded.state, "island", forestGate)).toBe(true);
    expect(loaded.state.world).toEqual({ "island:7": true, "island:21": true });
    expect(hasFlag(loaded.state, gateFlag("island", forestGate))).toBe(true);
  });

  it("does not open the gate of another map, or a gate in a save that never opened one", () => {
    const loaded = migrate(JSON.parse(JSON.stringify(sample({ map: "island", state: opened() }))))!;
    expect(isGateOpen(loaded.state, "mine", forestGate)).toBe(false);
    expect(isGateOpen(migrate(JSON.parse(JSON.stringify(sample())))!.state, "island", forestGate)).toBe(false);
  });

  it("loads a save made before gates existed (a state with no gate keys) with every gate shut and every spot buried", () => {
    const old = JSON.parse(JSON.stringify({ ...sample(), version: 2, state: { version: 1, flags: { met_elder: true }, counters: {}, inventory: {} } }));
    const loaded = migrate(old)!;
    expect(loaded.state.world).toEqual({});
    expect(isGateOpen(loaded.state, "island", forestGate)).toBe(false);
  });

  it("loads an old save made in a map that is still there where the hero stood, and one made in a map that is gone at the start map's spawn", () => {
    const old = sample({ map: "sandbox", position: { x: 120, y: 80.5 } });
    const stillThere = ["island", "sandbox", "cabin"];
    expect(savedMap(old, rules, stillThere)).toBe("sandbox");
    expect(startFrom(old, { map: "sandbox", spawn: { x: 1, y: 2 } }, rules).position).toEqual({ x: 120, y: 80.5 });
    const gone = ["island", "cabin"];
    const fromIsland = { ...rules, startMap: "island" };
    expect(savedMap(old, fromIsland, gone)).toBe("island");
    const start = startFrom(old, { map: "island", spawn: { x: 1, y: 2 } }, fromIsland);
    expect(start.position).toEqual({ x: 1, y: 2 });
    expect(start.state.flags).toEqual(old.state.flags);
    expect(start.state.inventory).toEqual(old.state.inventory);
  });
});
