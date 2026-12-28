import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Locale } from "./i18n";
import { locales } from "./i18n";
import type en from "../content/i18n/en.json";

// The words of the game's own screens (menus, prompts, the journal, the book...), one JSON file per
// language in content/i18n/<locale>.json. The text of content (items, dialogues, quests) stays in its own files, next to what it describes.
//
// This is for server code (the page and the build): it reads the files with fs. The client gets the strings as props, so no JSON is imported into the client bundle.

/** The shape of the strings: the English file is the model, and `problems` checks the other languages against it. */
export type GameStrings = typeof en;

/** The folder of the game's content. `GAME_DIR` lets tests and the build point somewhere else. */
export const gameDir = () => process.env.GAME_DIR ?? path.join(process.cwd(), "content");

const fileOf = (locale: string, dir: string) => path.join(dir, "i18n", `${locale}.json`);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads one language's file as it is, or says which file is missing or broken. */
export function readGameStrings(locale: string, dir = gameDir()): Record<string, unknown> {
  const file = fileOf(locale, dir);
  if (!existsSync(file)) throw new Error(`The game strings for "${locale}" are missing: ${path.relative(process.cwd(), file)}`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${path.relative(process.cwd(), file)} is not valid JSON (${error instanceof Error ? error.message : error})`);
  }
  if (!isRecord(raw)) throw new Error(`${path.relative(process.cwd(), file)} must be an object of strings`);
  return raw;
}

/** The strings of the game in `locale`, for the page to pass on to the game's components. */
export function loadGameStrings(locale: Locale, dir = gameDir()): GameStrings {
  return readGameStrings(locale, dir) as GameStrings;
}

/** "tabs.posts": the path of every string in a (possibly nested) strings object. */
export function flatKeys(value: unknown, prefix = ""): string[] {
  if (!isRecord(value)) return prefix ? [prefix] : [];
  return Object.entries(value).flatMap(([key, item]) => flatKeys(item, prefix ? `${prefix}.${key}` : key));
}

const valueAt = (value: unknown, path: string): unknown => path.split(".").reduce<unknown>((item, key) => (isRecord(item) ? item[key] : undefined), value);

/**
 * Everything wrong with the files of every language, all together: a missing or broken file, a string
 * one language has and another lacks, a value that is not a string or is empty. Each message names the file.
 */
export function gameStringProblems(dir = gameDir(), languages: readonly string[] = locales): string[] {
  const problems: string[] = [];
  const loaded = new Map<string, Record<string, unknown>>();
  for (const locale of languages) {
    try {
      loaded.set(locale, readGameStrings(locale, dir));
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  const all = new Set([...loaded.values()].flatMap((strings) => flatKeys(strings)));
  for (const [locale, strings] of loaded) {
    const file = `content/i18n/${locale}.json`;
    for (const key of [...all].sort()) {
      const value = valueAt(strings, key);
      if (value === undefined) problems.push(`${file}: "${key}" is missing (another language has it)`);
      else if (typeof value !== "string") problems.push(`${file}: "${key}" must be a string`);
      else if (value.trim() === "") problems.push(`${file}: "${key}" is empty`);
    }
  }
  return problems;
}

/** The names of the top-level strings of each language: what menus, controls and prompts may point at. */
export function gameLabelKeys(dir = gameDir(), languages: readonly string[] = locales): Record<string, Set<string>> {
  return Object.fromEntries(languages.map((locale) => [locale, new Set(Object.keys(readGameStrings(locale, dir)))]));
}
