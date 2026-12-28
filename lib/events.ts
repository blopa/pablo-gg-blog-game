import type { DialogView } from "./dialog/engine";
import type { InventorySlot } from "./items";
import type { GameState } from "./state";
import type { Text } from "./text";

// A small typed event bus between the Phaser game and the React overlays around it. Phaser emits
// what the player should see (health, a prompt, a line of dialogue, the inventory); React listens
// and answers with what the player did (advanced, chose, picked an item, closed the box).

/**
 * The hint shown when the hero stands next to something he can use. `label` is a prompt_* key of the
 * game strings (an object's `prompt` property); the key shown with it is the interact binding.
 */
export type Prompt = { label: string; /** True when a gamepad is connected, so the hint can name its button. */ gamepad: boolean };

/** What the player did in a dialogue. */
export type DialogAnswer =
  | { type: "advance" }
  | { type: "choose"; index: number }
  | { type: "pick"; item: string }
  | { type: "cancel" };

/** A short message in the corner: something the player got or something that happened to the save. */
export type Toast =
  | { kind: "item"; name: Text; icon: string; count: number }
  /** `post` is the id of the post (post-ids.ts); the title comes from the blog data. */
  | { kind: "post"; post: string }
  | { kind: "saved" }
  | { kind: "unavailable" }
  /** The hero arrived in a map that has a name (its `name_en` / `name_pt-br` properties). */
  | { kind: "place"; name: Text }
  /** A quest was started or finished. */
  | { kind: "quest"; status: "started" | "done"; title: Text }
  /** A goal of an active quest came true. */
  | { kind: "goal"; text: Text }
  /** One more heart. */
  | { kind: "heart" }
  /** A torn piece of the page: what it says. */
  | { kind: "scrap"; text: Text; found: number; all: number }
  /** How something works, the first time the hero meets it: a hint_* key of the game strings. */
  | { kind: "hint"; label: string; icon?: string }
  /** An achievement (achievements.ts). */
  | { kind: "achievement"; name: Text; icon: string };

/** How a game begins: from nothing, or from the save. */
export type StartMode = "new" | "continue";

export type GameEvents = {
  /** Health in half hearts. */
  hud: { hp: number; maxHp: number };
  /** The hint to show, or null to hide it. */
  prompt: Prompt | null;
  /** The world is built and standing still: the title screen can ask how to begin. */
  "game:ready": Record<string, never>;
  /** What the game remembers (flags, counters, inventory) after every change, with the bag ready to show. */
  "game:state": { state: GameState; slots: InventorySlot[] };
  /** Something to tell the player in the corner. */
  toast: Toast;
  /** A dialogue asked to open this post (open_book): the id of the post. */
  "book:open": { post: string };
  /** The hero used a QuestBoard: its place key (quests/assign.ts boardPlace). */
  "board:open": { place: string };
  /** The hero stands at a Passage that leads to every place of a region: which ones there are, newest first. */
  "places:open": { region: string };
  /** A boss is being fought (or, with null, no longer). */
  boss: { name: Text | null; hp: number; max: number } | null;
  /** The scraps of the map the hero is in, or null where there are none to look for. */
  scraps: { found: number; all: number } | null;
  /** Where he stands (in pixels), each time the world is held still: the world map marks it. */
  "hero:at": { map: string; x: number; y: number };
  /** Which map he is in now, and what it is. */
  "map:enter": { map: string; name?: Text; region?: string; post?: string };
  /** A sound to play. */
  sfx: { name: string; pitch?: number };

  // Phaser to React.
  /** A conversation starts. `npc` is the id of the one talking. */
  "dialog:open": { npc: string; view: DialogView };
  /** The conversation moves on to the next thing to show. */
  "dialog:view": { npc: string; view: DialogView };
  /** The conversation is over. */
  "dialog:close": { npc: string };
  /** Open the inventory: to look (`browse`) or to hand something over (`pick`, with the NPC asking). */
  "inventory:open": { mode: "browse" | "pick"; slots: InventorySlot[]; npc?: string };
  "inventory:close": Record<string, never>;

  // React to Phaser.
  /** The player picked New game or Continue on the title screen. */
  "game:start": { mode: StartMode };
  /** True while a full-screen overlay (title, pause menu, journal, book) is open: the world holds still. */
  "game:pause": { paused: boolean };
  /** The pause menu's "Save now". The answer is a toast. */
  "game:save": Record<string, never>;
  /** A menu item ran a script (the action run_script:<id>): the dialogue with that id, started in the world. */
  "script:run": { script: string };
  /** A sound that goes on (LOOPING_SOUNDS) gets louder or softer: 0 to 1, and 0 is silence. */
  ambience: { name: string; level: number };
  /** The player accepted a quest from a board; `place` is the board's place key. */
  "quest:accept": { quest: string; place: string };
  /** The player picked a place in the list of a Passage: the post it was grown from. */
  "place:enter": { post: string };
  /** The player read a post to its end. */
  "book:read": { post: string };
  /** The player used something from the bag. */
  "item:use": { item: string };
  /** The player handed a quest in at a board. */
  "quest:turnin": { quest: string };
  "dialog:answer": DialogAnswer;
  /** The player closed an overlay (Escape, the close button): the dialogue ends, a pick is cancelled. */
  "overlay:close": { overlay: "dialog" | "inventory" };
};

export type Emitter<Events> = {
  on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): () => void;
  emit<K extends keyof Events>(event: K, payload: Events[K]): void;
  /** Removes every listener (the game is being destroyed). */
  clear(): void;
};

export function createEmitter<Events>(): Emitter<Events> {
  const listeners = new Map<keyof Events, Set<(payload: never) => void>>();
  return {
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      set.add(listener as (payload: never) => void);
      listeners.set(event, set);
      return () => {
        set.delete(listener as (payload: never) => void);
      };
    },
    emit(event, payload) {
      // A copy, so a listener that unsubscribes while it is called does not skip the next one.
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload as never);
    },
    clear() {
      listeners.clear();
    },
  };
}
