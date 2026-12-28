import { ID, Report, isRecord, oneOf } from "./schema";
import { type Text, textProblem } from "./text";
import { ABILITIES, type Ability } from "./manifest";
import { type GameState } from "./state";

// The item catalog (content/items.json): what an item is called and looks like. The state only
// stores ids and counts, so everything about an item comes from here.

export type Item = {
  id: string;
  name: Text;
  description: Text;
  /** A file under content/assets, served from /game/: "ui/plant.png". */
  icon: string;
  /** False for something you can only have one of (a key, a tool). */
  stackable: boolean;
  /**
   * What kind of tool this is ("axe", "shovel"... any word: the engine does not know them). A Gate or a
   * DigSpot of that kind is worked with this item, using the use-tool key.
   */
  tool?: string;
  /** The animation of the hero's character played when using the tool (one of the animations in characters.json). */
  useAnim?: string;
  /** A move of the hero that comes with having it (manifest.ts, ABILITIES). */
  ability?: Ability;
  /** Half hearts it gives back. Used from the bag, or at once when picked up if it is `instant`. */
  heal?: number;
  /** Whole hearts it adds to the hero's health for as long as he carries it. */
  hearts?: number;
  /** It never goes in the bag: picking it up is using it. */
  instant?: boolean;
  /** Picked up without a message in the corner: something there is a lot of, like money. */
  quiet?: boolean;
};

export type ItemCatalog = Readonly<Record<string, Item>>;

export type ItemsResult = { catalog: ItemCatalog; errors: string[] };

/**
 * Reads items.json: a list of items. Problems are collected, not thrown, so one run lists them all.
 * `iconExists` checks the icon file when the caller can (the build can, a test of the format need not).
 */
export function parseItems(raw: unknown, iconExists?: (icon: string) => boolean, file = "items.json"): ItemsResult {
  const report = new Report(file);
  const catalog: Record<string, Item> = {};
  if (!Array.isArray(raw)) return { catalog, errors: [`${file}: must be a list of items`] };
  const seen = new Set<string>();

  raw.forEach((entry, index) => {
    if (!isRecord(entry)) return report.error(`item #${index + 1}`, "is not an object");
    const id = typeof entry.id === "string" ? entry.id : "";
    const where = ID.test(id) ? `item "${id}"` : `item #${index + 1}`;
    const mark = report.errors.length;
    if (!ID.test(id)) report.error(where, `needs an id of lowercase letters, digits and underscores (got ${JSON.stringify(entry.id)})`);
    else if (seen.has(id)) report.error(where, "appears twice");
    else seen.add(id);

    for (const field of ["name", "description"] as const) {
      const problem = textProblem(entry[field]);
      if (problem) report.error(where, `${field} ${problem}`);
    }
    if (typeof entry.icon !== "string" || entry.icon === "") report.error(where, 'needs an icon (a file under content/assets, like "ui/plant.png")');
    else if (iconExists && !iconExists(entry.icon)) report.error(where, `icon "${entry.icon}" does not exist in content/assets`);
    if (typeof entry.stackable !== "boolean") report.error(where, "needs stackable: true or false");
    if (entry.tool !== undefined && !ID.test(String(entry.tool))) report.error(where, `tool must be a word of lowercase letters, digits and underscores (got ${JSON.stringify(entry.tool)})`);
    if (entry.useAnim !== undefined && !ID.test(String(entry.useAnim))) report.error(where, `useAnim must be the key of an animation in characters.json (got ${JSON.stringify(entry.useAnim)})`);
    if (entry.tool !== undefined && entry.useAnim === undefined) report.error(where, `is a tool ("${entry.tool}") but has no useAnim: the hero animation played when using it`);
    if (entry.useAnim !== undefined && entry.tool === undefined) report.error(where, "has a useAnim but is not a tool: add tool, the kind of tool it is");

    if (entry.ability !== undefined && !(ABILITIES as readonly unknown[]).includes(entry.ability)) report.error(where, `ability must be ${oneOf([...ABILITIES])} (got ${JSON.stringify(entry.ability)})`);
    if (entry.heal !== undefined && !(typeof entry.heal === "number" && Number.isInteger(entry.heal) && entry.heal > 0)) report.error(where, `heal must be a whole number of half hearts above 0 (got ${JSON.stringify(entry.heal)})`);
    if (entry.hearts !== undefined && !(typeof entry.hearts === "number" && Number.isInteger(entry.hearts) && entry.hearts > 0)) report.error(where, `hearts must be a whole number above 0 (got ${JSON.stringify(entry.hearts)})`);
    if (entry.instant !== undefined && typeof entry.instant !== "boolean") report.error(where, "instant must be true or false");
    if (entry.quiet !== undefined && typeof entry.quiet !== "boolean") report.error(where, "quiet must be true or false");
    if (entry.instant === true && entry.heal === undefined) report.error(where, "is instant but does nothing when picked up: add heal");

    if (report.cleanSince(mark)) catalog[id] = entry as unknown as Item;
  });
  return { catalog, errors: report.errors };
}

/** The most of an item the hero can carry in one stack. */
export const stackLimit = (item: Item | undefined) => (item && !item.stackable ? 1 : Infinity);

/** The moves the hero has earned: the abilities of the items in his bag. */
export const abilitiesOf = (state: GameState, catalog: ItemCatalog): Set<Ability> =>
  new Set(Object.keys(state.inventory).flatMap((id) => (state.inventory[id] > 0 && catalog[id]?.ability ? [catalog[id].ability] : [])));

/** The half hearts the items in his bag add to the hero's health. */
export const extraHealth = (state: GameState, catalog: ItemCatalog): number =>
  Object.keys(state.inventory).reduce((sum, id) => sum + 2 * (catalog[id]?.hearts ?? 0) * Math.max(0, state.inventory[id]), 0);

export type InventorySlot = { id: string; name: Text; description: Text; icon: string; count: number; /** Half hearts it gives back when used. */ heal?: number };

/** What the inventory panel shows: the items in the hero's bag that the catalog knows, in catalog order. */
export function inventorySlots(state: GameState, catalog: ItemCatalog): InventorySlot[] {
  return Object.values(catalog)
    .filter((item) => (state.inventory[item.id] ?? 0) > 0)
    .map((item) => ({ id: item.id, name: item.name, description: item.description, icon: item.icon, count: state.inventory[item.id], ...(item.heal ? { heal: item.heal } : {}) }));
}

/** The items that are tools, in catalog order. */
export const toolItems = (catalog: ItemCatalog): Item[] => Object.values(catalog).filter((item) => item.tool !== undefined);

/** Every kind of tool some item provides. */
export const toolKinds = (catalog: ItemCatalog): Set<string> => new Set(toolItems(catalog).map((item) => item.tool!));
