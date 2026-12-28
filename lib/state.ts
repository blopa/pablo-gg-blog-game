// What the game remembers, as plain data: flags, counters, the inventory and which map objects were used
// up (a chest opened, a pickup taken, a trigger that fired once, an enemy that stays defeated). The dialog engine reads
// and writes it, and the save (save.ts) keeps it in localStorage, so it stays JSON-serializable and its shape
// is versioned. Every function here is pure: it returns a new state and never touches the old one.

/** 2 added `world`. A version 1 state is read as one with nothing used up yet (parseState). */
export const STATE_VERSION = 2;

export type GameState = {
  version: typeof STATE_VERSION;
  /** Things that happened: "met_elder", "quest.herbs.done". Absent means false. */
  flags: Record<string, true>;
  /** Numbers that go up and down: how many times someone was talked to. Absent means 0. */
  counters: Record<string, number>;
  /** Item id to how many the hero carries. Zero is never stored. */
  inventory: Record<string, number>;
  /**
   * Map objects that were used up, by objectKey: "<map>:<Tiled object id>". The Tiled id, not the name:
   * Tiled gives every object a unique id that it never reuses, and it survives moving and renaming the
   * object, while names are free text that repeat ("goblin" three times).
   */
  world: Record<string, true>;
};

export const createState = (): GameState => ({ version: STATE_VERSION, flags: {}, counters: {}, inventory: {}, world: {} });

export const hasFlag = (state: GameState, flag: string) => state.flags[flag] === true;

export function setFlag(state: GameState, flag: string, value = true): GameState {
  if (hasFlag(state, flag) === value) return state;
  const flags = { ...state.flags };
  if (value) flags[flag] = true;
  else delete flags[flag];
  return { ...state, flags };
}

export const getCounter = (state: GameState, counter: string) => state.counters[counter] ?? 0;

/** Adds `amount` (negative takes away). The counter may go below zero: a debt is a number too. */
export function addCounter(state: GameState, counter: string, amount: number): GameState {
  const value = getCounter(state, counter) + amount;
  const counters = { ...state.counters };
  if (value === 0) delete counters[counter];
  else counters[counter] = value;
  return { ...state, counters };
}

export const itemCount = (state: GameState, item: string) => state.inventory[item] ?? 0;

/** Adds `count` of an item. `max` caps the stack (1 for an item that does not stack). */
export function addItem(state: GameState, item: string, count = 1, max = Infinity): GameState {
  const next = Math.min(max, itemCount(state, item) + count);
  if (next === itemCount(state, item)) return state;
  return { ...state, inventory: { ...state.inventory, [item]: next } };
}

/** Takes up to `count` of an item; taking more than there is empties the stack. */
export function removeItem(state: GameState, item: string, count = 1): GameState {
  const left = itemCount(state, item) - count;
  if (itemCount(state, item) === 0) return state;
  const inventory = { ...state.inventory };
  if (left <= 0) delete inventory[item];
  else inventory[item] = left;
  return { ...state, inventory };
}

/** The key a used-up map object is kept under. */
export const objectKey = (map: string, id: number) => `${map}:${id}`;

export const isUsed = (state: GameState, key: string) => state.world[key] === true;

export function markUsed(state: GameState, key: string): GameState {
  if (isUsed(state, key)) return state;
  return { ...state, world: { ...state.world, [key]: true } };
}

export const serializeState = (state: GameState) => JSON.stringify(state);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Checks `data` (already parsed JSON) and rebuilds it as a state. Anything that is not a state (a
 * corrupt save, a state from the future) gives `null`, so the caller starts a new game instead of
 * crashing. Older versions are migrated here: version 1 gets an empty `world`.
 */
export function parseState(data: unknown): GameState | null {
  if (!isRecord(data) || (data.version !== 1 && data.version !== STATE_VERSION)) return null;
  const { flags, counters, inventory } = data;
  if (!isRecord(flags) || !isRecord(counters) || !isRecord(inventory)) return null;
  // Version 1 had no `world`: nothing was used up yet.
  const world = data.version === 1 ? {} : data.world;
  if (!isRecord(world)) return null;

  const state = createState();
  for (const [key, value] of Object.entries(flags)) if (value === true) state.flags[key] = true;
  for (const [key, value] of Object.entries(counters)) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    if (value !== 0) state.counters[key] = value;
  }
  for (const [key, value] of Object.entries(inventory)) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
    if (value > 0) state.inventory[key] = value;
  }
  for (const [key, value] of Object.entries(world)) if (value === true) state.world[key] = true;
  return state;
}

/** Reads a state written by `serializeState`; bad JSON or a bad state gives `null`. */
export function deserializeState(json: string): GameState | null {
  try {
    return parseState(JSON.parse(json));
  } catch {
    return null;
  }
}

export type StateStore = {
  get(): GameState;
  set(state: GameState): void;
  /** Calls `listener` after every change (the autosave hangs here). Returns the unsubscribe. */
  subscribe(listener: (state: GameState) => void): () => void;
};

/** The one place the live state sits, shared by the scene and the dialog controller. */
export function createStore(initial: GameState = createState()): StateStore {
  let current = initial;
  const listeners = new Set<(state: GameState) => void>();
  return {
    get: () => current,
    set(state) {
      if (state === current) return;
      current = state;
      for (const listener of [...listeners]) listener(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
