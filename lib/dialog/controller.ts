import type { Emitter, GameEvents } from "../events";
import { type ItemCatalog, inventorySlots } from "../items";
import type { QuestCatalog } from "../quests";
import type { StateStore } from "../state";
import {
  DialogError,
  type EngineContext,
  type Session,
  type StepResult,
  advance,
  cancelPick,
  choose,
  pickItem,
  startDialog,
} from "./engine";
import { applyEffects } from "./logic";
import type { Dialog, Effect, NamedConditions } from "./types";

// The glue between the engine and the two sides of the game: it owns the conversation in progress,
// reads and writes the game state, tells the overlays what to show (events out) and listens to what
// the player did (events in). Still no Phaser and no React, so it is tested with a fake bus.

export type DialogControllerOptions = {
  store: StateStore;
  items: ItemCatalog;
  /** Quest rewards, applied when a dialogue completes a quest. */
  quests?: QuestCatalog;
  /** The named conditions (content/conditions.json). */
  conditions?: NamedConditions;
  events: Emitter<GameEvents>;
  /** The dialogue with this id, or undefined when there is none. */
  loadDialog: (id: string) => Dialog | undefined;
  /** Called for every effect applied, after the state changed: the scene heals the hero from here, and quests will hang here. */
  onEffect?: (effect: Effect) => void;
  /** Called when an overlay opens or the last one closes: the scene pauses and resumes the world from here. */
  onActiveChange?: (active: boolean) => void;
};

export class DialogController {
  private session: Session | null = null;
  private npc = "";
  private browsing = false;
  private picking = false;
  private readonly off: (() => void)[] = [];
  private lastActive = false;

  constructor(private readonly options: DialogControllerOptions) {
    const { events } = options;
    this.off.push(
      events.on("dialog:answer", (answer) => this.answer(answer)),
      events.on("overlay:close", ({ overlay }) => this.closeOverlay(overlay)),
    );
  }

  /** True while a dialogue or the inventory is open. */
  get active() {
    return this.session !== null || this.browsing;
  }

  private get context(): EngineContext {
    return { items: this.options.items, quests: this.options.quests, conditions: this.options.conditions };
  }

  /**
   * Applies effects that come from outside a conversation (an enemy's defeat, a pickup): the same rules
   * as in a dialogue, quest rewards included, and every effect is reported to `onEffect`.
   */
  apply(effects: readonly Effect[]) {
    if (effects.length === 0) return;
    const result = applyEffects(this.options.store.get(), effects, this.context);
    this.options.store.set(result.state);
    for (const effect of result.applied) this.options.onEffect?.(effect);
  }

  /**
   * Starts the conversation `dialogId` with `npc` (whoever or whatever runs it: an NPC, a sign, a
   * trigger). A script (a dialogue that never shows anything) runs to its end at once and opens nothing.
   * False when it could not start.
   */
  start(npc: string, dialogId: string): boolean {
    if (this.active) return false;
    const dialog = this.options.loadDialog(dialogId);
    if (!dialog) {
      console.warn(`NPC "${npc}" has no dialogue "${dialogId}"`);
      return false;
    }
    this.npc = npc;
    try {
      const result = startDialog(dialog, this.options.store.get(), this.context);
      this.commit(result, true);
    } catch (error) {
      this.abort(error);
      return false;
    }
    return true;
  }

  /** Opens the inventory on its own, to look. */
  openInventory(): boolean {
    if (this.active) return false;
    this.browsing = true;
    this.options.events.emit("inventory:open", { mode: "browse", slots: inventorySlots(this.options.store.get(), this.options.items) });
    this.notify();
    return true;
  }

  /** Forgets everything, with no events (the game is being torn down). */
  dispose() {
    for (const off of this.off.splice(0)) off();
    this.session = null;
    this.browsing = false;
  }

  private answer(answer: GameEvents["dialog:answer"]) {
    const session = this.session;
    if (!session) return;
    const state = this.options.store.get();
    try {
      let result: StepResult;
      if (answer.type === "advance") result = advance(session, state, this.context);
      else if (answer.type === "choose") result = choose(session, answer.index, state, this.context);
      else if (answer.type === "pick") result = pickItem(session, answer.item, state, this.context);
      else result = cancelPick(session, state, this.context);
      this.commit(result, false);
    } catch (error) {
      if (!(error instanceof DialogError)) throw error;
      if (error.recoverable) {
        // A wrong answer for what is on screen (a late click, a disabled option) changes nothing.
        console.warn(error.message);
        return;
      }
      // The dialogue itself cannot be followed: close it instead of leaving the player stuck.
      console.error(error.message);
      this.finish();
    }
  }

  private closeOverlay(overlay: "dialog" | "inventory") {
    if (overlay === "inventory" && this.browsing) {
      this.browsing = false;
      this.options.events.emit("inventory:close", {});
      this.notify();
    } else if (overlay === "inventory" && this.picking) {
      this.answer({ type: "cancel" });
    } else if (overlay === "dialog" && this.session) {
      this.finish();
    }
  }

  /** Takes a step's result in: state, effects, then what to show next. */
  private commit(result: StepResult, opening: boolean) {
    const { events, store } = this.options;
    store.set(result.state);
    for (const effect of result.effects) this.options.onEffect?.(effect);

    const { view } = result.session;
    if (view.kind === "end") {
      if (opening) {
        this.session = null;
        return;
      }
      this.finish();
      return;
    }

    this.session = result.session;
    if (this.picking && view.kind !== "request_item") {
      this.picking = false;
      events.emit("inventory:close", {});
    }
    events.emit(opening ? "dialog:open" : "dialog:view", { npc: this.npc, view });
    if (view.kind === "request_item") {
      this.picking = true;
      events.emit("inventory:open", { mode: "pick", slots: inventorySlots(store.get(), this.options.items), npc: this.npc });
    }
    this.notify();
  }

  /** The conversation is over: tell the overlays and let the world go on. */
  private finish() {
    const { events } = this.options;
    if (this.picking) {
      this.picking = false;
      events.emit("inventory:close", {});
    }
    this.session = null;
    events.emit("dialog:close", { npc: this.npc });
    this.notify();
  }

  /** A dialogue that cannot be followed (bad data that got past the build): close it and say why. */
  private abort(error: unknown) {
    console.error(error instanceof Error ? error.message : error);
    this.session = null;
    this.picking = false;
    this.notify();
  }

  private notify() {
    const active = this.active;
    if (active === this.lastActive) return;
    this.lastActive = active;
    this.options.onActiveChange?.(active);
  }
}
