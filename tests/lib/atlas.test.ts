import { describe, expect, it } from "vitest";
import { type AtlasMap, NO_ATLAS, ROOM_GAP, beenFlag, buildAtlas, goalSpot, knownRooms, sideOf, spotIn } from "@/lib/atlas";
import { createState, setFlag } from "@/lib/state";

const T = 16;
type Door = [map: string, x: number, y: number, width: number, height: number];
/** A map of `width` x `height` tiles. Doors, people, zones and places are given in tiles. */
const map = (id: string, width: number, height: number, doors: Door[], more: { npcs?: [string, number, number][]; arenas?: [string, number, number][]; puzzles?: [string, number, number][]; places?: [string, number, number][]; region?: string } = {}): AtlasMap => {
  const zone = ([name, x, y]: [string, number, number]) => ({ id: 1, name, x: 0, y: 0, when: {}, rect: { x: x * T, y: y * T, width: 2 * T, height: 2 * T } });
  return {
    id,
    width,
    height,
    contract: {
      doors: doors.map(([to, x, y, w, h], index) => ({ id: index + 1, name: `to_${to}`, x: 0, y: 0, when: {}, map: to, target: "x", rect: { x: x * T, y: y * T, width: w * T, height: h * T } })),
      npcs: (more.npcs ?? []).map(([npc, x, y]) => ({ npc, x: x * T, y: y * T }) as never),
      arenas: (more.arenas ?? []).map(zone),
      puzzles: (more.puzzles ?? []).map((entry) => ({ ...zone(entry), kind: "order", stones: [], blocks: [], plates: [] }) as never),
      places: (more.places ?? []).map(([name, x, y], index) => ({ id: index + 1, name, x: x * T, y: y * T })),
      info: { name: { en: id.toUpperCase(), "pt-br": `${id} (pt)` }, ...(more.region ? { region: more.region } : {}) },
    },
  };
};

// A square with a wood to the north and a beach to the east. A hut in the square, with a cellar under it.
const square = map("square", 20, 12, [["wood", 9, 0, 2, 1], ["beach", 19, 5, 1, 2], ["hut", 4, 3, 1, 1]], { npcs: [["baker", 6, 6], ["twin", 1, 1]], puzzles: [["bells", 10, 4]], region: "general", places: [["whirl", 12, 9]] });
const wood = map("wood", 16, 10, [["square", 7, 9, 2, 1]], { npcs: [["twin", 2, 2]], region: "games" });
const beach = map("beach", 14, 18, [["square", 0, 8, 1, 2]]);
const hut = map("hut", 8, 8, [["square", 4, 7, 1, 1], ["cellar", 2, 1, 1, 1]], { npcs: [["cook", 3, 3]] });
const cellar = map("cellar", 8, 20, [["hut", 4, 0, 1, 1]], { arenas: [["boss", 2, 10]] });
const world = [square, wood, beach, hut, cellar];
const { atlas, problems } = buildAtlas(world, "square", { general: { map: "square", target: "whirl" }, "*": { map: "square", target: "whirl" }, lost: { map: "square", target: "nowhere" } });
const room = (id: string) => atlas.rooms.find((entry) => entry.map === id)!;

describe("sideOf", () => {
  it.each([
    ["north", [5, 0, 2, 1]],
    ["south", [5, 11, 2, 1]],
    ["west", [0, 5, 1, 2]],
    ["east", [19, 5, 1, 2]],
    [null, [4, 3, 1, 1]],
  ] as const)("%s", (side, [x, y, width, height]) => {
    expect(sideOf({ rect: { x: x * T, y: y * T, width: width * T, height: height * T } }, { width: 20, height: 12 })).toBe(side);
  });
});

describe("buildAtlas", () => {
  it("lays the maps out by the edges their doors are on, with a gap between them, each in the middle of its cell", () => {
    expect(problems).toEqual([]);
    expect(atlas.rooms.map((entry) => entry.map).sort()).toEqual(["beach", "square", "wood"]);
    expect(atlas).toMatchObject({ width: 20 + ROOM_GAP + 14, height: 10 + ROOM_GAP + 18 });
    expect(room("wood")).toMatchObject({ x: 2, y: 0, width: 16, height: 10, region: "games", name: { en: "WOOD" } });
    expect(room("square")).toMatchObject({ x: 0, y: 10 + ROOM_GAP + 3 });
    expect(room("beach")).toMatchObject({ x: 20 + ROOM_GAP, y: 10 + ROOM_GAP });
  });

  it("draws one road per pair of neighbours, from door to door, with square corners", () => {
    expect(atlas.roads.map((road) => road.between)).toEqual([["square", "beach"], ["wood", "square"]]);
    for (const { path, between: [a, b] } of atlas.roads) {
      for (const [index, [x, y]] of path.entries()) if (index > 0) expect(x === path[index - 1][0] || y === path[index - 1][1]).toBe(true);
      const inside = ([x, y]: [number, number], { x: left, y: top, width, height }: ReturnType<typeof room>) => x >= left && x <= left + width && y >= top && y <= top + height;
      expect(inside(path[0], room(a))).toBe(true);
      expect(inside(path.at(-1)!, room(b))).toBe(true);
    }
  });

  it("puts a house, and the cellar under it, at the door of the house", () => {
    expect(atlas.inside).toEqual({ hut: { room: "square", x: 4, y: 3 }, cellar: { room: "square", x: 4, y: 3 } });
  });

  it("knows where people, puzzles, fights and the ways to the posts are, wherever they are", () => {
    expect(atlas.people).toEqual({ baker: { room: "square", x: 6, y: 6 }, cook: { room: "square", x: 4, y: 3 } });
    expect(atlas.marks).toEqual({ "puzzle.square.bells": { room: "square", x: 11, y: 5 }, "arena.cellar.boss": { room: "square", x: 4, y: 3 } });
    expect(atlas.passages).toEqual({ general: { room: "square", x: 12, y: 9 }, "*": { room: "square", x: 12, y: 9 } });
  });

  it("says so when the doors contradict each other", () => {
    const second = map("cave", 16, 10, [["square", 7, 9, 2, 1]]);
    const crowded = { ...square, contract: { ...square.contract, doors: [...square.contract.doors, map("x", 20, 12, [["cave", 14, 0, 2, 1]]).contract.doors[0]] } };
    expect(buildAtlas([crowded, wood, second], "square").problems).toEqual(['"cave" and "wood" are both north of "square" on the world map']);

    // wood is north of the square, and the beach (east of the square) says wood is east of it.
    const wrong = [square, map("wood", 16, 10, [["square", 7, 9, 2, 1], ["beach", 0, 4, 1, 2]]), map("beach", 14, 18, [["square", 0, 8, 1, 2], ["wood", 13, 8, 1, 2]]), hut, cellar];
    expect(buildAtlas(wrong, "square").problems.join()).toMatch(/leads to "(wood|beach)", which other roads put somewhere else/);
  });

  it("starts at the first road when the game starts in a house, and takes a game of one map", () => {
    expect(buildAtlas(world, "hut").atlas.rooms).toHaveLength(3);
    expect(buildAtlas([hut], "hut").atlas.rooms.map((entry) => entry.map)).toEqual(["hut"]);
    expect(buildAtlas([], "nowhere").atlas).toEqual(NO_ATLAS);
  });
});

describe("knownRooms", () => {
  const seen = (state = createState(), here?: string) => Object.fromEntries(knownRooms(atlas, state, here).map((entry) => [entry.map, entry.seen]));

  it("shows where he has been, the shape of what is next to it, and nothing else", () => {
    expect(seen()).toEqual({});
    expect(seen(setFlag(createState(), beenFlag("wood")))).toEqual({ wood: "been", square: "near" });
    expect(seen(setFlag(createState(), beenFlag("square")))).toEqual({ square: "been", wood: "near", beach: "near" });
  });

  it("always knows the room he is in", () => {
    expect(seen(createState(), "beach")).toEqual({ beach: "been", square: "near" });
  });
});

describe("spotIn and goalSpot", () => {
  it("finds a tile of a room, and the door of a house", () => {
    expect(spotIn(atlas, "wood", { x: 3, y: 4 })).toEqual({ room: "wood", x: 3, y: 4 });
    expect(spotIn(atlas, "cellar", { x: 3, y: 4 })).toEqual({ room: "square", x: 4, y: 3 });
    expect(spotIn(atlas, "post_tips_x", { x: 3, y: 4 })).toBeNull();
  });

  it("reads where a goal is from its condition", () => {
    expect(goalSpot(atlas, { flag: "arena.cellar.boss" })).toEqual({ room: "square", x: 4, y: 3 });
    expect(goalSpot(atlas, { flag: "puzzle.square.bells" })).toEqual({ room: "square", x: 11, y: 5 });
    expect(goalSpot(atlas, { flag: "trade.baker" })).toEqual({ room: "square", x: 6, y: 6 });
    expect(goalSpot(atlas, { flag: "post.general/hello" })).toEqual({ room: "square", x: 12, y: 9 });
    expect(goalSpot(atlas, { flag: "post.tips/hello" })).toEqual({ room: "square", x: 12, y: 9 });
    expect(goalSpot(atlas, { pages: 2, in: "general" })).toEqual({ room: "square", x: 12, y: 9 });
    expect(goalSpot(atlas, { and: [{ pages: 3 }, { flag: "spoke.cook" }] })).toEqual({ room: "square", x: 4, y: 3 });
    expect(goalSpot(atlas, { or: [{ flag: "spoke.cook" }] })).toEqual({ room: "square", x: 4, y: 3 });
  });

  it("does not make one up: a goal that is everywhere, somebody who lives in two maps", () => {
    for (const goal of [{ pages: 8 }, { flag: "story.end" }, { flag: "spoke.twin" }, { counter: "stat.x", atLeast: 1 }, { pages: 1, in: "tips" }, { and: [] }]) expect(goalSpot(atlas, goal)).toBeNull();
  });
});
