// @vitest-environment node
import { describe, expect, it } from "vitest";
import { TILE } from "@/lib/config";
import { createRng } from "@/lib/mapgen/random";
import { buildPlace } from "@/lib/places/build";
import { checkPlace, puzzleProblems } from "@/lib/places/check";
import { type Plan, planPlace } from "@/lib/places/plan";
import { middle, tileAt } from "@/lib/places/work";
import { type TiledMap, type TiledObject, getProperty } from "@/lib/tiled";
import { collisionTile, kit, post, rules, tilecounts } from "./fixtures";

const kind = (object: TiledObject) => object.class || object.type || "";
const cloneMap = (map: TiledMap): TiledMap => structuredClone(map);
const allObjects = (map: TiledMap): TiledObject[] => map.layers.flatMap((layer) => layer.objects ?? []);
const collisionLayer = (map: TiledMap) => map.layers.find((layer) => layer.type === "tilelayer" && getProperty(layer, "collision") === true)!;

function removeObjects(map: TiledMap, predicate: (object: TiledObject) => boolean) {
  for (const layer of map.layers) {
    if (layer.objects) layer.objects = layer.objects.filter((object) => !predicate(object));
  }
}

/** Finds a deterministic built place matching a predicate on its plan and finished map. */
function findBuilt(
  prefix: string,
  planMatches: (plan: Plan) => boolean,
  mapMatches: (map: TiledMap) => boolean = () => true,
) {
  for (let i = 0; i < 80; i++) {
    const entry = post(`coding/${prefix}-${i}`, { sections: 5, words: 1600, code: true });
    const plan = planPlace(entry.sections, createRng(entry.id).fork("plan"));
    if (!planMatches(plan)) continue;
    const built = buildPlace({ post: entry, rules, kit, tilecounts, collisionTile });
    if (mapMatches(built.map)) return built;
  }
  throw new Error(`Could not find a matching place for ${prefix}`);
}

const lockedPlace = findBuilt(
  "check-locked",
  (plan) => plan.locked !== null && plan.rooms.some((room) => room.kind === "champion"),
  (map) => {
    const objs = allObjects(map);
    const hasDoor = objs.some((object) => kind(object) === "Barrier" && getProperty(object, "scraps") === true);
    const hasStonePuzzle = objs.some(
      (object) => kind(object) === "Puzzle" && (getProperty(object, "kind") === "order" || getProperty(object, "kind") === "echo"),
    );
    return hasDoor && hasStonePuzzle;
  },
);

const blocksPlace = findBuilt(
  "check-blocks",
  (plan) => plan.rooms.some((room) => room.challenge === "blocks"),
  (map) => allObjects(map).some((object) => kind(object) === "Puzzle" && getProperty(object, "kind") === "blocks"),
);

describe("checkPlace", () => {
  it("accepts the baseline maps without problems", () => {
    expect(checkPlace(lockedPlace.map)).toEqual([]);
    expect(checkPlace(blocksPlace.map)).toEqual([]);
  });

  it("names an unreachable scrap when walled off", () => {
    const map = cloneMap(lockedPlace.map);
    const collision = collisionLayer(map);
    const solidGid = collision.data!.find((value) => value !== 0)!;
    const scrap = allObjects(map).find((object) => kind(object) === "Scrap")!;
    const cx = Math.floor(scrap.x / TILE);
    const cy = Math.floor(scrap.y / TILE);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        collision.data![(cy + dy) * map.width + (cx + dx)] = solidGid;
      }
    }

    const problems = checkPlace(map);
    expect(problems.some((message) => message.includes(`Scrap "${scrap.name}"`) && message.includes("cannot be reached"))).toBe(true);
  });

  it("names a missing key when the key chest is removed", () => {
    const map = cloneMap(lockedPlace.map);
    const lock = allObjects(map).find((object) => kind(object) === "Barrier" && getProperty(object, "lock") === true)!;
    const flag = getProperty(lock, "flag");
    removeObjects(map, (object) => kind(object) === "Chest" && getProperty(object, "flag") === flag);

    expect(checkPlace(map)).toContain("has a locked door and no key");
  });

  it("names a key chest moved behind the door it opens", () => {
    const map = cloneMap(lockedPlace.map);
    const lock = allObjects(map).find((object) => kind(object) === "Barrier" && getProperty(object, "lock") === true)!;
    const flag = getProperty(lock, "flag");
    const key = allObjects(map).find((object) => kind(object) === "Chest" && getProperty(object, "flag") === flag)!;
    const behindRoom = lockedPlace.plan.rooms[lockedPlace.plan.links[lockedPlace.plan.locked!].to];
    const spot = tileAt(middle(behindRoom.area));
    key.x = spot.x;
    key.y = spot.y;

    const problems = checkPlace(map);
    expect(problems.some((message) => message.includes(`Chest "${key.name}"`) && message.includes("behind the door it opens"))).toBe(true);
  });

  it("names the champion's room as reachable early when a tile of the champion's door is removed", () => {
    const map = cloneMap(lockedPlace.map);
    const doorTile = allObjects(map).find((object) => kind(object) === "Barrier" && getProperty(object, "scraps") === true)!;
    removeObjects(map, (object) => object.id === doorTile.id);

    const problems = checkPlace(map);
    expect(problems.some((message) => message.includes("without opening the champion's door"))).toBe(true);
  });

  it("names a missing champion's door when every scraps barrier is removed", () => {
    const map = cloneMap(lockedPlace.map);
    removeObjects(map, (object) => kind(object) === "Barrier" && getProperty(object, "scraps") === true);

    expect(checkPlace(map)).toContain("has scraps and no door they open");
  });

  it("names a missing Page", () => {
    const map = cloneMap(lockedPlace.map);
    removeObjects(map, (object) => kind(object) === "Page");

    expect(checkPlace(map)).toContain("has no Page");
  });

  it("names a puzzle with a missing stone", () => {
    const map = cloneMap(lockedPlace.map);
    const puzzle = allObjects(map).find(
      (object) => kind(object) === "Puzzle" && (getProperty(object, "kind") === "order" || getProperty(object, "kind") === "echo"),
    )!;
    const firstStone = allObjects(map).find((object) => kind(object) === "Stone" && getProperty(object, "group") === puzzle.name)!;
    removeObjects(map, (object) => object.id === firstStone.id);

    const problems = checkPlace(map);
    expect(problems.some((message) => message.includes(`Puzzle "${puzzle.name}"`) && message.includes("stone"))).toBe(true);
  });

  it("names an unsolvable blocks puzzle when a block is pushed into a corner", () => {
    const map = cloneMap(blocksPlace.map);
    const collision = collisionLayer(map);
    const objs = allObjects(map);
    const puzzle = objs.find((object) => kind(object) === "Puzzle" && getProperty(object, "kind") === "blocks")!;
    const block = objs.find((object) => kind(object) === "Block" && getProperty(object, "group") === puzzle.name)!;
    const plates = objs
      .filter((object) => kind(object) === "Plate" && getProperty(object, "group") === puzzle.name)
      .map((plate) => ({ x: Math.floor((plate.x + (plate.width ?? 0) / 2) / TILE), y: Math.floor((plate.y + (plate.height ?? 0) / 2) / TILE) }));

    const left = puzzle.x / TILE + 1;
    const top = puzzle.y / TILE + 1;
    const right = (puzzle.x + puzzle.width!) / TILE - 1;
    const bottom = (puzzle.y + puzzle.height!) / TILE - 1;
    const free = (x: number, y: number) =>
      x >= left && y >= top && x < right && y < bottom && collision.data![y * map.width + x] === 0;

    let corner: { x: number; y: number } | null = null;
    for (let y = top; y < bottom && !corner; y++) {
      for (let x = left; x < right && !corner; x++) {
        if (!free(x, y)) continue;
        if (plates.some((plate) => plate.x === x && plate.y === y)) continue;
        const blockedX = !free(x - 1, y) || !free(x + 1, y);
        const blockedY = !free(x, y - 1) || !free(x, y + 1);
        if (blockedX && blockedY) corner = { x, y };
      }
    }
    expect(corner).not.toBeNull();
    const pos = tileAt(corner!);
    block.x = pos.x;
    block.y = pos.y;

    const problems = checkPlace(map);
    expect(problems).toContain(`Puzzle "${puzzle.name}" cannot be solved`);
  });
});

describe("puzzleProblems", () => {
  const prop = (name: string, value: string | number | boolean) => ({
    name,
    type: typeof value === "boolean" ? "bool" : typeof value === "number" ? "int" : "string",
    value,
  });

  /** Builds a small hand-made room with a 1-tile solid border around open floor. */
  function handMap(width: number, height: number, objects: TiledObject[]): TiledMap {
    const data = Array.from({ length: width * height }, (_, index) => {
      const col = index % width;
      const row = Math.floor(index / width);
      return col === 0 || row === 0 || col === width - 1 || row === height - 1 ? 1 : 0;
    });
    return {
      width,
      height,
      tilewidth: TILE,
      tileheight: TILE,
      tilesets: [],
      layers: [
        { id: 1, name: "collision", type: "tilelayer", width, height, data, properties: [prop("collision", true)] },
        { id: 2, name: "objects", type: "objectgroup", objects },
      ],
    };
  }

  const puzzleRect = (id: number, name: string, kindName: string, cols: number, rows: number): TiledObject => ({
    id,
    name,
    class: "Puzzle",
    x: 0,
    y: 0,
    width: cols * TILE,
    height: rows * TILE,
    properties: [prop("kind", kindName)],
  });

  const stone = (id: number, group: string, order: number, col: number, row: number): TiledObject => ({
    id,
    name: `stone_${id}`,
    class: "Stone",
    x: col * TILE + TILE / 2,
    y: row * TILE + TILE / 2,
    point: true,
    properties: [prop("group", group), prop("order", order), prop("label_en", `Word ${order}`), prop("label_pt-br", `Palavra ${order}`)],
  });

  const cellObject = (id: number, className: string, group: string, col: number, row: number): TiledObject => ({
    id,
    name: `${className.toLowerCase()}_${id}`,
    class: className,
    x: col * TILE,
    y: row * TILE,
    width: TILE,
    height: TILE,
    properties: [prop("group", group)],
  });

  it("reports no problems for a valid order puzzle and a solvable blocks puzzle", () => {
    const orderMap = handMap(7, 5, [
      puzzleRect(1, "riddle", "order", 7, 5),
      stone(2, "riddle", 1, 1, 2),
      stone(3, "riddle", 2, 3, 2),
      stone(4, "riddle", 3, 5, 2),
    ]);
    expect(puzzleProblems(orderMap)).toEqual([]);

    const blocksMap = handMap(7, 5, [
      puzzleRect(1, "push", "blocks", 7, 5),
      cellObject(2, "Block", "push", 2, 2),
      cellObject(3, "Plate", "push", 4, 2),
    ]);
    expect(puzzleProblems(blocksMap)).toEqual([]);
  });

  it("names a puzzle with a missing stone", () => {
    const map = handMap(7, 5, [
      puzzleRect(1, "riddle", "order", 7, 5),
      stone(2, "riddle", 1, 1, 2),
      stone(3, "riddle", 2, 3, 2),
    ]);
    expect(puzzleProblems(map)).toEqual(['Puzzle "riddle" has 2 stones']);
  });

  it("names a puzzle where an order number is used twice", () => {
    const map = handMap(7, 5, [
      puzzleRect(1, "riddle", "order", 7, 5),
      stone(2, "riddle", 1, 1, 2),
      stone(3, "riddle", 1, 3, 2),
      stone(4, "riddle", 2, 5, 2),
    ]);
    expect(puzzleProblems(map)).toEqual(['Puzzle "riddle" has stones whose order has a gap or a repeat']);
  });

  it("names a blocks puzzle when a block cannot reach its plate", () => {
    // Block starts wedged in the top-left interior corner (1, 1) and can never be pushed onto (4, 2).
    const map = handMap(7, 5, [
      puzzleRect(1, "push", "blocks", 7, 5),
      cellObject(2, "Block", "push", 1, 1),
      cellObject(3, "Plate", "push", 4, 2),
    ]);
    expect(puzzleProblems(map)).toEqual(['Puzzle "push" cannot be solved']);
  });
});
