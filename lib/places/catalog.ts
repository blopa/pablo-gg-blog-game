import type { Locale } from "../i18n";
import type { MapKit } from "../mapgen/kit";
import { Report, isRecord, oneOf, show } from "../schema";
import { SKY_MODES, type SkyMode } from "../sky";
import { type Text, textProblem } from "../text";

// content/places.json: what the places grown from the posts are made of. A biome is a kind of scenery
// (what the ground is, what grows, who lives there); each blog category names the biome its posts land in.
//
//   {
//     "biomes":    { "<id>": Biome },
//     "categories": { "<blog category>": "<biome id>", ... , "*": "<biome id>" }     "*" is for the others
//     "champions": { "en": ["The {tag} Newsletter", ...], "pt-br": [...] }           {tag} is a tag of the post
//     "loot":      { "coin": "<item id>", ... }
//   }

/** How the ground is cut out: clearings in the trees, rooms in the rock, or land in the sea. */
export type Frame = "grove" | "cave" | "shore";
export const FRAMES: readonly Frame[] = ["grove", "cave", "shore"];

export type Weighted<K extends string, V = string> = { [key in K]: V } & { weight: number };

/** Something worth looking at in the middle of a room: ground painted over a small area, and stamps around it. */
export type Feature = {
  weight: number;
  /** In tiles: the room must have this much space. */
  width: number;
  height: number;
  brush?: string;
  /** A little hill, as big as the feature, that cannot be walked on: a cliff of mapkit.json. */
  cliff?: string;
  /** [stamp, column, row] from the top left of the feature. */
  stamps?: [string, number, number][];
};

export type Scatter = {
  stamps: Weighted<"stamp">[];
  /** How many tries per tile. */
  density: number;
  /** `edge`: along the sides of the open ground. `floor`: anywhere on it. `outside`: where nobody walks. */
  where: "edge" | "floor" | "outside";
  /** Clear tiles around each. */
  margin?: number;
};

export type Foe = { kind: string; weight: number; /** The stars it shows up at, first and last. */ stars?: [number, number] };

export type Biome = {
  id: string;
  name: Text;
  frame: Frame;
  /** What the time of day and the weather do in there. Left out: open. */
  sky?: SkyMode;
  ground: string;
  /** The brush of the roads between rooms. Empty: none. */
  road?: string;
  /** The trees of a `grove` frame. */
  grove?: string;
  /** The tile that shuts a way, drawn once per tile it blocks. */
  barrier: string;
  /** Tiles that break when hit. */
  breakables: Weighted<"tile">[];
  sign: string;
  /** What a riddle is written on. Left out: `sign`. */
  tablet?: string;
  chest: string;
  /** The block of a block puzzle. */
  block: string;
  scatter: Scatter[];
  features: Feature[];
  foes: Foe[];
  champions: Foe[];
};

export type PlaceRules = {
  biomes: Record<string, Biome>;
  categories: Record<string, string>;
  champions: Record<Locale, string[]>;
  loot: { coin: string; heal: string };
  /** How many pages the player should have for a place of 1, 2, 3, 4 and 5 stars: the passages put the ones that fit first. */
  ready: number[];
};

export type PlaceRefs = { kit: MapKit; enemies: ReadonlySet<string>; items: ReadonlySet<string>; categories?: ReadonlySet<string> };

const LANGS: readonly Locale[] = ["en", "pt-br"];

export function parsePlaceRules(raw: unknown, refs: PlaceRefs, file = "places.json"): { rules: PlaceRules | null; errors: string[] } {
  const report = new Report(file);
  if (!isRecord(raw)) return { rules: null, errors: [`${file}: must be an object with biomes, categories, champions and loot`] };
  const has = (table: object, key: unknown): key is string => typeof key === "string" && Object.hasOwn(table, key);
  const stamp = (where: string, name: unknown) => {
    if (!has(refs.kit.stamps, name)) report.error(where, `mapkit.json has no stamp ${show(name)}`);
  };
  const brush = (where: string, name: unknown) => {
    if (!has(refs.kit.brushes, name)) report.error(where, `mapkit.json has no brush ${show(name)}`);
  };
  const foes = (where: string, list: unknown) => {
    if (!Array.isArray(list) || list.length === 0) return report.error(where, "must be a list with at least one { kind, weight }");
    const covered = new Set<number>();
    for (const [index, foe] of list.entries()) {
      if (!isRecord(foe) || typeof foe.kind !== "string" || !refs.enemies.has(foe.kind)) report.error(`${where}[${index}]`, `kind must be an enemy of enemies.json (got ${show(isRecord(foe) ? foe.kind : foe)})`);
      else {
        const [from, to] = Array.isArray(foe.stars) ? (foe.stars as [number, number]) : [1, 5];
        for (let star = from; star <= to; star++) covered.add(star);
      }
    }
    for (let star = 1; star <= 5; star++) if (!covered.has(star)) report.error(where, `nobody shows up at ${star} ${star === 1 ? "star" : "stars"}`);
  };

  const biomes = isRecord(raw.biomes) ? raw.biomes : {};
  if (Object.keys(biomes).length === 0) report.error("biomes", "needs at least one biome");
  const parsed: Record<string, Biome> = {};
  for (const [id, biome] of Object.entries(biomes)) {
    const where = `biomes.${id}`;
    if (!isRecord(biome)) {
      report.error(where, "must be an object");
      continue;
    }
    const problem = textProblem(biome.name);
    if (problem) report.error(where, `name ${problem}`);
    if (!FRAMES.includes(biome.frame as Frame)) report.error(where, `frame must be ${oneOf([...FRAMES])} (got ${show(biome.frame)})`);
    if (biome.sky !== undefined && !SKY_MODES.includes(biome.sky as SkyMode)) report.error(where, `sky must be ${oneOf(SKY_MODES)} (got ${show(biome.sky)})`);
    brush(`${where}.ground`, biome.ground);
    if (biome.road !== undefined) brush(`${where}.road`, biome.road);
    if (biome.frame === "grove" && !has(refs.kit.groves, biome.grove)) report.error(`${where}.grove`, `mapkit.json has no grove ${show(biome.grove)}`);
    for (const key of ["barrier", "sign", "chest", "block"]) if (typeof biome[key] !== "string" || biome[key] === "") report.error(`${where}.${key}`, "needs a tile");
    if (!Array.isArray(biome.breakables) || biome.breakables.length === 0) report.error(`${where}.breakables`, "must be a list of { tile, weight }");
    for (const [index, scatter] of (Array.isArray(biome.scatter) ? biome.scatter : []).entries()) {
      if (!["edge", "floor", "outside"].includes(scatter?.where)) report.error(`${where}.scatter[${index}]`, "where must be edge, floor or outside");
      for (const entry of scatter?.stamps ?? []) stamp(`${where}.scatter[${index}]`, entry?.stamp);
    }
    for (const [index, feature] of (Array.isArray(biome.features) ? biome.features : []).entries()) {
      if (feature?.brush !== undefined) brush(`${where}.features[${index}]`, feature.brush);
      if (feature?.cliff !== undefined && !has(refs.kit.cliffs, feature.cliff)) report.error(`${where}.features[${index}]`, `mapkit.json has no cliff ${show(feature.cliff)}`);
      for (const entry of feature?.stamps ?? []) stamp(`${where}.features[${index}]`, entry?.[0]);
    }
    foes(`${where}.foes`, biome.foes);
    foes(`${where}.champions`, biome.champions);
    parsed[id] = { ...(biome as unknown as Biome), id };
  }

  const categories = isRecord(raw.categories) ? raw.categories : {};
  if (!has(categories, "*")) report.error("categories", 'needs "*": the biome of a category that is not listed');
  for (const [category, biome] of Object.entries(categories)) {
    if (!has(biomes, biome)) report.error(`categories.${category}`, `there is no biome ${show(biome)}`);
    if (category !== "*" && refs.categories && !refs.categories.has(category)) report.error("categories", `"${category}" is not a blog category (they are ${[...refs.categories].join(", ")})`);
  }

  const champions = isRecord(raw.champions) ? raw.champions : {};
  for (const lang of LANGS) {
    const names = champions[lang];
    if (!Array.isArray(names) || names.length === 0 || names.some((name) => typeof name !== "string" || !name.includes("{tag}"))) report.error(`champions.${lang}`, "must be a list of names, each with {tag} in it");
  }
  if (Array.isArray(champions.en) && Array.isArray(champions["pt-br"]) && champions.en.length !== champions["pt-br"].length) report.error("champions", "en and pt-br must have the same names in the same order");

  const loot = isRecord(raw.loot) ? raw.loot : {};
  for (const key of ["coin", "heal"]) if (typeof loot[key] !== "string" || !refs.items.has(loot[key])) report.error(`loot.${key}`, `must be an item of items.json (got ${show(loot[key])})`);
  const ready = raw.ready ?? [];
  const isReady = Array.isArray(ready) && ready.every((pages, index) => Number.isInteger(pages) && pages >= 0 && (index === 0 || pages >= ready[index - 1]));
  if (!isReady) report.error("ready", `must be a list of page counts, one per star, that never goes down (got ${show(ready)})`);

  if (report.errors.length > 0) return { rules: null, errors: report.errors };
  return {
    rules: { biomes: parsed, categories: categories as Record<string, string>, champions: champions as Record<Locale, string[]>, loot: loot as PlaceRules["loot"], ready: ready as number[] },
    errors: [],
  };
}

/** The biome of a blog category; one the file does not list takes "*", so a new category just works. */
export const biomeOf = (rules: PlaceRules, category: string): Biome => rules.biomes[Object.hasOwn(rules.categories, category) ? rules.categories[category] : rules.categories["*"]];
