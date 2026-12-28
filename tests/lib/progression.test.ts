import { describe, expect, it } from "vitest";
import type { Dialog } from "@/lib/dialog/types";
import type { EnemyCatalog } from "@/lib/enemies";
import type { ItemCatalog } from "@/lib/items";
import type { GateObject, MapContract } from "@/lib/map-contract";
import { type ProgressionInput, type WalkMap, analyzeTools, cellIndex, dialogEffects, reachableCells, strandedObjects, walkMaps } from "@/lib/progression";
import { t } from "./dialog/fixtures";

const TILE = 16;
const item = (id: string, extra: object = {}) => ({ id, name: t(id), description: t(id), icon: "ui/a.png", stackable: false, ...extra });
const items: ItemCatalog = {
  coin: item("coin"),
  saw: item("saw", { tool: "cutter", useAnim: "chop" }),
  pick: item("pick", { tool: "breaker", useAnim: "mine" }),
  spade: item("spade", { tool: "digger", useAnim: "dig" }),
};

/** A map from rows of text: "#" blocks, anything else is open ground. */
function walkMap(id: string, rows: string[], contract: Partial<MapContract> = {}): WalkMap {
  const width = rows[0].length;
  const base: MapContract = {
    spawn: { x: 8, y: 8 },
    enemies: [],
    npcs: [],
    signs: [],
    boards: [],
    triggers: [],
    pickups: [],
    chests: [],
    doors: [],
    gates: [],
    digSpots: [],
    regions: [],
    markers: [],
    passages: [],
    arenas: [],
    barriers: [],
    breakables: [],
    scraps: [],
    puzzles: [],
    pages: [],
    places: [],
    info: {},
  };
  return { id, file: `maps/${id}.tmj`, width, height: rows.length, blocked: rows.flatMap((row) => [...row].map((char) => char === "#")), contract: { ...base, ...contract } };
}

const at = (col: number, row: number) => ({ x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 });
const base = (id: number, name: string, col: number, row: number) => ({ id, name, ...at(col, row), when: {} });
const gate = (id: number, tool: string, col: number, row: number, extra: Partial<GateObject> = {}): GateObject => ({
  ...base(id, `gate${id}`, col, row),
  rect: { x: col * TILE, y: row * TILE, width: TILE, height: TILE },
  tool,
  blocked: "need",
  ...extra,
});
const chest = (id: number, col: number, row: number, item?: string, script?: string) => ({ ...base(id, `chest${id}`, col, row), count: 1, prompt: "prompt_open", ...(item ? { item } : {}), ...(script ? { script } : {}) });
const give = (id: string, ...given: string[]): Dialog => ({ id, start: "a", nodes: { a: { type: "effect", effects: given.map((item) => ({ type: "give_item" as const, item })), next: "b" }, b: { type: "end" } } });

const input = (maps: WalkMap[], extra: Partial<ProgressionInput> = {}): ProgressionInput => ({ maps, startMap: maps[0].id, items, enemies: {}, dialogs: [], quests: {}, ...extra });

describe("reachableCells", () => {
  const room = walkMap("r", ["....", ".##.", "...."]);

  it("walks up, down and sideways around what blocks, and never through it", () => {
    const seen = reachableCells(room, [0]);
    expect(seen.size).toBe(10);
    expect(seen.has(1 * 4 + 1)).toBe(false);
  });

  it("does not cut corners: two diagonal neighbours do not connect", () => {
    const diagonal = walkMap("d", [".#", "#."]);
    expect([...reachableCells(diagonal, [0])]).toEqual([0]);
  });

  it("stops at a closed gate's rectangle, however many cells it covers", () => {
    const corridor = walkMap("c", ["....."]);
    expect(reachableCells(corridor, [0], [{ x: 2 * TILE, y: 0, width: TILE * 2, height: TILE }]).size).toBe(2);
    expect(reachableCells(corridor, [0], []).size).toBe(5);
  });

  it("gives nothing from a seed that is blocked or off the map", () => {
    expect(reachableCells(room, [1 * 4 + 1]).size).toBe(0);
    expect(cellIndex(room, -1, 0)).toBe(-1);
    expect(cellIndex(room, 4 * TILE, 0)).toBe(-1);
    expect(cellIndex(room, 17, 17)).toBe(1 * 4 + 1);
  });
});

describe("dialogEffects", () => {
  it("lists the effects of every effect node", () => {
    expect(dialogEffects(give("g", "saw", "coin"))).toEqual([{ type: "give_item", item: "saw" }, { type: "give_item", item: "coin" }]);
  });
});

describe("analyzeTools", () => {
  // start | cutter gate | breaker gate | end
  const corridor = (extra: Partial<MapContract> = {}) => walkMap("main", ["........."], { spawn: at(0, 0), ...extra });

  it("gets the tools in the order the gates allow, one round each, and warns about nothing", () => {
    const map = corridor({ chests: [chest(2, 1, 0, "saw"), chest(3, 4, 0, "pick"), chest(6, 0, 0, "spade")], gates: [gate(4, "cutter", 3, 0), gate(5, "breaker", 6, 0)] });
    const result = analyzeTools(input([map]));
    expect(result.rounds).toEqual([["cutter", "digger"], ["breaker"]]);
    expect([...result.obtained]).toEqual(["cutter", "digger", "breaker"]);
    expect(result.warnings).toEqual([]);
  });

  it("warns about a softlock: the only way to a tool is behind a gate that needs it", () => {
    const map = corridor({ chests: [chest(2, 5, 0, "saw")], gates: [gate(4, "cutter", 3, 0)] });
    const { warnings, obtained } = analyzeTools(input([map]));
    expect(obtained.size).toBe(0);
    expect(warnings.filter((message) => !message.includes("never given out"))).toEqual([expect.stringMatching(/^maps\/main\.tmj: object "gate4" \(#4\): Gate needs a "cutter", but the only ways to get one are behind a gate or a dig spot that needs one too.*walking the maps from "main"/)]);
  });

  it("finds a softlock through two gates: a needs b, and b is behind a", () => {
    const map = corridor({ chests: [chest(2, 7, 0, "saw"), chest(3, 4, 0, "pick")], gates: [gate(4, "cutter", 3, 0), gate(5, "breaker", 6, 0)] });
    // the breaker is in front of the cutter gate and the cutter is behind the breaker gate: a round trip nobody can start
    const { warnings, rounds } = analyzeTools(input([map]));
    expect(rounds).toEqual([]);
    expect(warnings.filter((message) => message.includes("can get stuck"))).toHaveLength(2);
  });

  it("warns about a tool that exists but nothing gives out", () => {
    const { warnings } = analyzeTools(input([corridor({ gates: [] })]));
    expect(warnings).toEqual(
      expect.arrayContaining([
        'items.json: tool "cutter" (item "saw") is never given out: no dialogue, chest, pickup, dig spot, drop or quest reward gives it',
        expect.stringMatching(/tool "breaker" \(item "pick"\) is never given out/),
        expect.stringMatching(/tool "digger" \(item "spade"\) is never given out/),
      ]),
    );
  });

  it("does not call a gate a softlock when nothing gives its tool at all: that is the other warning", () => {
    const { warnings } = analyzeTools(input([corridor({ gates: [gate(4, "cutter", 3, 0)] })]));
    expect(warnings.some((message) => message.includes("can get stuck"))).toBe(false);
  });

  it("warns about a gate with no blocked script, naming the tool", () => {
    const map = corridor({ chests: [chest(2, 1, 0, "saw")], gates: [gate(4, "cutter", 3, 0, { blocked: undefined })] });
    expect(analyzeTools(input([map])).warnings).toEqual(expect.arrayContaining(['maps/main.tmj: object "gate4" (#4): Gate has no blocked script: pressing the use-tool key without a "cutter" does nothing']));
  });

  it("follows doors to other maps, in both directions", () => {
    const outside = walkMap("main", ["..#", "..."], {
      spawn: at(0, 0),
      doors: [{ ...base(2, "to_house", 1, 0), rect: { x: TILE, y: 0, width: TILE, height: TILE }, map: "house", target: "inside" }],
    });
    const house = walkMap("house", ["...", "..."], { spawn: at(0, 0), chests: [chest(3, 2, 1, "saw")], places: [{ name: "inside", id: 9, ...at(0, 0) }] });
    expect(analyzeTools(input([outside, house])).obtained).toEqual(new Set(["cutter"]));
  });

  it("does not reach a map no door leads to, or a door that is itself walled off", () => {
    const outside = walkMap("main", ["...."], { spawn: at(0, 0), doors: [{ ...base(2, "to_house", 3, 0), rect: { x: 3 * TILE, y: 0, width: TILE, height: TILE }, map: "house", target: "inside" }], gates: [gate(7, "cutter", 2, 0)] });
    const house = walkMap("house", ["..."], { spawn: at(0, 0), chests: [chest(3, 2, 0, "saw")], places: [{ name: "inside", id: 9, ...at(0, 0) }] });
    const island = walkMap("island", ["..."], { spawn: at(0, 0), chests: [chest(4, 1, 0, "pick")] });
    const result = analyzeTools(input([outside, house, island]));
    expect(result.obtained.size).toBe(0);
  });

  it("counts what dialogues give: an Npc's, a sign's, a trigger's, and a script of a chest", () => {
    const dialogs = [give("elder", "saw"), give("note", "pick"), give("zone", "spade"), give("open", "coin")];
    const map = walkMap("main", ["..........."], {
      spawn: at(0, 0),
      npcs: [{ ...base(2, "elder", 1, 0), npc: "elder", look: "v", dialog: "elder", prompt: "prompt_talk" }],
      signs: [{ ...base(3, "note", 3, 0), dialog: "note", prompt: "prompt_read" }],
      triggers: [{ ...base(4, "zone", 5, 0), rect: { x: 5 * TILE, y: 0, width: TILE, height: TILE }, script: "zone", once: true }],
      chests: [chest(5, 7, 0, undefined, "open")],
    });
    expect(analyzeTools(input([map], { dialogs })).obtained).toEqual(new Set(["cutter", "breaker", "digger"]));
  });

  it("counts the quests a dialogue starts or completes, and the rewards of the quests a giver or a board offers", () => {
    const reward = [{ type: "give_item" as const, item: "saw" }];
    const quests = { a: { id: "a", title: t("a"), description: t("a"), reward }, b: { id: "b", title: t("b"), description: t("b"), giver: "mira", reward: [{ type: "give_item" as const, item: "pick" }] }, c: { id: "c", title: t("c"), description: t("c"), region: "coding", reward: [{ type: "give_item" as const, item: "spade" }] } };
    const starts: Dialog = { id: "start", start: "a", nodes: { a: { type: "effect", effects: [{ type: "start_quest", quest: "a" }], next: "b" }, b: { type: "end" } } };
    const map = walkMap("main", ["........"], {
      spawn: at(0, 0),
      info: { region: "general" },
      signs: [{ ...base(2, "s", 1, 0), dialog: "start", prompt: "prompt_read" }],
      npcs: [{ ...base(3, "mira", 3, 0), npc: "mira", look: "v", dialog: "", prompt: "prompt_talk", giver: true, slots: 3 }],
      boards: [{ ...base(4, "b", 5, 0), board: "dev", region: "coding", prompt: "prompt_board" }],
    });
    expect(analyzeTools(input([map], { dialogs: [starts], quests })).obtained).toEqual(new Set(["cutter", "breaker", "digger"]));
  });

  it("counts enemy drops and what defeating an enemy does, but not a drop that never falls", () => {
    const enemies = { slime: { id: "slime", drops: [{ item: "saw" }, { item: "pick", chance: 0 }], onDefeat: [{ type: "give_item", item: "spade" }] } } as unknown as EnemyCatalog;
    const map = walkMap("main", ["........"], { spawn: at(0, 0), enemies: [{ ...base(2, "e", 2, 0), kind: "slime", respawn: true }] });
    expect(analyzeTools(input([map], { enemies })).obtained).toEqual(new Set(["cutter", "digger"]));
  });

  it("only digs a dig spot with the tool of its kind: a spot that gives a tool is a source once its own tool is in hand", () => {
    const dig = (id: number, tool: string, col: number, itemId: string) => ({ ...base(id, `dig${id}`, col, 0), tool, item: itemId, count: 1, hint: false });
    const map = corridor({ chests: [chest(2, 1, 0, "spade")], digSpots: [dig(3, "digger", 2, "saw"), dig(4, "cutter", 3, "pick")] });
    const result = analyzeTools(input([map]));
    expect(result.rounds).toEqual([["digger"], ["cutter"], ["breaker"]]);
  });

  it("warns about a dig spot whose tool is only buried behind itself", () => {
    const spot = { ...base(3, "hole", 1, 0), tool: "digger", item: "spade", count: 1, hint: false };
    const { warnings } = analyzeTools(input([corridor({ digSpots: [spot] })]));
    expect(warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^maps\/main\.tmj: object "hole" \(#3\): DigSpot needs a "digger"/)]));
  });

  it("opens a gate that shares nothing with the cell it stands in only through its tool: a shut gate is a wall", () => {
    const map = corridor({ chests: [chest(2, 7, 0, "saw")], gates: [gate(4, "cutter", 3, 0)] });
    expect(analyzeTools(input([map])).obtained.size).toBe(0);
  });

  it("does nothing when the start map is missing", () => {
    expect(analyzeTools({ ...input([corridor()]), startMap: "nowhere" }).rounds).toEqual([]);
  });
});

describe("walkMaps and strandedObjects", () => {
  const door = (id: number, name: string, col: number, row: number, map: string, target: string) => ({
    ...base(id, name, col, row),
    rect: { x: col * TILE, y: row * TILE, width: TILE, height: TILE },
    map,
    target,
  });

  // 7x3 map: open on cols 0..2, a 2-tile-thick wall on cols 3..4, and a pocket on cols 5..6.
  const walledMain = (extra: Partial<MapContract> = {}) =>
    walkMap("main", ["...##..", "...##..", "...##.."], {
      spawn: at(0, 1),
      doors: [door(2, "to_shed", 2, 1, "shed", "entry")],
      ...extra,
    });

  const shed = (extra: Partial<MapContract> = {}, rows: string[] = [".....", ".....", "....."]) =>
    walkMap("shed", rows, {
      spawn: at(0, 1),
      places: [{ name: "entry", id: 20, ...at(0, 1) }],
      doors: [door(21, "to_main", 0, 0, "main", "start")],
      ...extra,
    });

  const stonePuzzle = (id: number, stoneId: number, col: number, row: number) => ({
    ...base(id, "riddle", col, row),
    rect: { x: col * TILE, y: row * TILE, width: TILE, height: TILE },
    kind: "order" as const,
    stones: [{ ...base(stoneId, "rune", col, row), order: 1, lit: false }],
    blocks: [],
    plates: [],
  });

  it("walkMaps crosses doors between maps, stops at closed gates, and skips unreachable maps", () => {
    const gated = walkMap("main", ["......"], {
      spawn: at(0, 0),
      gates: [gate(2, "cutter", 2, 0)],
      doors: [door(3, "to_shed", 5, 0, "shed", "entry")],
    });
    const attic = walkMap("attic", ["..."], { spawn: at(0, 0) });

    const shut = walkMaps([gated, shed(), attic], "main", () => false);
    expect([...shut.keys()]).toEqual(["main"]);
    expect(shut.get("main")!.size).toBe(2);

    const open = walkMaps([gated, shed(), attic], "main", (tool) => tool === "cutter");
    expect([...open.keys()].sort()).toEqual(["main", "shed"]);
    expect(open.get("main")!.size).toBe(6);
    expect(open.get("shed")!.size).toBe(15);
    expect(open.has("attic")).toBe(false);
    expect(walkMaps([gated], "nowhere", () => true).size).toBe(0);
  });

  it("reports no problems when every object across connected maps is reachable", () => {
    const main = walkMap("main", [".....", ".....", "....."], {
      spawn: at(0, 1),
      places: [{ name: "start", id: 1, ...at(0, 1) }],
      npcs: [{ ...base(2, "guide", 1, 0), npc: "guide", look: "v", dialog: "guide", prompt: "prompt_talk" }],
      signs: [{ ...base(3, "notice", 2, 0), dialog: "notice", prompt: "prompt_read" }],
      chests: [chest(4, 3, 0, "coin")],
      digSpots: [{ ...base(5, "buried", 1, 2), tool: "digger", item: "coin", count: 1, hint: false }],
      passages: [{ ...base(6, "whirl", 2, 2), back: false, slot: 0, region: "coding", prompt: "prompt_enter" }],
      enemies: [{ ...base(7, "foe", 3, 2), kind: "slime", respawn: true }],
      puzzles: [stonePuzzle(8, 9, 4, 2)],
      doors: [door(10, "to_shed", 4, 1, "shed", "entry")],
    });
    const yard = shed({ chests: [chest(30, 3, 1, "saw")] });
    expect(strandedObjects([main, yard], "main")).toEqual([]);
  });

  const strandedCases: [string, string, Partial<MapContract>][] = [
    ["Npc", "trapped_npc", { npcs: [{ ...base(10, "trapped_npc", 5, 1), npc: "trapped_npc", look: "v", dialog: "d", prompt: "prompt_talk" }] }],
    ["Sign", "trapped_sign", { signs: [{ ...base(11, "trapped_sign", 5, 1), dialog: "d", prompt: "prompt_read" }] }],
    ["Chest", "trapped_chest", { chests: [{ ...base(12, "trapped_chest", 5, 1), count: 1, item: "coin", prompt: "prompt_open" }] }],
    ["DigSpot", "trapped_dig", { digSpots: [{ ...base(13, "trapped_dig", 5, 1), tool: "digger", item: "coin", count: 1, hint: false }] }],
    ["Passage", "trapped_whirl", { passages: [{ ...base(14, "trapped_whirl", 5, 1), back: false, slot: 0, region: "coding", prompt: "prompt_enter" }] }],
    ["EnemySpawn", "trapped_foe", { enemies: [{ ...base(15, "trapped_foe", 5, 1), kind: "slime", respawn: true }] }],
    ["Stone", "rune", { puzzles: [stonePuzzle(16, 17, 5, 1)] }],
    ["Door", "trapped_door", { doors: [door(2, "to_shed", 2, 1, "shed", "entry"), door(18, "trapped_door", 5, 1, "shed", "entry")] }],
  ];

  it.each(strandedCases)("names a %s placed behind a wall", (_kind, name, extra) => {
    const main = walledMain({ places: [{ name: "start", id: 1, ...at(0, 1) }], ...extra });
    const problems = strandedObjects([main, shed()], "main");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("maps/main.tmj");
    expect(problems[0]).toContain(`object "${name}"`);
    expect(problems[0]).toContain("cannot get to this");
  });

  // An enemy has a `kind` of its own, which once took the place of the class name.
  it("reports the class name EnemySpawn instead of the enemy kind for a stranded EnemySpawn", () => {
    const main = walledMain({
      places: [{ name: "start", id: 1, ...at(0, 1) }],
      enemies: [{ ...base(15, "trapped_foe", 5, 1), kind: "slime", respawn: true }],
    });
    expect(strandedObjects([main, shed()], "main")[0]).toContain("this EnemySpawn");
  });

  it("names a map that no door leads to", () => {
    const main = walledMain({ places: [{ name: "start", id: 1, ...at(0, 1) }] });
    const cellar = walkMap("cellar", ["..."], { spawn: at(0, 0) });
    expect(strandedObjects([main, shed(), cellar], "main")).toEqual(['maps/cellar.tmj: no door leads here from "main"']);
  });

  it("names a door whose arrival is inside something solid", () => {
    const main = walkMap("main", ["....."], {
      spawn: at(0, 0),
      places: [{ name: "start", id: 1, ...at(0, 0) }],
      doors: [door(2, "to_shed", 2, 0, "shed", "entry"), door(3, "bad_door", 4, 0, "shed", "solid_spot")],
    });
    const target = shed(
      { places: [{ name: "entry", id: 20, ...at(0, 1) }, { name: "solid_spot", id: 22, ...at(4, 0) }] },
      ["....#", ".....", "....."],
    );
    expect(strandedObjects([main, target], "main")).toEqual([
      'maps/main.tmj: object "bad_door" (#3): the hero would arrive inside something solid, at "solid_spot" in maps/shed.tmj',
    ]);
  });

  it("treats a gate whose tool the hero can get as no problem", () => {
    const gated = walkMap("main", ["..#....", "..#....", "......."], {
      spawn: at(0, 1),
      places: [{ name: "start", id: 1, ...at(0, 1) }],
      chests: [chest(2, 1, 1, "saw"), chest(3, 5, 1, "coin")],
      gates: [gate(4, "cutter", 2, 2)],
      doors: [door(5, "to_shed", 6, 1, "shed", "entry")],
    });
    const yard = shed({ chests: [chest(30, 3, 1, "coin")] });
    expect(strandedObjects([gated, yard], "main")).toEqual([]);
    const analysis = analyzeTools(input([gated, yard], { items: { coin: items.coin, saw: items.saw } }));
    expect(analysis.obtained).toEqual(new Set(["cutter"]));
    expect(analysis.warnings).toEqual([]);
  });
});
