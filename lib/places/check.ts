import { TILE } from "../config";
import { PUZZLE_KINDS, neighbours, solveBlocks, solveLights } from "../puzzles";
import { Mask } from "../mapgen/mask";
import type { TiledMap, TiledObject } from "../tiled";
import { getProperty } from "../tiled";
import { LAMP_REACH } from "./puzzle-rooms";

// Walks a finished place the way the hero would, and says what is wrong with it: a scrap nobody can get to, a
// key behind its own door, a way round the champion's, a puzzle with no solution. The build runs it on every post's place, so a post that would give a
// broken map stops the build and not a player.

const cellOf = (object: TiledObject) => {
  // A tile object stands on its bottom edge; a point is a pair of feet.
  const x = object.gid !== undefined || !object.point ? object.x + (object.width ?? 0) / 2 : object.x;
  const y = object.gid !== undefined ? object.y - TILE / 2 : object.point ? object.y : object.y + (object.height ?? 0) / 2;
  return { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
};

const kind = (object: TiledObject) => object.class || object.type || "";

/** What has to be reachable before the champion's door opens, and what only after. */
const BEFORE = ["Scrap", "Stone", "Block", "Plate", "Chest", "Sign", "Passage", "EnemySpawn"];

/** What is wrong with a puzzle: a piece missing, or no way to solve it. Null when it is fine. */
function puzzleProblem(puzzle: TiledObject, objects: readonly TiledObject[], floor: Mask): string | null {
  const mine = objects.filter((object) => getProperty(object, "group") === puzzle.name);
  const stones = mine.filter((object) => kind(object) === "Stone").sort((a, b) => Number(getProperty(a, "order")) - Number(getProperty(b, "order")));
  const type = getProperty<string>(puzzle, "kind");
  if (type === "order" || type === "echo") {
    if (stones.length < 3) return `has ${stones.length} stones`;
    if (stones.some((stone, index) => getProperty(stone, "order") !== index + 1)) return "has stones whose order has a gap or a repeat";
    return type === "order" && stones.some((stone) => !getProperty(stone, "label_en") || !getProperty(stone, "label_pt-br")) ? "has a stone with nothing written on it" : null;
  }
  if (type === "lights") {
    const spots = stones.map((stone) => ({ id: stone.id, x: stone.x, y: stone.y }));
    const lit = new Set(stones.filter((stone) => getProperty(stone, "lit") === true).map((stone) => stone.id));
    if (spots.length < 2 || lit.size === spots.length) return "has no lamps to light";
    return solveLights(spots.map((spot) => spot.id), neighbours(spots, LAMP_REACH), lit) ? null : "cannot be solved";
  }
  if (type === "blocks") {
    const blocks = mine.filter((object) => kind(object) === "Block").map(cellOf);
    const plates = mine.filter((object) => kind(object) === "Plate").map(cellOf);
    if (plates.length === 0 || blocks.length < plates.length) return "has fewer blocks than plates";
    const { x, y } = cellOf(puzzle);
    const [left, top] = [puzzle.x / TILE + 1, puzzle.y / TILE + 1];
    const [right, bottom] = [(puzzle.x + puzzle.width!) / TILE - 1, (puzzle.y + puzzle.height!) / TILE - 1];
    const free = (cell: { x: number; y: number }) => cell.x >= left && cell.y >= top && cell.x < right && cell.y < bottom && floor.get(cell.x, cell.y);
    return solveBlocks(free, blocks, plates, { x, y }) ? null : "cannot be solved";
  }
  return `is of a kind the game does not have (${PUZZLE_KINDS.join(", ")})`;
}

/** What is wrong with the puzzles of any map: one that cannot be solved, or is missing a piece. */
export function puzzleProblems(map: TiledMap): string[] {
  const collision = map.layers.find((layer) => layer.type === "tilelayer" && getProperty(layer, "collision") === true);
  const objects = map.layers.flatMap((layer) => layer.objects ?? []);
  const floor = new Mask(map.width, map.height);
  collision?.data?.forEach((value, index) => {
    if (value === 0) floor.set(index % map.width, Math.floor(index / map.width));
  });
  return objects
    .filter((object) => kind(object) === "Puzzle")
    .flatMap((puzzle) => {
      const problem = puzzleProblem(puzzle, objects, floor);
      return problem ? [`Puzzle "${puzzle.name}" ${problem}`] : [];
    });
}

export function checkPlace(map: TiledMap): string[] {
  const problems: string[] = [];
  const collision = map.layers.find((layer) => layer.type === "tilelayer" && getProperty(layer, "collision") === true);
  const objects = map.layers.flatMap((layer) => layer.objects ?? []);
  const spawn = objects.find((object) => kind(object) === "Spawn");
  if (!spawn || !collision?.data) return ["has no Spawn or no collision layer"];

  const floor = new Mask(map.width, map.height);
  collision.data.forEach((value, index) => {
    if (value === 0) floor.set(index % map.width, Math.floor(index / map.width));
  });
  const without = (from: Mask, doors: readonly TiledObject[]) => {
    const shut = from.clone();
    for (const object of doors) {
      const { x, y } = cellOf(object);
      shut.set(x, y, false);
    }
    return shut;
  };
  const barriers = objects.filter((object) => kind(object) === "Barrier");
  const door = barriers.filter((object) => getProperty(object, "scraps") === true);
  const locks = barriers.filter((object) => getProperty(object, "lock") === true);
  const start = cellOf(spawn);
  const shut = without(floor, door);
  const early = shut.flood(start);
  const late = floor.flood(start);
  // Something solid (a sign, a chest) is reached from the cell beside it.
  const reached = (mask: Mask, { x, y }: { x: number; y: number }) => mask.get(x, y) || mask.sides(x, y) > 0;
  const name = (object: TiledObject) => `${kind(object)} "${object.name}" (#${object.id})`;

  for (const object of objects) {
    const last = getProperty(object, "arena") === "champion" || kind(object) === "Page" || object.name === "way_home";
    if (last) {
      if (kind(object) === "Barrier") continue;
      if (!reached(late, cellOf(object))) problems.push(`${name(object)} cannot be reached`);
      else if (door.length > 0 && reached(early, cellOf(object))) problems.push(`${name(object)} can be reached without opening the champion's door`);
    } else if (BEFORE.includes(kind(object)) && !reached(early, cellOf(object))) problems.push(`${name(object)} cannot be reached`);
  }
  if (door.length === 0 && objects.some((object) => kind(object) === "Scrap") && objects.some((object) => getProperty(object, "arena") === "champion")) problems.push("has scraps and no door they open");
  if (locks.length > 0) {
    // The key must be on this side of its door, and the door must be worth opening.
    const locked = without(shut, locks).flood(start);
    const key = objects.find((object) => kind(object) === "Chest" && getProperty(object, "flag") === getProperty(locks[0], "flag"));
    if (!key) problems.push("has a locked door and no key");
    else if (!reached(locked, cellOf(key))) problems.push(`${name(key)} is behind the door it opens`);
    if (locked.count() === early.count()) problems.push("has a locked door that can be walked around");
  }
  problems.push(...puzzleProblems(map));
  if (!objects.some((object) => kind(object) === "Page")) problems.push("has no Page");
  return problems;
}
