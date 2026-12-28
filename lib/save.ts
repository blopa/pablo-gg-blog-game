import type { Vec } from "./input";
import { isPostId, postFlag, unlockedPostIds } from "./post-ids";
import { type GameState, createState, parseState, setFlag } from "./state";

// The save: one slot in localStorage under one key, a versioned JSON document. Everything that can fail
// (storage blocked by a private window or the browser's settings, full, cleared under us, edited by hand)
// is caught here, so the game runs without a save and never crashes on a bad one. The Phaser scene only
// sees the small `SaveStore` interface, and tests give it an in-memory fake storage.

export const SAVE_KEY = "pablogg_game_v2";

/** The version of the save document. (`state.version` is the version of the game state inside it.) */
export const SAVE_VERSION = 3;

export type SaveData = {
  version: typeof SAVE_VERSION;
  /** Flags, counters and the inventory. */
  state: GameState;
  /** Health in half hearts, at least 1 (a save is never made while dead), capped at the hero's maximum when loaded. 0 only comes from a migrated save and means full. */
  hp: number;
  /** The map the hero was in. "" only comes from a migrated save and means the game's start map. */
  map: string;
  /** Where his feet were (the last safe spot, see safe-spot.ts), or null to start at the map's spawn. */
  position: Vec | null;
  /** Time spent playing, in ms. */
  playedMs: number;
  /** Ids of the unlocked blog posts (post-ids.ts). Also kept as flags in `state`; both are read on load. */
  posts: string[];
  /** When it was written, in ms since the epoch. 0 when unknown (a migrated save). */
  savedAt: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Makes sure every unlocked post of the save is a flag in the state, whichever of the two held it. */
function withPosts(state: GameState, posts: readonly string[]): GameState {
  return posts.reduce((next, post) => setFlag(next, postFlag(post)), state);
}

/** Checks a version 2 or 3 document (they differ only in the game state inside, which parseState migrates). Anything wrong with it gives `null`. */
function parseDocument(raw: Record<string, unknown>): SaveData | null {
  const state = parseState(raw.state);
  if (!state) return null;
  if (!isNumber(raw.hp) || typeof raw.map !== "string" || raw.map === "") return null;
  if (!isNumber(raw.playedMs) || raw.playedMs < 0 || !isNumber(raw.savedAt) || raw.savedAt < 0) return null;

  let position: Vec | null = null;
  if (raw.position !== null) {
    if (!isRecord(raw.position) || !isNumber(raw.position.x) || !isNumber(raw.position.y)) return null;
    position = { x: raw.position.x, y: raw.position.y };
  }
  if (!Array.isArray(raw.posts)) return null;
  // An id that is not a post id is dropped, not fatal: a hand-edited list should not cost the whole save.
  const posts = [...new Set(raw.posts.filter(isPostId))].sort();

  return {
    version: SAVE_VERSION,
    state: withPosts(state, posts),
    // Loading a save never starts the hero dead (startFrom caps it at his maximum).
    hp: Math.max(1, Math.round(raw.hp)),
    map: raw.map,
    position,
    playedMs: raw.playedMs,
    posts: [],
    savedAt: raw.savedAt,
  };
}

/**
 * Brings whatever was stored up to the current version, or gives `null` for something that is not a
 * save (so the game starts fresh). Version 1 is the first thing the game ever kept: just the game state
 * (flags, counters, inventory) with no position or health, so it comes back at the start map's spawn at full
 * health. Version 2 is the document without used-up map objects in its state; it loads as one where
 * nothing was used up yet. A version from the future is refused instead of guessed at.
 */
export function migrate(raw: unknown): SaveData | null {
  if (!isRecord(raw)) return null;
  let data: SaveData | null = null;
  if (raw.version === 1) {
    const state = parseState(raw);
    data = state && { version: SAVE_VERSION, state, hp: 0, map: "", position: null, playedMs: 0, posts: [], savedAt: 0 };
  } else if (raw.version === 2 || raw.version === SAVE_VERSION) {
    data = parseDocument(raw);
  }
  return data && { ...data, posts: unlockedPostIds(data.state) };
}

/** The part of `Storage` the save uses. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type SaveStatus = "saved" | "unavailable";

/** What the scene sees of the save. */
export type SaveStore = {
  /** The save, or null when there is none, it is corrupt, or storage is blocked and nothing was saved yet. */
  load(): SaveData | null;
  /** Writes the save. "unavailable" when storage refused (the game goes on; the save is kept in memory for this visit). */
  save(data: SaveData): SaveStatus;
  /** Deletes the save, from storage and from memory. */
  clear(): void;
};

/** The browser's localStorage, or null when even touching it throws (it does when cookies are blocked). */
export function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * A save store over `getStorage()`, which is asked again at every call: storage can be blocked or
 * cleared while the game runs. When storage does not work, the last save of this visit still lives in
 * memory, so dying reloads it instead of sending the hero back to the start.
 */
export function createSaveStore(getStorage: () => KeyValueStorage | null = browserStorage): SaveStore {
  let memory: SaveData | null = null;
  return {
    load() {
      try {
        const text = getStorage()?.getItem(SAVE_KEY);
        if (text) {
          const stored = migrate(JSON.parse(text));
          if (stored) return (memory = stored);
        }
      } catch {
        // Blocked storage, or JSON that is not JSON: no save.
      }
      return memory;
    },
    save(data) {
      memory = data;
      try {
        const storage = getStorage();
        if (!storage) return "unavailable";
        storage.setItem(SAVE_KEY, JSON.stringify(data));
        return "saved";
      } catch {
        // Full, or blocked after all.
        return "unavailable";
      }
    },
    clear() {
      memory = null;
      try {
        getStorage()?.removeItem(SAVE_KEY);
      } catch {
        // Nothing to clear if it cannot be reached.
      }
    },
  };
}

/** What the game is, right now, as far as a save is concerned. */
export type Snapshot = {
  state: GameState;
  hp: number;
  map: string;
  position: Vec;
  playedMs: number;
};

export type Start = {
  state: GameState;
  hp: number;
  position: Vec;
  playedMs: number;
  /** True when it came from a save. */
  loaded: boolean;
};

/** What a game needs to know about its world to begin: the start map and the hero's health. */
export type StartRules = { startMap: string; maxHp: number };

/** Which map a save goes back to: its own when the game still has it, the start map otherwise (a migrated save, a removed map). */
export function savedMap(save: SaveData | null, rules: StartRules, maps: readonly string[]): string {
  return save && save.map !== "" && maps.includes(save.map) ? save.map : rules.startMap;
}

/**
 * Where a game begins: the save when there is one (at its position when it was made in `map`, else at
 * that map's spawn), a fresh game otherwise. `fullHealth` is for coming back from death: the world is
 * reloaded, the hero is not sent back at one heart to die again.
 */
export function startFrom(save: SaveData | null, where: { map: string; spawn: Vec }, rules: StartRules, fullHealth = false): Start {
  if (!save) return { state: createState(), hp: rules.maxHp, position: { ...where.spawn }, playedMs: 0, loaded: false };
  const here = save.map === where.map && save.position !== null;
  return {
    state: save.state,
    hp: fullHealth || save.hp === 0 ? rules.maxHp : Math.min(rules.maxHp, save.hp),
    position: here ? { ...save.position! } : { ...where.spawn },
    playedMs: save.playedMs,
    loaded: true,
  };
}

/** "1:05:09" or "12:30": a play time for the title screen. */
export function formatPlayTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

export type SaveReason = "dialog" | "item" | "post" | "quest" | "map" | "object" | "idle" | "manual";

export type AutosaveOptions = {
  store: SaveStore;
  /** The game as it is now, or null when it must not be saved (the hero is dead, the game is not running). */
  snapshot: () => Snapshot | null;
  /** Called after every write, with what triggered it. */
  onResult?: (status: SaveStatus, reasons: SaveReason[]) => void;
  now?: () => number;
  /** Writes wait this long after the last request, so a burst of changes is one write. */
  debounceMs?: number;
  /** A save is made at least this often (ms) while the game runs, if nothing else triggered one. */
  idleMs?: number;
};

export const SAVE_DEBOUNCE_MS = 500;
export const SAVE_IDLE_MS = 30_000;

/**
 * Decides when the game is written. `request` asks for a save when something that matters changed; the
 * write comes after a short quiet period, and a timer makes one anyway every ~30 s. `flush` writes
 * whatever is waiting at once (the tab is closing); `saveNow` is the pause menu's button.
 */
export class Autosaver {
  private pending = new Set<SaveReason>();
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private running = false;

  constructor(private readonly options: AutosaveOptions) {}

  /** Starts the idle timer. */
  start() {
    this.running = true;
    this.armIdle();
  }

  /** Stops the timers. Anything still waiting is dropped: call `flush` first to keep it. */
  dispose() {
    this.running = false;
    clearTimeout(this.debounce);
    clearTimeout(this.idle);
    this.debounce = this.idle = undefined;
    this.pending.clear();
  }

  /** Asks for a save soon. */
  request(reason: SaveReason) {
    if (!this.running) return;
    this.pending.add(reason);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.write(), this.options.debounceMs ?? SAVE_DEBOUNCE_MS);
  }

  /** Writes now if something is waiting. */
  flush() {
    if (this.pending.size > 0) this.write();
  }

  /** Writes now, whatever is waiting. "skipped" when there is nothing that may be saved. */
  saveNow(): SaveStatus | "skipped" {
    this.pending.add("manual");
    return this.write();
  }

  private armIdle() {
    clearTimeout(this.idle);
    if (!this.running) return;
    this.idle = setTimeout(() => this.request("idle"), this.options.idleMs ?? SAVE_IDLE_MS);
  }

  private write(): SaveStatus | "skipped" {
    clearTimeout(this.debounce);
    this.debounce = undefined;
    const reasons = [...this.pending];
    this.pending.clear();
    this.armIdle();

    const snap = this.options.snapshot();
    if (!snap) return "skipped";
    const status = this.options.store.save({
      version: SAVE_VERSION,
      state: snap.state,
      hp: Math.max(1, Math.round(snap.hp)),
      map: snap.map,
      position: { x: snap.position.x, y: snap.position.y },
      playedMs: Math.max(0, Math.round(snap.playedMs)),
      posts: unlockedPostIds(snap.state),
      savedAt: (this.options.now ?? Date.now)(),
    });
    this.options.onResult?.(status, reasons);
    return status;
  }
}

/**
 * Whether a write is worth telling the player about. A manual save always is. An autosave says "Saved"
 * after something they did (a conversation, an item, a post) and stays quiet for the timer and for
 * entering a map; a failure is reported once, not on every write.
 */
export function saveNotice(status: SaveStatus, reasons: readonly SaveReason[], alreadyWarned: boolean): SaveStatus | null {
  if (reasons.includes("manual")) return status;
  if (status === "unavailable") return alreadyWarned ? null : status;
  return reasons.some((reason) => reason === "dialog" || reason === "item" || reason === "post" || reason === "quest") ? status : null;
}
