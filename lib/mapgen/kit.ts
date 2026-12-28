import { Report, isRecord, show } from "../schema";

// content/mapkit.json: the words the map painter knows. It names the tiles of the tilesets by what they
// are ("the left side of a cliff", "a pine") so the painter and the generators never mention a tile number.
//
//   {
//     "tilesets": [ { "id": "main", "file": "tilesets/sunnyside.tsj" }, { "id": "woods", "file": ... } ],
//     "layers":   [ { "name": "land" }, { "name": "props", "sort": "stand" }, ... ],      bottom first
//     "brushes":  { "<name>": Brush },        ground that is painted over an area and finishes its own edges
//     "cliffs":   { "<name>": Cliff },        raised ground: a top, and a wall hanging from its south edge
//     "groves":   { "<name>": Grove },        trees packed so they overlap
//     "lines":    { "<name>": Line },         something that runs from cell to cell: a fence, rails
//     "rooms":    { "<name>": Room },         an indoor floor with walls round it
//     "stamps":   { "<name>": Stamp }         something drawn as it is: a house, a rock, a flower
//   }
//
// A tile is written as text: its number in the first tileset ("193"), another tileset with its id in front
// ("woods:65"), and its flips after a star, as the hex digit Tiled keeps them in (8 mirrored, 4 upside down,
// 2 turned along the diagonal, added up: "267*a"). "0" or "." is no tile.

export type TileRef = string;

export type Corner = "nw" | "ne" | "sw" | "se";
export type Side = "n" | "e" | "s" | "w";
export type Corners = Partial<Record<Corner, TileRef>>;
export type Sides = Partial<Record<Side, TileRef>>;

/** Plain tiles with now and then another: [tile, weight]. */
export type Fill = { base: TileRef; variants?: [TileRef, number][]; /** The share of cells that take a variant. */ chance?: number };

/** Flat ground painted over an area: a path, a pond, a beach. */
export type Brush = Fill & {
  layer: string;
  /** Tiles of the area's own corner cells, cut along the diagonal. */
  corners?: Corners;
  /** Tiles of the cells just outside: `n` is the one above the area. */
  sides?: Sides;
  /** Tiles of the cells above and below a corner cell, where the side tile would stick out. */
  tips?: Corners;
  /** The same for the cells left and right of a corner cell. Left out, `tips` is used. */
  sideTips?: Corners;
  /** Blocks movement (water). */
  solid?: boolean;
  /** Blocks movement just outside the area (the walls round a cave floor). */
  solidOutside?: boolean;
};

export type Cliff = Fill & {
  layer: string;
  sides: Required<Sides>;
  corners: Required<Corners>;
  /** Cells whose four sides are ground but one corner is not. */
  inner: Required<Corners>;
  /** The wall seen from the front, alternating like a chessboard. */
  front: [TileRef, TileRef];
  /** The wall under a south corner, and how it ends: on ground, or in water. */
  wall: { w: TileRef; e: TileRef };
  foot: { w: TileRef; e: TileRef };
  footInWater: { w: TileRef; e: TileRef };
  /** Foam round the foot of a cliff that stands in water. */
  foam: { s: TileRef; w: TileRef; e: TileRef; sw: TileRef; se: TileRef; topW: TileRef; topE: TileRef };
  /** The shadow it throws: the full tile, and the diagonal halves beside the feet of the corners. */
  shadow: { layer: string; full: TileRef; footW: TileRef; footE: TileRef; endW: TileRef; endE: TileRef };
  /** A slope through a wall one row high: one tile wide, or left, middle and right. */
  ramp: { single: TileRef; w: TileRef; middle: TileRef; e: TileRef };
  ladder: { top: TileRef; body: TileRef; layer: string };
};

/** Trees on a grid of 2 x 2 cells. Where four stand together, one of `between` grows in the middle. */
export type Grove = {
  layer: string;
  /** Where the trees nobody can stand next to go: a flat layer, since they never have to be sorted. */
  farLayer?: string;
  /** The four quarters of one tree: [top left, top right, bottom left, bottom right]. */
  tree: [TileRef, TileRef, TileRef, TileRef];
  /** The 2 x 2 cells between four trees, with how likely each is. */
  between: { tiles: [TileRef, TileRef, TileRef, TileRef]; weight: number }[];
};

/**
 * A fence, a wall, rails: each cell takes the tile for the sides it joins, named in the order n, e, s, w
 * ("ew" runs across, "es" is the top left corner, "" stands alone). "any" is for the joints not listed.
 */
export type Line = {
  layer: string;
  tiles: Record<string, TileRef>;
  /** Other tiles for a joint, picked at random. */
  variants?: Record<string, TileRef[]>;
  solid?: boolean;
};

/** A floor and the walls round it, each drawn in the cells just outside: `n` is the wall seen from the front. */
export type Room = Fill & { layer: string; wallLayer: string } & Record<Side | Corner, TileRef>;

export type Stamp = {
  width: number;
  height: number;
  /** Rows of tiles, one grid per layer named; bottom layer first. */
  layers: { layer: string; rows: TileRef[][] }[];
  /** Cells that block, row by row. */
  solid: boolean[][];
  /** Where its door is, for the houses that have one: the cell in front of it is where the hero stands. */
  door?: { x: number; y: number };
};

export type KitLayer = { name: string; sort?: string; collision?: boolean; visible?: boolean; opacity?: number };

export type MapKit = {
  tilesets: { id: string; file: string }[];
  layers: KitLayer[];
  brushes: Record<string, Brush>;
  cliffs: Record<string, Cliff>;
  groves: Record<string, Grove>;
  lines: Record<string, Line>;
  rooms: Record<string, Room>;
  stamps: Record<string, Stamp>;
};

const TILE_REF = /^(?:([a-z][a-z0-9_]*):)?(\d+)(?:\*([0-9a-f]))?$/;

/** A tile written as text, taken apart. Null for "no tile". Throws for anything else. */
export function parseTile(ref: TileRef): { tileset: string | null; id: number; flips: number } | null {
  if (ref === "0" || ref === ".") return null;
  const match = TILE_REF.exec(ref);
  if (!match) throw new Error(`"${ref}" is not a tile (write "193", "woods:65" or "267*a")`);
  return { tileset: match[1] ?? null, id: Number(match[2]), flips: match[3] ? Number.parseInt(match[3], 16) : 0 };
}

type StampJson = { layer?: string; rows?: string[]; layers?: { layer: string; rows: string[] }[]; solid?: string[]; door?: [number, number] };

const splitRow = (row: string) => row.trim().split(/\s+/);

/** Reads mapkit.json. Problems are collected, so one build lists them all. */
export function parseMapKit(raw: unknown, file = "mapkit.json"): { kit: MapKit | null; errors: string[] } {
  const report = new Report(file);
  if (!isRecord(raw)) return { kit: null, errors: [`${file}: must be an object with tilesets, layers, brushes, cliffs, groves, lines, rooms and stamps`] };
  const list = (value: unknown, where: string): unknown[] => {
    if (Array.isArray(value)) return value;
    report.error(where, `must be a list (got ${show(value)})`);
    return [];
  };
  const record = (value: unknown, where: string): Record<string, unknown> => {
    if (value === undefined) return {};
    if (isRecord(value)) return value;
    report.error(where, `must be an object (got ${show(value)})`);
    return {};
  };

  const tilesets = list(raw.tilesets, "tilesets").filter((entry): entry is { id: string; file: string } => {
    const ok = isRecord(entry) && typeof entry.id === "string" && typeof entry.file === "string";
    if (!ok) report.error("tilesets", `each needs an id and a file (got ${show(entry)})`);
    return ok;
  });
  const known = new Set(tilesets.map((tileset) => tileset.id));
  const layers = list(raw.layers, "layers").filter((entry): entry is KitLayer => {
    const ok = isRecord(entry) && typeof entry.name === "string";
    if (!ok) report.error("layers", `each needs a name (got ${show(entry)})`);
    return ok;
  });
  const layerNames = new Set(layers.map((layer) => layer.name));
  const checkLayer = (value: unknown, where: string) => {
    if (typeof value !== "string" || !layerNames.has(value)) report.error(where, `layer must be one of ${[...layerNames].join(", ")} (got ${show(value)})`);
  };

  /** Every text found in a brush, a cliff or a grove that should be a tile. */
  const checkTile = (value: unknown, where: string) => {
    try {
      if (typeof value !== "string") throw new Error(`must be a tile written as text (got ${show(value)})`);
      const tile = parseTile(value);
      if (tile?.tileset && !known.has(tile.tileset)) report.error(where, `"${value}" names the tileset "${tile.tileset}", which is not in tilesets`);
    } catch (error) {
      report.error(where, error instanceof Error ? error.message : String(error));
    }
  };
  const checkTiles = (value: unknown, where: string) => {
    if (isRecord(value)) for (const [key, entry] of Object.entries(value)) checkTile(entry, `${where}.${key}`);
    else if (Array.isArray(value)) value.forEach((entry, index) => checkTile(entry, `${where}[${index}]`));
    else report.error(where, `must be tiles (got ${show(value)})`);
  };
  const checkFill = (value: Record<string, unknown>, where: string) => {
    checkTile(value.base, `${where}.base`);
    for (const [index, entry] of (value.variants === undefined ? [] : list(value.variants, `${where}.variants`)).entries()) {
      if (!Array.isArray(entry) || typeof entry[1] !== "number") report.error(`${where}.variants[${index}]`, "must be [tile, weight]");
      else checkTile(entry[0], `${where}.variants[${index}]`);
    }
  };

  const brushes = record(raw.brushes, "brushes");
  for (const [name, brush] of Object.entries(brushes)) {
    const where = `brushes.${name}`;
    if (!isRecord(brush)) {
      report.error(where, "must be an object");
      continue;
    }
    checkLayer(brush.layer, where);
    checkFill(brush, where);
    for (const key of ["corners", "sides", "tips", "sideTips"]) if (brush[key] !== undefined) checkTiles(brush[key], `${where}.${key}`);
  }
  const cliffs = record(raw.cliffs, "cliffs");
  for (const [name, cliff] of Object.entries(cliffs)) {
    const where = `cliffs.${name}`;
    if (!isRecord(cliff)) {
      report.error(where, "must be an object");
      continue;
    }
    checkLayer(cliff.layer, where);
    checkFill(cliff, where);
    for (const key of ["sides", "corners", "inner", "front", "wall", "foot", "footInWater", "foam", "ramp"]) checkTiles(cliff[key], `${where}.${key}`);
    for (const key of ["shadow", "ladder"]) {
      const part = cliff[key];
      if (!isRecord(part)) report.error(`${where}.${key}`, "must be an object");
      else {
        const { layer, ...tiles } = part;
        checkLayer(layer, `${where}.${key}`);
        checkTiles(tiles, `${where}.${key}`);
      }
    }
  }
  const groves = record(raw.groves, "groves");
  for (const [name, grove] of Object.entries(groves)) {
    const where = `groves.${name}`;
    if (!isRecord(grove)) {
      report.error(where, "must be an object");
      continue;
    }
    checkLayer(grove.layer, where);
    if (grove.farLayer !== undefined) checkLayer(grove.farLayer, `${where}.farLayer`);
    checkTiles(grove.tree, `${where}.tree`);
    list(grove.between, `${where}.between`).forEach((entry, index) => {
      if (!isRecord(entry) || typeof entry.weight !== "number") report.error(`${where}.between[${index}]`, "needs tiles and a weight");
      else checkTiles(entry.tiles, `${where}.between[${index}]`);
    });
  }

  const lines = record(raw.lines, "lines");
  for (const [name, line] of Object.entries(lines)) {
    const where = `lines.${name}`;
    if (!isRecord(line)) {
      report.error(where, "must be an object");
      continue;
    }
    checkLayer(line.layer, where);
    checkTiles(line.tiles, `${where}.tiles`);
    if (!isRecord(line.tiles) || typeof line.tiles.any !== "string") report.error(`${where}.tiles`, 'needs an "any" tile, for the joints it does not list');
    for (const [joint, tiles] of Object.entries(record(line.variants, `${where}.variants`))) checkTiles(tiles, `${where}.variants.${joint}`);
  }
  const rooms = record(raw.rooms, "rooms");
  for (const [name, room] of Object.entries(rooms)) {
    const where = `rooms.${name}`;
    if (!isRecord(room)) {
      report.error(where, "must be an object");
      continue;
    }
    checkLayer(room.layer, where);
    checkLayer(room.wallLayer, `${where}.wallLayer`);
    checkFill(room, where);
    for (const key of ["n", "e", "s", "w", "nw", "ne", "sw", "se"]) checkTile(room[key], `${where}.${key}`);
  }

  const stamps: Record<string, Stamp> = {};
  for (const [name, value] of Object.entries(record(raw.stamps, "stamps"))) {
    const where = `stamps.${name}`;
    const stamp = readStamp(value, where, report, checkLayer, checkTile);
    if (stamp) stamps[name] = stamp;
  }

  if (report.errors.length > 0) return { kit: null, errors: report.errors };
  return {
    kit: { tilesets, layers, brushes: brushes as Record<string, Brush>, cliffs: cliffs as Record<string, Cliff>, groves: groves as Record<string, Grove>, lines: lines as Record<string, Line>, rooms: rooms as unknown as Record<string, Room>, stamps },
    errors: [],
  };
}

/**
 * A stamp in the file: `layer` and `rows` for the usual one-layer thing, or `layers` for a house. Rows are
 * tiles with spaces between them. `solid` is rows of "#" and "."; left out, nothing blocks.
 */
function readStamp(value: unknown, where: string, report: Report, checkLayer: (value: unknown, where: string) => void, checkTile: (value: unknown, where: string) => void): Stamp | null {
  if (!isRecord(value)) {
    report.error(where, "must be an object");
    return null;
  }
  const mark = report.errors.length;
  const rowsOfText = (rows: unknown) => rows === undefined || (Array.isArray(rows) && rows.every((row) => typeof row === "string"));
  if (value.layers !== undefined && !(Array.isArray(value.layers) && value.layers.every((part) => isRecord(part) && rowsOfText(part.rows)))) report.error(where, "layers must be a list of { layer, rows }, with rows a list of texts");
  if (!rowsOfText(value.rows)) report.error(where, "rows must be a list of texts");
  if (!rowsOfText(value.solid)) report.error(where, "solid must be a list of texts");
  if (!report.cleanSince(mark)) return null;
  const json = value as StampJson;
  const parts = json.layers ?? [{ layer: json.layer ?? "", rows: json.rows ?? [] }];
  const layers = parts.map((part) => {
    checkLayer(part.layer, where);
    const rows = (part.rows ?? []).map(splitRow);
    for (const tile of rows.flat()) checkTile(tile, where);
    return { layer: part.layer, rows };
  });
  const height = layers[0]?.rows.length ?? 0;
  const width = layers[0]?.rows[0]?.length ?? 0;
  if (height === 0 || width === 0) report.error(where, "has no rows of tiles");
  if (layers.some((layer) => layer.rows.length !== height || layer.rows.some((row) => row.length !== width))) report.error(where, `every layer must be ${width} x ${height} tiles`);
  const solidRows = json.solid ?? Array.from({ length: height }, () => ".".repeat(width));
  if (solidRows.length !== height || solidRows.some((row) => row.length !== width)) report.error(where, `solid must be ${height} rows of ${width} characters ("#" blocks)`);
  if (json.door !== undefined && !(Array.isArray(json.door) && json.door.length === 2 && json.door.every(Number.isInteger))) report.error(where, `door must be [column, row] (got ${show(json.door)})`);
  if (!report.cleanSince(mark)) return null;
  return {
    width,
    height,
    layers,
    solid: solidRows.map((row) => [...row].map((cell) => cell === "#")),
    ...(json.door ? { door: { x: json.door[0], y: json.door[1] } } : {}),
  };
}
