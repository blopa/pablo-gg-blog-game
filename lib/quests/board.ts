import type { Quest } from "../quests";
import type { GameState } from "../state";
import type { Text } from "../text";
import type { QuestWorld } from "./world";

// What a QuestBoard shows: the quests of its region that no giver holds. Pure; the overlay only draws it.

export type BoardEntry = {
  quest: Quest;
  /** "offered": can be accepted. "active": accepted here, being worked on. */
  status: "offered" | "active";
  /** Active, and every goal holds: it can be handed in. */
  ready: boolean;
  objectives: { text: Text; done: boolean }[];
};

/** The board's open quests: ones to hand in first, then the ones in progress, then the ones on offer, each group in the board's stable order. */
export function boardEntries(world: QuestWorld, place: string, state: GameState): BoardEntry[] {
  const entries: BoardEntry[] = [];
  for (const id of world.offered(place, state)) {
    const quest = world.catalog[id];
    const progress = world.progress(id, state);
    if (!quest || !progress || (progress.status !== "offered" && progress.status !== "active")) continue;
    entries.push({ quest, status: progress.status, ready: progress.ready, objectives: progress.objectives });
  }
  const rank = (entry: BoardEntry) => (entry.ready ? 0 : entry.status === "active" ? 1 : 2);
  return entries.map((entry, index) => ({ entry, index })).sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index).map(({ entry }) => entry);
}

export type Page<T> = { items: T[]; page: number; pages: number };

/** One page of a list, clamped to the pages there are (a quest handed in can shorten the list under the player). */
export function paginate<T>(list: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(list.length / Math.max(1, size)));
  const current = Math.min(Math.max(0, page), pages - 1);
  return { items: list.slice(current * size, (current + 1) * size), page: current, pages };
}
