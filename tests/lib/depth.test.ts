import { describe, expect, it } from "vitest";
import {
  DEPTH,
  decodeGid,
  feetDepth,
  imageTransform,
  layerSortMode,
  opaqueBottom,
  sortStandingTiles,
  splitAutoLayer,
  tileFrame,
} from "@/lib/depth";

describe("layerSortMode", () => {
  it("is below when the layer says nothing", () => {
    expect(layerSortMode({ name: "land" })).toBe("below");
    expect(layerSortMode({ name: "land", properties: [{ name: "other", value: 1 }] })).toBe("below");
  });

  it("reads the sort property", () => {
    const layer = (value: string) => ({ name: "x", properties: [{ name: "sort", type: "string", value }] });
    expect(layerSortMode(layer("auto"))).toBe("auto");
    expect(layerSortMode(layer("stand"))).toBe("stand");
    expect(layerSortMode(layer("above"))).toBe("above");
    expect(layerSortMode(layer("below"))).toBe("below");
  });

  it("names the layer when the value is a typo", () => {
    expect(() => layerSortMode({ name: "forest", properties: [{ name: "sort", value: "standing" }] })).toThrow(
      /Layer "forest" has sort="standing"/,
    );
  });
});

describe("feetDepth", () => {
  it("puts a character standing on an object's bottom edge in front of it", () => {
    const [tile] = sortStandingTiles({ width: 1, height: 3, layers: [[0, 7, 0]], blocked: () => false });
    expect(tile.feetY).toBe(32);
    expect(feetDepth(32)).toBeGreaterThan(tile.depth);
    expect(feetDepth(31.9)).toBeLessThan(tile.depth);
  });

  it("keeps flat layers under and overlays over every y", () => {
    expect(DEPTH.below).toBeLessThan(feetDepth(0));
    expect(DEPTH.above).toBeGreaterThan(feetDepth(48 * 16 * 100));
  });
});

describe("decodeGid", () => {
  it("splits the id from the flip flags", () => {
    expect(decodeGid(37)).toEqual({ gid: 37, flips: { h: false, v: false, d: false } });
    expect(decodeGid(0x80000000 + 5)).toEqual({ gid: 5, flips: { h: true, v: false, d: false } });
    expect(decodeGid(0x40000000 + 5).flips).toEqual({ h: false, v: true, d: false });
    expect(decodeGid(0x20000000 + 5).flips).toEqual({ h: false, v: false, d: true });
    expect(decodeGid(0xe0000000 + 9)).toEqual({ gid: 9, flips: { h: true, v: true, d: true } });
  });

  it("also reads a flagged value that JSON or a bitwise operation made negative", () => {
    expect(decodeGid(0x80000000 + 5 - 2 ** 32)).toEqual({ gid: 5, flips: { h: true, v: false, d: false } });
  });
});

describe("imageTransform", () => {
  // The expected values follow Tiled's rules: diagonal flip (swap x and y), then horizontal, then vertical.
  const cases: [string, { h: boolean; v: boolean; d: boolean }, { angle: number; flipX: boolean }][] = [
    ["none", { h: false, v: false, d: false }, { angle: 0, flipX: false }],
    ["horizontal", { h: true, v: false, d: false }, { angle: 0, flipX: true }],
    ["vertical", { h: false, v: true, d: false }, { angle: 180, flipX: true }],
    ["horizontal + vertical", { h: true, v: true, d: false }, { angle: 180, flipX: false }],
    ["diagonal", { h: false, v: false, d: true }, { angle: 270, flipX: true }],
    ["diagonal + horizontal", { h: true, v: false, d: true }, { angle: 90, flipX: false }],
    ["diagonal + vertical", { h: false, v: true, d: true }, { angle: 270, flipX: false }],
    ["all three", { h: true, v: true, d: true }, { angle: 90, flipX: true }],
  ];

  it.each(cases)("%s", (_name, flips, expected) => {
    expect(imageTransform(flips)).toEqual(expected);
  });

  it("gives each of the eight flips its own transform", () => {
    const seen = new Set(cases.map(([, flips]) => JSON.stringify(imageTransform(flips))));
    expect(seen.size).toBe(8);
  });
});

describe("sortStandingTiles", () => {
  const sort = (layers: number[][], width: number, blockedCells: [number, number][] = []) =>
    sortStandingTiles({
      width,
      height: layers[0].length / width,
      layers,
      blocked: (col, row) => blockedCells.some(([c, r]) => c === col && r === row),
    });
  const feet = (tiles: ReturnType<typeof sort>, col: number, row: number, layer = 0) =>
    tiles.find((tile) => tile.col === col && tile.row === row && tile.layer === layer)?.feetY;

  it("sorts a tall object by the bottom of what blocks, not by each tile's own row", () => {
    // A tree: top, trunk (blocks), in column 0 of a 1 x 4 map.
    const tiles = sort([[0, 1, 1, 0]], 1, [[0, 2]]);
    expect(feet(tiles, 0, 1)).toBe(48);
    expect(feet(tiles, 0, 2)).toBe(48);
  });

  it("sorts an object nothing blocks by its lowest tile, so a hero north of it is behind all of it", () => {
    // A tree with no collision drawn for it: crown, crown, trunk. The hero decides by his y alone.
    const tiles = sort([[1, 1, 1, 0]], 1);
    expect([0, 1, 2].map((row) => feet(tiles, 0, row))).toEqual([48, 48, 48]);
    expect(feetDepth(40)).toBeLessThan(tiles[0].depth);
    expect(feetDepth(48)).toBeGreaterThan(tiles[0].depth);
  });

  it("does not let a flat tile under a tree pull the tree down", () => {
    // Tree top, trunk (blocks), then a flower directly below the trunk.
    const tiles = sort([[1, 1, 1]], 1, [[0, 1]]);
    expect(feet(tiles, 0, 0)).toBe(32);
    expect(feet(tiles, 0, 1)).toBe(32);
    expect(feet(tiles, 0, 2)).toBe(48);
  });

  it("separates two objects stacked in one column, each by its own blocking tile", () => {
    // Tree A rows 0-1, tree B rows 2-3, directly touching; the bottom tile of each blocks.
    const tiles = sort([[1, 1, 1, 1]], 1, [
      [0, 1],
      [0, 3],
    ]);
    expect([0, 1, 2, 3].map((row) => feet(tiles, 0, row))).toEqual([32, 32, 64, 64]);
  });

  it("ends a run at an empty cell", () => {
    // Blocking tile at row 3 does not reach up over the gap at row 2.
    const tiles = sort([[1, 0, 0, 1]], 1, [[0, 3]]);
    expect(feet(tiles, 0, 0)).toBe(16);
    expect(feet(tiles, 0, 3)).toBe(64);
  });

  it("never merges neighbours sideways, so a joined fence and house keep their own feet", () => {
    // Column 0: a house two tiles tall with a blocking base on row 1. Column 1: a fence on row 3 only.
    const tiles = sort([[1, 0, 1, 0, 0, 0, 0, 1]], 2, [
      [0, 1],
      [1, 3],
    ]);
    expect(feet(tiles, 0, 0)).toBe(32);
    expect(feet(tiles, 1, 3)).toBe(64);
  });

  it("treats the layers as one: a roof on top and a wall below form one object", () => {
    const roof = [1, 0, 0];
    const wall = [0, 1, 1];
    const tiles = sort([wall, roof], 1, [[0, 2]]);
    expect(feet(tiles, 0, 0, 1)).toBe(48);
    expect(feet(tiles, 0, 1, 0)).toBe(48);
  });

  it("keeps layers in order at equal depth, lowest layer first", () => {
    const tiles = sort([[1], [2]], 1);
    const [low, high] = [...tiles].sort((a, b) => a.layer - b.layer);
    expect(high.depth).toBeGreaterThan(low.depth);
    expect(high.depth).toBeLessThan(feetDepth(16));
  });

  it("returns nothing for empty layers and keeps the raw value, flip flags included", () => {
    expect(sort([[0, 0]], 1)).toEqual([]);
    const flipped = 0x80000000 + 12;
    expect(sort([[flipped]], 1)[0].raw).toBe(flipped);
  });
});

describe("sortStandingTiles with baseOffset", () => {
  const stool = [1, 2]; // a stool: a full tile, then a tile whose art stops 8px down
  const offsets: Record<number, number> = { 1: 16, 2: 8 };
  const sort = (blockedRows: number[] = []) =>
    sortStandingTiles({
      width: 1,
      height: 2,
      layers: [stool],
      blocked: (_col, row) => blockedRows.includes(row),
      baseOffset: (raw) => offsets[raw],
    });

  it("puts the feet where the art of the last tile ends, not at the tile's bottom edge", () => {
    expect(sort().map((tile) => tile.feetY)).toEqual([24, 24]);
  });

  it("does the same for the blocking tile an object stands on", () => {
    expect(sort([1]).map((tile) => tile.feetY)).toEqual([24, 24]);
  });

  it("uses the lowest art among the layers stacked in the feet cell", () => {
    const tiles = sortStandingTiles({
      width: 1,
      height: 1,
      layers: [[2], [1]],
      blocked: () => false,
      baseOffset: (raw) => offsets[raw],
    });
    expect(tiles.map((tile) => tile.feetY)).toEqual([16, 16]);
  });
});

describe("sortStandingTiles: objects that touch", () => {
  // Boulders are two tiles tall: a full top tile, and a bottom tile whose art stops 3px short of the
  // edge. Tile 3 is an invisible blocker (a transparent tile), tile 4 a tile whose art stops 1px short.
  const offsets: Record<number, number> = { 1: 16, 2: 13, 3: 0, 4: 15 };
  const sort = (column: number[], blockedRows: number[] = []) =>
    sortStandingTiles({
      width: 1,
      height: column.length,
      layers: [column],
      blocked: (_col, row) => blockedRows.includes(row),
      baseOffset: (raw) => offsets[raw],
    });
  const feetOf = (tiles: ReturnType<typeof sort>) => tiles.map((tile) => tile.feetY);

  it("does not let a boulder take the feet of the boulder stacked under it", () => {
    // Boulder A (rows 0-1) has no collision, boulder B (rows 2-3) blocks. This was the bug: A's tiles
    // took B's feet, so A was drawn over a hero standing between them with his feet south of A's art.
    const tiles = sort([1, 2, 1, 2], [3]);
    expect(feetOf(tiles)).toEqual([29, 29, 61, 61]);

    const hero = feetDepth(40);
    for (const tile of tiles.slice(0, 2)) expect(tile.depth).toBeLessThan(hero);
    for (const tile of tiles.slice(2)) expect(tile.depth).toBeGreaterThan(hero);
  });

  it("sorts each boulder by its own bottom, whichever of them blocks", () => {
    // Both blocked at their bottom tile: each object sorts by its own bottom.
    expect(feetOf(sort([1, 2, 1, 2], [1, 3]))).toEqual([29, 29, 61, 61]);
    // Only the upper one blocked: the lower one sorts by its own bottom, and the upper one by itself.
    expect(feetOf(sort([1, 2, 1, 2], [1]))).toEqual([29, 29, 61, 61]);
  });

  it("separates a whole stack of three", () => {
    const tiles = sort([1, 2, 1, 2, 1, 2], [5]);
    expect(feetOf(tiles)).toEqual([29, 29, 61, 61, 93, 93]);
  });

  it("does not stop at an invisible blocker, which has no art to end", () => {
    // Crown, an invisible tile, trunk that blocks: one tree.
    expect(feetOf(sort([1, 3, 1], [2]))).toEqual([48, 48, 48]);
  });

  it("only stops where the art stops short by more than a pixel", () => {
    // Tile 4 reaches 15 of 16 rows: the art runs on into the tile below, so they are one object.
    expect(feetOf(sort([4, 1], [1]))).toEqual([32, 32]);
    // Tile 2 reaches 13: it is the end of its object, the blocker below is someone else's.
    expect(feetOf(sort([2, 1], [1]))).toEqual([13, 32]);
  });

  it("keeps stacked single tiles apart, like the rows of a field", () => {
    // Crops: one short tile per row, no collision. Each is its own object, so a hero walking
    // between two rows is in front of the one north of him and behind the one south.
    const tiles = sort([2, 2, 2]);
    expect(feetOf(tiles)).toEqual([13, 29, 45]);
  });

  it("makes a blocking tile that ends its object a foot at the end of its art", () => {
    expect(feetOf(sort([1, 2], [1]))).toEqual([29, 29]);
  });
});

describe("splitAutoLayer", () => {
  // Tile 1 is full, 2 stops 7px short of the edge (a trunk, a boulder's last row), 3 is transparent.
  const offsets: Record<number, number> = { 1: 16, 2: 9, 3: 0 };
  const split = (column: number[], width = 1) =>
    splitAutoLayer({ width, height: column.length / width, data: column, baseOffset: (raw) => offsets[raw] });

  it("moves a stack whose last tile ends short of its edge into the standing layer", () => {
    // A pine: crown, crown, trunk end.
    const { flat, standing } = split([0, 1, 1, 2, 0]);
    expect(standing).toEqual([0, 1, 1, 2, 0]);
    expect(flat).toEqual([0, 0, 0, 0, 0]);
  });

  it("leaves single tiles flat: a flower is not tall", () => {
    const { flat, standing } = split([0, 2, 0, 2]);
    expect(flat).toEqual([0, 2, 0, 2]);
    expect(standing).toEqual([0, 0, 0, 0]);
  });

  it("leaves strips that run to the edge flat: a rail or a path", () => {
    const { flat, standing } = split([1, 1, 1, 1]);
    expect(flat).toEqual([1, 1, 1, 1]);
    expect(standing.every((value) => value === 0)).toBe(true);
  });

  it("leaves a stack taller than five tiles flat: that is ground, not an object", () => {
    expect(split([1, 1, 1, 1, 1, 2]).standing.every((value) => value === 0)).toBe(true);
    expect(split([1, 1, 1, 1, 2]).standing).toEqual([1, 1, 1, 1, 2]);
  });

  it("splits two objects stacked in one column at the tile that ends the first", () => {
    const { standing } = split([1, 2, 1, 1, 2]);
    expect(standing).toEqual([1, 2, 1, 1, 2]);
  });

  it("treats an empty or transparent tile as the end of the stack above it", () => {
    expect(split([1, 3, 2]).standing).toEqual([0, 0, 0]);
    expect(split([1, 0, 2]).standing).toEqual([0, 0, 0]);
  });

  it("works column by column and keeps flip flags in the raw value", () => {
    const flipped = 0x80000000 + 1;
    offsets[flipped] = 16;
    const { flat, standing } = split([flipped, 1, 2, 2], 2);
    // Column 0: flipped, 2 (stack of two, ends short); column 1: 1, 2.
    expect(standing).toEqual([flipped, 1, 2, 2]);
    expect(flat).toEqual([0, 0, 0, 0]);
  });
});

describe("opaqueBottom", () => {
  // A 2x4 image with one 2x2 tile at the top-left; alpha is the 4th byte of each pixel.
  const image = (alphaRows: number[][]) => {
    const rgba: number[] = [];
    for (const row of alphaRows) for (const alpha of row) rgba.push(0, 0, 0, alpha);
    return rgba;
  };

  it("is the row of the lowest visible pixel, plus one", () => {
    const rgba = image([[255, 0], [0, 0], [0, 0], [0, 0]]);
    expect(opaqueBottom(rgba, 2, { x: 0, y: 0, size: 4 })).toBe(1);
    expect(opaqueBottom(image([[0, 0], [0, 255], [0, 0], [0, 0]]), 2, { x: 0, y: 0, size: 4 })).toBe(2);
  });

  it("is the whole size for a tile filled to the bottom and 0 for an empty one", () => {
    expect(opaqueBottom(image([[0, 0], [0, 0], [0, 0], [255, 0]]), 2, { x: 0, y: 0, size: 4 })).toBe(4);
    expect(opaqueBottom(image([[0, 0], [0, 0], [0, 0], [0, 0]]), 2, { x: 0, y: 0, size: 4 })).toBe(0);
  });

  it("ignores nearly transparent pixels and reads the frame's own area", () => {
    expect(opaqueBottom(image([[0, 0], [0, 0], [5, 0], [0, 0]]), 2, { x: 0, y: 0, size: 4 })).toBe(0);
    // Second column only, one pixel wide.
    expect(opaqueBottom(image([[0, 0], [0, 255], [0, 0], [0, 0]]), 2, { x: 1, y: 0, size: 1 })).toBe(0);
    expect(opaqueBottom(image([[0, 0], [0, 255], [0, 0], [0, 0]]), 2, { x: 1, y: 1, size: 1 })).toBe(1);
  });
});

describe("tileFrame", () => {
  const tilesets = [
    { name: "a", firstgid: 1, tilecount: 4096, columns: 64, tilewidth: 16 },
    { name: "b", firstgid: 4097, tilecount: 720, columns: 20, tilewidth: 16 },
    { name: "c", firstgid: 4817, tilecount: 4, columns: 2, tilewidth: 16, margin: 1, spacing: 2 },
  ];

  it("finds the tileset and the pixel rectangle of a tile", () => {
    expect(tileFrame(tilesets, 1)).toEqual({ tileset: "a", texture: "a", x: 0, y: 0, size: 16 });
    expect(tileFrame(tilesets, 65)).toEqual({ tileset: "a", texture: "a", x: 0, y: 16, size: 16 });
    expect(tileFrame(tilesets, 4097 + 21)).toEqual({ tileset: "b", texture: "b", x: 16, y: 16, size: 16 });
  });

  it("accounts for margin and spacing", () => {
    expect(tileFrame(tilesets, 4817 + 3)).toEqual({ tileset: "c", texture: "c", x: 1 + 18, y: 1 + 18, size: 16 });
  });

  it("names the texture after the tileset's image when the map says where it is, so maps sharing an image share a texture", () => {
    const withImage = [{ name: "a", firstgid: 1, tilecount: 4, columns: 2, tilewidth: 16, image: "tilesets/a.png" }];
    expect(tileFrame(withImage, 2)).toEqual({ tileset: "a", texture: "tilesets/a.png", x: 16, y: 0, size: 16 });
  });

  it("returns null for an id no tileset holds", () => {
    expect(tileFrame(tilesets, 9999)).toBeNull();
    expect(tileFrame(tilesets, 0)).toBeNull();
  });
});
