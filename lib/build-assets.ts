import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Atlas, NO_ATLAS, buildAtlas } from "./atlas";
import { type CharacterSource, missingAnims, parseCharacters } from "./characters";
import { parseConditions } from "./conditions";
import { TILE } from "./config";
import { parseControls } from "./controls";
import { layerSortMode } from "./depth";
import type { Dialog, NamedConditions } from "./dialog/types";
import { type BlogPosts, type LogicRefs, validateDialog } from "./dialog/validate";
import { type EnemyCatalog, parseEnemies } from "./enemies";
import { ENEMY_ANIMS } from "./ai";
import { HERO_ANIMS } from "./hero";
import { type ItemCatalog, parseItems, toolItems, toolKinds } from "./items";
import { analyzeTools, strandedObjects } from "./progression";
import { puzzleProblems } from "./places/check";
import { collisionGrid, type InlinedTileset } from "./collision";
import { type MapRefs, checkMapContract, findPlace, type MapContract } from "./map-contract";
import { parseGameManifest } from "./manifest";
import { type Menus, parseMenus } from "./menus";
import type { GameManifest } from "./manifest";
import { type Quest, type QuestCatalog, parseQuest } from "./quests";
import { type Credit, parseCredits } from "./credits";
import type { PostIndex } from "./api";
import type { Locale } from "./i18n";
import { type QuestSlots, EMPTY_SLOTS } from "./quests/assign";
import { type QuestDialogTemplate, parseQuestDialog } from "./quests/dialog";
import { type QuestTemplates, parseTemplates } from "./quests/templates";
import { buildQuestWorld, placeRegion } from "./quests/world";
import { questRules } from "./manifest";
import { createState } from "./state";
import { failMessage, isRecord } from "./schema";
import { type CharacterSheet, buildManifest, stripFrames } from "./sprites";
import type { TiledMap, TiledTileset } from "./tiled";
import { parseMapKit } from "./mapgen/kit";
import { type Rgba, drawMinimap, tileColors } from "./minimap";
import { type AchievementsFile, parseAchievements } from "./achievements";
import type { Text } from "./text";
import { type Sounds, parseSounds } from "./sounds";
import { type PlaceInfo, type PlacePost } from "./places/build";
import { parsePlaceRules } from "./places/catalog";
import { growPlaces } from "./places/generate";
import { type PlaceCatalog, NO_PLACES, findExits } from "./places/index";
import { buildTiledProject, type ProjectCatalogs } from "./tiled-project";

// content -> public/game (git-ignored), run before dev and build by
// scripts/build-assets.mjs. Every catalog is parsed and every reference between files is checked
// (all problems in one error, each naming its file and object), characters are composited and packed
// into one sheet each, the static art is copied as it is, the Tiled maps get their tilesets inlined for
// Phaser, and the runtime files plus an index of each folder the game loads from are written. The blog's
// posts are grown into maps here too (places/, from places.json and mapkit.json), and go through the same
// checks as the maps drawn by hand.

/** Folders of content/assets that are served as they are. Tilesets are copied one by one, as the maps use them. */
const copiedDirs = ["ui", "vfx", "animals", "pages", "weather"];

export type BuildGameAssetsResult = {
  characters: number;
  maps: number;
  dialogs: number;
  items: number;
  enemies: number;
  quests: number;
  /** The maps grown from the posts of the blog. */
  places: number;
  /** Things worth fixing that do not stop the build (a node nothing leads to). */
  warnings: string[];
};

/** What the build checks against that lives outside content. */
export type BuildExtras = {
  /** The keys of the game strings (content/i18n), per language. Without it labels are not checked. */
  labels?: Readonly<Record<string, ReadonlySet<string>>>;
  /** The blog's categories: a map's `region` must be one. */
  categories?: ReadonlySet<string>;
  /** What each of them is called, for the achievements and the lists of places. */
  categoryNames?: Readonly<Record<string, Text>>;
  /** Also write content/pablo-gg-game.tiled-project (the scripts do; tests do not). */
  tiledProject?: boolean;
  /**
   * The posts of the blog in each language (lib/blog-source.ts makes them from content/blog). With
   * them a featured quest's post must exist in every language and the quests the blog would get are
   * checked for places to be offered; without them those checks are skipped with a warning.
   */
  blog?: Partial<Record<Locale, PostIndex>>;
  /** The same posts, cut into the sections their places are grown from. Without them no place is built. */
  posts?: readonly PlacePost[];
};

function findStrip(dir: string, prefix: string, key: string): { file: string; frames: number } {
  const pattern = new RegExp(`^${prefix}${key}_strip\\d+\\.png$`);
  const file = existsSync(dir) ? readdirSync(dir).find((name) => pattern.test(name)) : undefined;
  if (!file) throw new Error(`Missing "${key}" strip in ${dir} (expected ${prefix}${key}_strip<frames>.png)`);
  return { file: path.join(dir, file), frames: stripFrames(file) };
}

/** Checks a character's art exists and fits what characters.json says, before anything is composited. */
function checkCharacterArt(source: CharacterSource, assetsDir: string): string[] {
  const errors: string[] = [];
  for (const spec of source.anims) {
    const frames: number[] = [];
    for (const layer of source.layers) {
      try {
        const strip = findStrip(path.join(assetsDir, layer.dir), layer.prefix, spec.key);
        frames.push(strip.frames);
        // The name says how many frames there are, the image decides. A strip named for more frames than it
        // holds plays an empty frame (the sprite blinks out), so the two must agree.
        const { width } = pngSize(strip.file);
        if (width !== strip.frames * source.frame.width) {
          errors.push(
            `characters.json: character "${source.id}": ${path.basename(strip.file)} is ${width}px wide, which is ${width / source.frame.width} frames of ${source.frame.width}px, but its name says ${strip.frames}`,
          );
        }
      } catch (error) {
        errors.push(`characters.json: character "${source.id}": ${error instanceof Error ? error.message : error}`);
      }
    }
    if (frames.some((count) => count !== frames[0])) errors.push(`characters.json: character "${source.id}": the layers of "${spec.key}" have different frame counts`);
    if (spec.key === "attack" && source.attack && frames.length > 0 && frames[0] !== source.attack.frames) {
      errors.push(`characters.json: character "${source.id}": attack.frames is ${source.attack.frames} but the attack strip has ${frames[0]} frames`);
    }
  }
  return errors;
}

async function buildCharacter(source: CharacterSource, assetsDir: string, outDir: string) {
  const { default: sharp } = await import("sharp");
  const { width, height } = source.frame;

  // One entry per animation: the strip of every layer, bottom layer first.
  const rows = source.anims.map((spec) => {
    const strips = source.layers.map((layer) => findStrip(path.join(assetsDir, layer.dir), layer.prefix, spec.key));
    return { spec, frames: strips[0].frames, files: strips.map((strip) => strip.file) };
  });

  const manifest = buildManifest(rows, source.frame);
  const composite = rows.flatMap((row, index) => row.files.map((input) => ({ input, left: 0, top: index * height })));

  await sharp({ create: { width: manifest.columns * width, height: manifest.rows * height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(composite)
    .png()
    .toFile(path.join(outDir, `${source.id}.png`));

  const sheet: CharacterSheet = {
    ...manifest,
    id: source.id,
    origin: { x: source.feet.x / width, y: source.feet.y / height },
    body: source.body,
    ...(source.attack ? { attack: source.attack } : {}),
  };
  writeFileSync(path.join(outDir, `${source.id}.json`), JSON.stringify(sheet));
}

type MapData = { id: string; map: TiledMap; contract: MapContract; file: string; blocked: boolean[] };

type GameData = {
  catalogs: ProjectCatalogs;
  sources: CharacterSource[];
  items: ItemCatalog;
  enemies: EnemyCatalog;
  dialogs: Dialog[];
  quests: QuestCatalog;
  credits: Credit[];
  sounds: Sounds;
  achievements: AchievementsFile;
  templates: QuestTemplates | null;
  questDialog: QuestDialogTemplate | null;
  slots: QuestSlots;
  conditions: NamedConditions;
  files: { game: unknown; controls: unknown; menus: Menus | null };
  /** The maps drawn in Tiled. */
  maps: MapData[];
  /** The maps grown from the posts. */
  grown: MapData[];
  places: PlaceCatalog;
  /** The world map: the hand-made maps, and how they lie. */
  atlas: Atlas;
  /** Tileset images the maps use, relative to content/assets. */
  images: Set<string>;
  warnings: string[];
};

const readJson = (file: string, errors: string[], label = path.basename(file)): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    errors.push(`${label}: not valid JSON (${error instanceof Error ? error.message : error})`);
    return undefined;
  }
};

const jsonFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".json")).sort() : []);

/**
 * Reads and checks everything in content. Any error stops the build, all of them listed together.
 * Order matters only for what points at what: items, then conditions, characters, enemies, quests and
 * dialogues, then menus, controls and the maps that use them all.
 */
function readGameData(gameDir: string, assetsDir: string, blogPosts: BlogPosts | null | undefined, extras: BuildExtras): GameData {
  const errors: string[] = [];
  const warnings: string[] = [];
  const required = (name: string): unknown => {
    const file = path.join(gameDir, name);
    if (!existsSync(file)) {
      errors.push(`${name}: this file is missing (see docs/GAME.md)`);
      return undefined;
    }
    return readJson(file, errors);
  };
  const optional = (name: string): unknown => (existsSync(path.join(gameDir, name)) ? readJson(path.join(gameDir, name), errors) : undefined);

  // Items.
  let items: ItemCatalog = {};
  const rawItems = optional("items.json");
  if (rawItems !== undefined) {
    const parsed = parseItems(rawItems, (icon) => existsSync(path.join(assetsDir, icon)));
    items = parsed.catalog;
    errors.push(...parsed.errors);
  }

  // The ids the other files may point at.
  const questFiles = jsonFiles(path.join(gameDir, "quests"));
  const questIds = new Set(questFiles.map((name) => name.replace(/\.json$/, "")));
  const dialogFiles = jsonFiles(path.join(gameDir, "dialogs")).filter((name) => name !== "index.json");
  if (jsonFiles(path.join(gameDir, "dialogs")).includes("index.json")) errors.push("dialogs/index.json: reserved for the list the build writes: rename that dialogue");
  const dialogIds = new Set(dialogFiles.map((name) => name.replace(/\.json$/, "")));
  const mapsDir = path.join(gameDir, "maps");
  const mapFiles = existsSync(mapsDir) ? readdirSync(mapsDir).filter((file) => file.endsWith(".tmj")).sort() : [];
  const mapIds = new Set(mapFiles.map((name) => name.replace(/\.tmj$/, "")));

  // Named conditions.
  let conditions: NamedConditions = {};
  const rawConditions = optional("conditions.json");
  if (rawConditions !== undefined) {
    const parsed = parseConditions(rawConditions, { items, posts: blogPosts ?? undefined, quests: questIds, categories: extras.categories });
    conditions = parsed.conditions;
    errors.push(...parsed.errors);
  }
  const conditionNames = new Set(Object.keys(conditions));
  const refs: LogicRefs = { items, posts: blogPosts ?? undefined, quests: questIds, conditions: conditionNames, categories: extras.categories };

  // Characters.
  let sources: CharacterSource[] = [];
  const rawCharacters = required("characters.json");
  if (rawCharacters !== undefined) {
    const parsed = parseCharacters(rawCharacters);
    sources = parsed.sources;
    errors.push(...parsed.errors);
    for (const source of sources) errors.push(...checkCharacterArt(source, assetsDir));
  }
  const characterIds = new Set(sources.map((source) => source.id));
  const sourceOf = (id: string) => sources.find((source) => source.id === id);

  // Enemies.
  let enemies: EnemyCatalog = {};
  const rawEnemies = optional("enemies.json");
  if (rawEnemies !== undefined) {
    const parsed = parseEnemies(rawEnemies, characterIds, refs);
    enemies = parsed.catalog;
    errors.push(...parsed.errors);
    for (const enemy of Object.values(enemies)) {
      const source = sourceOf(enemy.character);
      if (!source) continue;
      const missing = missingAnims(source, ENEMY_ANIMS);
      if (missing.length > 0) errors.push(`enemies.json: enemy "${enemy.id}": character "${source.id}" has no ${missing.join(", ")} animation (an enemy plays ${ENEMY_ANIMS.join(", ")})`);
      if (!source.attack) errors.push(`enemies.json: enemy "${enemy.id}": character "${source.id}" has no attack in characters.json, so it cannot swing`);
    }
  }

  // Quests.
  const quests: Record<string, Quest> = {};
  for (const name of questFiles) {
    const raw = readJson(path.join(gameDir, "quests", name), errors, `quests/${name}`);
    if (raw === undefined) continue;
    const id = name.replace(/\.json$/, "");
    const parsed = parseQuest(raw, id, refs);
    errors.push(...parsed.errors);
    if (parsed.quest) quests[id] = parsed.quest;
  }

  // Credits, quest templates and the quest dialogue template.
  const rawCredits = required("credits.json");
  let credits: Credit[] = [];
  if (rawCredits !== undefined) {
    const parsed = parseCredits(rawCredits);
    credits = parsed.credits;
    errors.push(...parsed.errors);
  }
  let sounds: Sounds = {};
  const rawSounds = optional("sounds.json");
  if (rawSounds !== undefined) {
    const parsed = parseSounds(rawSounds);
    sounds = parsed.sounds;
    errors.push(...parsed.errors);
  }
  let achievements: AchievementsFile = { list: [] };
  const rawAchievements = optional("achievements.json");
  if (rawAchievements !== undefined) {
    const parsed = parseAchievements(rawAchievements, refs, (icon) => existsSync(path.join(assetsDir, icon)));
    if (parsed.file) achievements = parsed.file;
    errors.push(...parsed.errors);
  }
  let templates: QuestTemplates | null = null;
  const rawTemplates = optional("quest-templates.json");
  if (rawTemplates !== undefined) {
    const parsed = parseTemplates(rawTemplates, { items, enemies });
    templates = parsed.templates;
    errors.push(...parsed.errors);
  }
  let questDialog: QuestDialogTemplate | null = null;
  const rawQuestDialog = optional("quest-dialog.json");
  if (rawQuestDialog !== undefined) {
    const parsed = parseQuestDialog(rawQuestDialog, { items });
    questDialog = parsed.template;
    errors.push(...parsed.errors);
    warnings.push(...parsed.warnings);
  }

  // Dialogues and scripts.
  const dialogs: Dialog[] = [];
  const dialogRefs = { quests: questIds, conditions: conditionNames, categories: extras.categories };
  for (const name of dialogFiles) {
    const raw = readJson(path.join(gameDir, "dialogs", name), errors, `dialogs/${name}`);
    if (raw === undefined) continue;
    const report = validateDialog(raw, name.replace(/\.json$/, ""), items, `dialogs/${name}`, blogPosts ?? undefined, dialogRefs);
    errors.push(...report.errors);
    warnings.push(...report.warnings);
    if (report.dialog) dialogs.push(report.dialog);
  }

  // The game strings: the labels the menus, the controls help and the prompts use must exist in every language.
  let labels: ReadonlySet<string> | undefined;
  let prompts: ReadonlySet<string> | undefined;
  if (extras.labels) {
    const sets = Object.values(extras.labels);
    labels = new Set([...sets[0]].filter((key) => sets.every((set) => set.has(key))));
    prompts = new Set([...labels].filter((key) => key.startsWith("prompt_")));
    const all = new Set(sets.flatMap((set) => [...set]));
    for (const key of all) if (!labels.has(key)) errors.push(`content/i18n: the string "${key}" is not in every language`);
  }

  // Controls, menus and the game manifest.
  const rawControls = required("controls.json");
  if (rawControls !== undefined) errors.push(...parseControls(rawControls, labels).errors);
  const rawMenus = required("menus.json");
  let menus: Menus | null = null;
  if (rawMenus !== undefined) {
    // The game is given the parsed menus: ids filled in, actions as objects, so it never parses text at runtime.
    const parsed = parseMenus(rawMenus, { ...refs, labels, dialogs: dialogIds });
    menus = parsed.menus;
    errors.push(...parsed.errors);
  }
  const rawGame = required("game.json");
  if (rawGame !== undefined) errors.push(...parseGameManifest(rawGame, { maps: mapIds, characters: characterIds, labels, tools: toolKinds(items), items: new Set(Object.keys(items)), assetExists: (file) => existsSync(path.join(assetsDir, file)) }).errors);
  if (isRecord(rawGame) && isRecord(rawGame.hero) && typeof rawGame.hero.character === "string") {
    const source = sourceOf(rawGame.hero.character);
    if (source) {
      const missing = missingAnims(source, HERO_ANIMS);
      if (missing.length > 0) errors.push(`game.json: hero: character "${source.id}" has no ${missing.join(", ")} animation (the hero plays ${HERO_ANIMS.join(", ")})`);
      if (!source.attack) errors.push(`game.json: hero: character "${source.id}" has no attack in characters.json, so the hero cannot swing`);
    }
  }
  // A tool item plays an animation of the hero's character when it is used.
  if (isRecord(rawGame) && isRecord(rawGame.hero) && typeof rawGame.hero.character === "string") {
    const hero = sourceOf(rawGame.hero.character);
    if (hero) {
      for (const item of toolItems(items)) {
        if (!hero.anims.some((anim) => anim.key === item.useAnim)) {
          errors.push(`items.json: item "${item.id}": useAnim "${item.useAnim}" is not an animation of the hero's character "${hero.id}" (it has ${hero.anims.map((anim) => anim.key).join(", ")})`);
        }
      }
    }
  }
  // An NPC or a sign talking with a character needs it to stand still.
  const mapRefs: MapRefs = {
    enemy: new Set(Object.keys(enemies)),
    character: characterIds,
    dialog: dialogIds,
    item: new Set(Object.keys(items)),
    map: mapIds,
    condition: conditionNames,
    tool: toolKinds(items),
    ...(prompts ? { prompt: prompts } : {}),
    ...(extras.categories ? { region: extras.categories } : {}),
  };

  // Maps.
  const maps: MapData[] = [];
  const images = new Set<string>();
  const tilesets = new Map<string, TiledTileset | undefined>();
  /** Checks a map, drawn or grown, and notes the tileset images it uses. `file` names it in the messages. */
  const readMap = (raw: unknown, id: string, file: string): MapData | null => {
    if (!isRecord(raw) || !Array.isArray(raw.layers) || !Array.isArray(raw.tilesets)) {
      errors.push(`${file}: not a Tiled map (it needs layers and tilesets)`);
      return null;
    }
    const map = raw as unknown as TiledMap;
    if (map.tilewidth !== TILE || map.tileheight !== TILE) errors.push(`${file}: tiles are ${map.tilewidth}x${map.tileheight}; the game needs ${TILE}x${TILE}`);
    for (const layer of map.layers) {
      if (layer.type !== "tilelayer") continue;
      try {
        layerSortMode(layer);
      } catch (error) {
        errors.push(`${file}: ${error instanceof Error ? error.message : error}`);
      }
    }
    const names = new Set<string>();
    const loadedTilesets: InlinedTileset[] = [];
    for (const entry of map.tilesets) {
      let tileset: TiledTileset | undefined;
      // Where a relative image path starts from: the tileset file, or the map itself for one written into it.
      let tilesetFile = path.join(mapsDir, `${id}.tmj`);
      if (typeof entry.source === "string") {
        tilesetFile = path.resolve(mapsDir, entry.source);
        if (!existsSync(tilesetFile)) {
          errors.push(`${file}: tileset ${entry.source} does not exist`);
          continue;
        }
        if (!tilesets.has(tilesetFile)) tilesets.set(tilesetFile, readJson(tilesetFile, errors, `maps/${entry.source}`) as TiledTileset | undefined);
        const loaded = tilesets.get(tilesetFile);
        tileset = loaded && { ...loaded, firstgid: entry.firstgid } as TiledTileset;
      } else tileset = entry as unknown as TiledTileset;
      if (!tileset) continue;
      loadedTilesets.push(tileset as InlinedTileset);
      if (tileset.tilewidth !== TILE || tileset.tileheight !== TILE) errors.push(`${file}: tileset "${tileset.name}" has ${tileset.tilewidth}x${tileset.tileheight} tiles; the game needs ${TILE}x${TILE}`);
      if (names.has(tileset.name)) errors.push(`${file}: two tilesets are called "${tileset.name}"`);
      names.add(tileset.name);
      const image = path.relative(assetsDir, path.resolve(path.dirname(tilesetFile), tileset.image));
      if (image.startsWith("..") || path.isAbsolute(image)) errors.push(`${file}: tileset "${tileset.name}": its image must be inside content/assets (it is ${tileset.image})`);
      else if (!existsSync(path.join(assetsDir, image))) errors.push(`${file}: tileset "${tileset.name}": the image ${image} does not exist in content/assets`);
      else images.add(image.split(path.sep).join("/"));
    }
    const { contract, errors: mapErrors } = checkMapContract(map, mapRefs, file);
    errors.push(...mapErrors);
    for (const npc of contract.npcs) {
      const look = sourceOf(npc.look);
      if (look && missingAnims(look, ["idle"]).length > 0) errors.push(`${file}: NPC "${npc.npc}": character "${look.id}" has no idle animation`);
    }
    return { id, map, contract, file, blocked: collisionGrid({ width: map.width, height: map.height, layers: map.layers, tilesets: loadedTilesets }) };
  };
  for (const name of mapFiles) {
    const file = `maps/${name}`;
    const raw = readJson(path.join(mapsDir, name), errors, file);
    const map = raw === undefined ? null : readMap(raw, name.replace(/\.tmj$/, ""), file);
    if (map) maps.push(map);
  }

  // Doors lead somewhere that exists.
  for (const { contract, file } of maps) {
    for (const door of contract.doors) {
      const target = maps.find((other) => other.id === door.map);
      const where = `${file}: object "${door.name}" (#${door.id})`;
      if (!target) {
        if (!mapIds.has(door.map)) errors.push(`${where}: Door leads to the map "${door.map}", which content/maps does not have`);
        continue;
      }
      const place = findPlace(target.contract, door.target);
      if (typeof place === "string") errors.push(`${where}: Door leads to ${path.basename(target.file)}, which ${place}`);
    }
  }

  // The places of the posts.
  const grown: MapData[] = [];
  let places = NO_PLACES;
  const rawKit = optional("mapkit.json");
  const rawPlaces = optional("places.json");
  if (rawKit !== undefined && rawPlaces !== undefined) {
    const { kit, errors: kitErrors } = parseMapKit(rawKit);
    errors.push(...kitErrors);
    if (kit) {
      const { rules, errors: ruleErrors } = parsePlaceRules(rawPlaces, { kit, enemies: new Set(Object.keys(enemies)), items: new Set(Object.keys(items)), categories: extras.categories });
      errors.push(...ruleErrors);
      const tilecounts: Record<string, number> = {};
      for (const { id, file } of kit.tilesets) {
        const tileset = existsSync(path.join(mapsDir, file)) ? (readJson(path.join(mapsDir, file), errors, `maps/${file}`) as TiledTileset | undefined) : undefined;
        if (tileset) tilecounts[id] = tileset.tilecount;
        else errors.push(`mapkit.json: tilesets: maps/${file} does not exist`);
      }
      if (rules && kit.tilesets.every(({ id }) => tilecounts[id] !== undefined)) {
        const result = growPlaces({ posts: extras.posts ?? [], rules, kit, tilecounts, collisionTile: "collision:0", taken: mapIds });
        errors.push(...result.errors);
        const infos: PlaceInfo[] = [];
        for (const { id, map, info } of result.places) {
          const read = readMap(map, id, `the place of "${info.post}"`);
          if (read) grown.push(read);
          infos.push(info);
        }
        const start = isRecord(rawGame) && typeof rawGame.startMap === "string" ? maps.find(({ id }) => id === rawGame.startMap) : undefined;
        const exits = findExits(maps, start?.contract.info.region ?? "");
        places = { places: infos, exits, biomes: Object.fromEntries(Object.entries(rules.biomes).map(([id, biome]) => [id, biome.name])), categories: { ...extras.categoryNames }, ready: rules.ready };
        if (infos.length > 0 && !exits["*"]) warnings.push("places: no map has a Passage to the posts' places (a Passage with a name, in a region), so nobody can get to them");
      }
    }
  }

  const slots = checkQuestPlaces({ quests, templates, questDialog, items, maps, rawGame, extras, errors, warnings });

  // Puzzles: can each one be solved?
  for (const { file, map } of maps) errors.push(...puzzleProblems(map).map((problem) => `${file}: ${problem}`));

  // Can the player get every tool he needs, and everywhere there is something, walking the maps from the start?
  const startMap = isRecord(rawGame) && typeof rawGame.startMap === "string" ? rawGame.startMap : "";
  let atlas = NO_ATLAS;
  if (maps.some((entry) => entry.id === startMap)) {
    const drawn = buildAtlas(maps.map(({ id, map, contract }) => ({ id, width: map.width, height: map.height, contract })), startMap, places.exits);
    atlas = drawn.atlas;
    warnings.push(...drawn.problems.map((problem) => `world map: ${problem}`));
    const walk = maps.map(({ id, file, map, contract, blocked }) => ({ id, file, width: map.width, height: map.height, blocked, contract }));
    warnings.push(...analyzeTools({ maps: walk, startMap, items, enemies, dialogs, quests }).warnings, ...strandedObjects(walk, startMap));
  }

  const catalogs: ProjectCatalogs = {
    enemies: Object.keys(enemies),
    characters: [...characterIds],
    dialogs: [...dialogIds],
    items: Object.keys(items),
    maps: [...mapIds],
    conditions: [...conditionNames],
    prompts: [...(prompts ?? [])],
    regions: [...(extras.categories ?? [])],
    tools: [...toolKinds(items)],
  };

  if (errors.length > 0) throw new Error(failMessage(errors));
  return {
    catalogs,
    sources,
    items,
    enemies,
    dialogs,
    quests,
    credits,
    sounds,
    achievements,
    templates,
    questDialog,
    slots,
    conditions,
    files: { game: rawGame, controls: rawControls, menus },
    maps,
    grown,
    places,
    atlas,
    images,
    warnings,
  };
}

type PlaceCheck = {
  quests: QuestCatalog;
  templates: QuestTemplates | null;
  questDialog: QuestDialogTemplate | null;
  items: ItemCatalog;
  maps: MapData[];
  rawGame: unknown;
  extras: BuildExtras;
  errors: string[];
  warnings: string[];
};

/**
 * Everything about quests that needs the maps and the blog: where quests can be offered (the givers and
 * boards of the maps, each in a region), that every hand-written quest points at a giver, a region and a
 * post (in every language) that exist, and what the blog would get. Errors stop the build: a broken
 * hand-written quest. Warnings do not: a category with no region, or a post nobody can offer.
 */
function checkQuestPlaces({ quests, templates, questDialog, items, maps, rawGame, extras, errors, warnings }: PlaceCheck): QuestSlots {
  const givers: QuestSlots["givers"] = [];
  const boards: QuestSlots["boards"] = [];
  const where = (file: string, object: { name: string; id: number }) => `${file}: object "${object.name}" (#${object.id})`;
  for (const { id: map, contract, file } of maps) {
    for (const npc of contract.npcs) {
      if (!npc.giver) continue;
      const region = placeRegion(npc, contract);
      if (!region) {
        errors.push(`${where(file, npc)}: Npc "${npc.npc}" is a giver but has no region: set its region, a Region rectangle around it, or the map's region property`);
        continue;
      }
      const other = givers.find((giver) => giver.npc === npc.npc);
      if (other) errors.push(`${where(file, npc)}: Npc "${npc.npc}" is a giver in ${other.map}.tmj too: giver ids must be unique across all maps, since quests are shared out between them`);
      else givers.push({ npc: npc.npc, map, region, slots: npc.slots ?? 1, crier: npc.crier === true });
    }
    for (const board of contract.boards) {
      const region = placeRegion(board, contract);
      if (!region) {
        errors.push(`${where(file, board)}: QuestBoard "${board.board}" has no region: set its region, a Region rectangle around it, or the map's region property`);
        continue;
      }
      const other = boards.find((entry) => entry.board === board.board);
      if (other) errors.push(`${where(file, board)}: QuestBoard "${board.board}" is also in ${other.map}.tmj: board ids must be unique across all maps`);
      else boards.push({ board: board.board, map, region });
    }
  }
  if (givers.length > 0 && !questDialog) errors.push("quest-dialog.json: this file is missing, but the maps have quest givers (see docs/GAME.md)");

  const startMap = isRecord(rawGame) && typeof rawGame.startMap === "string" ? rawGame.startMap : "";
  const starterRegion = maps.find((entry) => entry.id === startMap)?.contract.info.region ?? "";
  const usesQuests = givers.length > 0 || boards.length > 0 || templates !== null;
  if (usesQuests && !starterRegion) {
    errors.push(`game.json: startMap "${startMap}" has no region property: quests of a category with no region of its own go to the start map's region (set it in Map Properties)`);
  }
  const slots: QuestSlots = usesQuests ? { starterRegion, givers, boards } : EMPTY_SLOTS;

  // Hand-written quests.
  const giverIds = new Set(givers.map((giver) => giver.npc));
  const npcIds = new Set(maps.flatMap(({ contract }) => contract.npcs.map((npc) => npc.npc)));
  for (const quest of Object.values(quests)) {
    const file = `quests/${quest.id}.json`;
    if (quest.giver && !giverIds.has(quest.giver)) {
      errors.push(
        npcIds.has(quest.giver)
          ? `${file}: giver: the Npc "${quest.giver}" is not a giver: turn on its giver property in Tiled`
          : `${file}: giver: no map has an Npc "${quest.giver}" (the givers are ${[...giverIds].join(", ") || "none yet"})`,
      );
    }
    if (quest.region && extras.categories && !extras.categories.has(quest.region)) {
      errors.push(`${file}: region: "${quest.region}" is not a blog category (they are ${[...extras.categories].join(", ")})`);
    }
    if (quest.region && !slotRegionsOf(slots).has(quest.region) && usesQuests) {
      warnings.push(`${file}: region "${quest.region}" has no giver or board in any map: the quest goes to the "${starterRegion}" region`);
    }
    if (quest.post) {
      if (!extras.blog) warnings.push(`${file}: post: could not check that "${quest.post}" exists (the blog data is not available)`);
      for (const [lang, index] of Object.entries(extras.blog ?? {})) {
        if (!index.get(quest.post)) {
          errors.push(
            `${file}: post: the blog has no post "${quest.post}" in ${lang} (use the category and slug of the English post, and write its ${lang} translation first)`,
          );
        }
      }
    }
  }

  // What the blog would get: every post becomes a quest; any that no place can offer is worth a warning.
  const seen = new Set<string>();
  const warn = (message: string) => {
    if (!seen.has(message)) warnings.push(message);
    seen.add(message);
  };
  const rules = questRules(isRecord(rawGame) ? (rawGame as Pick<GameManifest, "quests">) : {});
  for (const [lang, index] of Object.entries(extras.blog ?? {}) as [Locale, PostIndex][]) {
    const world = buildQuestWorld({ featured: quests, templates, items, slots, rules, index, lang });
    for (const message of world.warnings) warn(message);
    const lost = world.assignment(createState()).unreachable;
    if (lost.length > 0) {
      warn(`quests: ${lost.length} ${lost.length === 1 ? "quest" : "quests"} in ${lang} cannot be offered by any giver or board (not even in the "${slots.starterRegion}" region), for example ${lost.slice(0, 3).join(", ")}: put a QuestBoard in a map`);
    }
  }
  return slots;
}

const slotRegionsOf = (slots: QuestSlots) => new Set([...slots.givers.map((giver) => giver.region), ...slots.boards.map((board) => board.region)]);

/** The width and height of a PNG, read from its header (no image library needed). */
function pngSize(file: string): { width: number; height: number } {
  const head = readFileSync(file).subarray(0, 24);
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

/** game.json as the game loads it: each effect strip also says how many frames it has and how big one is. */
function withEffectSizes(game: unknown, assetsDir: string): unknown {
  if (!isRecord(game) || !isRecord(game.effects)) return game;
  const effects: Record<string, unknown> = {};
  for (const [slot, spec] of Object.entries(game.effects)) {
    const image = String((spec as { image: string }).image);
    const frames = stripFrames(path.basename(image));
    const size = pngSize(path.join(assetsDir, image));
    effects[slot] = { ...(spec as object), frames, frameWidth: Math.floor(size.width / frames), frameHeight: size.height };
  }
  return { ...game, effects };
}

function writeGameData(data: GameData, assetsDir: string, outDir: string) {
  const write = (name: string, value: unknown) => writeFileSync(path.join(outDir, name), JSON.stringify(value));
  write("game.json", withEffectSizes(data.files.game, assetsDir));
  write("controls.json", data.files.controls);
  write("menus.json", data.files.menus);
  write("items.json", Object.values(data.items));
  write("enemies.json", Object.values(data.enemies));
  write("quests.json", Object.values(data.quests));
  write("credits.json", data.credits);
  write("quest-slots.json", data.slots);
  // Always written, null when the game has none, so the game never asks for a file that is not there.
  write("quest-templates.json", data.templates);
  write("quest-dialog.json", data.questDialog);
  write("conditions.json", data.conditions);
  write("places.json", data.places);
  write("sounds.json", data.sounds);
  write("achievements.json", data.achievements);
  write("atlas.json", data.atlas);
  mkdirSync(path.join(outDir, "dialogs"), { recursive: true });
  for (const dialog of data.dialogs) write(`dialogs/${dialog.id}.json`, dialog);
  write("dialogs/index.json", data.dialogs.map((dialog) => dialog.id));
  write("characters/index.json", data.sources.map((source) => source.id));
}

/** The box styles in content/assets/ui/9slice: file prefix to the name served as ui/box_<name>.png. */
export const BOX_STYLES = { dt: "dark", lt: "light", w: "white" } as const;

const BOX_PIECES = [
  ["tl", "tc", "tr"],
  ["lc", "c", "rc"],
  ["bl", "bc", "br"],
] as const;

/**
 * CSS border-image wants one image cut into nine, and the pack ships nine tiny files per box. This
 * puts each box back together as one picture (3 pieces across and down, so border-image-slice is
 * the size of one piece).
 */
async function buildBoxes(assetsDir: string, outDir: string): Promise<number> {
  const dir = path.join(assetsDir, "ui", "9slice");
  if (!existsSync(dir)) return 0;
  const { default: sharp } = await import("sharp");

  for (const [prefix, name] of Object.entries(BOX_STYLES)) {
    const files = BOX_PIECES.map((row) => row.map((piece) => path.join(dir, `${prefix}_box_9slice_${piece}.png`)));
    for (const file of files.flat()) if (!existsSync(file)) throw new Error(`Missing box piece ${path.relative(assetsDir, file)}`);

    const size = (await sharp(files[0][0]).metadata()).width ?? 0;
    await sharp({ create: { width: size * 3, height: size * 3, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(files.flatMap((row, y) => row.map((input, x) => ({ input, left: x * size, top: y * size }))))
      .png()
      .toFile(path.join(outDir, "ui", `box_${name}.png`));
  }
  return Object.keys(BOX_STYLES).length;
}

/**
 * Writes every map with its tilesets inlined, as Phaser's loader wants them, and each tileset's `image`
 * rewritten to the path the image is served from (relative to /game/). Two maps using one image share it:
 * the game loads it once. Also writes maps/index.json: the ids of the maps, with the name and region each
 * one declares, so the game can load them by id on demand.
 */
function buildMaps(data: GameData, mapsDir: string, assetsDir: string, outDir: string): number {
  const all = [...data.maps, ...data.grown];
  if (all.length === 0) return 0;
  mkdirSync(path.join(outDir, "maps"), { recursive: true });
  const tilesets = new Map<string, TiledTileset>();
  for (const { id, map } of all) {
    // Each tileset's image becomes its path under content/assets, which is where it is served from.
    const served = (from: string, image: string) => path.relative(assetsDir, path.resolve(path.dirname(from), image)).split(path.sep).join("/");
    const inlined: TiledMap = {
      ...map,
      tilesets: map.tilesets.map((entry) => {
        if (typeof entry.source !== "string") return { ...entry, image: served(path.join(mapsDir, `${id}.tmj`), String(entry.image)) };
        const file = path.resolve(mapsDir, entry.source);
        const tileset = tilesets.get(file) ?? (JSON.parse(readFileSync(file, "utf8")) as TiledTileset);
        tilesets.set(file, tileset);
        return { ...tileset, firstgid: entry.firstgid, image: served(file, tileset.image) };
      }),
    };
    writeFileSync(path.join(outDir, "maps", `${id}.json`), JSON.stringify(inlined));
  }
  writeFileSync(
    path.join(outDir, "maps", "index.json"),
    JSON.stringify(all.map(({ id, contract }) => ({ id, ...(contract.info.name ? { name: contract.info.name } : {}), ...(contract.info.region ? { region: contract.info.region } : {}) }))),
  );
  return data.maps.length;
}

/** The pictures of the world map: atlas/<map>.png, one pixel per tile. Reads the maps as buildMaps wrote them. */
async function buildMinimaps(atlas: Atlas, assetsDir: string, outDir: string) {
  if (atlas.rooms.length === 0) return;
  const { default: sharp } = await import("sharp");
  mkdirSync(path.join(outDir, "atlas"), { recursive: true });
  const colors = new Map<string, Rgba[]>();
  for (const { map: id } of atlas.rooms) {
    const map = JSON.parse(readFileSync(path.join(outDir, "maps", `${id}.json`), "utf8")) as TiledMap;
    const tilesets = map.tilesets as InlinedTileset[];
    for (const tileset of tilesets) {
      if (colors.has(tileset.image)) continue;
      const { data, info } = await sharp(path.join(assetsDir, tileset.image)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      colors.set(tileset.image, tileColors(tileset, data, info.width));
    }
    const picture = drawMinimap(map, (gid) => {
      const tileset = tilesets.findLast((entry) => entry.firstgid <= gid);
      return tileset && colors.get(tileset.image)?.[gid - tileset.firstgid];
    });
    await sharp(picture, { raw: { width: map.width, height: map.height, channels: 4 } }).png().toFile(path.join(outDir, "atlas", `${id}.png`));
  }
}

/**
 * Rebuilds `outDir` (normally public/game) from `gameDir` (content). `blogPosts` is the ids of the
 * posts the blog has, so a dialogue that unlocks a post that does not exist fails the build; pass
 * nothing when the blog cannot be read, and those ids are only warned about. `extras` is what lives
 * outside content: the keys of the game strings and the blog's categories.
 */
export async function buildGameAssets(gameDir: string, outDir: string, blogPosts?: BlogPosts | null, extras: BuildExtras = {}): Promise<BuildGameAssetsResult> {
  const assetsDir = path.join(gameDir, "assets");
  if (!existsSync(assetsDir)) throw new Error(`No game assets in ${assetsDir}`);

  // Checked first: a broken file should not cost a minute of sheet building to find out.
  const data = readGameData(gameDir, assetsDir, blogPosts, extras);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(path.join(outDir, "characters"), { recursive: true });

  for (const source of data.sources) await buildCharacter(source, assetsDir, path.join(outDir, "characters"));
  for (const dir of copiedDirs) {
    if (existsSync(path.join(assetsDir, dir))) cpSync(path.join(assetsDir, dir), path.join(outDir, dir), { recursive: true });
  }
  for (const image of data.images) {
    mkdirSync(path.dirname(path.join(outDir, image)), { recursive: true });
    cpSync(path.join(assetsDir, image), path.join(outDir, image));
  }
  await buildBoxes(assetsDir, outDir);
  const maps = buildMaps(data, path.join(gameDir, "maps"), assetsDir, outDir);

  await buildMinimaps(data.atlas, assetsDir, outDir);

  writeGameData(data, assetsDir, outDir);
  if (extras.tiledProject) writeTiledProject(gameDir, data.catalogs);

  return {
    characters: data.sources.length,
    maps,
    dialogs: data.dialogs.length,
    items: Object.keys(data.items).length,
    enemies: Object.keys(data.enemies).length,
    quests: Object.keys(data.quests).length,
    places: data.grown.length,
    warnings: data.warnings,
  };
}

/** Writes content/pablo-gg-game.tiled-project, only when it changed (so a build leaves the tree clean). */
function writeTiledProject(gameDir: string, catalogs: ProjectCatalogs) {
  const file = path.join(gameDir, "pablo-gg-game.tiled-project");
  const text = `${JSON.stringify(buildTiledProject(catalogs), null, 2)}\n`;
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) writeFileSync(file, text);
}

