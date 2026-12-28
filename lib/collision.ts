import { decodeGid } from "./depth";
import { getProperty, type TiledLayer, type TiledMap, type TiledTileset } from "./tiled";

// Which cells of a map block movement, worked out from the map data alone (so the build, the tests and
// the game agree). A cell blocks when
//  - a tile layer with the property `collision: true` has any tile there (the layer is not drawn), or
//  - any tile layer has a tile there whose tileset gives it the property `collides: true`.
// A layer called "collision" is not special: it needs the property like any other.

export type InlinedTileset = TiledTileset & { firstgid: number };

export const isCollisionLayer = (layer: Pick<TiledLayer, "properties">) => getProperty(layer, "collision") === true;

/** The gids (firstgid + id) of every tile with `collides: true` in the map's tilesets. */
export function collidingGids(tilesets: readonly InlinedTileset[]): Set<number> {
  const gids = new Set<number>();
  for (const tileset of tilesets) {
    for (const tile of tileset.tiles ?? []) if (getProperty(tile, "collides") === true) gids.add(tileset.firstgid + tile.id);
  }
  return gids;
}

/** One entry per cell, row by row: true where something blocks. */
export function collisionGrid(map: Pick<TiledMap, "width" | "height" | "layers"> & { tilesets: readonly unknown[] }): boolean[] {
  const blocked: boolean[] = new Array(map.width * map.height).fill(false);
  const gids = collidingGids(map.tilesets.filter((tileset): tileset is InlinedTileset => typeof (tileset as InlinedTileset).name === "string"));
  for (const layer of map.layers) {
    if (layer.type !== "tilelayer" || !layer.data) continue;
    const all = isCollisionLayer(layer);
    layer.data.forEach((raw, index) => {
      if (raw !== 0 && (all || gids.has(decodeGid(raw).gid))) blocked[index] = true;
    });
  }
  return blocked;
}
