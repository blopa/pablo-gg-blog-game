import { TILE } from "./config";
import { type TiledProperty, getProperty } from "./tiled";

// Draw order for a top-down game with a front view: what is in front depends on y, not on the layer.
// A hero south of a house is in front of it, a hero north of it is behind it, and one tile layer
// cannot be both. So the "standing" layers (trees, houses, barrels) are cut into single tiles, each
// drawn as its own image with depth = the world y of its object's feet, and every character's depth
// is its own feet y. The renderer sorts by depth.
//
// Tiled side: a tile layer takes a custom property `sort` (string):
//   below  flat ground, always under characters. The default, so a plain layer needs nothing.
//   stand  standing objects, sorted by y as described below.
//   above  always over characters (clouds).
//   auto   a flat layer that also holds some standing objects (a pine drawn among the flowers):
//          the tall ones are found by splitAutoLayer and sorted like `stand`, the rest stays flat.

export type SortMode = "below" | "stand" | "above" | "auto";

export const SORT_MODES: readonly SortMode[] = ["below", "stand", "above", "auto"];
const MODES = SORT_MODES;

/** Depth of flat layers and of overlays: far under and far over any y-based depth. */
export const DEPTH = { below: -1, above: 1_000_000 } as const;

/** A character that stands exactly on an object's bottom edge is in front of it. */
const TIE = 0.01;

/** Keeps layers apart at equal y (a roof in `decoration_2` over a wall in `buildings`), below TIE. */
const LAYER_STEP = 0.0001;

/** Depth of anything that moves, from the world y of its feet. */
export const feetDepth = (feetY: number) => feetY + TIE;

export function layerSortMode(layer: { name: string; properties?: TiledProperty[] }): SortMode {
  const value = getProperty<string>(layer, "sort");
  if (value === undefined) return "below";
  if (!MODES.includes(value as SortMode)) {
    throw new Error(`Layer "${layer.name}" has sort="${value}"; use one of ${MODES.join(", ")}`);
  }
  return value as SortMode;
}

const FLIP_H = 0x80000000;
const FLIP_V = 0x40000000;
const FLIP_D = 0x20000000;
/** Bits 0-27 are the id; 28 is the hexagonal rotation, which square maps do not use. */
const GID_MASK = 0x0fffffff;

export type TileFlips = { h: boolean; v: boolean; d: boolean };

/** Splits a Tiled tile value into its id and the three flip flags stored in its top bits. */
export function decodeGid(raw: number): { gid: number; flips: TileFlips } {
  const bits = raw >>> 0;
  return {
    gid: bits & GID_MASK,
    flips: { h: (bits & FLIP_H) !== 0, v: (bits & FLIP_V) !== 0, d: (bits & FLIP_D) !== 0 },
  };
}

type Matrix = [number, number, number, number];

/** Tiled flips along the diagonal (swap x and y) first, then horizontally, then vertically. */
function flipMatrix({ h, v, d }: TileFlips): Matrix {
  // Columns are where (1, 0) and (0, 1) end up.
  let m: Matrix = [1, 0, 0, 1];
  const apply = (f: Matrix) => {
    m = [f[0] * m[0] + f[2] * m[1], f[1] * m[0] + f[3] * m[1], f[0] * m[2] + f[2] * m[3], f[1] * m[2] + f[3] * m[3]];
  };
  if (d) apply([0, 1, 1, 0]);
  if (h) apply([-1, 0, 0, 1]);
  if (v) apply([1, 0, 0, -1]);
  return m;
}

/**
 * The same flips as an image transform: mirrored horizontally first when `flipX`, then turned
 * clockwise by `angle` degrees. That is the only form a sprite can take, and every one of the eight
 * flip combinations fits it.
 */
export function imageTransform(flips: TileFlips): { angle: number; flipX: boolean } {
  const target = flipMatrix(flips);
  for (const flipX of [false, true]) {
    for (const angle of [0, 90, 180, 270]) {
      const radians = (angle * Math.PI) / 180;
      const cos = Math.round(Math.cos(radians));
      const sin = Math.round(Math.sin(radians));
      const sx = flipX ? -1 : 1;
      // rotation (cos -sin / sin cos) times the mirror (sx 0 / 0 1), as columns
      const candidate: Matrix = [cos * sx, sin * sx, -sin, cos];
      if (candidate.every((value, i) => value === target[i])) return { angle, flipX };
    }
  }
  /* c8 ignore next */
  throw new Error("Unreachable: all eight tile flips are covered");
}

export type StandingTile = {
  /** Index in the `layers` passed in, bottom first. */
  layer: number;
  col: number;
  row: number;
  /** The tile value as stored in the map, flip flags included. */
  raw: number;
  /** World y of the feet of the object this tile belongs to, in game pixels. */
  feetY: number;
  depth: number;
};

export type StandingInput = {
  width: number;
  height: number;
  tileSize?: number;
  /** Data of the `stand` layers, bottom first. A cell is 0 when empty. */
  layers: readonly (readonly number[])[];
  /** True where the collision layer has a tile: that is where an object touches the ground. */
  blocked: (col: number, row: number) => boolean;
  /**
   * How many pixels down a tile its art reaches (see opaqueBottom). A stool whose lower tile only
   * has 8 opaque rows has its feet 8px into that tile, not at its bottom edge. Defaults to the whole tile.
   */
  baseOffset?: (raw: number) => number;
};

/**
 * A tile whose art stops at least this many pixels short of its bottom edge is the last tile of
 * whatever it belongs to: art that went on would run to the edge. Boulders and bushes end 3px short.
 */
const END_SLACK = 2;

/** The tallest object an `auto` layer picks out. Longer strips of tiles are ground (a path, a ledge). */
const MAX_AUTO_ROWS = 5;

export type AutoSplit = {
  /** The layer without the standing objects, same size as the input. */
  flat: number[];
  /** Only the standing objects, same size as the input: a layer to hand to sortStandingTiles. */
  standing: number[];
};

/**
 * Splits a layer into flat ground and standing objects, for maps where both were drawn on one layer.
 * A standing object is a vertical stack of two to MAX_AUTO_ROWS tiles whose bottom tile's art stops
 * short of its edge (see END_SLACK): that is how a pine, a boulder or a bush ends, while a strip of
 * path or rail runs on to the edge of its last tile. Single tiles stay flat: a flower is not tall.
 */
export function splitAutoLayer(input: {
  width: number;
  height: number;
  data: readonly number[];
  tileSize?: number;
  baseOffset: (raw: number) => number;
}): AutoSplit {
  const { width, height, data, baseOffset } = input;
  const size = input.tileSize ?? TILE;
  const flat = [...data];
  const standing: number[] = new Array(data.length).fill(0);

  for (let col = 0; col < width; col++) {
    let start = -1;
    for (let row = 0; row < height; row++) {
      const raw = data[row * width + col] ?? 0;
      const reach = raw === 0 ? 0 : baseOffset(raw);
      // An empty or fully transparent tile ends whatever was above it.
      if (reach === 0) {
        start = -1;
        continue;
      }
      if (start === -1) start = row;
      if (reach > size - END_SLACK) continue;

      const rows = row - start + 1;
      if (rows >= 2 && rows <= MAX_AUTO_ROWS) {
        for (let moved = start; moved <= row; moved++) {
          standing[moved * width + col] = data[moved * width + col];
          flat[moved * width + col] = 0;
        }
      }
      start = -1;
    }
  }
  return { flat, standing };
}

/**
 * Works out the feet of every standing tile. Objects are not detected as shapes (trees touch
 * houses, fences touch trees); instead each column of tiles is read from the bottom up, across all
 * the layers at once:
 *
 *  - a tile's feet are at the bottom of the nearest blocking tile at or below it, as long as the
 *    tiles in between are not empty and are not the end of an object. A roof sorts with the wall
 *    that holds it up, and a tree top with its trunk, because the trunk is what blocks.
 *  - a tile whose art stops short of its bottom edge (see END_SLACK) ends its object, so a blocking
 *    tile below it belongs to another object. Without this, a boulder with no collision of its own
 *    touching the boulder below it took that one's feet and was drawn over a hero standing between
 *    them. Such a tile is the bottom of its object, and a foot itself when it blocks.
 *  - an object with nothing blocking below it (a tree nobody drew collision for, a bush the hero
 *    walks through) sorts by the bottom of its art, the lowest tile of the object. So the hero is
 *    behind all of it while he is north of that bottom and in front of all of it once he is south,
 *    which is what the y position of his feet has to decide. Single tiles (crops, flowers) are
 *    objects of their own: their art stops short of the tile edge, so they end themselves.
 *
 * Nothing merges sideways, so a row of trees or a fence joined to a house needs no special case.
 */
export function sortStandingTiles(input: StandingInput): StandingTile[] {
  const { width, height, layers, blocked } = input;
  const size = input.tileSize ?? TILE;
  const baseOffset = input.baseOffset ?? (() => size);
  const tiles: StandingTile[] = [];

  /** How far down the cell the lowest art among its layers reaches. */
  const reachAt = (col: number, row: number) => {
    let reach = 0;
    for (const data of layers) {
      const raw = data[row * width + col] ?? 0;
      if (raw !== 0) reach = Math.max(reach, baseOffset(raw));
    }
    return reach;
  };

  for (let col = 0; col < width; col++) {
    // Nearest blocking row at or below, and the lowest cell of the object, inside the current run.
    let feetRow = -1;
    let objectBottom = -1;
    for (let row = height - 1; row >= 0; row--) {
      const index = row * width + col;
      const filled = layers.some((data) => (data[index] ?? 0) !== 0);
      if (!filled) {
        feetRow = -1;
        objectBottom = -1;
        continue;
      }
      const cellReach = reachAt(col, row);
      // Fully transparent tiles (invisible blockers) say nothing about where an object ends.
      if (cellReach > 0 && cellReach <= size - END_SLACK) {
        feetRow = -1;
        objectBottom = row;
      } else if (objectBottom === -1) {
        objectBottom = row;
      }
      if (blocked(col, row)) feetRow = row;
      const feet = feetRow === -1 ? objectBottom : feetRow;
      // The feet are where the art of the feet cell ends, so a tile with a transparent bottom half
      // (the lower tile of a stool) does not push its object's feet down by half a tile.
      const feetY = feet * size + (feet === row ? cellReach : reachAt(col, feet));
      layers.forEach((data, layer) => {
        const raw = data[index] ?? 0;
        if (raw === 0) return;
        tiles.push({ layer, col, row, raw, feetY, depth: feetY + layer * LAYER_STEP });
      });
    }
  }

  // Layer order at equal depth is kept by LAYER_STEP, so the order here only has to be stable.
  return tiles.sort((a, b) => a.row - b.row || a.col - b.col || a.layer - b.layer);
}

/**
 * How many pixels down a square tile its art reaches: the row of the lowest pixel above `threshold`
 * alpha, plus one. `rgba` is the whole tileset image as RGBA bytes. 0 for a fully transparent tile.
 */
export function opaqueBottom(
  rgba: ArrayLike<number>,
  imageWidth: number,
  frame: { x: number; y: number; size: number },
  threshold = 20,
): number {
  for (let y = frame.size - 1; y >= 0; y--) {
    for (let x = 0; x < frame.size; x++) {
      if (rgba[((frame.y + y) * imageWidth + frame.x + x) * 4 + 3] > threshold) return y + 1;
    }
  }
  return 0;
}

export type TilesetRef = { name: string; firstgid: number; tilecount: number; columns: number; tilewidth: number; margin?: number; spacing?: number; image?: string };

/** Where a tile id sits in its tileset image, and which tileset (the last one whose range holds it). */
export function tileFrame(tilesets: readonly TilesetRef[], gid: number) {
  const tileset = [...tilesets]
    .sort((a, b) => b.firstgid - a.firstgid)
    .find((candidate) => gid >= candidate.firstgid && gid < candidate.firstgid + candidate.tilecount);
  if (!tileset) return null;
  const id = gid - tileset.firstgid;
  const margin = tileset.margin ?? 0;
  const spacing = tileset.spacing ?? 0;
  return {
    tileset: tileset.name,
    /** The texture key of the tileset's image (its path when the map says so, else its name). */
    texture: tileset.image ?? tileset.name,
    x: margin + (id % tileset.columns) * (tileset.tilewidth + spacing),
    y: margin + Math.floor(id / tileset.columns) * (tileset.tilewidth + spacing),
    size: tileset.tilewidth,
  };
}
