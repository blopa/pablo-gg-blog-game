import { describe, expect, it } from "vitest";
import { type Rgba, drawMinimap, tileColors } from "@/lib/minimap";
import type { TiledLayer } from "@/lib/tiled";

const layer = (data: number[], more: Partial<TiledLayer> = {}): TiledLayer => ({ id: 1, name: "x", type: "tilelayer", data, ...more });
const pixels = (picture: Uint8Array) => Array.from({ length: picture.length / 4 }, (_, index) => [...picture.subarray(index * 4, index * 4 + 4)]);

describe("tileColors", () => {
  it("averages the pixels of each tile by how solid they are", () => {
    // Two tiles of 2x1: red and blue, then green and nothing.
    const data = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 0, 200, 0, 255, 9, 9, 9, 0]);
    const colors = tileColors({ tilewidth: 2, tileheight: 1, tilecount: 2, columns: 2 }, data, 4);
    expect(colors).toEqual([[127.5, 0, 127.5, 1], [0, 200, 0, 0.5]]);
  });

  it("walks rows, margins and spacing, and leaves an empty tile see-through", () => {
    // 1x1 tiles, a margin of 1 and a spacing of 1, two rows of one: at 1,1 and 1,3 of an image 3 wide.
    const data = new Uint8Array(3 * 5 * 4);
    data.set([10, 20, 30, 255], (1 * 3 + 1) * 4);
    expect(tileColors({ tilewidth: 1, tileheight: 1, tilecount: 2, columns: 1, margin: 1, spacing: 1 }, data, 3)).toEqual([[10, 20, 30, 1], [0, 0, 0, 0]]);
  });
});

describe("drawMinimap", () => {
  const colors: Record<number, Rgba> = { 1: [100, 100, 100, 1], 2: [200, 0, 0, 0.5], 3: [1, 2, 3, 0] };
  const draw = (...layers: TiledLayer[]) => pixels(drawMinimap({ width: 2, height: 1, layers }, (gid) => colors[gid]));

  it("is one pixel per tile, the layers on top of each other", () => {
    expect(draw(layer([1, 1]), layer([2, 0]))).toEqual([[150, 50, 50, 255], [100, 100, 100, 255]]);
  });

  it("leaves out hidden layers, objects, empty tiles and tiles it has no colour for", () => {
    expect(draw(layer([1, 0]), layer([2, 2], { visible: false }), { id: 2, name: "objects", type: "objectgroup", objects: [] }, layer([3, 99]))).toEqual([[100, 100, 100, 255], [0, 0, 0, 0]]);
  });

  it("knows a tile that is turned over", () => {
    expect(draw(layer([0x80000001, 0x40000001]))).toEqual([[100, 100, 100, 255], [100, 100, 100, 255]]);
  });
});
