import path from "node:path";
import { parseMapKit } from "@/lib/mapgen/kit";
import type { MapRefs } from "@/lib/map-contract";
import type { PlacePost } from "@/lib/places/build";
import { parsePlaceRules } from "@/lib/places/catalog";
import { codeSample, outlinePost, type Section } from "@/lib/places/outline";
import type { TiledTileset } from "@/lib/tiled";
import { enemies, items, readContent } from "../content";

// Shared fixtures for the places tests: the real mapkit, places rules and tileset sizes from content,
// plus builders for synthetic PlacePosts (never the real blog posts).

function must<T>(value: T | null, errors: string[], what: string): T {
  if (value === null || errors.length > 0) throw new Error(`${what}: ${errors.join("; ")}`);
  return value;
}

const parsedKit = parseMapKit(readContent("mapkit.json"));
export const kit = must(parsedKit.kit, parsedKit.errors, "mapkit.json");

export const rawPlaces = readContent("places.json");
export const enemyIdSet = new Set(Object.keys(enemies));
export const itemIdSet = new Set(Object.keys(items));

export const placeRefs = {
  kit,
  enemies: enemyIdSet,
  items: itemIdSet,
};

const parsedRules = parsePlaceRules(rawPlaces, placeRefs);
export const rules = must(parsedRules.rules, parsedRules.errors, "places.json");

export const tilecounts: Record<string, number> = Object.fromEntries(
  kit.tilesets.map(({ id, file }) => {
    const tileset = readContent(path.join("maps", file)) as TiledTileset;
    return [id, tileset.tilecount];
  }),
);

export const collisionTile = "collision:0";

export const categoryIds = new Set(Object.keys(rules.categories).filter((key) => key !== "*"));

export const mapRefs: MapRefs = {
  enemy: enemyIdSet,
  item: itemIdSet,
  region: categoryIds,
};

export type PostOptions = {
  category?: string;
  sections?: number;
  date?: string;
  words?: number;
  images?: number;
  code?: boolean;
  tags?: { en: string[]; "pt-br": string[] };
  sectionList?: Section[];
};

const SAMPLE_CODE = codeSample([
  "function buildRoute(grid, seed) {",
  "  const path = traceRooms(grid);",
  "  return sealDoors(path, seed);",
  "}",
].join("\n"))!;

const EN_WORDS = ["alpha", "bravo", "cedar", "delta", "ember", "frost", "glade", "haven", "ivory", "joker", "knoll", "latch"];
const PT_WORDS = ["alvor", "brisa", "cedro", "dunas", "etapa", "farol", "grama", "horas", "ilhas", "jogos", "lagoa", "marco"];

/** Makes a synthetic section with valid English and Portuguese text for riddles and quotes. */
export function makeSection(index: number, options: { words?: number; images?: number; code?: boolean } = {}): Section {
  const n = index + 1;
  const pickEn = (offset: number) => EN_WORDS[(index * 3 + offset) % EN_WORDS.length];
  const pickPt = (offset: number) => PT_WORDS[(index * 3 + offset) % PT_WORDS.length];
  return {
    title: { en: `Chapter ${n} ${pickEn(0)}`, "pt-br": `Capitulo ${n} ${pickPt(0)}` },
    quote: {
      en: `Step ${n} walks past ${pickEn(0)} ${pickEn(1)} ${pickEn(2)} ${pickEn(3)} quietly.`,
      "pt-br": `Passo ${n} segue por ${pickPt(0)} ${pickPt(1)} ${pickPt(2)} ${pickPt(3)} calmo.`,
    },
    words: options.words ?? 180,
    images: options.images ?? 0,
    code: options.code ? SAMPLE_CODE : null,
  };
}

/** Builds a synthetic PlacePost with invented English and Portuguese text. */
export function post(id: string, options: PostOptions = {}): PlacePost {
  const [prefix, slug = "entry"] = id.split("/");
  const category = options.category ?? (prefix || "coding");
  const date = options.date ?? "2024-06-15";
  const count = options.sections ?? 3;
  let sections: Section[];
  if (options.sectionList) {
    sections = options.sectionList;
  } else {
    const totalWords = options.words ?? count * 180;
    const base = count > 0 ? Math.floor(totalWords / count) : 0;
    const remainder = count > 0 ? totalWords - base * count : 0;
    sections = Array.from({ length: count }, (_, index) =>
      makeSection(index, {
        words: base + (index < remainder ? 1 : 0),
        images: options.images ?? 0,
        code: Boolean(options.code && index === 0),
      }),
    );
  }
  const label = slug.replace(/[-_]+/g, " ");
  return {
    id,
    category,
    date,
    title: { en: `Notes on ${label}`, "pt-br": `Notas sobre ${label}` },
    subtitle: { en: `A small tale of ${label}`, "pt-br": `Um pequeno relato de ${label}` },
    tags: options.tags ?? { en: ["gadgets", "maps"], "pt-br": ["engrenagens", "mapas"] },
    sections,
  };
}

/** Builds a PlacePost by running invented English and Portuguese markdown through outlinePost. */
export function postFromMarkdown(
  id: string,
  markdown: { en: string; pt?: string | null },
  options: Pick<PostOptions, "category" | "date" | "tags"> = {},
): PlacePost {
  return post(id, {
    ...options,
    sectionList: outlinePost(markdown.en, markdown.pt ?? null),
  });
}
