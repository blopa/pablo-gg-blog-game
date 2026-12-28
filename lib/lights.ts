import type { InlinedTileset } from "./collision";
import { type Rgb, mixColors } from "./color";
import { TILE } from "./config";
import { decodeGid } from "./depth";
import { scatter } from "./scatter";
import { type TiledMap, getProperty } from "./tiled";

// The lights of the dark: how a pool of lamplight looks, and which tiles of a map give one. A pool is a few flat
// rings with hard edges, like everything else in the art, and a little squashed, since the ground is seen at an angle.

/** The rings of a light, outside in: how far out each one reaches, and how much of the light is in it. */
export const RINGS = [
  { reach: 1, strength: 0.2 },
  { reach: 0.86, strength: 0.4 },
  { reach: 0.71, strength: 0.6 },
  { reach: 0.55, strength: 0.8 },
] as const;

/** How tall a pool of light is for how wide it is. */
const SQUASH = 0.8;

export type Row = { x: number; y: number; width: number };

/** An ellipse of whole pixels around 0,0, as one bar per row. */
export function discRows(radius: number): Row[] {
  const tall = Math.round(radius * SQUASH);
  const rows: Row[] = [];
  for (let y = -tall; y < tall; y++) {
    const half = Math.round(radius * Math.sqrt(1 - ((y + 0.5) / tall) ** 2));
    if (half > 0) rows.push({ x: -half, y, width: half * 2 });
  }
  return rows;
}

/** What a light of this radius is painted with, outside in. `glow` is how much the lamps show now (glowIn). */
export const lightRings = (radius: number, ambient: Rgb, lamp: Rgb, glow: number): { color: Rgb; rows: Row[] }[] =>
  RINGS.map(({ reach, strength }) => ({ color: mixColors(ambient, lamp, strength * glow), rows: discRows(Math.round(radius * reach)) }));

/** A light that stays where it is. It is on once the lamps show at least `from` (0 to 1). */
export type Light = { x: number; y: number; radius: number; from: number };

/** How dark it has to be for the window of a cell to light up: not everyone reaches for the lamp at the same moment. */
export const windowFrom = (col: number, row: number) => 0.35 + scatter(col, row) / 2;

/** The gids of the tiles with the property `name`, with its value. */
function tilesWith<T>(tilesets: readonly InlinedTileset[], name: string): Map<number, T> {
  const found = new Map<number, T>();
  for (const { firstgid, tiles } of tilesets)
    for (const tile of tiles ?? []) {
      const value = getProperty<T>(tile, name);
      if (value) found.set(firstgid + tile.id, value);
    }
  return found;
}

/** The gids of the tiles with `window: true`. */
export const windowGids = (tilesets: readonly InlinedTileset[]): ReadonlySet<number> => new Set(tilesWith<boolean>(tilesets, "window").keys());

/** Every light the tiles of a map give (their property `light`), at the middle of its tile. */
export function tileLights(map: Pick<TiledMap, "width" | "layers">, tilesets: readonly InlinedTileset[]): Light[] {
  const radii = tilesWith<number>(tilesets, "light");
  const windows = windowGids(tilesets);
  const lights: Light[] = [];
  if (radii.size === 0) return lights;
  for (const layer of map.layers) {
    if (layer.type !== "tilelayer" || layer.visible === false) continue;
    (layer.data ?? []).forEach((raw, index) => {
      if (raw === 0) return;
      const { gid } = decodeGid(raw);
      const radius = radii.get(gid);
      if (!radius) return;
      const col = index % map.width;
      const row = Math.floor(index / map.width);
      lights.push({ x: col * TILE + TILE / 2, y: row * TILE + TILE / 2, radius, from: windows.has(gid) ? windowFrom(col, row) : 0 });
    });
  }
  return lights;
}

/** The pixels of a tile (`size` wide, four bytes each) that are exactly the colour `glass`. */
export function glassPixels(data: Uint8ClampedArray | Uint8Array, size: number, glass: Rgb): { x: number; y: number }[] {
  const found: { x: number; y: number }[] = [];
  for (let y = 0; y * size * 4 < data.length; y++)
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      if (data[at + 3] === 255 && data[at] === glass[0] && data[at + 1] === glass[1] && data[at + 2] === glass[2]) found.push({ x, y });
    }
  return found;
}
