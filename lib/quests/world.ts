import type { Locale } from "../i18n";
import type { PostIndex } from "../api";
import type { NamedConditions } from "../dialog/types";
import type { ItemCatalog } from "../items";
import { DEFAULT_QUEST_RULES, type QuestRules } from "../manifest";
import type { Quest, QuestCatalog } from "../quests";
import type { MapContract } from "../map-contract";
import type { GameState } from "../state";
import { regionAt } from "../world-objects";
import {
  type Assignment,
  type QuestSlots,
  assignQuests,
  giverPlace,
  offeredAt,
  pinsFromState,
  slotRegions,
} from "./assign";
import { generateQuests } from "./generate";
import { type QuestProgress, questProgress } from "./state";
import type { QuestTemplates } from "./templates";

// Everything the quest system knows once the blog has been read: the quests (written by hand and generated),
// where they are offered, and what each place offers to a given save. Built once at boot from content and
// blog.json; both the game (Phaser) and the overlays (React) build it from the same inputs and get the same
// answer, since nothing in it is random.

export type QuestWorldInput = {
  /** quests/*.json, by id. */
  featured: QuestCatalog;
  templates: QuestTemplates | null;
  items: ItemCatalog;
  slots: QuestSlots;
  rules?: QuestRules;
  /** The posts of the page's language. Null when blog.json could not be read: only hand-written quests exist then. */
  index: PostIndex | null;
  lang: Locale;
  conditions?: NamedConditions;
};

export type QuestWorld = {
  quests: Quest[];
  /** Hand-written and generated quests, the one the journal and the effects read. */
  catalog: QuestCatalog;
  slots: QuestSlots;
  rules: QuestRules;
  /** The quest of the newest post, for the town crier. */
  newest: string | null;
  warnings: string[];
  /** Where quests are offered, for a save (started quests stay where they were accepted). */
  assignment(state: GameState): Assignment;
  /** The quests a giver or a board offers right now, in the order they are shown. */
  offered(place: string, state: GameState): string[];
  /** The place that offers a quest to this save, if any. */
  placeOf(quest: string, state: GameState): string | undefined;
  /** Where a quest stands in a save. */
  progress(quest: string, state: GameState): QuestProgress | undefined;
};

export function buildQuestWorld(input: QuestWorldInput): QuestWorld {
  const rules = input.rules ?? DEFAULT_QUEST_RULES;
  const generated = generateQuests({
    index: input.index,
    featured: input.featured,
    templates: input.templates,
    items: input.items,
    regions: slotRegions(input.slots),
    starterRegion: input.slots.starterRegion,
    lang: input.lang,
  });
  const { catalog, quests } = generated;
  const limits = new Map(input.slots.givers.map((giver) => [giverPlace(giver.npc), { limit: giver.crier ? 1 : giver.slots, countStarted: !giver.crier }]));
  const hasCrier = input.slots.givers.some((giver) => giver.crier);

  // The assignment only changes when a save pins a quest somewhere new, so the last answer is kept.
  let last: { key: string; assignment: Assignment } | null = null;
  const assignment = (state: GameState): Assignment => {
    const pins = pinsFromState(state);
    const key = JSON.stringify(pins);
    if (last?.key !== key) {
      last = { key, assignment: assignQuests({ quests, slots: input.slots, pins, crierQuest: hasCrier ? generated.newest : null, giverShare: rules.giverShare }) };
    }
    return last.assignment;
  };

  const world: QuestWorld = {
    quests,
    catalog,
    slots: input.slots,
    rules,
    newest: generated.newest,
    warnings: generated.warnings,
    assignment,
    offered: (place, state) => offeredAt(assignment(state), place, state, catalog, limits.get(place)?.limit, limits.get(place)?.countStarted),
    placeOf: (quest, state) => assignment(state).placeOf[quest],
    progress(quest, state) {
      const found = Object.hasOwn(catalog, quest) ? catalog[quest] : undefined;
      if (!found) return undefined;
      const place = assignment(state).placeOf[quest];
      const offered = place !== undefined && world.offered(place, state).includes(quest);
      return questProgress(found, state, { conditions: input.conditions, offered });
    },
  };
  return world;
}

/**
 * The region (blog category) a giver or a board belongs to: its own `region` property, else the Region
 * rectangle of the map it stands in (the smallest one when they overlap), else the map's own region.
 * Undefined when the map has none of them.
 */
export function placeRegion(object: { x: number; y: number; region?: string }, contract: Pick<MapContract, "regions" | "info">): string | undefined {
  return object.region || regionAt({ x: object.x, y: object.y }, contract.regions)?.region || contract.info.region;
}
