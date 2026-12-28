import { evaluate, questFlag } from "./dialog/logic";
import type { NamedConditions } from "./dialog/types";
import type { ItemCatalog } from "./items";
import type { QuestCatalog } from "./quests";
import { unlockedPostIds } from "./post-ids";
import { type GameState, hasFlag } from "./state";
import type { Text } from "./text";

// What changed between two states, in terms the player cares about: items gained or lost, posts
// unlocked. The scene uses it to toast and to ask for a save, so those do not depend on which effect
// or which code path made the change.

export type StateChanges = {
  gained: { item: string; count: number; name: Text; icon: string }[];
  /** True when any stack got smaller or went away. */
  lost: boolean;
  unlocked: string[];
  /** Quests started or finished by this change, and goals of active quests that came true. */
  quests: { started: Text[]; done: Text[]; goals: Text[] };
};

/** The quests the toasts and the save can name, and the conditions their goals use. */
export type QuestLookup = { catalog: QuestCatalog; conditions?: NamedConditions };

export function diffStates(before: GameState, after: GameState, catalog: ItemCatalog, quests?: QuestLookup): StateChanges {
  const gained: StateChanges["gained"] = [];
  let lost = false;
  const ids = new Set([...Object.keys(before.inventory), ...Object.keys(after.inventory)]);
  for (const item of ids) {
    const delta = (after.inventory[item] ?? 0) - (before.inventory[item] ?? 0);
    if (delta < 0) lost = true;
    else if (delta > 0) {
      const known = catalog[item];
      // An item the catalog does not know has no name or icon to show, so it is not announced.
      if (known) gained.push({ item, count: delta, name: known.name, icon: known.icon });
    }
  }
  const had = new Set(unlockedPostIds(before));
  return { gained, lost, unlocked: unlockedPostIds(after).filter((post) => !had.has(post)), quests: questChanges(before, after, quests) };
}

function questChanges(before: GameState, after: GameState, lookup?: QuestLookup): StateChanges["quests"] {
  const changes: StateChanges["quests"] = { started: [], done: [], goals: [] };
  if (!lookup) return changes;
  for (const quest of Object.values(lookup.catalog)) {
    const finished = hasFlag(after, questFlag(quest.id, "done"));
    if (finished && !hasFlag(before, questFlag(quest.id, "done"))) changes.done.push(quest.title);
    if (finished) continue;
    const started = hasFlag(after, questFlag(quest.id, "started"));
    if (!started) continue;
    if (!hasFlag(before, questFlag(quest.id, "started"))) changes.started.push(quest.title);
    for (const goal of quest.objectives ?? []) {
      if (evaluate(goal.done, after, lookup) && !evaluate(goal.done, before, lookup)) changes.goals.push(goal.text);
    }
  }
  return changes;
}

/** True when the inventory changed in any way (an unknown item included). */
export function inventoryChanged(before: GameState, after: GameState): boolean {
  if (before.inventory === after.inventory) return false;
  const ids = new Set([...Object.keys(before.inventory), ...Object.keys(after.inventory)]);
  for (const id of ids) if ((before.inventory[id] ?? 0) !== (after.inventory[id] ?? 0)) return true;
  return false;
}
