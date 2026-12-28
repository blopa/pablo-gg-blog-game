import { TILE } from "./config";
import type { Condition } from "./dialog/types";
import { type DoorObject, type MapContract, findPlace } from "./map-contract";
import type { Exit } from "./places/index";
import { type GameState, hasFlag } from "./state";
import type { Text } from "./text";

// The world map, worked out from the maps themselves: nobody draws it. Two maps are neighbours when a door on
// the edge of one leads to a door on the opposite edge of the other. Those are the rooms of the atlas, laid
// out on a grid. Every other map (a house, a cellar) is inside the room its door is in. Everything here is in
// tiles, and one tile is one pixel of the drawn map (minimap.ts), so the map has pixels like the rest of the game.

/** A place on the atlas: a room, and the tile in it. */
export type Spot = { room: string; x: number; y: number };

export type AtlasRoom = {
  map: string;
  name: Text;
  region?: string;
  /** Where its picture goes on the sheet, and how big it is. */
  x: number;
  y: number;
  width: number;
  height: number;
};

/** A road between two rooms: the corners of the line, on the sheet. */
export type AtlasRoad = { between: [string, string]; path: [number, number][] };

export type Atlas = {
  width: number;
  height: number;
  rooms: AtlasRoom[];
  roads: AtlasRoad[];
  /** Maps that are not rooms: the door that leads to them. */
  inside: Record<string, Spot>;
  /** Where everybody lives, by Npc id. One who is in two maps is left out. */
  people: Record<string, Spot>;
  /** What a flag is about: the fights and puzzles, by the flag that says they are done. */
  marks: Record<string, Spot>;
  /** Where the places of the posts of a category start. "*" is for the rest. */
  passages: Record<string, Spot>;
};

export const NO_ATLAS: Atlas = { width: 0, height: 0, rooms: [], roads: [], inside: {}, people: {}, marks: {}, passages: {} };

/** Tiles between two rooms. */
export const ROOM_GAP = 6;

type Side = "north" | "south" | "west" | "east";
const OPPOSITE: Record<Side, Side> = { north: "south", south: "north", west: "east", east: "west" };
const STEP: Record<Side, [number, number]> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };

/** Width and height in tiles. */
export type AtlasMap = { id: string; width: number; height: number; contract: Pick<MapContract, "doors" | "npcs" | "arenas" | "puzzles" | "places" | "info"> };

/** The edge of the map a door is on, or null for one in the middle (a house). */
export function sideOf(door: Pick<DoorObject, "rect">, map: Pick<AtlasMap, "width" | "height">): Side | null {
  const { x, y, width, height } = door.rect;
  if (y <= 0) return "north";
  if (x <= 0) return "west";
  if (y + height >= map.height * TILE) return "south";
  if (x + width >= map.width * TILE) return "east";
  return null;
}

const tile = (px: number) => Math.floor(px / TILE);
const middle = ({ rect }: Pick<DoorObject, "rect">) => ({ x: tile(rect.x + rect.width / 2), y: tile(rect.y + rect.height / 2) });

type Road = { from: string; to: string; side: Side; out: { x: number; y: number }; in: { x: number; y: number } };

function findRoads(maps: ReadonlyMap<string, AtlasMap>): Road[] {
  const roads: Road[] = [];
  for (const map of maps.values()) {
    for (const door of map.contract.doors) {
      const side = sideOf(door, map);
      const other = maps.get(door.map);
      if (!side || !other) continue;
      const back = other.contract.doors.find((entry) => entry.map === map.id && sideOf(entry, other) === OPPOSITE[side]);
      if (back) roads.push({ from: map.id, to: other.id, side, out: middle(door), in: middle(back) });
    }
  }
  return roads;
}

const sum = (list: readonly number[]) => list.reduce((total, value) => total + value, 0);

/**
 * Builds the atlas of the hand-made maps, from `startMap` outwards. `problems` lists the maps whose doors
 * contradict each other (two maps in one spot of the grid, or a road that comes out somewhere else): the
 * world would not fit on a sheet of paper.
 */
export function buildAtlas(list: readonly AtlasMap[], startMap: string, exits: Readonly<Record<string, Exit>> = {}): { atlas: Atlas; problems: string[] } {
  const maps = new Map(list.map((map) => [map.id, map]));
  const roads = findRoads(maps);
  const problems: string[] = [];
  const first = roads.some((road) => road.from === startMap) ? startMap : roads[0]?.from ?? (maps.has(startMap) ? startMap : undefined);
  if (first === undefined) return { atlas: NO_ATLAS, problems };

  // The grid: walk the roads.
  const cells = new Map<string, [number, number]>([[first, [0, 0]]]);
  const taken = new Map<string, string>([["0,0", first]]);
  for (const from of cells.keys()) {
    const [column, row] = cells.get(from)!;
    for (const road of roads) {
      if (road.from !== from) continue;
      const cell: [number, number] = [column + STEP[road.side][0], row + STEP[road.side][1]];
      const known = cells.get(road.to);
      if (known) {
        if (known[0] !== cell[0] || known[1] !== cell[1]) problems.push(`the road ${road.side} of "${from}" leads to "${road.to}", which other roads put somewhere else`);
        continue;
      }
      const other = taken.get(cell.join());
      if (other) {
        problems.push(`"${road.to}" and "${other}" are both ${road.side} of "${from}" on the world map`);
        continue;
      }
      cells.set(road.to, cell);
      taken.set(cell.join(), road.to);
    }
  }

  // The sheet: every column as wide as its widest room, every row as high as its highest.
  const columns = [...new Set([...cells.values()].map(([column]) => column))].sort((a, b) => a - b);
  const rows = [...new Set([...cells.values()].map(([, row]) => row))].sort((a, b) => a - b);
  const widest = columns.map((column) => Math.max(...[...cells].filter(([, cell]) => cell[0] === column).map(([id]) => maps.get(id)!.width)));
  const highest = rows.map((row) => Math.max(...[...cells].filter(([, cell]) => cell[1] === row).map(([id]) => maps.get(id)!.height)));
  const rooms = [...cells].map(([id, [column, row]]): AtlasRoom => {
    const { width, height, contract } = maps.get(id)!;
    const [atX, atY] = [columns.indexOf(column), rows.indexOf(row)];
    return {
      map: id,
      name: contract.info.name ?? { en: id, "pt-br": id },
      ...(contract.info.region ? { region: contract.info.region } : {}),
      x: sum(widest.slice(0, atX)) + atX * ROOM_GAP + Math.floor((widest[atX] - width) / 2),
      y: sum(highest.slice(0, atY)) + atY * ROOM_GAP + Math.floor((highest[atY] - height) / 2),
      width,
      height,
    };
  });
  const roomOf = new Map(rooms.map((room) => [room.map, room]));

  const lines = roads
    .filter((road) => (road.side === "east" || road.side === "south") && roomOf.has(road.from) && roomOf.has(road.to))
    .map((road): AtlasRoad => {
      const [a, b] = [roomOf.get(road.from)!, roomOf.get(road.to)!];
      const [start, end]: [number, number][] = [
        [a.x + road.out.x, a.y + road.out.y],
        [b.x + road.in.x, b.y + road.in.y],
      ];
      const half = road.side === "east" ? Math.round((a.x + a.width + b.x) / 2) : Math.round((a.y + a.height + b.y) / 2);
      const corners: [number, number][] = road.side === "east" ? [[half, start[1]], [half, end[1]]] : [[start[0], half], [end[0], half]];
      return { between: [road.from, road.to], path: [start, ...corners, end] };
    });

  // Everything else is behind a door of a room, or behind a door behind it.
  const inside: Record<string, Spot> = {};
  const queue = rooms.map((room) => room.map);
  for (const id of queue) {
    const map = maps.get(id)!;
    for (const door of map.contract.doors) {
      if (roomOf.has(door.map) || inside[door.map] || !maps.has(door.map)) continue;
      inside[door.map] = roomOf.has(id) ? { room: id, ...middle(door) } : inside[id];
      queue.push(door.map);
    }
  }
  const spot = (map: string, at: { x: number; y: number }): Spot | undefined => (roomOf.has(map) ? { room: map, x: tile(at.x), y: tile(at.y) } : inside[map]);

  const people: Record<string, Spot> = {};
  const marks: Record<string, Spot> = {};
  const passages: Record<string, Spot> = {};
  const homes = new Map<string, number>();
  for (const { contract } of list) for (const { npc } of contract.npcs) homes.set(npc, (homes.get(npc) ?? 0) + 1);
  for (const { id, contract } of list) {
    for (const npc of contract.npcs) {
      const at = spot(id, npc);
      if (at && homes.get(npc.npc) === 1) people[npc.npc] = at;
    }
    for (const [kind, zones] of [["arena", contract.arenas], ["puzzle", contract.puzzles]] as const) {
      for (const { name, rect } of zones) {
        const at = spot(id, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
        if (at && name) marks[`${kind}.${id}.${name}`] = at;
      }
    }
  }
  for (const [region, exit] of Object.entries(exits)) {
    const map = maps.get(exit.map);
    const place = map && findPlace(map.contract, exit.target);
    const at = place && typeof place !== "string" ? spot(exit.map, place) : undefined;
    if (at) passages[region] = at;
  }

  return {
    atlas: { width: sum(widest) + ROOM_GAP * (columns.length - 1), height: sum(highest) + ROOM_GAP * (rows.length - 1), rooms, roads: lines, inside, people, marks, passages },
    problems,
  };
}

/** The flag that says the hero has been in a map. */
export const beenFlag = (map: string) => `been.${map}`;

export type RoomView = AtlasRoom & {
  /** "been": drawn with its name. "near": a road from somewhere he has been leads there, so only its shape. */
  seen: "been" | "near";
};

/** What the player knows of the world: where he has been, and what is next to it. */
export function knownRooms(atlas: Atlas, state: GameState, here?: string): RoomView[] {
  const been = (map: string) => map === here || hasFlag(state, beenFlag(map));
  return atlas.rooms.flatMap((room): RoomView[] => {
    if (been(room.map)) return [{ ...room, seen: "been" }];
    const near = atlas.roads.some(({ between: [a, b] }) => (a === room.map && been(b)) || (b === room.map && been(a)));
    return near ? [{ ...room, seen: "near" }] : [];
  });
}

/** Where something is on the atlas: a tile of a room, or of the room whose door leads to the map. */
export function spotIn(atlas: Atlas, map: string, at: { x: number; y: number }): Spot | null {
  if (atlas.rooms.some((room) => room.map === map)) return { room: map, ...at };
  return atlas.inside[map] ?? null;
}

/**
 * Where a goal is, read from its condition: the fight or the puzzle its flag is about, the person its flag
 * ends with ("trade.<npc>"), the way to a post's place. Null for a goal that is everywhere (find 8 pages).
 */
export function goalSpot(atlas: Atlas, goal: Condition): Spot | null {
  if ("flag" in goal) {
    const { flag } = goal;
    if (atlas.marks[flag]) return atlas.marks[flag];
    if (flag.startsWith("post.")) return atlas.passages[flag.slice("post.".length).split("/")[0]] ?? atlas.passages["*"] ?? null;
    return atlas.people[flag.split(".").at(-1) ?? ""] ?? null;
  }
  if ("pages" in goal) return goal.in ? (atlas.passages[goal.in] ?? null) : null;
  if ("and" in goal || "or" in goal) {
    for (const part of "and" in goal ? goal.and : goal.or) {
      const found = goalSpot(atlas, part);
      if (found) return found;
    }
  }
  return null;
}
