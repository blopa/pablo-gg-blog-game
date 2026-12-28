import type { Effect } from "../dialog/types";
import { type Quest } from "../quests";
import { type GameState, hasFlag } from "../state";
import { questFlag } from "../dialog/logic";
import { hashString, hashWith } from "./hash";

// Who offers which quest. The map has Npc givers and QuestBoards (Tiled objects), each in a region; this
// shares the quests out between them. Pure.
//
// The rule that matters: where a quest is offered depends only on the quest itself (a hash of its id), on
// what the quest says (a named giver, a region) and on the places the map has. It never depends on the
// other quests, on their order or on the date. So publishing a post gives that post a place and moves
// nothing else, and a quest the player started or finished never changes hands. When the player accepts a
// quest the place it was accepted at is also written into the save (a flag, pinFlag), so even a change to
// the map (a giver removed, another added) cannot take a started quest away from where it was taken.

/** A place where quests are offered, as the build writes it into quest-slots.json from the maps. */
export type GiverSlot = { npc: string; map: string; region: string; slots: number; crier: boolean };
export type BoardSlot = { board: string; map: string; region: string };

export type QuestSlots = {
  /** The region of the start map: quests with no region of their own, or of an unknown one, go here. */
  starterRegion: string;
  givers: GiverSlot[];
  boards: BoardSlot[];
};

export const EMPTY_SLOTS: QuestSlots = { starterRegion: "", givers: [], boards: [] };

/** The key of a place in assignments and in the save. */
export const giverPlace = (npc: string) => `npc:${npc}`;
export const boardPlace = (board: string) => `board:${board}`;

/** The regions that have a giver or a board. */
export const slotRegions = (slots: QuestSlots): Set<string> => new Set([...slots.givers.map((giver) => giver.region), ...slots.boards.map((board) => board.region)]);

/** A quest the quest system hands out. The others are scripted: a dialogue starts them. */
export const isAssignable = (quest: Quest) => quest.post !== undefined || quest.giver !== undefined || quest.region !== undefined;

const PIN = "quest_at.";

/** The flag that remembers where a quest was accepted. "quest_at.npc:mira.post.coding.my-post". */
export const pinFlag = (place: string, quest: string) => `${PIN}${place}.${quest}`;

/** Quest id to the place it was accepted at, read from the flags of a save. */
export function pinsFromState(state: GameState): Record<string, string> {
  const pins: Record<string, string> = {};
  for (const flag of Object.keys(state.flags)) {
    if (!flag.startsWith(PIN)) continue;
    const rest = flag.slice(PIN.length);
    const dot = rest.indexOf(".");
    if (dot > 0) pins[rest.slice(dot + 1)] = rest.slice(0, dot);
  }
  return pins;
}

/** What accepting a quest at a place does: it starts, and remembers where. */
export const acceptEffects = (quest: string, place: string): Effect[] => [
  { type: "start_quest", quest },
  { type: "set_flag", flag: pinFlag(place, quest) },
];

export type Assignment = {
  /** Quest id to the place that offers it. */
  placeOf: Record<string, string>;
  /** Place to its quests, in the order they are offered (a hash of the id: stable, nothing to do with dates). */
  pool: Record<string, string[]>;
  /** Quests that no giver or board can offer (their region has none, and neither does the start region). */
  unreachable: string[];
};

export type AssignInput = {
  quests: readonly Quest[];
  slots: QuestSlots;
  /** See pinsFromState. */
  pins?: Readonly<Record<string, string>>;
  /** The quest the town crier talks about (the newest post's), if there is a crier. */
  crierQuest?: string | null;
  /** Of the quests a region shares out, this share goes to its givers and the rest to its board (0 to 1). */
  giverShare: number;
};

const byNpc = (a: GiverSlot, b: GiverSlot) => a.npc.localeCompare(b.npc);
const byBoard = (a: BoardSlot, b: BoardSlot) => a.board.localeCompare(b.board);

export function assignQuests(input: AssignInput): Assignment {
  const { slots, giverShare } = input;
  const pins = input.pins ?? {};
  const givers = [...slots.givers].sort(byNpc);
  const boards = [...slots.boards].sort(byBoard);
  const places = new Set([...givers.map((giver) => giverPlace(giver.npc)), ...boards.map((board) => boardPlace(board.board))]);
  const crier = givers.find((giver) => giver.crier);

  const placeOf: Record<string, string> = {};
  const unreachable: string[] = [];

  const inRegion = (region: string) => ({
    givers: givers.filter((giver) => giver.region === region && !giver.crier),
    boards: boards.filter((board) => board.region === region),
  });

  const choose = (quest: Quest): string | null => {
    const pinned = pins[quest.id];
    if (pinned && places.has(pinned)) return pinned;
    if (quest.giver) {
      const named = givers.find((giver) => giver.npc === quest.giver);
      if (named) return giverPlace(named.npc);
    }
    if (crier && quest.id === input.crierQuest) return giverPlace(crier.npc);

    let local = inRegion(quest.region ?? slots.starterRegion);
    if (local.givers.length === 0 && local.boards.length === 0) local = inRegion(slots.starterRegion);
    if (local.givers.length === 0 && local.boards.length === 0) return null;

    const toGiver = local.boards.length === 0 || (local.givers.length > 0 && (hashWith(quest.id, "tier") % 1000) / 1000 < giverShare);
    if (!toGiver) return boardPlace(local.boards[hashWith(quest.id, "board") % local.boards.length].board);
    // Givers are picked in proportion to how many quests they can hold.
    const total = local.givers.reduce((sum, giver) => sum + giver.slots, 0);
    let pick = hashWith(quest.id, "giver") % Math.max(1, total);
    for (const giver of local.givers) {
      if (pick < giver.slots) return giverPlace(giver.npc);
      pick -= giver.slots;
    }
    return giverPlace(local.givers[0].npc);
  };

  for (const quest of input.quests) {
    if (!isAssignable(quest)) continue;
    const place = choose(quest);
    if (place) placeOf[quest.id] = place;
    else unreachable.push(quest.id);
  }

  const pool: Record<string, string[]> = {};
  for (const place of places) pool[place] = [];
  for (const [id, place] of Object.entries(placeOf)) pool[place].push(id);
  for (const list of Object.values(pool)) list.sort((a, b) => hashString(a) - hashString(b) || a.localeCompare(b));
  return { placeOf, pool, unreachable };
}

/**
 * The quests a place offers right now. A board lists everything in its pool that is not done. A giver
 * holds `slots` quests at a time: the ones the player started come first (they never go away), then the
 * ones that giver was named for, then the rest in the pool's order; finished quests free their slot for
 * the next one. With `countStarted` off (the town crier) the started ones do not use up the slots: the
 * crier always has the newest news on offer, besides whatever you started with it.
 */
export function offeredAt(assignment: Assignment, place: string, state: GameState, catalog: Readonly<Record<string, Quest>>, limit?: number, countStarted = true): string[] {
  const open = (assignment.pool[place] ?? []).filter((id) => !hasFlag(state, questFlag(id, "done")));
  if (limit === undefined) return open;
  const started = open.filter((id) => hasFlag(state, questFlag(id, "started")));
  const fresh = open.filter((id) => !started.includes(id));
  const npc = place.startsWith("npc:") ? place.slice(4) : "";
  const named = fresh.filter((id) => catalog[id]?.giver === npc);
  const rest = fresh.filter((id) => !named.includes(id));
  return [...started, ...[...named, ...rest].slice(0, Math.max(0, limit - (countStarted ? started.length : 0)))];
}
