import { type ItemCatalog, stackLimit } from "../items";
import { pagesIn, postFlag } from "../post-ids";
import type { QuestCatalog } from "../quests";
import {
  type GameState,
  addCounter,
  addItem,
  getCounter,
  hasFlag,
  itemCount,
  removeItem,
  setFlag,
} from "../state";
import type { Condition, Effect, NamedConditions } from "./types";

// Conditions and effects: the only two things data can do with the game state. Dialogues, scripts,
// quests, enemies, map objects and menus all use these two, so there is one vocabulary to learn.

/** The flag a quest sets while it is going and when it is done. The journal reads these. */
export const questFlag = (quest: string, status: "started" | "done") => `quest.${quest}.${status}`;

/** What a condition can look at besides the state. */
export type ConditionContext = {
  /** The named conditions `{ ref }` points to (content/conditions.json). */
  conditions?: NamedConditions;
  /** Whether a saved game exists, for `{ hasSave }` (the menus know; the world counts it as false). */
  hasSave?: boolean;
};

/** Named conditions referring to each other this deep are a loop (the build refuses loops; this is the guard). */
const MAX_DEPTH = 32;

export function evaluate(condition: Condition, state: GameState, ctx: ConditionContext = {}, depth = 0): boolean {
  if (depth > MAX_DEPTH) throw new Error("Named conditions refer to each other in a loop");
  if ("flag" in condition) return hasFlag(state, condition.flag);
  if ("item" in condition) return itemCount(state, condition.item) >= (condition.atLeast ?? 1);
  if ("counter" in condition) {
    const value = getCounter(state, condition.counter);
    return (
      (condition.atLeast === undefined || value >= condition.atLeast) &&
      (condition.atMost === undefined || value <= condition.atMost) &&
      (condition.equals === undefined || value === condition.equals)
    );
  }
  if ("and" in condition) return condition.and.every((part) => evaluate(part, state, ctx, depth + 1));
  if ("or" in condition) return condition.or.some((part) => evaluate(part, state, ctx, depth + 1));
  if ("not" in condition) return !evaluate(condition.not, state, ctx, depth + 1);
  if ("pages" in condition) return pagesIn(state, condition.in) >= condition.pages;
  if ("ref" in condition) {
    const named = ctx.conditions && Object.hasOwn(ctx.conditions, condition.ref) ? ctx.conditions[condition.ref] : undefined;
    // The build checks every name, so an unknown one is a programming error: it holds nothing.
    return named ? evaluate(named, state, ctx, depth + 1) : false;
  }
  return (ctx.hasSave ?? false) === condition.hasSave;
}

/**
 * Applies one effect. `heal` and `open_book` do not touch the state (the hero's health lives in the
 * scene, and the book is an overlay), so they come back unchanged and the caller acts on them; the
 * controller reports every effect to its owner.
 */
export function applyEffect(state: GameState, effect: Effect, items: ItemCatalog): GameState {
  switch (effect.type) {
    case "set_flag":
      return setFlag(state, effect.flag, effect.value ?? true);
    case "add_counter":
      return addCounter(state, effect.counter, effect.amount);
    case "give_item":
      return addItem(state, effect.item, effect.count ?? 1, stackLimit(items[effect.item]));
    case "take_item":
      return removeItem(state, effect.item, effect.count ?? 1);
    case "start_quest":
      return setFlag(state, questFlag(effect.quest, "started"));
    case "complete_quest":
      return setFlag(state, questFlag(effect.quest, "done"));
    case "unlock_post":
      return setFlag(state, postFlag(effect.post));
    case "heal":
    case "open_book":
    case "pass_time":
      return state;
  }
}

export type EffectContext = { items: ItemCatalog; quests?: QuestCatalog };

/**
 * Applies a list of effects in order and returns every effect that ran, including the reward of a quest
 * that `complete_quest` finished for the first time (a quest already done gives nothing again). The
 * build does not let a reward complete a quest, so a reward never chains into another one.
 */
export function applyEffects(state: GameState, effects: readonly Effect[], ctx: EffectContext): { state: GameState; applied: Effect[] } {
  const applied: Effect[] = [];
  for (const effect of effects) {
    const firstTime = effect.type === "complete_quest" && !hasFlag(state, questFlag(effect.quest, "done"));
    state = applyEffect(state, effect, ctx.items);
    applied.push(effect);
    if (firstTime) {
      const quest = ctx.quests && Object.hasOwn(ctx.quests, effect.quest) ? ctx.quests[effect.quest] : undefined;
      for (const reward of quest?.reward ?? []) {
        state = applyEffect(state, reward, ctx.items);
        applied.push(reward);
      }
    }
  }
  return { state, applied };
}
