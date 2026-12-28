import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import { type AchievementsFile, achievementsOf } from "@/lib/achievements";
import { NO_ATLAS } from "@/lib/atlas";
import { parseMenus } from "@/lib/menus";
import { questRules } from "@/lib/manifest";
import { type PlaceCatalog, NO_PLACES } from "@/lib/places/index";
import { parseSounds } from "@/lib/sounds";
import type { Text } from "@/lib/text";
import type { UiData } from "@/lib/ui-data";

const gameDir = path.join(process.cwd(), "content");
const read = (file: string) => JSON.parse(readFileSync(path.join(gameDir, file), "utf8"));

/** The menus, key bindings, quests and conditions of the real game, as GameCanvas gets them from /game. */
export function realUiData(): UiData {
  const quests = readdirSync(path.join(gameDir, "quests")).map((file) => read(`quests/${file}`) as { id: string });
  const items = Object.fromEntries((read("items.json") as { id: string }[]).map((item) => [item.id, item]));
  const rawPlaces = read("places.json") as { biomes: Record<string, { name: Text }> };
  const places: PlaceCatalog = {
    ...NO_PLACES,
    biomes: Object.fromEntries(Object.entries(rawPlaces.biomes).map(([id, biome]) => [id, biome.name])),
  };
  const achievements = achievementsOf(read("achievements.json") as AchievementsFile, places);
  const sounds = parseSounds(read("sounds.json")).sounds;
  return {
    controls: read("controls.json"),
    menus: parseMenus(read("menus.json"), { items: {} }).menus!,
    quests: Object.fromEntries(quests.map((quest) => [quest.id, quest])) as never,
    conditions: read("conditions.json"),
    items: items as never,
    credits: read("credits.json"),
    templates: read("quest-templates.json"),
    slots: { starterRegion: "general", givers: [], boards: [] },
    rules: questRules(read("game.json")),
    places,
    achievements,
    sounds,
    atlas: NO_ATLAS,
  };
}

/**
 * Makes `matchMedia` answer any configured media queries (matched by exact string or substring),
 * notifies `"change"` listeners when updated, and returns helpers to change them or put `matchMedia` back.
 */
export function mockMatchMedia(initial: Record<string, boolean> = {}) {
  const original = window.matchMedia;
  const state = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();

  const matchesOf = (query: string) => {
    for (const [key, value] of state) {
      if (query === key || query.includes(key)) return value;
    }
    return false;
  };
  const bucket = (query: string) => {
    let set = listeners.get(query);
    if (!set) {
      set = new Set();
      listeners.set(query, set);
    }
    return set;
  };

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return matchesOf(query);
    },
    media: query,
    addEventListener: vi.fn((event: string, listener: () => void) => {
      if (event === "change") bucket(query).add(listener);
    }),
    removeEventListener: vi.fn((event: string, listener: () => void) => {
      if (event === "change") bucket(query).delete(listener);
    }),
  })) as unknown as typeof window.matchMedia;

  return {
    set(key: string, value: boolean) {
      state.set(key, value);
      for (const [query, set] of listeners) {
        if (query === key || query.includes(key)) {
          for (const listener of [...set]) listener();
        }
      }
    },
    listenerCount(key?: string) {
      let total = 0;
      for (const [query, set] of listeners) {
        if (!key || query === key || query.includes(key)) total += set.size;
      }
      return total;
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

/** Makes `matchMedia` answer the reduced-motion query with `reduced`. Returns a function that puts it back. */
export function mockReducedMotion(reduced: boolean) {
  return mockMatchMedia({ "prefers-reduced-motion": reduced }).restore;
}

type FakeButtons = Partial<Record<"a" | "b" | "y" | "back" | "start" | "up" | "down" | "left" | "right", boolean>>;

const BUTTON = { a: 0, b: 1, y: 3, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** Makes `navigator.getGamepads()` return one pad holding the given buttons. Returns a setter and a restore. */
export function mockGamepad(initial: FakeButtons = {}) {
  const original = navigator.getGamepads;
  let held: FakeButtons = initial;
  let axes = [0, 0];
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: () => [
      {
        axes,
        buttons: Array.from({ length: 16 }, (_, index) => ({
          pressed: Object.entries(BUTTON).some(([name, id]) => id === index && held[name as keyof FakeButtons]),
        })),
      },
    ],
  });
  return {
    hold(buttons: FakeButtons) {
      held = buttons;
    },
    /** Tilts the left stick: x and y from -1 to 1. */
    stick(x: number, y: number) {
      axes = [x, y];
    },
    restore() {
      Object.defineProperty(navigator, "getGamepads", { configurable: true, value: original });
    },
  };
}
