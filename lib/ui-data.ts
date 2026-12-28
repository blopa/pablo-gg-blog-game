import { GAME_BASE } from "./base-path";
import { type Achievement, type AchievementsFile, achievementsOf } from "./achievements";
import { type Atlas, NO_ATLAS } from "./atlas";
import type { Credit } from "./credits";
import type { Controls } from "./controls";
import type { NamedConditions } from "./dialog/types";
import type { ItemCatalog } from "./items";
import { type GameManifest, type QuestRules, questRules } from "./manifest";
import type { Menus } from "./menus";
import type { Quest, QuestCatalog } from "./quests";
import { type QuestSlots, EMPTY_SLOTS } from "./quests/assign";
import type { QuestTemplates } from "./quests/templates";
import { type PlaceCatalog, NO_PLACES } from "./places/index";
import type { Sounds } from "./sounds";

// What the React side of the game needs from the built files in /game: the menus, the key bindings, the
// quests (hand-written ones, for the journal and the board), what generated quests are made from (templates,
// items, the places the maps offer them at), the credits and the named conditions (menus and objectives
// use them). The Phaser side loads its own files through BootScene; both read what the build wrote from
// content.

export type UiData = {
  controls: Controls;
  menus: Menus;
  /** The hand-written quests. The generated ones are built from the blog on top of these (quests/world.ts). */
  quests: QuestCatalog;
  conditions: NamedConditions;
  items: ItemCatalog;
  credits: Credit[];
  templates: QuestTemplates | null;
  slots: QuestSlots;
  rules: QuestRules;
  /** The places grown from the posts, and how to call them. */
  places: PlaceCatalog;
  achievements: Achievement[];
  sounds: Sounds;
  /** The world map. */
  atlas: Atlas;
};

type FetchLike = (input: string) => Promise<Pick<Response, "ok" | "status" | "json">>;

/** Fetches the UI files. Rejects when one is missing or is not JSON: the game cannot show its menus without them. */
export async function fetchUiData(fetchImpl: FetchLike = (input) => fetch(input), base = GAME_BASE): Promise<UiData> {
  const get = async (name: string): Promise<unknown> => {
    const response = await fetchImpl(`${base}/${name}.json`);
    if (!response.ok) throw new Error(`${base}/${name}.json answered ${response.status}`);
    return response.json();
  };
  // The rest is optional: a game without them has no generated quests, no places, no achievements or no sound.
  const optional = (name: string) => get(name).catch(() => null);
  const [controls, menus, quests, conditions, items, credits, game, slots, templates, places, achievements, sounds, atlas] = await Promise.all([
    get("controls"),
    get("menus"),
    get("quests"),
    get("conditions"),
    get("items"),
    get("credits"),
    get("game"),
    optional("quest-slots"),
    optional("quest-templates"),
    optional("places"),
    optional("achievements"),
    optional("sounds"),
    optional("atlas"),
  ]);
  const catalog = (places as PlaceCatalog | null) ?? NO_PLACES;
  if (!Array.isArray(quests)) throw new Error(`${base}/quests.json is not a list of quests`);
  if (!Array.isArray(items)) throw new Error(`${base}/items.json is not a list of items`);
  if (!Array.isArray(credits)) throw new Error(`${base}/credits.json is not a list of credits`);
  return {
    controls: controls as Controls,
    menus: menus as Menus,
    quests: Object.fromEntries((quests as Quest[]).map((quest) => [quest.id, quest])),
    conditions: conditions as NamedConditions,
    items: Object.fromEntries((items as { id: string }[]).map((item) => [item.id, item])) as unknown as ItemCatalog,
    credits: credits as Credit[],
    templates: (templates as QuestTemplates | null) ?? null,
    slots: (slots as QuestSlots | null) ?? EMPTY_SLOTS,
    rules: questRules(game as Pick<GameManifest, "quests">),
    places: catalog,
    achievements: achievementsOf(achievements as AchievementsFile | null, catalog),
    sounds: (sounds as Sounds | null) ?? {},
    atlas: (atlas as Atlas | null) ?? NO_ATLAS,
  };
}
