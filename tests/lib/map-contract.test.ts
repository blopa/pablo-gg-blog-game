import { describe, expect, it } from "vitest";
import { checkMapContract, findPlace, readMapContract, readMapInfo } from "@/lib/map-contract";
import { OBJECT_CLASS_NAMES } from "@/lib/map-objects";
import { Report } from "@/lib/schema";
import type { TiledLayer, TiledObject } from "@/lib/tiled";

const object = (patch: Partial<TiledObject> & { id: number }): TiledObject => ({ name: "", x: 0, y: 0, ...patch });
const group = (...objects: TiledObject[]): TiledLayer => ({ id: 1, name: "objects", type: "objectgroup", objects });
const props = (values: Record<string, unknown>) => Object.entries(values).map(([name, value]) => ({ name, type: "string", value }));
const point = (id: number, class_: string, values: Record<string, unknown> = {}, extra: Partial<TiledObject> = {}) =>
  object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, point: true, properties: props(values), ...extra });
const area = (id: number, class_: string, values: Record<string, unknown>, x = 10, y = 20, width = 32, height = 16) =>
  object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, x, y, width, height, properties: props(values) });
const spawn = object({ id: 1, class: "Spawn", name: "start", x: 10, y: 20, point: true });
const read = (...objects: TiledObject[]) => readMapContract({ layers: [group(spawn, ...objects)] });
const errorsOf = (...objects: TiledObject[]) => checkMapContract({ layers: [group(...objects)] }, {}, "maps/x.tmj").errors;

describe("readMapContract: spawn and enemies", () => {
  it("reads the spawn and the enemy spawns", () => {
    const contract = readMapContract({
      layers: [group(object({ id: 1, name: "start", type: "Spawn", x: 10, y: 20 }), point(2, "EnemySpawn", { kind: "goblin" }, { x: 100, y: 200 }), point(3, "EnemySpawn", { kind: "skeleton" }, { x: 5, y: 6 }))],
    });
    expect(contract.spawn).toEqual({ x: 10, y: 20 });
    expect(contract.enemies.map(({ id, kind, x, y, respawn }) => ({ id, kind, x, y, respawn }))).toEqual([
      { id: 2, kind: "goblin", x: 100, y: 200, respawn: true },
      { id: 3, kind: "skeleton", x: 5, y: 6, respawn: true },
    ]);
  });

  it("takes any enemy id when no catalog is given, and only the ones of the catalog when there is one", () => {
    const layers = [group(spawn, point(2, "EnemySpawn", { kind: "dragon" }))];
    expect(readMapContract({ layers }).enemies[0].kind).toBe("dragon");
    expect(() => readMapContract({ layers }, { enemy: new Set(["goblin", "skeleton"]) })).toThrow(/must be an enemy of enemies.json: goblin or skeleton \(got "dragon"\)/);
  });

  it("reads the class from either field, new Tiled writes `class` and old Tiled `type`", () => {
    const contract = readMapContract({
      layers: [group(object({ id: 1, class: "Spawn", x: 1, y: 2 }), object({ id: 2, type: "EnemySpawn", properties: [{ name: "kind", value: "goblin" }] }))],
    });
    expect(contract.spawn).toEqual({ x: 1, y: 2 });
    expect(contract.enemies).toHaveLength(1);
  });

  it("collects objects from every object layer and ignores tile layers", () => {
    const contract = readMapContract({
      layers: [{ id: 1, name: "land", type: "tilelayer", data: [] }, group(spawn), { ...group(point(2, "EnemySpawn", { kind: "goblin" })), id: 3, name: "more" }],
    });
    expect(contract.enemies).toHaveLength(1);
  });

  it("requires exactly one spawn", () => {
    expect(() => readMapContract({ layers: [group(point(2, "EnemySpawn", { kind: "goblin" }))] })).toThrow(/no Spawn object/);
    expect(() => readMapContract({ layers: [] })).toThrow(/no Spawn object/);
    expect(() => readMapContract({ layers: [group(spawn, object({ id: 7, name: "extra", class: "Spawn" }))] })).toThrow(/more than one Spawn: object "extra" \(#7\)/);
  });

  it("rejects an enemy spawn without a kind, naming the object", () => {
    expect(errorsOf(spawn, point(2, "EnemySpawn"))).toEqual([expect.stringMatching(/^maps\/x\.tmj: object "enemyspawn2" \(#2\): EnemySpawn property kind is needed: an enemy of enemies\.json \(got nothing\)/)]);
  });

  it("reads respawn, which defaults to true", () => {
    expect(read(point(2, "EnemySpawn", { kind: "goblin", respawn: false })).enemies[0].respawn).toBe(false);
  });
});

describe("readMapContract: every object class", () => {
  it("knows the classes docs/GAME.md documents", () => {
    expect(OBJECT_CLASS_NAMES).toEqual(["Spawn", "Marker", "EnemySpawn", "Npc", "Sign", "QuestBoard", "Trigger", "Pickup", "Chest", "Gate", "DigSpot", "Region", "Door", "Passage", "Arena", "Barrier", "Breakable", "Scrap", "Puzzle", "Stone", "Block", "Plate", "Page"]);
  });

  it("rejects a class it does not know, listing the ones it does", () => {
    const errors = errorsOf(spawn, object({ id: 9, name: "oops", class: "Chair" }));
    expect(errors).toEqual([expect.stringMatching(/^maps\/x\.tmj: object "oops" \(#9\): Unknown object class "Chair"; the game knows Spawn, Marker, EnemySpawn, Npc, Sign, QuestBoard, Trigger, Pickup, Chest, Gate, DigSpot, Region, Door, Passage, Arena, Barrier, Breakable, Scrap, Puzzle, Stone, Block, Plate or Page/)]);
    expect(errorsOf(spawn, object({ id: 4, name: "blank" }))[0]).toMatch(/Unknown object class ""/);
  });

  it("rejects a property the class does not take, naming what it takes", () => {
    expect(errorsOf(spawn, point(2, "Sign", { dialog: "x", colour: "red" }))).toEqual([expect.stringMatching(/Sign has no property "colour" \(it takes dialog, text_en, text_pt-br, code, prompt, if_flag, unless_flag, condition\)/)]);
  });

  it("rejects a property of the wrong type", () => {
    const wrong = point(2, "Pickup", { item: "herb" });
    wrong.properties!.push({ name: "count", type: "string", value: "three" });
    expect(errorsOf(spawn, wrong)[0]).toMatch(/Pickup property count must be a whole number \(got "three"\)/);
    expect(errorsOf(spawn, point(3, "EnemySpawn", { kind: "goblin", respawn: "yes" }))[0]).toMatch(/respawn must be true or false/);
  });

  it("lists every problem of a map at once, each with its object", () => {
    const errors = errorsOf(spawn, point(2, "EnemySpawn"), point(3, "Sign"), object({ id: 4, name: "x", class: "Chair" }));
    expect(errors).toHaveLength(3);
    expect(errors.map((error) => /#(\d)/.exec(error)![1])).toEqual(["2", "3", "4"]);
  });

  it("reads a Sign, with the default prompt", () => {
    expect(read(point(2, "Sign", { dialog: "notice" })).signs).toMatchObject([{ id: 2, dialog: "notice", prompt: "prompt_read", x: 0, y: 0 }]);
    expect(read(point(2, "Sign", { dialog: "notice", prompt: "prompt_talk" })).signs[0].prompt).toBe("prompt_talk");
    expect(errorsOf(spawn, point(2, "Sign"))[0]).toMatch(/Sign property dialog is needed: a dialogue of content\/dialogs/);
  });

  it("reads a Trigger as a rectangle that fires once by default", () => {
    const [trigger] = read(area(2, "Trigger", { script: "zone" }, 100, 200, 16, 48)).triggers;
    expect(trigger).toMatchObject({ id: 2, script: "zone", once: true, rect: { x: 100, y: 200, width: 16, height: 48 } });
    expect(read({ ...area(3, "Trigger", { script: "zone" }), properties: [...props({ script: "zone" }), { name: "once", type: "bool", value: false }] }).triggers[0].once).toBe(false);
  });

  it("rejects a Trigger or a Door that is not a rectangle", () => {
    expect(errorsOf(spawn, point(2, "Trigger", { script: "z" }))[0]).toMatch(/Trigger must be a rectangle/);
    expect(errorsOf(spawn, point(3, "Door", { map: "a", target: "b" }))[0]).toMatch(/Door must be a rectangle/);
    expect(errorsOf(spawn, object({ id: 5, name: "t", class: "Trigger", x: 0, y: 0, width: 16, height: 16, ellipse: true, properties: props({ script: "z" }) }))[0]).toMatch(/must be a rectangle/);
  });

  it("reads a Pickup with a count of one by default, and a Chest with an item, a script or both", () => {
    expect(read(point(2, "Pickup", { item: "herb" })).pickups).toMatchObject([{ item: "herb", count: 1 }]);
    const chest = read(point(3, "Chest", { item: "hammer", script: "found" })).chests[0];
    expect(chest).toMatchObject({ item: "hammer", script: "found", count: 1, prompt: "prompt_open" });
    expect(read(point(4, "Chest", { script: "found" })).chests[0]).not.toHaveProperty("item");
    expect(errorsOf(spawn, point(5, "Chest"))[0]).toMatch(/A Chest needs an item, a script, a flag, or more than one of them/);
  });

  it("rejects a count below one", () => {
    const pickup = point(2, "Pickup", { item: "herb" });
    pickup.properties!.push({ name: "count", type: "int", value: 0 });
    expect(errorsOf(spawn, pickup)[0]).toMatch(/count must be at least 1/);
  });

  it("reads a Door as a rectangle with its map and target", () => {
    expect(read(area(2, "Door", { map: "cabin", target: "entrance" })).doors).toMatchObject([{ id: 2, map: "cabin", target: "entrance", rect: { x: 10, y: 20, width: 32, height: 16 } }]);
    expect(errorsOf(spawn, area(3, "Door", { map: "cabin" }))[0]).toMatch(/Door property target is needed/);
  });

  it("checks the map of a Door against the maps it is given", () => {
    const layers = [group(spawn, area(2, "Door", { map: "castle", target: "x" }))];
    expect(() => readMapContract({ layers }, { map: new Set(["cabin", "sandbox"]) })).toThrow(/Door property map must be a map of content\/maps: cabin or sandbox \(got "castle"\)/);
  });
});

describe("readMapContract: places a door can arrive at", () => {
  it("lists every named object with its position, and a Marker needs a name", () => {
    const contract = read(point(2, "Marker", {}, { name: "entrance", x: 40, y: 50 }), area(3, "Door", { map: "a", target: "b" }, 0, 0, 32, 16));
    expect(findPlace(contract, "entrance")).toEqual({ x: 40, y: 50 });
    expect(errorsOf(spawn, point(2, "Marker", {}, { name: "" }))[0]).toMatch(/A Marker needs a name/);
  });

  it("stands a rectangle's place at its bottom middle and a tile object's at its bottom middle too", () => {
    expect(findPlace(read(area(2, "Door", { map: "a", target: "b" }, 100, 200, 32, 16)), "door2")).toEqual({ x: 116, y: 216 });
    const chest = point(3, "Chest", { item: "herb" }, { name: "box", point: false, gid: 5, x: 64, y: 96, width: 16, height: 16 });
    expect(findPlace(read(chest), "box")).toEqual({ x: 72, y: 96 });
    expect(read(chest).chests[0].tile).toEqual({ gid: 5, width: 16, height: 16 });
  });

  it("explains an unknown name and an ambiguous one", () => {
    const contract = read(point(2, "Marker", {}, { name: "twin" }), point(3, "Marker", {}, { name: "twin" }));
    expect(findPlace(contract, "nowhere")).toBe('has no object named "nowhere"');
    expect(findPlace(contract, "twin")).toMatch(/has 2 objects named "twin" \(#2, #3\)/);
  });
});

describe("readMapContract: visibility conditions on every class", () => {
  it("reads if_flag, unless_flag and a named condition", () => {
    const [npc] = read(point(2, "Npc", { npc: "a", look: "villager", if_flag: "quest.started", unless_flag: "quest.done", condition: "met_elder" })).npcs;
    expect(npc.when).toEqual({ ifFlag: "quest.started", unlessFlag: "quest.done", condition: "met_elder" });
  });

  it("is always there with no conditions", () => {
    expect(read(point(2, "Npc", { npc: "a", look: "villager" })).npcs[0].when).toEqual({});
  });

  it("works on every class", () => {
    const withFlag = (class_: string, values: Record<string, unknown>) => point(10, class_, { ...values, if_flag: "f" });
    const contract = read(
      withFlag("EnemySpawn", { kind: "goblin" }),
      withFlag("Sign", { dialog: "d" }),
      withFlag("Pickup", { item: "herb" }),
      withFlag("Chest", { item: "herb" }),
      { ...area(11, "Trigger", { script: "s" }), properties: props({ script: "s", unless_flag: "g" }) },
      { ...area(12, "Door", { map: "m", target: "t" }), properties: props({ map: "m", target: "t", unless_flag: "g" }) },
    );
    expect(contract.enemies[0].when).toEqual({ ifFlag: "f" });
    expect(contract.signs[0].when).toEqual({ ifFlag: "f" });
    expect(contract.pickups[0].when).toEqual({ ifFlag: "f" });
    expect(contract.chests[0].when).toEqual({ ifFlag: "f" });
    expect(contract.triggers[0].when).toEqual({ unlessFlag: "g" });
    expect(contract.doors[0].when).toEqual({ unlessFlag: "g" });
  });

  it("checks the named condition against the conditions it is given", () => {
    const layers = [group(spawn, point(2, "Sign", { dialog: "d", condition: "nope" }))];
    expect(() => readMapContract({ layers }, { condition: new Set(["met_elder"]) })).toThrow(/Sign property condition must be a condition of conditions.json: met_elder \(got "nope"\)/);
  });
});

describe("readMapContract: NPCs", () => {
  const npc = (id: number, values: Record<string, unknown>, x = 0, y = 0) => point(id, "Npc", values, { name: "someone", x, y });

  it("reads the id, the look, the dialogue and the position", () => {
    const { npcs } = read(npc(2, { npc: "elder", look: "villager", dialog: "elder_talk" }, 120, 340));
    expect(npcs).toEqual([{ id: 2, name: "someone", npc: "elder", look: "villager", dialog: "elder_talk", x: 120, y: 340, prompt: "prompt_talk", when: {} }]);
  });

  it("uses the npc id as the dialogue id when none is given", () => {
    expect(read(npc(2, { npc: "elder", look: "goblin" })).npcs[0].dialog).toBe("elder");
  });

  it("reads a tint as a number, and no tint when it is empty", () => {
    expect(read(npc(2, { npc: "a", look: "villager", tint: "#ff8000" })).npcs[0].tint).toBe(0xff8000);
    expect(read(npc(2, { npc: "a", look: "villager", tint: "#AbCdEf" })).npcs[0].tint).toBe(0xabcdef);
    expect(read(npc(2, { npc: "a", look: "villager", tint: "#ffff8000" })).npcs[0].tint).toBe(0xff8000);
    expect(read(npc(2, { npc: "a", look: "villager", tint: "" })).npcs[0]).not.toHaveProperty("tint");
  });

  it("checks the look and the dialogue against the catalogs it is given", () => {
    const layers = [group(spawn, npc(2, { npc: "a", look: "dragon" }))];
    expect(() => readMapContract({ layers }, { character: new Set(["villager", "hero"]) })).toThrow(/Npc property look must be a character of characters.json: villager or hero \(got "dragon"\)/);
    const talking = [group(spawn, npc(2, { npc: "a", look: "hero", dialog: "ghost" }))];
    expect(() => readMapContract({ layers: talking }, { dialog: new Set(["elder"]) })).toThrow(/Npc property dialog must be a dialogue of content\/dialogs: elder \(got "ghost"\)/);
    const defaulted = [group(spawn, npc(2, { npc: "ghost", look: "hero" }))];
    expect(() => readMapContract({ layers: defaulted }, { dialog: new Set(["elder"]) })).toThrow(/NPC "ghost" talks with dialogue "ghost", but there is no dialogs\/ghost.json/);
  });

  it("rejects a missing or malformed npc id, naming the object", () => {
    expect(errorsOf(spawn, npc(2, { look: "villager" }))[0]).toMatch(/object "someone" \(#2\): Npc property npc is needed/);
    expect(errorsOf(spawn, npc(2, { npc: "Elder Pablo", look: "villager" }))[0]).toMatch(/Npc needs an npc property.*got "Elder Pablo"/);
  });

  it("rejects a missing look and a bad tint", () => {
    expect(errorsOf(spawn, npc(2, { npc: "a" }))[0]).toMatch(/Npc property look is needed: a character of characters.json/);
    for (const tint of ["red", "#fff", "ff8000", "#gg0000", "#ff800"]) expect(errorsOf(spawn, npc(2, { npc: "a", look: "hero", tint }))[0], tint).toMatch(/tint is ".*"; use #rrggbb/);
  });

  it("rejects two NPCs with the same id", () => {
    expect(errorsOf(spawn, npc(2, { npc: "a", look: "hero" }), npc(3, { npc: "a", look: "goblin" }))).toEqual([expect.stringMatching(/Two NPCs are called "a": object "someone" \(#3\) is the second/)]);
  });
});

describe("readMapContract: quest givers and notice boards", () => {
  const npc = (id: number, values: Record<string, unknown>) => point(id, "Npc", values, { name: `npc${id}` });
  const board = (id: number, values: Record<string, unknown>) => point(id, "QuestBoard", values, { name: `board${id}`, x: 40, y: 60 });

  it("reads a giver: how many quests it holds and its own region, only when it is a giver", () => {
    const [plain, giver, own] = read(npc(2, { npc: "a", look: "villager" }), npc(3, { npc: "b", look: "villager", giver: true }), npc(4, { npc: "c", look: "villager", giver: true, slots: 2, region: "coding" })).npcs;
    for (const key of ["giver", "crier", "slots", "region"]) expect(plain).not.toHaveProperty(key);
    expect(giver).toMatchObject({ giver: true, crier: false, slots: 3 });
    expect(giver).not.toHaveProperty("region");
    expect(own).toMatchObject({ giver: true, slots: 2, region: "coding" });
  });

  it("lets a giver have no dialogue of its own: those are its idle lines, and the template has some", () => {
    const layers = [group(spawn, npc(2, { npc: "a", look: "villager", giver: true }))];
    expect(readMapContract({ layers }, { dialog: new Set(["elder"]) }).npcs[0].dialog).toBe("");
    const own = [group(spawn, npc(2, { npc: "a", look: "villager", giver: true, dialog: "ghost" }))];
    expect(() => readMapContract({ layers: own }, { dialog: new Set(["elder"]) })).toThrow(/Npc property dialog must be a dialogue of content\/dialogs/);
    expect(readMapContract({ layers: [group(spawn, npc(2, { npc: "a", look: "villager", giver: true, dialog: "elder" }))] }, { dialog: new Set(["elder"]) }).npcs[0].dialog).toBe("elder");
  });

  it("makes a crier a giver", () => {
    expect(read(npc(2, { npc: "a", look: "villager", crier: true })).npcs[0]).toMatchObject({ giver: true, crier: true, dialog: "" });
  });

  it("holds between one and four quests: a choice has five options and one is the way out", () => {
    for (const slots of [0, 5, -1]) expect(errorsOf(spawn, npc(2, { npc: "a", look: "villager", giver: true, slots }))).toEqual([expect.stringMatching(/Npc property slots must be 1 to 4 \(got /)]);
    for (const slots of [1, 4]) expect(read(npc(2, { npc: "a", look: "villager", giver: true, slots })).npcs[0].slots).toBe(slots);
    // Not a giver: slots mean nothing and are not checked.
    expect(errorsOf(spawn, npc(2, { npc: "a", look: "villager", dialog: "", slots: 9 }))).toEqual([]);
  });

  it("checks a giver's region against the blog categories", () => {
    const layers = [group(spawn, npc(2, { npc: "a", look: "villager", giver: true, region: "pirates" }))];
    expect(() => readMapContract({ layers }, { region: new Set(["coding"]) })).toThrow(/Npc property region must be a blog category: coding \(got "pirates"\)/);
  });

  it("reads a notice board with its id, region and prompt", () => {
    const [one, two] = read(board(2, { board: "village_board" }), board(3, { board: "dev", region: "coding", prompt: "prompt_read" })).boards;
    expect(one).toMatchObject({ id: 2, board: "village_board", x: 40, y: 60, prompt: "prompt_board", when: {} });
    expect(one).not.toHaveProperty("region");
    expect(two).toMatchObject({ board: "dev", region: "coding", prompt: "prompt_read" });
  });

  it("refuses a board without an id, with a bad one, or a second with the same id", () => {
    expect(errorsOf(spawn, board(2, {}))[0]).toMatch(/object "board2" \(#2\): QuestBoard property board is needed/);
    expect(errorsOf(spawn, board(2, { board: "Village Board" }))[0]).toMatch(/QuestBoard needs a board property: its id, lowercase letters, digits and underscores/);
    expect(errorsOf(spawn, board(2, { board: "b" }), board(3, { board: "b" }))).toEqual([expect.stringMatching(/Two boards are called "b": object "board3" \(#3\) is the second/)]);
  });

  it("takes the visibility properties like every other object", () => {
    expect(read(board(2, { board: "b", if_flag: "met_elder" })).boards[0].when).toEqual({ ifFlag: "met_elder" });
  });
});

describe("map properties", () => {
  it("reads the name in both languages and the region", () => {
    const info = readMapInfo({ properties: props({ name_en: "Cabin", "name_pt-br": "Cabana", region: "general" }) });
    expect(info).toEqual({ name: { en: "Cabin", "pt-br": "Cabana" }, region: "general" });
  });

  it("has no name and no region when the map does not say", () => {
    expect(readMapInfo({})).toEqual({});
    expect(readMapContract({ layers: [group(spawn)] }).info).toEqual({});
  });

  it("says what the sky does only when it is not open, and refuses a sky it does not know", () => {
    expect(readMapInfo({ properties: props({ sky: "open" }) })).toEqual({});
    expect(readMapInfo({ properties: props({ sky: "roof" }) })).toEqual({ sky: "roof" });
    expect(readMapInfo({ properties: props({ sky: "none" }) })).toEqual({ sky: "none" });
    const report = new Report("cave.tmj");
    readMapInfo({ properties: props({ sky: "cloudy" }) }, {}, report);
    expect(report.errors).toEqual(['cave.tmj: map properties: sky must be a kind of sky: open, roof or none (got "cloudy")']);
  });

  it("wants both languages or neither, and a region that is a blog category", () => {
    const report = new Report("m.tmj");
    readMapInfo({ properties: props({ name_en: "Cabin" }) }, {}, report);
    expect(report.errors).toEqual(["m.tmj: map properties: name_en and name_pt-br go together: give both or neither"]);
    const wrong = new Report("m.tmj");
    readMapInfo({ properties: props({ region: "cooking" }) }, { region: new Set(["games", "coding"]) }, wrong);
    expect(wrong.errors[0]).toMatch(/region must be a blog category: games or coding \(got "cooking"\)/);
  });
});

describe("readMapContract: gates, dig spots and regions", () => {
  const tool = { tool: "digger" };
  const refs = { tool: new Set(["digger", "cutter"]), dialog: new Set(["need", "after"]), item: new Set(["gem"]), region: new Set(["coding", "games"]) };
  const checked = (...objects: TiledObject[]) => checkMapContract({ layers: [group(spawn, ...objects)] }, refs, "maps/x.tmj");
  const tile = (id: number, class_: string, values: Record<string, unknown>, x: number, y: number) => object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, gid: 5, x, y, width: 16, height: 16, properties: props(values) });

  it("reads a Gate drawn as a rectangle, with its tool, flag, script and blocked message", () => {
    const [gate] = read(area(2, "Gate", { ...tool, flag: "opened", script: "after", blocked: "need" }, 32, 48, 16, 32)).gates;
    expect(gate).toMatchObject({ id: 2, tool: "digger", flag: "opened", script: "after", blocked: "need", rect: { x: 32, y: 48, width: 16, height: 32 }, x: 40, y: 80 });
  });

  it("reads a Gate drawn as a tile object: its box starts a tile above Tiled's bottom edge", () => {
    const [gate] = read(tile(2, "Gate", tool, 32, 64)).gates;
    expect(gate.rect).toEqual({ x: 32, y: 48, width: 16, height: 16 });
    expect(gate.tile).toEqual({ gid: 5, width: 16, height: 16 });
    expect(gate.flag).toBeUndefined();
    expect(gate.blocked).toBeUndefined();
  });

  it("refuses a Gate that is a point, and one with no tool", () => {
    expect(errorsOf(spawn, point(2, "Gate", tool))).toEqual([expect.stringMatching(/Gate must be a rectangle or a tile object/)]);
    expect(errorsOf(spawn, area(2, "Gate", {}))).toEqual([expect.stringMatching(/gate2" \(#2\): Gate property tool is needed: a tool of items.json/)]);
  });

  it("checks a Gate's tool, script and blocked message against the catalogs, naming the file and the object", () => {
    const { errors } = checked(area(2, "Gate", { tool: "hammer", script: "nope", blocked: "gone" }));
    expect(errors).toEqual([
      'maps/x.tmj: object "gate2" (#2): Gate property tool must be a tool of items.json (an item with a tool property): digger or cutter (got "hammer")',
      'maps/x.tmj: object "gate2" (#2): Gate property script must be a dialogue of content/dialogs: need or after (got "nope")',
      'maps/x.tmj: object "gate2" (#2): Gate property blocked must be a dialogue of content/dialogs: need or after (got "gone")',
    ]);
  });

  it("reads a DigSpot, with hint off by default and a count of one", () => {
    const [spot] = read(point(2, "DigSpot", { ...tool, item: "gem" }, { x: 70, y: 90 })).digSpots;
    expect(spot).toMatchObject({ id: 2, tool: "digger", item: "gem", count: 1, hint: false, x: 70, y: 90 });
    expect(read(point(2, "DigSpot", { ...tool, script: "after", hint: true, count: 3 })).digSpots[0]).toMatchObject({ script: "after", hint: true, count: 3 });
    expect(read(point(2, "DigSpot", { ...tool, script: "after" })).digSpots[0].item).toBeUndefined();
  });

  it("refuses a DigSpot with nothing to give, a count under one, no tool or a tool nobody provides", () => {
    expect(errorsOf(spawn, point(2, "DigSpot", tool))).toEqual([expect.stringMatching(/DigSpot needs an item, a script, or both/)]);
    expect(errorsOf(spawn, point(2, "DigSpot", { ...tool, item: "gem", count: 0 }))).toEqual([expect.stringMatching(/DigSpot property count must be at least 1/)]);
    expect(errorsOf(spawn, point(2, "DigSpot", { item: "gem" }))).toEqual([expect.stringMatching(/DigSpot property tool is needed/)]);
    expect(checked(point(2, "DigSpot", { tool: "wand", item: "gem" })).errors).toEqual([expect.stringMatching(/DigSpot property tool must be a tool of items.json.*\(got "wand"\)/)]);
  });

  it("reads a Region with its category and both names", () => {
    const [region] = read(area(2, "Region", { region: "coding", name_en: "The forest", "name_pt-br": "A floresta" }, 0, 0, 160, 96)).regions;
    expect(region).toMatchObject({ id: 2, region: "coding", title: { en: "The forest", "pt-br": "A floresta" }, rect: { x: 0, y: 0, width: 160, height: 96 } });
  });

  it("refuses a Region that is not a rectangle, one that misses a name, and a category the blog does not have", () => {
    expect(errorsOf(spawn, point(2, "Region", { region: "coding", name_en: "a", "name_pt-br": "b" }))).toEqual([expect.stringMatching(/Region must be a rectangle/)]);
    expect(errorsOf(spawn, area(2, "Region", { region: "coding", name_en: "a" }))).toEqual([expect.stringMatching(/Region property name_pt-br is needed/)]);
    expect(checked(area(2, "Region", { region: "cooking", name_en: "a", "name_pt-br": "b" })).errors).toEqual([expect.stringMatching(/Region property region must be a blog category: coding or games \(got "cooking"\)/)]);
  });

  it("takes the visibility properties like every class", () => {
    expect(read(area(2, "Gate", { ...tool, if_flag: "met" })).gates[0].when).toEqual({ ifFlag: "met" });
  });
});

describe("readMapContract: drawn markers, key chests, inline signs and map metadata", () => {
  const tile = (id: number, class_: string, values: Record<string, unknown>, extra: Partial<TiledObject> = {}) =>
    object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, gid: 10, x: 32, y: 48, width: 16, height: 16, properties: props(values), ...extra });

  it("draws a Marker with an effect that goes on and on, tile or not, and refuses one that plays once", () => {
    const contract = read(point(2, "Marker", { effect: "fire", if_flag: "sky.night" }, { name: "campfire", x: 16, y: 16 }));
    expect(contract.markers).toEqual([{ id: 2, name: "campfire", x: 16, y: 16, when: { ifFlag: "sky.night" }, effect: "fire" }]);
    expect(errorsOf(spawn, point(3, "Marker", { effect: "hit" }, { name: "bang" }))[0]).toMatch(/effect must be an effect that goes on and on: .*fire.* \(got "hit"\)/);
  });

  it("puts tile Markers into markers with their name and conditions, and leaves point Markers out of markers", () => {
    const contract = read(
      point(2, "Marker", {}, { name: "arrival", x: 16, y: 16 }),
      tile(3, "Marker", { if_flag: "bridge_built", unless_flag: "burned", condition: "ready" }, { name: "bridge_tile" }),
    );
    expect(contract.markers).toEqual([
      {
        id: 3,
        name: "bridge_tile",
        x: 40,
        y: 48,
        when: { ifFlag: "bridge_built", unlessFlag: "burned", condition: "ready" },
        tile: { gid: 10, width: 16, height: 16 },
      },
    ]);
    expect(findPlace(contract, "arrival")).toEqual({ x: 16, y: 16 });
    expect(findPlace(contract, "bridge_tile")).toEqual({ x: 40, y: 48 });
    expect(errorsOf(spawn, tile(4, "Marker", {}, { name: "" }))[0]).toMatch(/A Marker needs a name/);
  });

  it("reads a Chest with a flag (key chest), a tile visual and visibility conditions", () => {
    const [keyChest] = read(tile(2, "Chest", { flag: "key.room", if_flag: "puzzle.done" }, { name: "key_box" })).chests;
    expect(keyChest).toEqual({
      id: 2,
      name: "key_box",
      x: 40,
      y: 48,
      count: 1,
      flag: "key.room",
      prompt: "prompt_open",
      when: { ifFlag: "puzzle.done" },
      tile: { gid: 10, width: 16, height: 16 },
    });
  });

  it("reads a Sign with inline text and code mode, and rejects both dialog and text or one language alone", () => {
    const [sign] = read(point(2, "Sign", { text_en: "const x = 1;", "text_pt-br": "const x = 1;", code: true })).signs;
    expect(sign).toMatchObject({ dialog: "", text: { en: "const x = 1;", "pt-br": "const x = 1;" }, code: true });
    expect(errorsOf(spawn, point(2, "Sign", { text_en: "Only English" }))[0]).toMatch(/text_en and text_pt-br go together/);
    expect(errorsOf(spawn, point(2, "Sign", { dialog: "d", text_en: "Hi", "text_pt-br": "Oi" }))[0]).toMatch(/Sign has a dialog or a text, not both/);
  });

  it("reads the post of a map grown from one", () => {
    expect(readMapInfo({ properties: props({ post: "coding/test" }) })).toEqual({ post: "coding/test" });
  });
});

describe("readMapContract: places, fights, puzzles and pages", () => {
  const grid = (id: number, class_: string, values: Record<string, unknown>, x = 16, y = 32, width = 16, height = 16) =>
    object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, x, y, width, height, properties: props(values) });
  const tile = (id: number, class_: string, values: Record<string, unknown>, x = 16, y = 32) =>
    object({ id, name: `${class_.toLowerCase()}${id}`, class: class_, gid: 7, x, y, width: 16, height: 16, properties: props(values) });

  it("reads Passages in and out, inherits the map region, and rejects bad values", () => {
    const withMapRegion = readMapContract({
      properties: props({ region: "coding" }),
      layers: [
        group(
          spawn,
          point(2, "Passage", {}),
          point(3, "Passage", { region: "games", slot: 2, prompt: "prompt_open" }),
          point(4, "Passage", { to: "@back" }),
        ),
      ],
    });
    expect(withMapRegion.passages).toMatchObject([
      { id: 2, back: false, slot: 0, prompt: "prompt_enter" },
      { id: 3, back: false, slot: 2, region: "games", prompt: "prompt_open" },
      { id: 4, back: true, slot: 0 },
    ]);
    expect(errorsOf(spawn, point(2, "Passage", {}))[0]).toMatch(/A Passage needs a region, or a map that has one/);
    expect(errorsOf(spawn, point(2, "Passage", { to: "nowhere", region: "coding" }))[0]).toMatch(/Passage property to must be "@back" or empty/);
    expect(errorsOf(spawn, point(2, "Passage", { region: "coding", slot: -1 }))[0]).toMatch(/Passage property slot must be 0 or more/);
  });

  it("reads an Arena with waves and bosses, and rejects invalid or empty arenas", () => {
    const contract = read(
      { ...area(2, "Arena", { script: "intro", won: "victory" }, 0, 0, 64, 64), name: "boss_room" },
      point(3, "EnemySpawn", { kind: "slime", arena: "boss_room", wave: 2, boss: true, level: 4, name_en: "Big Slime", "name_pt-br": "Slime Grande" }),
    );
    expect(contract.arenas).toMatchObject([{ id: 2, name: "boss_room", script: "intro", won: "victory", rect: { x: 0, y: 0, width: 64, height: 64 } }]);
    expect(contract.enemies[0]).toMatchObject({ arena: "boss_room", wave: 2, boss: true, level: 4, title: { en: "Big Slime", "pt-br": "Slime Grande" } });

    expect(errorsOf(spawn, { ...area(2, "Arena", {}), name: "empty_pit" })).toEqual([expect.stringMatching(/An Arena needs at least one EnemySpawn/)]);
    expect(errorsOf(spawn, point(2, "EnemySpawn", { kind: "slime", arena: "ghost" }))).toEqual([expect.stringMatching(/there is no Arena called "ghost"/)]);
    expect(errorsOf(spawn, { ...area(2, "Arena", {}), name: "Bad Name" }, point(3, "EnemySpawn", { kind: "slime", arena: "Bad Name" }))[0]).toMatch(/Arena needs a name/);
    expect(errorsOf(spawn, { ...area(2, "Arena", {}), name: "dup" }, { ...area(3, "Arena", {}), name: "dup" }, point(4, "EnemySpawn", { kind: "slime", arena: "dup" }))[0]).toMatch(/Two arenas are called "dup"/);
    expect(errorsOf(spawn, point(3, "EnemySpawn", { kind: "slime", wave: 0 }))[0]).toMatch(/wave must be at least 1, and level 1 to 5/);
    expect(errorsOf(spawn, point(3, "EnemySpawn", { kind: "slime", level: 6 }))[0]).toMatch(/wave must be at least 1, and level 1 to 5/);
    expect(errorsOf(spawn, point(3, "EnemySpawn", { kind: "slime", name_en: "Boss" }))[0]).toMatch(/name_en and name_pt-br go together/);
  });

  it("reads Barriers for arenas, scraps and flags, and rejects bad combinations", () => {
    const contract = read(
      { ...area(2, "Arena", {}), name: "pit" },
      point(3, "EnemySpawn", { kind: "slime", arena: "pit" }),
      point(4, "Scrap", { text_en: "Page bit", "text_pt-br": "Pedaco" }),
      area(5, "Barrier", { arena: "pit" }),
      tile(6, "Barrier", { scraps: true }),
      area(7, "Barrier", { flag: "key.a", lock: true }),
    );
    expect(contract.barriers).toMatchObject([
      { id: 5, arena: "pit" },
      { id: 6, scraps: true, tile: { gid: 7, width: 16, height: 16 } },
      { id: 7, flag: "key.a", lock: true },
    ]);

    expect(errorsOf(spawn, point(2, "Barrier", { flag: "f" }))[0]).toMatch(/Barrier must be a rectangle or a tile object/);
    expect(errorsOf(spawn, area(2, "Barrier", {}))[0]).toMatch(/A Barrier needs exactly one of arena, scraps and flag \(it has 0\)/);
    expect(errorsOf(spawn, area(2, "Barrier", { flag: "f", scraps: true }), point(3, "Scrap", { text_en: "a", "text_pt-br": "b" }))[0]).toMatch(/needs exactly one of arena, scraps and flag \(it has 2\)/);
    expect(errorsOf(spawn, area(2, "Barrier", { scraps: true, lock: true }), point(3, "Scrap", { text_en: "a", "text_pt-br": "b" }))[0]).toMatch(/Barrier property lock goes with flag/);
    expect(errorsOf(spawn, area(2, "Barrier", { scraps: true }))[0]).toMatch(/A Barrier waits for the scraps, but the map has no Scrap/);
    expect(errorsOf(spawn, area(2, "Barrier", { arena: "missing" }))[0]).toMatch(/there is no Arena called "missing"/);
  });

  it("reads Breakables and Scraps, and rejects bad shapes, counts or missing texts", () => {
    const contract = read(
      tile(2, "Breakable", { item: "coin", count: 3 }),
      area(3, "Breakable", {}),
      point(4, "Scrap", { text_en: "Note", "text_pt-br": "Nota" }),
    );
    expect(contract.breakables).toMatchObject([
      { id: 2, item: "coin", count: 3, tile: { gid: 7, width: 16, height: 16 } },
      { id: 3, count: 1 },
    ]);
    expect(contract.breakables[1]).not.toHaveProperty("item");
    expect(contract.scraps).toMatchObject([{ id: 4, text: { en: "Note", "pt-br": "Nota" } }]);

    expect(errorsOf(spawn, point(2, "Breakable", {}))[0]).toMatch(/Breakable must be a rectangle or a tile object/);
    expect(errorsOf(spawn, area(2, "Breakable", { count: 0 }))[0]).toMatch(/Breakable property count must be at least 1/);
    expect(errorsOf(spawn, point(2, "Scrap", { text_en: "Only English" }))[0]).toMatch(/Scrap property text_pt-br is needed/);
  });

  it("reads stone Puzzles (sorted by order) and blocks Puzzles (with Blocks and Plates on the grid)", () => {
    const contract = read(
      { ...area(2, "Puzzle", { kind: "order" }, 0, 0, 64, 64), name: "stones_room" },
      point(3, "Stone", { group: "stones_room", order: 2, label_en: "Two", "label_pt-br": "Dois" }),
      point(4, "Stone", { group: "stones_room", order: 1, label_en: "One", "label_pt-br": "Um", lit: true }),
      { ...area(5, "Puzzle", { kind: "blocks" }, 0, 0, 64, 64), name: "push_room" },
      tile(6, "Block", { group: "push_room" }, 16, 32),
      grid(7, "Plate", { group: "push_room" }, 32, 32),
    );
    const [stonesPuzzle, blocksPuzzle] = contract.puzzles;
    expect(stonesPuzzle.kind).toBe("order");
    expect(stonesPuzzle.stones.map((stone) => ({ id: stone.id, order: stone.order, lit: stone.lit, label: stone.label }))).toEqual([
      { id: 4, order: 1, lit: true, label: { en: "One", "pt-br": "Um" } },
      { id: 3, order: 2, lit: false, label: { en: "Two", "pt-br": "Dois" } },
    ]);
    expect(blocksPuzzle.kind).toBe("blocks");
    expect(blocksPuzzle.blocks).toMatchObject([{ id: 6, rect: { x: 16, y: 16, width: 16, height: 16 } }]);
    expect(blocksPuzzle.plates).toMatchObject([{ id: 7, rect: { x: 32, y: 32, width: 16, height: 16 } }]);
  });

  it("rejects mismatched, off-grid, incomplete or duplicate Puzzles, Stones, Blocks and Plates", () => {
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "chess" }), name: "p" })[0]).toMatch(/Puzzle property kind must be a kind of puzzle/);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "order" }), name: "p" }, { ...area(3, "Puzzle", { kind: "echo" }), name: "p" })[0]).toMatch(/Two puzzles are called "p"/);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "order" }), name: "p" }, point(3, "Stone", { group: "p", order: 1 }))[0]).toMatch(/This order puzzle needs at least two Stones/);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "blocks" }), name: "p" }, grid(3, "Plate", { group: "p" }))[0]).toMatch(/This blocks puzzle needs plates, and a block for each/);
    expect(errorsOf(spawn, point(3, "Stone", { group: "nope", order: 1 }))[0]).toMatch(/there is no Puzzle called "nope"/);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "blocks" }), name: "p" }, point(3, "Stone", { group: "p", order: 1 }), grid(4, "Block", { group: "p" }), grid(5, "Plate", { group: "p" }))[0]).toMatch(/a blocks puzzle has no stones/);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "lights" }), name: "p" }, point(3, "Stone", { group: "p", order: 1 }), point(4, "Stone", { group: "p", order: 2 }), grid(5, "Block", { group: "p" }), grid(6, "Plate", { group: "p" }))).toEqual([
      expect.stringMatching(/a lights puzzle has no blocks/),
      expect.stringMatching(/a lights puzzle has no plates/),
    ]);
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "blocks" }), name: "p" }, grid(3, "Block", { group: "p" }, 10, 16), grid(4, "Plate", { group: "p" }, 16, 16, 32, 16))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Block must be one tile, on the tile grid/),
        expect.stringMatching(/Plate must be one tile, on the tile grid/),
      ]),
    );
    expect(errorsOf(spawn, { ...area(2, "Puzzle", { kind: "order" }), name: "p" }, point(3, "Stone", { group: "p", order: 1, label_en: "Only" }), point(4, "Stone", { group: "p", order: 2 }))[0]).toMatch(/label_en and label_pt-br go together/);
  });

  it("reads a Page from its own post or the map's post, and refuses one when neither says", () => {
    expect(read(point(2, "Page", { post: "coding/my-post" })).pages).toMatchObject([{ id: 2, post: "coding/my-post" }]);
    const fromMap = readMapContract({ properties: props({ post: "games/retro" }), layers: [group(spawn, point(2, "Page", {}))] });
    expect(fromMap.pages).toMatchObject([{ id: 2, post: "games/retro" }]);
    expect(errorsOf(spawn, point(2, "Page", {}))[0]).toMatch(/Page property post is needed/);
  });
});
