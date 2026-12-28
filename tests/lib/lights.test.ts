import { describe, expect, it } from "vitest";
import type { InlinedTileset } from "@/lib/collision";
import { brightness, parseColor } from "@/lib/color";
import { discRows, glassPixels, lightRings, tileLights, windowFrom, windowGids } from "@/lib/lights";
import type { TiledLayer } from "@/lib/tiled";

const property = (name: string, value: unknown) => ({ name, value });
const tilesets = [
  { firstgid: 1, name: "a", tiles: [{ id: 0, properties: [property("light", 50)] }, { id: 1, properties: [property("light", 16), property("window", true)] }, { id: 2, properties: [property("window", true)] }, { id: 3 }] },
  { firstgid: 100, name: "b", tiles: [{ id: 0, properties: [property("light", 0), property("window", false)] }] },
] as unknown as InlinedTileset[];
const layer = (data: number[], extra: Partial<TiledLayer> = {}) => ({ id: 1, name: "props", type: "tilelayer", data, ...extra }) as TiledLayer;

describe("a pool of light", () => {
  it("is a squashed disc of whole pixels, the same on both sides", () => {
    const rows = discRows(20);
    expect(rows).toHaveLength(32);
    expect(Math.max(...rows.map((row) => row.width))).toBe(40);
    for (const { x, y, width } of rows) {
      expect([x, y, width].every(Number.isInteger)).toBe(true);
      expect(x * 2 + width === 0).toBe(true);
    }
    expect(rows.map((row) => row.width)).toEqual(rows.map((row) => row.width).reverse());
  });

  it("gets brighter towards the middle, and smaller, and shows nothing when no lamp does", () => {
    const night = parseColor("#6f80c2");
    const lamp = parseColor("#ffe9c0");
    const rings = lightRings(40, night, lamp, 1);
    for (let index = 1; index < rings.length; index++) {
      expect(brightness(rings[index].color)).toBeGreaterThan(brightness(rings[index - 1].color));
      expect(rings[index].rows.length).toBeLessThan(rings[index - 1].rows.length);
    }
    expect(brightness(rings.at(-1)!.color)).toBeLessThanOrEqual(brightness(lamp));
    for (const { color } of lightRings(40, night, lamp, 0)) expect(color).toEqual(night);
  });
});

describe("what gives light in a map", () => {
  it("is every tile with `light`, at its middle, flipped or not, on any layer that shows", () => {
    const FLIPPED = 0x80000000;
    const map = { width: 3, layers: [layer([0, 1, 0, 0, 0, FLIPPED + 1]), layer([1, 0, 0, 0, 0, 0], { visible: false }), layer([4, 0, 0, 100, 0, 0])] };
    expect(tileLights(map, tilesets)).toEqual([
      { x: 24, y: 8, radius: 50, from: 0 },
      { x: 40, y: 24, radius: 50, from: 0 },
    ]);
    expect(tileLights(map, [])).toEqual([]);
  });

  it("lights a window later than a lamp, and not all of them at once", () => {
    const [light] = tileLights({ width: 1, layers: [layer([2])] }, tilesets);
    expect(light).toEqual({ x: 8, y: 8, radius: 16, from: windowFrom(0, 0) });
    const from = Array.from({ length: 40 }, (_, col) => windowFrom(col, 5));
    expect(Math.min(...from)).toBeGreaterThan(0.3);
    expect(Math.max(...from)).toBeLessThan(0.9);
    expect(new Set(from).size).toBeGreaterThan(30);
  });

  it("finds the tiles with a window", () => {
    expect([...windowGids(tilesets)]).toEqual([2, 3]);
  });

  it("finds the glass of a tile: the pixels of exactly that colour that are not see-through", () => {
    const glass = [38, 43, 68] as const;
    const data = Uint8ClampedArray.from([...glass, 255, 1, 2, 3, 255, ...glass, 0, 38, 43, 69, 255, 0, 0, 0, 0, ...glass, 255, 0, 0, 0, 0, 0, 0, 0, 0, ...glass, 255]);
    expect(glassPixels(data, 3, glass)).toEqual([{ x: 0, y: 0 }, { x: 2, y: 1 }, { x: 2, y: 2 }]);
  });
});
