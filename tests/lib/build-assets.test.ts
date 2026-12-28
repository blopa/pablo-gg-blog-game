// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildGameAssets } from "@/lib/build-assets";
import { type PlacePost, placeMapId } from "@/lib/places/build";
import type { CharacterSheet } from "@/lib/sprites";
import { FRAME, characters, controls, dialog, enemy, game, item, map, menus, point, put, quest, rect, t, writeGame, writeStrip } from "./fixture-game";

let gameDir: string;
let outDir: string;

const outJson = (file: string) => JSON.parse(readFileSync(path.join(outDir, file), "utf8"));
const sheet = (id: string) => outJson(`characters/${id}.json`) as CharacterSheet;
const build = (...args: [blog?: Set<string> | null, extras?: Parameters<typeof buildGameAssets>[3]]) => buildGameAssets(gameDir, outDir, ...args);
const failure = (...args: Parameters<typeof build>) => build(...args).then(() => "", (error: Error) => error.message);

const pixel = async (file: string, x: number, y: number) => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
};

beforeEach(async () => {
  const root = mkdtempSync(path.join(tmpdir(), "game-assets-"));
  gameDir = path.join(root, "game");
  outDir = path.join(root, "out");
  mkdirSync(path.join(gameDir, "assets"), { recursive: true });
  await writeGame(gameDir);
});

afterEach(() => rmSync(path.dirname(gameDir), { recursive: true, force: true }));

describe("buildGameAssets: characters", () => {
  it("writes a sheet and a manifest for every character of characters.json, and an index of them", async () => {
    const result = await build();
    expect(result).toEqual({ characters: 3, maps: 1, dialogs: 0, items: 1, enemies: 1, quests: 0, places: 0, warnings: [] });
    expect(outJson("characters/index.json")).toEqual(["hero", "goblin", "villager"]);
    for (const id of ["hero", "goblin", "villager"]) {
      const manifest = sheet(id);
      const meta = await sharp(path.join(outDir, "characters", `${id}.png`)).metadata();
      expect(meta.width).toBe(manifest.columns * FRAME.width);
      expect(meta.height).toBe(manifest.rows * FRAME.height);
      expect(Object.keys(manifest.anims)).toEqual(["idle", "walk", "attack", "roll", "hurt", "death"]);
      expect(manifest.id).toBe(id);
    }
  });

  it("writes where the feet are, the body and the swing, all from characters.json", async () => {
    await build();
    expect(sheet("hero")).toMatchObject({ origin: { x: 0.5, y: 10 / 16 }, body: { width: 4, height: 3, offsetX: 6, offsetY: 8 }, attack: { frames: 4, frameRate: 20, strikeFrom: 1, strikeTo: 2 } });
    expect(sheet("villager").attack).toBeUndefined();
  });

  it("lays animations out one per row with the right frame counts", async () => {
    await build();
    const manifest = sheet("goblin");
    expect(manifest.columns).toBe(4);
    expect(manifest.anims.idle).toMatchObject({ start: 0, frames: 2 });
    expect(manifest.anims.walk).toMatchObject({ start: 4, frames: 3 });
    expect(manifest.anims.attack).toMatchObject({ start: 8, frames: 4, repeat: 0 });
  });

  it("draws the layers of the hero on top of each other, base first", async () => {
    await build();
    const file = path.join(outDir, "characters", "hero.png");
    // Inside the 4x4 squares of the upper layers: the last layer (blue) is on top. Elsewhere only the base (red) shows.
    expect(await pixel(file, 1, 1)).toEqual([0, 0, 255, 255]);
    expect(await pixel(file, 10, 10)).toEqual([255, 0, 0, 255]);
    expect(await pixel(file, 1, FRAME.height + 1)).toEqual([0, 0, 255, 255]);
  });

  it("adding a character in characters.json adds a sheet and needs no code", async () => {
    put(gameDir, "characters.json", { ...characters(), characters: [...characters().characters, { id: "twin", layers: [{ dir: "chars/goblin", prefix: "g_" }], anims: "basic" }] });
    await build();
    expect(outJson("characters/index.json")).toContain("twin");
    expect(existsSync(path.join(outDir, "characters", "twin.png"))).toBe(true);
  });

  it("names the character and the strip that is missing", async () => {
    rmSync(path.join(gameDir, "assets/chars/goblin/g_attack_strip4.png"));
    expect(await failure()).toMatch(/characters.json: character "goblin": Missing "attack" strip in .*goblin/);
  });

  it("fails when a strip is named for more frames than its image holds (the sprite would blink out)", async () => {
    rmSync(path.join(gameDir, "assets/chars/goblin/g_idle_strip2.png"));
    await writeStrip(path.join(gameDir, "assets/chars/goblin/g_idle_strip3.png"), 2, { r: 0, g: 255, b: 0 }, true);
    expect(await failure()).toMatch(/character "goblin": g_idle_strip3.png is \d+px wide, which is 2 frames of \d+px, but its name says 3/);
  });

  it("fails when the layers of an animation have different frame counts", async () => {
    rmSync(path.join(gameDir, "assets/chars/hair/hair_idle_strip2.png"));
    await writeStrip(path.join(gameDir, "assets/chars/hair/hair_idle_strip5.png"), 5, { r: 0, g: 255, b: 0 }, true);
    expect(await failure()).toMatch(/character "hero": the layers of "idle" have different frame counts/);
  });

  it("fails when characters.json says the attack has other frames than the strip", async () => {
    const file = characters();
    file.characters[0].attack = { frames: 9, strikeFrom: 1, strikeTo: 2 };
    put(gameDir, "characters.json", file);
    expect(await failure()).toMatch(/character "hero": attack.frames is 9 but the attack strip has 4 frames/);
  });

  it("fails without an assets folder", async () => {
    rmSync(path.join(gameDir, "assets"), { recursive: true });
    await expect(build()).rejects.toThrow("No game assets");
  });
});

describe("buildGameAssets: files and maps", () => {
  it("copies the static art and what the maps use, and nothing else from the assets folder", async () => {
    for (const dir of ["ui", "vfx", "animals", "weather"]) put(gameDir, `assets/${dir}/b.png`, "x");
    put(gameDir, "assets/reference_example_scene.png", "x");
    put(gameDir, "assets/tilesets/unused.png", "x");
    await build();
    for (const dir of ["ui", "vfx", "animals", "weather"]) expect(existsSync(path.join(outDir, dir, "b.png"))).toBe(true);
    expect(existsSync(path.join(outDir, "tilesets/land.png"))).toBe(true);
    expect(existsSync(path.join(outDir, "tilesets/unused.png"))).toBe(false);
    expect(existsSync(path.join(outDir, "reference_example_scene.png"))).toBe(false);
    expect(existsSync(path.join(outDir, "chars"))).toBe(false);
  });

  it("writes maps with their tilesets inlined and the image path rewritten to where it is served", async () => {
    await build();
    const built = outJson("maps/main.json");
    expect(built.tilesets).toHaveLength(1);
    expect(built.tilesets[0]).toMatchObject({ firstgid: 1, name: "land", image: "tilesets/land.png" });
    expect(built.tilesets[0].source).toBeUndefined();
  });

  it("writes an index of the maps, with the name and region each one declares", async () => {
    put(gameDir, "maps/other.tmj", map({ properties: [{ name: "name_en", type: "string", value: "Other" }, { name: "name_pt-br", type: "string", value: "Outro" }, { name: "region", type: "string", value: "games" }] }));
    await build(null, { categories: new Set(["games", "general"]) });
    expect(outJson("maps/index.json")).toEqual([{ id: "main" }, { id: "other", name: { en: "Other", "pt-br": "Outro" }, region: "games" }]);
  });

  it("shares a tileset image between maps: one file, one path", async () => {
    put(gameDir, "maps/other.tmj", map());
    await build();
    expect(outJson("maps/main.json").tilesets[0].image).toBe(outJson("maps/other.json").tilesets[0].image);
  });

  it("serves a tileset written inside the map, with its image relative to the map file", async () => {
    put(gameDir, "maps/embedded.tmj", map({ tilesets: [{ firstgid: 1, name: "inline", tilewidth: 16, tileheight: 16, tilecount: 4, columns: 2, image: "../assets/tilesets/land.png", imagewidth: 32, imageheight: 32 }] }));
    await build();
    expect(outJson("maps/embedded.json").tilesets[0].image).toBe("tilesets/land.png");
  });

  it("rejects a tileset whose image is missing, outside the assets, or the wrong tile size", async () => {
    put(gameDir, "maps/tilesets/land.tsj", { name: "land", tilewidth: 32, tileheight: 32, tilecount: 4, columns: 2, image: "../../assets/tilesets/nope.png", imagewidth: 32, imageheight: 32 });
    expect(await failure()).toMatch(/maps\/main.tmj: tileset "land" has 32x32 tiles; the game needs 16x16/);
    put(gameDir, "maps/tilesets/land.tsj", { name: "land", tilewidth: 16, tileheight: 16, tilecount: 4, columns: 2, image: "../../assets/tilesets/nope.png", imagewidth: 32, imageheight: 32 });
    expect(await failure()).toMatch(/maps\/main.tmj: tileset "land": the image tilesets\/nope.png does not exist in content\/assets/);
    put(gameDir, "maps/tilesets/land.tsj", { name: "land", tilewidth: 16, tileheight: 16, tilecount: 4, columns: 2, image: "../../../outside.png", imagewidth: 32, imageheight: 32 });
    expect(await failure()).toMatch(/its image must be inside content\/assets/);
  });

  it("rejects a layer with a sort mode it does not know, and a map with the wrong tile size", async () => {
    const broken = map();
    broken.layers[0] = { ...broken.layers[0], properties: [{ name: "sort", type: "string", value: "behind" }] } as never;
    broken.tilewidth = 32;
    put(gameDir, "maps/main.tmj", broken);
    const message = await failure();
    expect(message).toMatch(/maps\/main.tmj: Layer "land" has sort="behind"/);
    expect(message).toMatch(/maps\/main.tmj: tiles are 32x16; the game needs 16x16/);
  });

  it("removes what an earlier build left behind", async () => {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, "stale.txt"), "x");
    await build();
    expect(existsSync(path.join(outDir, "stale.txt"))).toBe(false);
  });

  it("writes the runtime files the game loads", async () => {
    await build();
    expect(outJson("game.json").startMap).toBe("main");
    expect(outJson("controls.json").world.attack.keys).toEqual(["Z"]);
    expect(outJson("menus.json").title).toHaveLength(2);
    expect(outJson("enemies.json").map((entry: { id: string }) => entry.id)).toEqual(["goblin"]);
    expect(outJson("conditions.json")).toEqual({});
    expect(outJson("quests.json")).toEqual([]);
  });

  it("stops before building any sheet when the data is broken", async () => {
    put(gameDir, "dialogs/elder.json", "nope");
    await expect(build()).rejects.toThrow();
    expect(existsSync(path.join(outDir, "characters"))).toBe(false);
  });
});

describe("buildGameAssets: the files the game cannot start without", () => {
  it.each(["game.json", "characters.json", "controls.json", "menus.json"])("says %s is missing", async (name) => {
    rmSync(path.join(gameDir, name));
    expect(await failure()).toContain(`${name}: this file is missing`);
  });

  it("does not need enemies, items, conditions, quests or dialogues", async () => {
    for (const name of ["enemies.json", "items.json"]) rmSync(path.join(gameDir, name));
    expect(await build()).toMatchObject({ enemies: 0, items: 0, dialogs: 0, quests: 0 });
  });

  it("lists every problem in one error, across files, each with its file", async () => {
    put(gameDir, "items.json", [item("herb", "ui/missing.png")]);
    put(gameDir, "dialogs/a.json", dialog("a", { start: "ghost" }));
    put(gameDir, "dialogs/b.json", "{ not json");
    const message = await failure();
    expect(message).toMatch(/has 3 problems/);
    expect(message).toContain('items.json: item "herb": icon "ui/missing.png" does not exist');
    expect(message).toContain("dialogs/b.json: not valid JSON");
    expect(message).toMatch(/dialogs\/a.json: dialog: start "ghost" is not a node/);
  });
});

describe("buildGameAssets: references between files", () => {
  it("fails an enemy whose character does not exist, and one whose character cannot swing or lacks an animation", async () => {
    put(gameDir, "enemies.json", [{ ...enemy("ghost"), character: "specter" }]);
    expect(await failure()).toMatch(/enemies.json: enemy "ghost": character "specter" is not in characters.json \(it has hero, goblin or villager\)/);
    put(gameDir, "enemies.json", [{ ...enemy("peasant"), character: "villager" }]);
    expect(await failure()).toMatch(/enemy "peasant": character "villager" has no attack in characters.json/);
    put(gameDir, "enemies.json", [enemy()]);
    const file = characters();
    file.animSets.basic = file.animSets.basic.filter((anim) => anim.key !== "hurt");
    put(gameDir, "characters.json", file);
    const message = await failure();
    expect(message).toMatch(/enemy "goblin": character "goblin" has no hurt animation/);
    expect(message).toMatch(/game.json: hero: character "hero" has no hurt animation/);
  });

  it("fails a hero whose character has no attack or lacks an animation", async () => {
    put(gameDir, "game.json", { ...game(), hero: { ...game().hero, character: "villager" } });
    expect(await failure()).toMatch(/game.json: hero: character "villager" has no attack in characters.json/);
  });

  it("fails a start map that does not exist", async () => {
    put(gameDir, "game.json", { ...game(), startMap: "nowhere" });
    expect(await failure()).toMatch(/game.json: startMap: "nowhere" is not a map of content\/maps \(there are main\)/);
  });

  it("fails an enemy drop and a defeat effect that name things that do not exist", async () => {
    put(gameDir, "enemies.json", [{ ...enemy(), drops: [{ item: "gold" }], onDefeat: [{ type: "start_quest", quest: "lost" }] }]);
    const message = await failure();
    expect(message).toMatch(/enemies.json: enemy "goblin" drop 1: unknown item "gold"/);
    expect(message).toMatch(/enemy "goblin" onDefeat effect 1: start_quest names the quest "lost", which content\/quests does not have/);
  });

  it("checks quests: their reward items, and that dialogues only start quests that exist", async () => {
    put(gameDir, "quests/find.json", quest("find", { reward: [{ type: "give_item", item: "gold" }] }));
    put(gameDir, "dialogs/elder.json", dialog("elder", { nodes: { hi: { type: "effect", effects: [{ type: "start_quest", quest: "missing" }, { type: "complete_quest", quest: "find" }], next: "bye" }, bye: { type: "end" } } }));
    const message = await failure();
    expect(message).toMatch(/quests\/find.json: reward effect 1: unknown item "gold"/);
    expect(message).toMatch(/dialogs\/elder.json: node "hi" effect 1: start_quest names the quest "missing"/);
    expect(message).not.toMatch(/complete_quest names/);
  });

  it("builds quests and applies the named conditions to dialogues", async () => {
    put(gameDir, "conditions.json", { met: { flag: "met" } });
    put(gameDir, "quests/find.json", quest("find", { objectives: [{ text: t("Find it"), done: { ref: "met" } }], reward: [{ type: "give_item", item: "herb" }] }));
    put(gameDir, "dialogs/elder.json", dialog("elder", { nodes: { hi: { type: "branch", cases: [{ if: { ref: "met" }, next: "bye" }], else: "bye" }, bye: { type: "end" } } }));
    const result = await build();
    expect(result).toMatchObject({ quests: 1, dialogs: 1 });
    expect(outJson("quests.json")[0].id).toBe("find");
    expect(outJson("conditions.json")).toEqual({ met: { flag: "met" } });
  });

  it("fails a condition that names a condition that does not exist, and a loop of conditions", async () => {
    put(gameDir, "conditions.json", { a: { ref: "b" }, b: { ref: "a" }, c: { ref: "zzz" } });
    const message = await failure();
    expect(message).toMatch(/conditions.json: condition "a": refers to itself in a loop: a -> b -> a/);
    expect(message).toMatch(/condition "c": ref points to the condition "zzz", which conditions.json does not have/);
  });

  it("fails controls with two actions on one key in a context", async () => {
    const file = controls();
    file.world.roll.keys = ["Z"];
    put(gameDir, "controls.json", file);
    expect(await failure()).toMatch(/controls.json: world.roll: the key Z is also bound to attack in the world context/);
  });

  it("fails a menu with an unknown action, a script that does not exist and a link off the site", async () => {
    const file = menus();
    file.pause.push({ label: "resume", action: "teleport" } as never, { label: "resume", action: "run_script:ghost" } as never, { label: "resume", action: "link://evil.example" } as never);
    put(gameDir, "menus.json", file);
    const message = await failure();
    expect(message).toMatch(/menus.json: pause item 3: "teleport" is not an action/);
    expect(message).toMatch(/pause item 4: run_script names "ghost", which content\/dialogs does not have/);
    expect(message).toMatch(/pause item 5: a link must be a path on the blog/);
  });

  it("checks the labels of menus, the help of the controls and the title against the dictionary keys it is given", async () => {
    const keys = new Set(["title", "title_new", "continue", "resume", "back", "control_attack"]);
    const labels = { en: keys, "pt-br": keys };
    const ok = await build(null, { labels });
    expect(ok.characters).toBe(3);

    const file = menus();
    file.title[0].label = "new_game_typo";
    put(gameDir, "menus.json", file);
    expect(await failure(null, { labels })).toMatch(/menus.json: title item 1: label "new_game_typo" is not a key of content\/i18n/);
    put(gameDir, "menus.json", menus());

    put(gameDir, "controls.json", { ...controls(), help: [{ label: "control_missing", actions: ["attack"] }] });
    expect(await failure(null, { labels })).toMatch(/controls.json: help line 1: "control_missing" is not a key/);
  });

  it("fails a dictionary key that one language has and the other does not", async () => {
    const labels = { en: new Set(["title", "title_new", "continue", "resume", "back", "control_attack", "extra"]), "pt-br": new Set(["title", "title_new", "continue", "resume", "back", "control_attack"]) };
    expect(await failure(null, { labels })).toMatch(/content\/i18n: the string "extra" is not in every language/);
  });
});

describe("buildGameAssets: map objects", () => {
  const withObjects = (...objects: object[]) => put(gameDir, "maps/main.tmj", map({ objects }));

  it("fails an enemy spawn of a kind that is not in enemies.json, listing the kinds", async () => {
    withObjects(point(2, "dragon", "EnemySpawn", { kind: "dragon" }));
    expect(await failure()).toMatch(/maps\/main.tmj: object "dragon" \(#2\): EnemySpawn property kind must be an enemy of enemies.json: goblin \(got "dragon"\)/);
  });

  it("checks that every NPC in a map has a dialogue and a character that can stand", async () => {
    put(gameDir, "dialogs/elder.json", dialog("elder"));
    withObjects(point(2, "a", "Npc", { npc: "elder", look: "villager" }), point(3, "b", "Npc", { npc: "smith", look: "goblin", dialog: "forge" }));
    expect(await failure()).toMatch(/maps\/main.tmj: object "b" \(#3\): Npc property dialog must be a dialogue of content\/dialogs: elder \(got "forge"\)/);
    withObjects(point(2, "a", "Npc", { npc: "elder", look: "dragon" }));
    expect(await failure()).toMatch(/Npc property look must be a character of characters.json: hero, goblin or villager \(got "dragon"\)/);
  });

  it("builds a map with NPCs, signs, triggers, pickups and chests whose references all exist", async () => {
    put(gameDir, "dialogs/elder.json", dialog("elder"));
    put(gameDir, "dialogs/script.json", { id: "script", start: "go", nodes: { go: { type: "effect", effects: [{ type: "set_flag", flag: "x" }], next: "end" }, end: { type: "end" } } });
    withObjects(
      point(2, "a", "Npc", { npc: "elder", look: "villager" }),
      point(3, "s", "Sign", { dialog: "elder" }),
      rect(4, "z", "Trigger", { script: "script" }),
      point(5, "p", "Pickup", { item: "herb" }),
      point(6, "c", "Chest", { item: "herb", script: "script" }),
      point(7, "e", "EnemySpawn", { kind: "goblin", unless_flag: "slain" }),
    );
    expect((await build()).warnings).toEqual([]);
  });

  it("fails a script (a dialogue with no speaker) that shows a line nobody says", async () => {
    put(gameDir, "dialogs/script.json", { id: "script", start: "hi", nodes: { hi: { type: "say", text: t("Hello"), next: "bye" }, bye: { type: "end" } } });
    expect(await failure()).toMatch(/dialogs\/script.json: node "hi": nobody says this/);
  });

  it("checks a map's region against the blog categories when it knows them", async () => {
    put(gameDir, "maps/main.tmj", map({ properties: [{ name: "region", type: "string", value: "cooking" }] }));
    expect(await build()).toBeTruthy();
    expect(await failure(null, { categories: new Set(["games", "coding"]) })).toMatch(/maps\/main.tmj: map properties: region must be a blog category: games or coding \(got "cooking"\)/);
  });
});

describe("buildGameAssets: doors lead somewhere", () => {
  const door = (map: string, target: string, id = 2) => rect(id, `to_${map}`, "Door", { map, target });
  const otherMap = (...objects: object[]) => put(gameDir, "maps/other.tmj", map({ objects: [point(10, "arrive", "Marker"), ...objects] }));

  it("builds two maps joined by doors both ways", async () => {
    otherMap(door("main", "back"));
    put(gameDir, "maps/main.tmj", map({ objects: [door("other", "arrive"), point(3, "back", "Marker")] }));
    expect((await build()).maps).toBe(2);
  });

  it("fails a door to a map that does not exist", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [door("castle", "gate")] }));
    expect(await failure()).toMatch(/maps\/main.tmj: object "to_castle" \(#2\): Door property map must be a map of content\/maps: main \(got "castle"\)/);
  });

  it("fails a door to an object that does not exist in the other map", async () => {
    otherMap();
    put(gameDir, "maps/main.tmj", map({ objects: [door("other", "nowhere")] }));
    expect(await failure()).toMatch(/maps\/main.tmj: object "to_other" \(#2\): Door leads to other.tmj, which has no object named "nowhere"/);
  });

  it("fails a door whose target name is used twice in the other map", async () => {
    otherMap(point(11, "arrive", "Marker"));
    put(gameDir, "maps/main.tmj", map({ objects: [door("other", "arrive")] }));
    expect(await failure()).toMatch(/Door leads to other.tmj, which has 2 objects named "arrive" \(#10, #11\)/);
  });

  it("lets a door lead to another place in its own map", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [door("main", "here"), point(3, "here", "Marker")] }));
    expect((await build()).maps).toBe(1);
  });
});

describe("buildGameAssets: the Tiled project", () => {
  const projectFile = () => path.join(gameDir, "pablo-gg-game.tiled-project");

  it("is written only when asked, with a dropdown of what the catalogs hold, and left alone when nothing changed", async () => {
    await build();
    expect(existsSync(projectFile())).toBe(false);

    await build(null, { tiledProject: true });
    const project = JSON.parse(readFileSync(projectFile(), "utf8"));
    const kinds = project.propertyTypes.find((type: { name: string }) => type.name === "EnemyKind");
    expect(kinds.values).toEqual(["goblin"]);

    const before = readFileSync(projectFile(), "utf8");
    await build(null, { tiledProject: true });
    expect(readFileSync(projectFile(), "utf8")).toBe(before);

    put(gameDir, "enemies.json", [enemy(), enemy("troll")]);
    await build(null, { tiledProject: true });
    expect(JSON.parse(readFileSync(projectFile(), "utf8")).propertyTypes.find((type: { name: string }) => type.name === "EnemyKind").values).toEqual(["goblin", "troll"]);
  });
});

describe("buildGameAssets: reachability, puzzles, places, sounds and achievements", () => {
  it("reports an unreachable object, naming the map and the object", async () => {
    const walled = map({ objects: [point(2, "lost_chest", "Chest", { item: "herb" }, 56, 8)] });
    walled.layers.splice(1, 0, {
      id: 3,
      name: "collision",
      type: "tilelayer",
      width: 4,
      height: 4,
      data: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0],
      properties: [{ name: "collision", type: "bool", value: true }],
    } as never);
    put(gameDir, "maps/main.tmj", walled);

    const result = await build();
    expect(result.warnings).toEqual([
      expect.stringMatching(/^maps\/main\.tmj: object "lost_chest" \(#2\): the player cannot get to this Chest/),
    ]);
  });

  it("fails the build for a broken puzzle, naming the map and the puzzle", async () => {
    const stone = (id: number, order: number, x: number) =>
      point(id, `stone_${id}`, "Stone", { group: "riddle", order, label_en: `W${order}`, "label_pt-br": `P${order}` }, x, 24);
    put(
      gameDir,
      "maps/main.tmj",
      map({
        objects: [
          rect(2, "riddle", "Puzzle", { kind: "order" }, 0, 0, 64, 64),
          stone(3, 1, 8),
          stone(4, 1, 24),
          stone(5, 2, 40),
        ],
      }),
    );

    const message = await failure();
    expect(message).toContain("maps/main.tmj");
    expect(message).toContain('Puzzle "riddle"');
  });

  it("grows posts into places written to maps/, maps/index.json and places.json", async () => {
    put(gameDir, "maps/tilesets/collision.tsj", {
      name: "collision",
      tilewidth: 16,
      tileheight: 16,
      tilecount: 2,
      columns: 2,
      image: "../../assets/tilesets/land.png",
      imagewidth: 32,
      imageheight: 16,
    });
    put(gameDir, "mapkit.json", {
      tilesets: [
        { id: "main", file: "tilesets/land.tsj" },
        { id: "collision", file: "tilesets/collision.tsj" },
      ],
      layers: [{ name: "land" }, { name: "collision", collision: true }],
      brushes: {
        void: { layer: "land", base: "1" },
        floor: { layer: "land", base: "2" },
      },
      cliffs: {},
      groves: {},
      lines: {},
      rooms: {},
      stamps: {},
    });
    put(gameDir, "places.json", {
      biomes: {
        cavern: {
          name: t("Cavern"),
          frame: "cave",
          ground: "floor",
          barrier: "1",
          breakables: [{ tile: "1", weight: 1 }],
          sign: "1",
          chest: "1",
          block: "1",
          scatter: [],
          features: [],
          foes: [{ kind: "goblin", weight: 1 }],
          champions: [{ kind: "goblin", weight: 1 }],
        },
      },
      categories: { "*": "cavern", coding: "cavern" },
      champions: { en: ["The {tag} Boss"], "pt-br": ["O Chefe {tag}"] },
      loot: { coin: "herb", heal: "herb" },
    });
    put(
      gameDir,
      "maps/main.tmj",
      map({
        properties: [{ name: "region", type: "string", value: "coding" }],
        objects: [point(2, "coding_whirl", "Passage", { region: "coding", slot: 0 }, 24, 24)],
      }),
    );

    const makePost = (id: string, category: string, date: string, titleEn: string): PlacePost => ({
      id,
      category,
      date,
      title: t(titleEn),
      subtitle: t(`Sub ${titleEn}`),
      tags: { en: ["code"], "pt-br": ["codigo"] },
      sections: [
        {
          title: t("Intro"),
          quote: t("A short quote with enough words for the stones."),
          words: 80,
          images: 0,
          code: null,
        },
      ],
    });
    const posts = [
      makePost("coding/first-post", "coding", "2024-03-10", "First Post"),
      makePost("games/second-post", "games", "2024-09-20", "Second Post"),
    ];
    const result = await build(null, {
      categories: new Set(["coding", "games"]),
      categoryNames: { coding: t("Coding"), games: t("Games") },
      posts,
    });

    expect(result.places).toBe(2);
    expect(result.warnings).toEqual([]);
    const firstMap = placeMapId("coding/first-post");
    const secondMap = placeMapId("games/second-post");
    expect(existsSync(path.join(outDir, "maps", `${firstMap}.json`))).toBe(true);
    expect(existsSync(path.join(outDir, "maps", `${secondMap}.json`))).toBe(true);
    expect(outJson(`maps/${firstMap}.json`).tilesets[0].source).toBeUndefined();

    const index = outJson("maps/index.json") as { id: string; region?: string }[];
    expect(index.map((entry) => entry.id)).toEqual(expect.arrayContaining(["main", secondMap, firstMap]));

    const catalog = outJson("places.json");
    expect(catalog.places.map((entry: { post: string }) => entry.post)).toEqual(["games/second-post", "coding/first-post"]);
    expect(catalog.exits).toEqual({
      coding: { map: "main", target: "coding_whirl" },
      "*": { map: "main", target: "coding_whirl" },
    });
    expect(catalog.biomes.cavern).toEqual(t("Cavern"));
    expect(catalog.categories.coding).toEqual(t("Coding"));
  });

  it("draws the world map: atlas.json and a picture per region, one pixel per tile", async () => {
    // main and north lead to each other over their edges, and hut is a house in main.
    put(gameDir, "maps/main.tmj", map({ properties: [{ name: "name_en", type: "string", value: "Main" }, { name: "name_pt-br", type: "string", value: "Principal" }], objects: [rect(2, "to_north", "Door", { map: "north", target: "start" }, 16, 0, 16, 8), rect(3, "to_hut", "Door", { map: "hut", target: "start" }, 32, 32, 16, 8)] }));
    put(gameDir, "maps/north.tmj", map({ objects: [rect(2, "to_main", "Door", { map: "main", target: "start" }, 16, 56, 16, 8)] }));
    put(gameDir, "maps/hut.tmj", map({ objects: [rect(2, "to_main", "Door", { map: "main", target: "start" }, 16, 56, 16, 8)] }));
    await build();
    const atlas = outJson("atlas.json");
    expect(atlas.rooms.map((room: { map: string; name: unknown }) => [room.map, room.name])).toEqual([["main", { en: "Main", "pt-br": "Principal" }], ["north", { en: "north", "pt-br": "north" }]]);
    expect(atlas.inside).toEqual({ hut: { room: "main", x: 2, y: 2 } });
    expect(readdirSync(path.join(outDir, "atlas")).sort()).toEqual(["main.png", "north.png"]);
    const { data, info } = await sharp(path.join(outDir, "atlas/main.png")).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([4, 4]);
    expect([...data.subarray(0, 4)]).toEqual([90, 160, 60, 255]);
  });

  it("warns when the maps do not fit on a sheet of paper", async () => {
    const back = (from: string) => map({ objects: [rect(2, "back", "Door", { map: from, target: "start" }, 16, 56, 16, 8)] });
    put(gameDir, "maps/main.tmj", map({ objects: [rect(2, "a", "Door", { map: "north", target: "start" }, 0, 0, 16, 8), rect(3, "b", "Door", { map: "attic", target: "start" }, 32, 0, 16, 8)] }));
    put(gameDir, "maps/north.tmj", back("main"));
    put(gameDir, "maps/attic.tmj", back("main"));
    expect((await build()).warnings).toContain('world map: "attic" and "north" are both north of "main" on the world map');
  });

  it("writes sounds.json and achievements.json, and fails on a bad achievement", async () => {
    await build();
    expect(outJson("sounds.json")).toEqual({});
    expect(outJson("achievements.json")).toEqual({ list: [] });

    const sounds = { swing: [{ wave: "square", from: 420, to: 180, ms: 70 }] };
    const achievements = {
      list: [{ id: "first_step", name: t("First Step"), description: t("Take a step"), icon: "ui/a.png", done: { flag: "started" } }],
    };
    put(gameDir, "sounds.json", sounds);
    put(gameDir, "achievements.json", achievements);
    await build();
    expect(outJson("sounds.json")).toEqual(sounds);
    expect(outJson("achievements.json")).toEqual(achievements);

    put(gameDir, "achievements.json", {
      list: [{ id: "broken_medal", name: t("Broken"), description: t("Missing icon"), icon: "ui/missing.png", done: { item: "gold", atLeast: 1 } }],
    });
    const message = await failure();
    expect(message).toContain('achievements.json: achievement "broken_medal"');
    expect(message).toContain('icon "ui/missing.png" does not exist');
    expect(message).toContain('unknown item "gold"');
  });
});

