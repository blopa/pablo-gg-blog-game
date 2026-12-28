import { readFileSync } from "node:fs";
import path from "node:path";
import { enemyRules } from "@/lib/ai";
import { parseCharacters } from "@/lib/characters";
import { parseControls } from "@/lib/controls";
import { parseEnemies } from "@/lib/enemies";
import { heroRules } from "@/lib/hero";
import { parseItems } from "@/lib/items";
import { parseGameManifest } from "@/lib/manifest";
import { parseMenus } from "@/lib/menus";

// The real content (content), parsed with the real parsers, for tests that need the game's actual
// numbers (the hero's walk speed, a goblin's hit points) without hard-coding them a second time.

export const gameDir = path.join(process.cwd(), "content");
export const readContent = (file: string): unknown => JSON.parse(readFileSync(path.join(gameDir, file), "utf8"));

function must<T>(value: T | null, errors: string[], what: string): T {
  if (value === null || errors.length > 0) throw new Error(`${what}: ${errors.join("; ")}`);
  return value;
}

const manifest = parseGameManifest(readContent("game.json"));
export const game = must(manifest.manifest, manifest.errors, "game.json");

const characters = parseCharacters(readContent("characters.json"));
export const sources = characters.sources;
export const sourceOf = (id: string) => sources.find((source) => source.id === id)!;

export const items = parseItems(readContent("items.json")).catalog;

const enemyFile = parseEnemies(readContent("enemies.json"), null, { items });
export const enemies = enemyFile.catalog;

/** The hero as the game runs him. */
export const hero = heroRules(game.hero, sourceOf(game.hero.character).attack!);

/** An enemy as the game runs it. */
export const rulesOf = (id: string) => enemyRules(enemies[id], sourceOf(enemies[id].character).attack!, game.hero);

const controlsFile = parseControls(readContent("controls.json"));
export const controls = must(controlsFile.controls, controlsFile.errors, "controls.json");

const menusFile = parseMenus(readContent("menus.json"), { items });
export const menus = must(menusFile.menus, menusFile.errors, "menus.json");

export const enemyIds = Object.keys(enemies);
