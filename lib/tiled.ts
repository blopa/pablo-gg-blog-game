// The slice of Tiled's JSON format (.tmj / .tsj) the game reads. Maps are authored in Tiled with
// external .tsj tilesets, which is what makes them pleasant to edit; Phaser's loader only
// understands embedded tilesets, so the asset build inlines them (inlineTilesets).

export type TiledProperty = { name: string; type?: string; propertytype?: string; value: unknown };

export type TiledTile = {
  id: number;
  type?: string;
  properties?: TiledProperty[];
  animation?: { tileid: number; duration: number }[];
};

export type TiledTileset = {
  name: string;
  tilewidth: number;
  tileheight: number;
  tilecount: number;
  columns: number;
  image: string;
  imagewidth: number;
  imageheight: number;
  margin?: number;
  spacing?: number;
  tiles?: TiledTile[];
  properties?: TiledProperty[];
  [extra: string]: unknown;
};

export type TiledMapTileset = ({ firstgid: number; source: string } | ({ firstgid: number } & TiledTileset)) & {
  [extra: string]: unknown;
};

export type TiledObject = {
  id: number;
  name: string;
  /** Tiled 1.8 and older write the object's class as `type`, 1.9 and newer as `class`. */
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  point?: boolean;
  ellipse?: boolean;
  polygon?: unknown[];
  polyline?: unknown[];
  /** Set on a tile object: the tile it shows, flip flags included. Its x, y is its bottom left corner. */
  gid?: number;
  properties?: TiledProperty[];
};

export type TiledLayer = {
  id: number;
  name: string;
  type: "tilelayer" | "objectgroup" | "group" | "imagelayer";
  visible?: boolean;
  data?: number[];
  objects?: TiledObject[];
  properties?: TiledProperty[];
  [extra: string]: unknown;
};

export type TiledMap = {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
  tilesets: TiledMapTileset[];
  properties?: TiledProperty[];
  [extra: string]: unknown;
};

/**
 * Replaces every external tileset reference (`{ firstgid, source }`) with the tileset itself, keeping
 * the map's firstgid. `load` returns the parsed .tsj for a `source` path as written in the map.
 */
export function inlineTilesets(map: TiledMap, load: (source: string) => TiledTileset): TiledMap {
  return {
    ...map,
    tilesets: map.tilesets.map((entry) => {
      if (typeof entry.source !== "string") return entry;
      return { ...load(entry.source), firstgid: entry.firstgid };
    }),
  };
}

/** Reads a custom property by name (Tiled stores them as a list of `{ name, type, value }`). */
export function getProperty<T = unknown>(owner: { properties?: TiledProperty[] }, name: string): T | undefined {
  return owner.properties?.find((property) => property.name === name)?.value as T | undefined;
}
