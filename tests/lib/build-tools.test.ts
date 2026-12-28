// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildGameAssets } from "@/lib/build-assets";
import { characters, characterFiles, dialog, game, item, map, point, put, rect, t, writeGame, writeStrip } from "./fixture-game";

// Tools, gates, dig spots and regions, as the build checks them: every error names its file and its object.

let gameDir: string;
let outDir: string;

const categories = new Set(["general", "coding", "games"]);
const build = () => buildGameAssets(gameDir, outDir, null, { categories });
const failure = () => build().then(() => "", (error: Error) => error.message);
const outJson = (file: string) => JSON.parse(readFileSync(path.join(outDir, file), "utf8"));

const tool = (id: string, kind: string, useAnim = "dig") => ({ ...item(id), stackable: false, tool: kind, useAnim });
const region = (value: string) => [{ name: "region", type: "string", value }];
const gate = (id: number, values: Record<string, unknown> = {}, x = 16, y = 0) => rect(id, `gate${id}`, "Gate", { tool: "digger", blocked: "need", ...values }, x, y, 16, 16);
const dig = (id: number, values: Record<string, unknown> = {}) => point(id, `hole${id}`, "DigSpot", { tool: "digger", item: "herb", ...values });
const chest = (id: number, itemId: string, x = 8) => point(id, `chest${id}`, "Chest", { item: itemId }, x, 8);
const place = (id: number, name: string, values: Record<string, unknown>, x: number, y: number, width: number, height: number) => rect(id, name, "Region", { region: "coding", name_en: "Forest", "name_pt-br": "Floresta", ...values }, x, y, width, height);

beforeEach(async () => {
  const root = mkdtempSync(path.join(tmpdir(), "game-tools-"));
  gameDir = path.join(root, "game");
  outDir = path.join(root, "out");
  mkdirSync(path.join(gameDir, "assets"), { recursive: true });
  await writeGame(gameDir);
  // The hero can dig: a third animation set with a "dig" strip in each of his layers.
  for (const layer of characterFiles.hero) await writeStrip(path.join(gameDir, "assets", layer.dir, `${layer.prefix}dig_strip3.png`), 3, { r: 9, g: 9, b: 9 });
  const file = characters();
  put(gameDir, "characters.json", {
    ...file,
    animSets: { ...file.animSets, digger: [...file.animSets.basic, { key: "dig", frameRate: 12, repeat: 0 }] },
    characters: file.characters.map((entry) => (entry.id === "hero" ? { ...entry, anims: "digger" } : entry)),
  });
  put(gameDir, "items.json", [item("herb"), tool("spade", "digger")]);
  put(gameDir, "dialogs/need.json", dialog("need"));
  put(gameDir, "maps/main.tmj", map({ objects: [chest(2, "spade"), gate(3), dig(4)] }));
});

afterEach(() => rmSync(path.dirname(gameDir), { recursive: true, force: true }));

describe("tools in the build", () => {
  it("builds a game with a tool, a gate and a dig spot that all check out, and warns about nothing", async () => {
    const result = await build();
    expect(result.warnings).toEqual([]);
  });

  it("puts the tool kinds in the Tiled project so gates and dig spots get a dropdown", async () => {
    await buildGameAssets(gameDir, outDir, null, { categories, tiledProject: true });
    const project = JSON.parse(readFileSync(path.join(gameDir, "pablo-gg-game.tiled-project"), "utf8"));
    const find = (name: string) => project.propertyTypes.find((entry: { name: string }) => entry.name === name);
    expect(find("Tool").values).toEqual(["digger"]);
    expect(find("Category").values).toEqual(["general", "coding", "games"]);
    expect(find("Gate").members.find((member: { name: string }) => member.name === "tool")).toMatchObject({ propertyType: "Tool" });
    expect(find("DigSpot")).toBeTruthy();
    expect(find("Region").type).toBe("class");
  });

  it("refuses a Gate or a DigSpot whose tool no item provides, naming the file and the object", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [gate(3, { tool: "wand" }), dig(4, { tool: "wand" })] }));
    const message = await failure();
    expect(message).toContain("The game data has 2 problems:");
    expect(message).toContain('maps/main.tmj: object "gate3" (#3): Gate property tool must be a tool of items.json (an item with a tool property): digger (got "wand")');
    expect(message).toContain('maps/main.tmj: object "hole4" (#4): DigSpot property tool must be a tool of items.json (an item with a tool property): digger (got "wand")');
  });

  it("refuses a tool whose useAnim the hero's character does not have", async () => {
    put(gameDir, "items.json", [item("herb"), tool("spade", "digger", "swim")]);
    expect(await failure()).toContain('items.json: item "spade": useAnim "swim" is not an animation of the hero\'s character "hero" (it has idle, walk, attack, roll, hurt, death, dig)');
  });

  it("refuses a tool item with no useAnim, and a useAnim with no tool, in the build as in the parser", async () => {
    put(gameDir, "items.json", [item("herb"), { ...item("spade"), tool: "digger" }, { ...item("rake"), useAnim: "dig" }]);
    const message = await failure();
    expect(message).toContain('items.json: item "spade": is a tool ("digger") but has no useAnim');
    expect(message).toContain('items.json: item "rake": has a useAnim but is not a tool');
  });

  it("checks the order of the tools in game.json against the tools the items provide", async () => {
    put(gameDir, "game.json", { ...game(), tools: { order: ["digger", "wand"] } });
    expect(await failure()).toContain('game.json: tools: order: "wand" is not a tool of any item in items.json (the tools are digger)');
  });

  it("warns, and does not fail, about a tool nothing gives out", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [gate(3), dig(4)] }));
    const { warnings } = await build();
    expect(warnings).toEqual(['items.json: tool "digger" (item "spade") is never given out: no dialogue, chest, pickup, dig spot, drop or quest reward gives it']);
  });

  it("warns, and does not fail, about a softlock: the tool is only behind the gate that needs it", async () => {
    // The 4x4 map is walled off at column 1 by a gate, and the chest with the tool is on the far side.
    const wall = [0, 1, 2, 3].map((row) => ({ id: 20 + row, type: "Gate", name: `wall${row}`, x: 16, y: row * 16, width: 16, height: 16, properties: [{ name: "tool", type: "string", value: "digger" }, { name: "blocked", type: "string", value: "need" }, { name: "flag", type: "string", value: "wall" }] }));
    put(gameDir, "maps/main.tmj", map({ objects: [...wall, chest(2, "spade", 40)] }));
    const { warnings } = await build();
    expect(warnings.filter((message) => message.includes("can get stuck"))).toHaveLength(4);
    expect(warnings[0]).toMatch(/^maps\/main\.tmj: object "wall0" \(#20\): Gate needs a "digger"/);
  });

  it("warns about a Gate with no blocked script", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [chest(2, "spade"), gate(3, { blocked: "" })] }));
    expect((await build()).warnings).toEqual(['maps/main.tmj: object "gate3" (#3): Gate has no blocked script: pressing the use-tool key without a "digger" does nothing']);
  });

  it("writes each effect of game.json with its frame count and the size of one frame, read from the strip", async () => {
    await writeStrip(path.join(gameDir, "assets", "vfx", "puff_strip5.png"), 5, { r: 1, g: 2, b: 3 });
    put(gameDir, "game.json", { ...game(), tools: { order: ["digger"] }, effects: { gateOpen: { image: "vfx/puff_strip5.png", frameRate: 20 } } });
    await build();
    expect(outJson("game.json").effects).toEqual({ gateOpen: { image: "vfx/puff_strip5.png", frameRate: 20, frames: 5, frameWidth: 16, frameHeight: 16 } });
    expect(outJson("game.json").tools).toEqual({ order: ["digger"] });
  });

  it("refuses an effect whose strip is not in the assets", async () => {
    put(gameDir, "game.json", { ...game(), effects: { dig: { image: "vfx/gone_strip4.png", frameRate: 10 } } });
    expect(await failure()).toContain('game.json: effects.dig: image "vfx/gone_strip4.png" does not exist in content/assets');
  });
});

describe("regions in the build", () => {
  const giver = (id: number, npc: string, x: number, y: number, extra: Record<string, unknown> = {}) => point(id, npc, "Npc", { npc, look: "villager", giver: true, ...extra }, x, y);
  const board = (id: number, name: string, x: number, y: number, extra: Record<string, unknown> = {}) => point(id, name, "QuestBoard", { board: name, ...extra }, x, y);
  const slots = async (objects: object[]) => {
    put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [chest(2, "spade"), ...objects] }));
    put(gameDir, "quest-dialog.json", {
      speaker: t("Someone"),
      idle: { start: "a", nodes: { a: { type: "say", text: t("Hi"), next: "end" } } },
      menu: { text: t("Which?"), bye: t("Bye") },
      crier: { intro: t("News") },
      quest: { start: "offer", nodes: { offer: { type: "say", text: t("{title}"), next: "end" } } },
    });
    await build();
    return outJson("quest-slots.json") as { givers: { npc: string; region: string }[]; boards: { board: string; region: string }[] };
  };

  it("gives a giver and a board the region of the Region rectangle they stand in, and the map's region outside any", async () => {
    const result = await slots([
      place(10, "forest", {}, 0, 0, 32, 32),
      giver(11, "inside", 8, 24),
      giver(12, "outside", 56, 56),
      board(13, "inside_board", 20, 24),
      board(14, "outside_board", 60, 60),
    ]);
    expect(result.givers).toEqual([expect.objectContaining({ npc: "inside", region: "coding" }), expect.objectContaining({ npc: "outside", region: "general" })]);
    expect(result.boards).toEqual([expect.objectContaining({ board: "inside_board", region: "coding" }), expect.objectContaining({ board: "outside_board", region: "general" })]);
  });

  it("lets an object's own region win over the Region it stands in, and the smallest Region win over a bigger one", async () => {
    const result = await slots([
      place(10, "forest", { region: "coding" }, 0, 0, 64, 64),
      place(11, "arcade", { region: "games", name_en: "Arcade", "name_pt-br": "Fliperama" }, 0, 0, 32, 32),
      giver(12, "own", 8, 24, { region: "general" }),
      giver(13, "small", 8, 8),
      giver(14, "big", 48, 48),
    ]);
    const regionOf = (npc: string) => result.givers.find((entry) => entry.npc === npc)!.region;
    expect(regionOf("own")).toBe("general");
    expect(regionOf("small")).toBe("games");
    expect(regionOf("big")).toBe("coding");
  });

  it("refuses a Region whose category is not a blog category, naming the object", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [chest(2, "spade"), place(10, "swamp", { region: "swamps" }, 0, 0, 32, 32)] }));
    expect(await failure()).toContain('maps/main.tmj: object "swamp" (#10): Region property region must be a blog category: general, coding or games (got "swamps")');
  });

  it("takes the story of the Region before the map's region for the board's quests: a giver outside everything and with no map region still fails", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [chest(2, "spade"), giver(11, "lost", 56, 56)] }));
    put(gameDir, "quest-templates.json", { defeatCounter: "defeated.{enemy}", default: [] });
    expect(await failure()).toContain('Npc "lost" is a giver but has no region: set its region, a Region rectangle around it, or the map\'s region property');
  });
});
