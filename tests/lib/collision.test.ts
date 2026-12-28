import { describe, expect, it } from "vitest";
import { collidingGids, collisionGrid, isCollisionLayer } from "@/lib/collision";

const solidTile = { id: 0, properties: [{ name: "collides", type: "bool", value: true }] };
const softTile = { id: 1, properties: [{ name: "collides", type: "bool", value: false }] };
const tileset = (name: string, firstgid: number, tiles: object[]) => ({ name, firstgid, tilewidth: 16, tileheight: 16, tilecount: 4, columns: 2, image: "x.png", imagewidth: 32, imageheight: 32, tiles });
const layer = (name: string, data: number[], properties?: { name: string; type: string; value: unknown }[]) => ({ id: 1, name, type: "tilelayer" as const, data, ...(properties ? { properties } : {}) });
const flag = [{ name: "collision", type: "bool", value: true }];

describe("isCollisionLayer", () => {
  it("is decided by the property collision: true, not by the layer's name", () => {
    expect(isCollisionLayer(layer("collision", []))).toBe(false);
    expect(isCollisionLayer(layer("walls", [], flag))).toBe(true);
    expect(isCollisionLayer(layer("walls", [], [{ name: "collision", type: "bool", value: false }]))).toBe(false);
  });
});

describe("collidingGids", () => {
  it("lists the tiles with collides: true, as gids of the map", () => {
    const gids = collidingGids([tileset("a", 1, [solidTile, softTile]), tileset("b", 101, [solidTile])] as never);
    expect([...gids].sort((x, y) => x - y)).toEqual([1, 101]);
  });
});

describe("collisionGrid", () => {
  const map = (layers: ReturnType<typeof layer>[], tilesets = [tileset("a", 1, [solidTile])]) => ({ width: 2, height: 2, layers, tilesets }) as never;

  it("blocks every cell that has a tile on a layer with collision: true", () => {
    expect(collisionGrid(map([layer("walls", [5, 0, 0, 9], flag)]))).toEqual([true, false, false, true]);
  });

  it("blocks cells that have a tile with collides: true on any layer, and no others", () => {
    expect(collisionGrid(map([layer("ground", [1, 2, 0, 1])]))).toEqual([true, false, false, true]);
  });

  it("reads the tile through its flip flags", () => {
    const flipped = 1 + 0x80000000;
    expect(collisionGrid(map([layer("ground", [flipped, 0, 0, 0])]))[0]).toBe(true);
  });

  it("combines layers, and ignores a layer called collision that has not the property", () => {
    expect(collisionGrid(map([layer("collision", [7, 7, 7, 7]), layer("ground", [0, 1, 0, 0])]))).toEqual([false, true, false, false]);
  });

  it("is all open with nothing that blocks, and skips layers that are not tile layers", () => {
    expect(collisionGrid(map([layer("ground", [2, 2, 2, 2])]))).toEqual([false, false, false, false]);
    const objects = { id: 2, name: "objects", type: "objectgroup" as const, objects: [] };
    expect(collisionGrid({ width: 1, height: 1, layers: [objects], tilesets: [] } as never)).toEqual([false]);
  });

  it("reads a tileset that is still a reference (not inlined) as holding nothing", () => {
    expect(collisionGrid({ width: 1, height: 1, layers: [layer("g", [1])], tilesets: [{ firstgid: 1, source: "a.tsj" }] } as never)).toEqual([false]);
  });
});
