import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MENU_ACTIONS as MENU_ACTION_TYPES } from "@/lib/menus";
import { CONDITION_KEYS, EFFECT_TYPES } from "@/lib/dialog/validate";
import { ENEMY_BEHAVIOURS } from "@/lib/enemies";
import { KEYS, MENU_ACTIONS, PAD_BUTTONS, WORLD_ACTIONS } from "@/lib/controls";
import { LAYER_MEMBERS, MAP_MEMBERS, OBJECT_CLASSES, TILE_MEMBERS, VISIBILITY_MEMBERS } from "@/lib/map-objects";
import { SORT_MODES } from "@/lib/depth";
import { NODE_TYPES } from "@/lib/dialog/types";
import { buildTiledProject } from "@/lib/tiled-project";
import { loadGameStrings } from "@/lib/strings";
import { categoryNames, readBlog } from "@/lib/blog";
import { gameDir, readContent } from "./content";
import { realBlogDir } from "../helpers";

const catalogs = {
  enemies: ["goblin", "skeleton"],
  characters: ["hero", "villager"],
  dialogs: ["elder"],
  items: ["herb"],
  maps: ["cabin", "sandbox"],
  conditions: ["met"],
  prompts: ["prompt_talk"],
  regions: ["general"],
  tools: ["digger"],
};
type PropertyType = { id: number; name: string; type: string; values?: string[]; members?: { name: string; type: string; value: unknown; propertyType?: string }[]; useAs?: string[]; drawFill?: boolean };
const types = (input = catalogs) => buildTiledProject(input).propertyTypes as PropertyType[];
const byName = (name: string, input = catalogs) => types(input).find((type) => type.name === name)!;

describe("buildTiledProject", () => {
  it("is a Tiled project: it lists the maps folder and has unique ids on its types", () => {
    const project = buildTiledProject(catalogs);
    expect(project.folders).toEqual(["maps"]);
    expect(project.compatibilityVersion).toBeGreaterThanOrEqual(1100);
    const ids = types().map((type) => type.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("makes an enum of each catalog, from the catalog, so Tiled shows a dropdown", () => {
    expect(byName("EnemyKind")).toMatchObject({ type: "enum", storageType: "string", valuesAsFlags: false, values: ["goblin", "skeleton"] });
    expect(byName("Character").values).toEqual(["hero", "villager"]);
    expect(byName("Dialog").values).toEqual(["elder"]);
    expect(byName("Item").values).toEqual(["herb"]);
    expect(byName("Map").values).toEqual(["cabin", "sandbox"]);
    expect(byName("Condition").values).toEqual(["met"]);
    expect(byName("Prompt").values).toEqual(["prompt_talk"]);
    expect(byName("Category").values).toEqual(["general"]);
    expect(byName("Tool").values).toEqual(["digger"]);
    expect(byName("SortMode").values).toEqual([...SORT_MODES]);
  });

  it("offers what the engine itself decides: the kinds of sky, and the effects that go on and on", () => {
    expect(byName("SkyMode").values).toEqual(["open", "roof", "none"]);
    expect(byName("Effect").values).toContain("fire");
    expect(byName("Effect").values).not.toContain("hit");
    expect(byName("MapInfo").members!.find((member) => member.name === "sky")).toEqual({ name: "sky", type: "string", value: "open", propertyType: "SkyMode" });
  });

  it("follows the catalogs: add an enemy and the dropdown has it", () => {
    expect(byName("EnemyKind", { ...catalogs, enemies: [...catalogs.enemies, "troll"] }).values).toContain("troll");
  });

  it("leaves out an enum with nothing in it (Tiled refuses one), and the property is then a plain text one", () => {
    const empty = { ...catalogs, conditions: [] };
    expect(types(empty).some((type) => type.name === "Condition")).toBe(false);
    const npc = byName("Npc", empty);
    expect(npc.members!.find((member) => member.name === "condition")).toEqual({ name: "condition", type: "string", value: "" });
  });

  it("has a class for every object class of the vocabulary, as an object type, with its properties and the visibility ones", () => {
    for (const def of OBJECT_CLASSES) {
      const type = byName(def.name);
      expect(type, def.name).toMatchObject({ type: "class", useAs: ["object"], color: def.color });
      expect(type.members!.map((member) => member.name), def.name).toEqual([...def.members, ...VISIBILITY_MEMBERS].map((member) => member.name));
    }
  });

  it("draws rectangles filled and points not", () => {
    expect(byName("Door").drawFill).toBe(true);
    expect(byName("Trigger").drawFill).toBe(true);
    expect(byName("Npc").drawFill).toBe(false);
  });

  it("links properties to their dropdown, and gives each the default the game uses", () => {
    const npc = byName("Npc").members!;
    expect(npc.find((member) => member.name === "look")).toEqual({ name: "look", type: "string", value: "", propertyType: "Character" });
    expect(npc.find((member) => member.name === "prompt")).toEqual({ name: "prompt", type: "string", value: "prompt_talk", propertyType: "Prompt" });
    expect(byName("EnemySpawn").members!.find((member) => member.name === "respawn")).toEqual({ name: "respawn", type: "bool", value: true });
    expect(byName("Pickup").members!.find((member) => member.name === "count")).toEqual({ name: "count", type: "int", value: 1 });
    expect(byName("Door").members!.find((member) => member.name === "map")?.propertyType).toBe("Map");
  });

  it("has classes for the map, the tile layer and a solid tile", () => {
    expect(byName("MapInfo")).toMatchObject({ useAs: ["map"] });
    expect(byName("MapInfo").members!.map((member) => member.name)).toEqual(MAP_MEMBERS.map((member) => member.name));
    expect(byName("TileLayer")).toMatchObject({ useAs: ["layer"] });
    expect(byName("TileLayer").members!.map((member) => member.name)).toEqual(LAYER_MEMBERS.map((member) => member.name));
    expect(byName("SolidTile")).toMatchObject({ useAs: ["tile"] });
    expect(byName("SolidTile").members!.map((member) => member.name)).toEqual(TILE_MEMBERS.map((member) => member.name));
  });
});

describe("content/pablo-gg-game.tiled-project", () => {
  const file = path.join(gameDir, "pablo-gg-game.tiled-project");

  it("exists", () => {
    expect(existsSync(file)).toBe(true);
  });

  it("is up to date with the catalogs: `npm run build-assets` rewrites it, and it must not change", async () => {
    const committed = JSON.parse(readFileSync(file, "utf8")) as { propertyTypes: PropertyType[] };
    const ids = (dir: string, ext: string) => readdirSync(path.join(gameDir, dir)).filter((name) => name.endsWith(ext) && name !== "index.json").map((name) => name.replace(ext, ""));
    const expected = buildTiledProject({
      enemies: (readContent("enemies.json") as { id: string }[]).map((entry) => entry.id),
      characters: (readContent("characters.json") as { characters: { id: string }[] }).characters.map((entry) => entry.id),
      dialogs: ids("dialogs", ".json"),
      items: (readContent("items.json") as { id: string }[]).map((entry) => entry.id),
      maps: ids("maps", ".tmj"),
      conditions: Object.keys(readContent("conditions.json") as object),
      prompts: Object.keys(loadGameStrings("en")).filter((key) => key.startsWith("prompt_")),
      regions: Object.keys(categoryNames(await readBlog(realBlogDir))),
      tools: (readContent("items.json") as { tool?: string }[]).flatMap((entry) => (entry.tool ? [entry.tool] : [])).filter((tool, index, all) => all.indexOf(tool) === index),
    });
    expect(committed).toEqual(JSON.parse(JSON.stringify(expected)));
  });

  it("is written the way the build writes it, so a build leaves the tree clean", () => {
    const text = readFileSync(file, "utf8");
    expect(text.endsWith("}\n")).toBe(true);
    expect(JSON.stringify(JSON.parse(text), null, 2) + "\n").toBe(text);
  });
});

// docs/GAME.md is the contract the user works from: every name in the vocabularies must be in it.
describe("docs/GAME.md documents the whole vocabulary", () => {
  const game = readFileSync(path.join(process.cwd(), "docs", "GAME.md"), "utf8");
  const mentions = (name: string) => new RegExp(`\`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\`:"<]|"${name}"`).test(game);

  it.each(OBJECT_CLASSES.map((def) => def.name))("object class %s, with each of its properties", (name) => {
    expect(game).toContain(`\`${name}\``);
    const def = OBJECT_CLASSES.find((entry) => entry.name === name)!;
    for (const member of def.members) expect(mentions(member.name), `${name}.${member.name}`).toBe(true);
  });

  it("visibility, map, layer and tile properties", () => {
    for (const member of [...VISIBILITY_MEMBERS, ...MAP_MEMBERS, ...LAYER_MEMBERS, ...TILE_MEMBERS]) expect(mentions(member.name), member.name).toBe(true);
  });

  it("every condition, effect, node type, behaviour, sort mode and menu action", () => {
    for (const name of [...CONDITION_KEYS, ...EFFECT_TYPES, ...NODE_TYPES, ...ENEMY_BEHAVIOURS, ...SORT_MODES]) expect(mentions(name), name).toBe(true);
    for (const action of new Set([...MENU_ACTION_TYPES.title, ...MENU_ACTION_TYPES.pause])) expect(mentions(action), action).toBe(true);
  });

  it("every control action, key and button", () => {
    for (const name of [...WORLD_ACTIONS, ...MENU_ACTIONS]) expect(mentions(name), name).toBe(true);
    for (const name of Object.keys(KEYS).filter((key) => key.length > 1)) expect(mentions(name), name).toBe(true);
    for (const name of Object.keys(PAD_BUTTONS)) expect(mentions(name), name).toBe(true);
  });

  it("every JSON file and folder of content", () => {
    for (const name of ["game.json", "characters.json", "enemies.json", "items.json", "conditions.json", "controls.json", "menus.json", "quests/", "dialogs/", "maps/", "pablo-gg-game.tiled-project"]) expect(game).toContain(name);
  });
});
