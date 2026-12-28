import { type Achievement, type AchievementsFile, achievementsOf } from "../achievements";
import { type EnemyRules, enemyRules } from "../ai";
import type { Controls } from "../controls";
import type { NamedConditions } from "../dialog/types";
import type { EnemyCatalog } from "../enemies";
import { type HeroRules, heroRules } from "../hero";
import type { Locale } from "../i18n";
import type { PostIndex } from "../api";
import type { ItemCatalog } from "../items";
import { type GameManifest, questRules } from "../manifest";
import type { QuestCatalog } from "../quests";
import type { QuestSlots } from "../quests/assign";
import type { QuestDialogTemplate } from "../quests/dialog";
import type { QuestTemplates } from "../quests/templates";
import { type QuestWorld, buildQuestWorld } from "../quests/world";
import { NO_PLACES, type PlaceCatalog } from "../places/index";
import type { Text } from "../text";
import type { CharacterSheet } from "../sprites";

// Everything the world needs from the built files in /game, parsed once by BootScene and handed to the
// scenes through the registry. Nothing here is hard-coded: it is the content, with the numbers the pure
// state machines need worked out (the hero's swing from his character's attack, and so on).

export type MapEntry = { id: string; name?: Text; region?: string };

export type GameRuntime = {
  game: GameManifest;
  controls: Controls;
  items: ItemCatalog;
  /** Every quest: the hand-written ones and one per post of the blog. The effects read rewards from here. */
  quests: QuestCatalog;
  /** The quests, where they are offered, and what each place offers a save. */
  world: QuestWorld;
  /** The template giver conversations are built from, or null when the game has none. */
  questDialog: QuestDialogTemplate | null;
  conditions: NamedConditions;
  maps: MapEntry[];
  sheets: Record<string, CharacterSheet>;
  hero: HeroRules;
  enemies: Record<string, EnemyRules>;
  enemyCatalog: EnemyCatalog;
  /** The places grown from the posts. */
  places: PlaceCatalog;
  achievements: Achievement[];
};

export type RuntimeFiles = {
  game: GameManifest;
  controls: Controls;
  items: import("../items").Item[];
  enemies: import("../enemies").EnemySpec[];
  /** The hand-written quests (quests/*.json). */
  quests: import("../quests").Quest[];
  templates: QuestTemplates | null;
  questDialog: QuestDialogTemplate | null;
  slots: QuestSlots;
  /** The blog's posts in the page's language, or null when blog.json could not be read. */
  index: PostIndex | null;
  lang: Locale;
  conditions: NamedConditions;
  maps: MapEntry[];
  sheets: CharacterSheet[];
  places?: PlaceCatalog | null;
  achievements?: AchievementsFile | null;
};

const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> => Object.fromEntries(list.map((entry) => [entry.id, entry]));

/** Builds the runtime from the parsed files. The build already checked them, so a missing sheet is a bug, not a content mistake. */
export function buildRuntime(files: RuntimeFiles): GameRuntime {
  const sheets = byId(files.sheets);
  const heroSheet = sheets[files.game.hero.character];
  if (!heroSheet?.attack) throw new Error(`The hero's character "${files.game.hero.character}" has no attack`);
  const enemyCatalog = byId(files.enemies);
  const enemies: Record<string, EnemyRules> = {};
  for (const spec of files.enemies) {
    const attack = sheets[spec.character]?.attack;
    if (!attack) throw new Error(`The enemy "${spec.id}" has no attack in its character`);
    enemies[spec.id] = enemyRules(spec, attack, files.game.hero);
  }
  const items = byId(files.items);
  const world = buildQuestWorld({
    featured: byId(files.quests),
    templates: files.templates,
    items,
    slots: files.slots,
    rules: questRules(files.game),
    index: files.index,
    lang: files.lang,
    conditions: files.conditions,
  });
  return {
    game: files.game,
    controls: files.controls,
    items,
    quests: world.catalog,
    world,
    questDialog: files.questDialog,
    conditions: files.conditions,
    maps: files.maps,
    sheets,
    hero: heroRules(files.game.hero, heroSheet.attack),
    enemies,
    enemyCatalog,
    places: files.places ?? NO_PLACES,
    achievements: achievementsOf(files.achievements ?? null, files.places ?? NO_PLACES),
  };
}
