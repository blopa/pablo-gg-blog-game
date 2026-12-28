import { TILE } from "../config";
import type { TiledLayer, TiledMap, TiledObject, TiledProperty } from "../tiled";
import type { Brush, Cliff, Corner, Fill, MapKit, Stamp, TileRef } from "./kit";
import { parseTile } from "./kit";
import { type Cell, type CellRect, Mask } from "./mask";
import type { Rng } from "./random";

// Paints a Tiled map from areas and things ("land here, a pond there, a house at 12, 8"), picking the edge
// tiles on its own. The words it paints with are in content/mapkit.json (kit.ts). It knows nothing about
// what a map is for: the generators decide that. What comes out is an ordinary Tiled map, so it goes through
// the same checks as one drawn by hand, and Tiled can open it.

/** The number of a tile in the map, flips included, from its text and the tilesets' first numbers. */
export type GidOf = (tile: TileRef) => number;

/** Where each tileset starts, given how many tiles each one holds. */
export function gidResolver(kit: Pick<MapKit, "tilesets">, tilecounts: Readonly<Record<string, number>>): { gid: GidOf; firstgids: Record<string, number> } {
  const firstgids: Record<string, number> = {};
  let next = 1;
  for (const { id } of kit.tilesets) {
    firstgids[id] = next;
    next += tilecounts[id] ?? 0;
  }
  const first = kit.tilesets[0]?.id ?? "";
  const cache = new Map<TileRef, number>();
  const gid = (ref: TileRef) => {
    let value = cache.get(ref);
    if (value === undefined) {
      const tile = parseTile(ref);
      // Flips live in the top four bits; multiplying keeps the number positive, which is how Tiled writes it.
      value = tile ? firstgids[tile.tileset ?? first] + tile.id + tile.flips * 0x10000000 : 0;
      cache.set(ref, value);
    }
    return value;
  };
  return { gid, firstgids };
}

export type PlaceOptions = {
  /** Stamps are refused where this mask is set, and added to it once placed. */
  taken?: Mask;
  /** Cells of clear space asked for around the stamp, when `taken` is given. */
  margin?: number;
};

export type NewObject = {
  class: string;
  name?: string;
  /** In pixels. */
  x: number;
  y: number;
  width?: number;
  height?: number;
  tile?: TileRef;
  props?: Record<string, string | number | boolean>;
};

export class MapPainter {
  readonly grids = new Map<string, number[]>();
  /** What blocks, whatever drew it. */
  readonly solid: Mask;
  /** Cells that must stay walkable: nothing solid is ever put there. */
  readonly keep: Mask;
  readonly objects: TiledObject[] = [];
  private nextObject = 1;
  private readonly gid: GidOf;
  private readonly firstgids: Record<string, number>;

  constructor(
    readonly kit: MapKit,
    readonly width: number,
    readonly height: number,
    tilecounts: Readonly<Record<string, number>>,
    readonly rng: Rng,
  ) {
    for (const layer of kit.layers) if (!layer.collision) this.grids.set(layer.name, new Array(width * height).fill(0));
    this.solid = new Mask(width, height, true);
    this.keep = new Mask(width, height);
    const { gid, firstgids } = gidResolver(kit, tilecounts);
    this.gid = gid;
    this.firstgids = firstgids;
  }

  mask(outside = false) {
    return new Mask(this.width, this.height, outside);
  }

  put(layer: string, x: number, y: number, tile: TileRef) {
    const grid = this.grids.get(layer);
    if (!grid) throw new Error(`The map kit has no layer "${layer}"`);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    grid[y * this.width + x] = this.gid(tile);
  }

  at(layer: string, x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? 0 : (this.grids.get(layer)?.[y * this.width + x] ?? 0);
  }

  block(x: number, y: number, value = true) {
    if (value && this.keep.get(x, y)) return;
    this.solid.set(x, y, value);
  }

  private fillTile(fill: Fill, rng: Rng): TileRef {
    if (!fill.variants?.length || !rng.chance(fill.chance ?? 0.12)) return fill.base;
    return rng.weighted(fill.variants, ([, weight]) => weight)[0];
  }

  /** Covers `area` with plain ground, no edges: the sea under everything. */
  fill(brushName: string, area: Mask) {
    const brush = this.brush(brushName);
    const rng = this.rng.fork(`fill:${brushName}`);
    area.each((x, y) => {
      this.put(brush.layer, x, y, this.fillTile(brush, rng));
      if (brush.solid) this.block(x, y);
    });
  }

  brush(name: string): Brush {
    const brush = Object.hasOwn(this.kit.brushes, name) ? this.kit.brushes[name] : undefined;
    if (!brush) throw new Error(`The map kit has no brush "${name}"`);
    return brush;
  }

  cliff(name: string): Cliff {
    const cliff = Object.hasOwn(this.kit.cliffs, name) ? this.kit.cliffs[name] : undefined;
    if (!cliff) throw new Error(`The map kit has no cliff "${name}"`);
    return cliff;
  }

  stampOf(name: string): Stamp {
    const stamp = Object.hasOwn(this.kit.stamps, name) ? this.kit.stamps[name] : undefined;
    if (!stamp) throw new Error(`The map kit has no stamp "${name}"`);
    return stamp;
  }

  /**
   * Flat ground over `area`, with its edges: corners are cut along the diagonal, and the strips along the
   * sides are drawn in the cells just outside. Returns the cells it covers, corners included, which can be a
   * little more than `area`: an inside corner is rounded off with a diagonal too. `skip` are cells the ground
   * runs under without being drawn there (a path that goes on past a slope), so its edge does not end at them.
   */
  paint(brushName: string, area: Mask, options: { skip?: Mask } = {}): Mask {
    const brush = this.brush(brushName);
    const rng = this.rng.fork(`paint:${brushName}:${area.count()}`);
    const shape = area.clone().settle();
    // Inside corners: a cell outside with exactly two touching sides inside becomes a diagonal as well.
    const rounded = shape.clone();
    const corner = new Map<number, Corner>();
    const key = (x: number, y: number) => y * this.width + x;
    const around = (x: number, y: number) => [shape.get(x, y - 1), shape.get(x + 1, y), shape.get(x, y + 1), shape.get(x - 1, y)];
    shape.each((x, y) => {
      const [n, e, s, w] = around(x, y);
      if (n !== s && e !== w) corner.set(key(x, y), s ? (e ? "nw" : "ne") : e ? "sw" : "se");
    });
    for (let y = 0; brush.corners && y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (shape.get(x, y)) continue;
        const [n, e, s, w] = around(x, y);
        if (Number(n) + Number(e) + Number(s) + Number(w) >= 3) rounded.set(x, y);
        else if (n !== s && e !== w) {
          const cut: Corner = s ? (e ? "nw" : "ne") : e ? "sw" : "se";
          // On a slope both neighbours are already cut that way: the line goes through them, not through here.
          if (corner.get(key(x, y + (s ? 1 : -1))) === cut || corner.get(key(x + (e ? 1 : -1), y)) === cut) continue;
          rounded.set(x, y);
          corner.set(key(x, y), cut);
        }
      }
    }
    const { skip } = options;
    rounded.each((x, y) => {
      if (skip?.get(x, y)) return;
      const cut = corner.get(key(x, y));
      const tile = cut ? brush.corners?.[cut] : undefined;
      this.put(brush.layer, x, y, tile ?? this.fillTile(brush, rng));
      if (brush.solid) this.block(x, y);
    });
    // The strips outside. A cell above a cut corner takes its tip instead.
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (rounded.get(x, y) || skip?.get(x, y)) continue;
        const tile = this.outsideTile(brush, rounded, (cx, cy) => corner.get(key(cx, cy)), x, y);
        if (tile) this.put(brush.layer, x, y, tile);
        if (brush.solidOutside && (rounded.sides(x, y) > 0 || tile)) this.block(x, y);
      }
    }
    return rounded;
  }

  private outsideTile(brush: Brush, shape: Mask, corner: (x: number, y: number) => Corner | undefined, x: number, y: number): TileRef | undefined {
    const inside = (cx: number, cy: number) => shape.inside(cx, cy) && shape.get(cx, cy);
    const { sides = {}, tips = {} } = brush;
    const sideTips = brush.sideTips ?? tips;
    let tip: TileRef | undefined;
    if (inside(x, y + 1)) {
      const cut = corner(x, y + 1);
      if (cut !== "nw" && cut !== "ne") return sides.n;
      tip = tips[cut];
    }
    if (inside(x, y - 1)) {
      const cut = corner(x, y - 1);
      if (cut !== "sw" && cut !== "se") return sides.s;
      tip ??= tips[cut];
    }
    if (inside(x + 1, y)) {
      const cut = corner(x + 1, y);
      if (cut !== "nw" && cut !== "sw") return sides.w;
      tip ??= sideTips[cut];
    }
    if (inside(x - 1, y)) {
      const cut = corner(x - 1, y);
      if (cut !== "ne" && cut !== "se") return sides.e;
      tip ??= sideTips[cut];
    }
    return tip;
  }

  /**
   * Raised ground over `area`: the top, with its lip, and a wall `rows` high hanging from its south edge.
   * `inWater` says which cells are water, where the wall ends in foam and throws its shadow on the sea.
   * The wall blocks, and so do the other edges where the ground below could be walked onto. The corners are
   * see-through, so raised ground on raised ground needs a `layer` of its own. Returns the top.
   */
  raise(cliffName: string, area: Mask, options: { rows?: number; inWater?: (x: number, y: number) => boolean; edges?: boolean; layer?: string } = {}): Mask {
    const found = this.cliff(cliffName);
    const cliff = { ...found, layer: options.layer ?? found.layer };
    const { rows = 2, inWater = () => false, edges = true } = options;
    const rng = this.rng.fork(`raise:${cliffName}:${area.count()}`);
    const top = area.clone().settle({ gap: rows + 1 });
    const walls = this.mask();
    const has = (x: number, y: number) => top.get(x, y);

    top.each((x, y) => {
      const [n, e, s, w] = [has(x, y - 1), has(x + 1, y), has(x, y + 1), has(x - 1, y)];
      let tile: TileRef;
      if (!n && !w) tile = cliff.corners.nw;
      else if (!n && !e) tile = cliff.corners.ne;
      else if (!s && !w) tile = cliff.corners.sw;
      else if (!s && !e) tile = cliff.corners.se;
      else if (!n) tile = cliff.sides.n;
      else if (!s) tile = cliff.sides.s;
      else if (!w) tile = cliff.sides.w;
      else if (!e) tile = cliff.sides.e;
      else if (!has(x - 1, y - 1)) tile = cliff.inner.nw;
      else if (!has(x + 1, y - 1)) tile = cliff.inner.ne;
      else if (!has(x - 1, y + 1)) tile = cliff.inner.sw;
      else if (!has(x + 1, y + 1)) tile = cliff.inner.se;
      else tile = this.fillTile(cliff, rng);
      this.put(cliff.layer, x, y, tile);
      this.solid.set(x, y, false);
      // Nobody climbs onto raised ground from behind or from the side.
      if (edges && s && (!n || !w || !e)) this.block(x, y);
      if (edges && !s && (!w || !e)) this.block(x, y);
    });

    // The wall, one column at a time.
    const shade = (x: number, y: number, tile: TileRef) => {
      if (!top.get(x, y) && !walls.get(x, y)) this.put(cliff.shadow.layer, x, y, tile);
    };
    const columns: { x: number; y: number; kind: "w" | "e" | "front" }[] = [];
    top.each((x, y) => {
      if (has(x, y + 1)) return;
      const kind = !has(x - 1, y) ? "w" : !has(x + 1, y) ? "e" : "front";
      columns.push({ x, y, kind });
      for (let row = 1; row <= rows; row++) walls.set(x, y + row);
    });
    for (const { x, y, kind } of columns) {
      for (let row = 1; row <= rows; row++) {
        const foot = row === rows;
        const wet = inWater(x, y + row);
        let tile: TileRef;
        if (kind === "front") tile = cliff.front[(x + y + row) % 2];
        else if (foot) tile = (wet ? cliff.footInWater : cliff.foot)[kind];
        else tile = cliff.wall[kind];
        this.put(cliff.layer, x, y + row, tile);
        this.block(x, y + row);
      }
    }
    for (const { x, y, kind } of columns) {
      const foot = y + rows;
      const { foam, shadow } = cliff;
      const wet = (cx: number, cy: number) => inWater(cx, cy) && !top.get(cx, cy) && !walls.get(cx, cy);
      if (kind === "front") {
        if (wet(x, foot + 1)) this.put(cliff.layer, x, foot + 1, foam.s);
        for (let row = 1; row <= rows; row++) shade(x, foot + row, shadow.full);
        continue;
      }
      const out = kind === "w" ? -1 : 1;
      if (wet(x + out, y)) this.put(cliff.layer, x + out, y, kind === "w" ? foam.topW : foam.topE);
      for (let row = 1; row < rows; row++) if (wet(x + out, y + row)) this.put(cliff.layer, x + out, y + row, foam[kind]);
      if (wet(x + out, foot) && this.at(cliff.layer, x + out, foot) === 0) this.put(cliff.layer, x + out, foot, kind === "w" ? foam.sw : foam.se);
      if (wet(x, foot + 1)) this.put(cliff.layer, x, foot + 1, kind === "w" ? foam.sw : foam.se);
      this.put(shadow.layer, x, foot, kind === "w" ? shadow.footW : shadow.footE);
      for (let row = 1; row < rows; row++) shade(x, foot + row, shadow.full);
      shade(x, foot + rows, kind === "w" ? shadow.endW : shadow.endE);
    }
    return top;
  }

  /** A slope up a wall one row high, `width` cells wide, at the row of the wall. */
  ramp(cliffName: string, x: number, y: number, width = 2, layerName?: string) {
    const { ramp, shadow, ...cliff } = this.cliff(cliffName);
    const layer = layerName ?? cliff.layer;
    for (let step = 0; step < width; step++) {
      const tile = width === 1 ? ramp.single : step === 0 ? ramp.w : step === width - 1 ? ramp.e : ramp.middle;
      this.put(layer, x + step, y, tile);
      for (const row of [y - 1, y, y + 1]) this.open(x + step, row);
      this.put(shadow.layer, x + step, y + 1, "0");
    }
  }

  /** A ladder down a wall whose top row is `y`, `rows` high. */
  ladder(cliffName: string, x: number, y: number, rows = 2) {
    const { ladder } = this.cliff(cliffName);
    this.put(ladder.layer, x, y - 1, ladder.top);
    for (let row = 0; row < rows; row++) this.put(ladder.layer, x, y + row, ladder.body);
    for (let row = -1; row <= rows; row++) this.open(x, y + row);
  }

  /** Makes a cell walkable and keeps it so. */
  open(x: number, y: number) {
    this.solid.set(x, y, false);
    this.keep.set(x, y);
  }

  /**
   * Packed trees over `area`. They stand on a grid of 2 x 2 cells that starts at `origin`; a tree is drawn
   * wherever all four of its cells are in the area. Only the feet of the first row block, so the hero can
   * walk behind it, and no lanes are left open between the rows. With `near`, the ground people walk on, trees
   * well away from it go to the grove's flat layer. Returns the cells the trees cover.
   */
  grove(groveName: string, area: Mask, origin: Cell = { x: 0, y: 0 }, near?: Mask): Mask {
    const grove = Object.hasOwn(this.kit.groves, groveName) ? this.kit.groves[groveName] : undefined;
    if (!grove) throw new Error(`The map kit has no grove "${groveName}"`);
    const rng = this.rng.fork(`grove:${groveName}:${area.count()}`);
    const covered = this.mask();
    const stands = (x: number, y: number) => [area.get(x, y), area.get(x + 1, y), area.get(x, y + 1), area.get(x + 1, y + 1)].every(Boolean) && area.inside(x, y) && area.inside(x + 1, y + 1);
    const startX = ((origin.x % 2) + 2) % 2;
    const startY = ((origin.y % 2) + 2) % 2;
    const close = near && grove.farLayer ? near.grow(4) : null;
    const layerAt = (x: number, y: number) => (!close || close.get(x, y) ? grove.layer : grove.farLayer!);
    const trees: Cell[] = [];
    for (let y = startY; y < this.height; y += 2) for (let x = startX; x < this.width; x += 2) if (stands(x, y)) trees.push({ x, y });
    for (const { x, y } of trees) {
      const [tl, tr, bl, br] = grove.tree;
      for (const [dx, dy, tile] of [[0, 0, tl], [1, 0, tr], [0, 1, bl], [1, 1, br]] as const) this.put(layerAt(x + dx, y + dy), x + dx, y + dy, tile);
      covered.rect({ x, y, width: 2, height: 2 });
    }
    for (const { x, y } of trees) {
      if (grove.between.length === 0 || !stands(x + 2, y) || !stands(x, y + 2) || !stands(x + 2, y + 2)) continue;
      const { tiles } = rng.weighted(grove.between, (entry) => entry.weight);
      tiles.forEach((tile, index) => {
        const [col, row] = [x + 1 + (index % 2), y + 1 + Math.floor(index / 2)];
        this.put(layerAt(col, row), col, row, tile);
      });
    }
    for (const { x, y } of trees) {
      for (const col of [x, x + 1]) {
        this.block(col, y + 1);
        if (covered.get(col, y - 1)) this.block(col, y);
      }
    }
    return covered;
  }

  /**
   * A fence, a wall or rails through every cell of `cells`, joined to its neighbours. `joined` are cells it also
   * reaches out to without being drawn there (a gate in the fence).
   */
  line(lineName: string, cells: Mask, joined?: Mask) {
    const line = Object.hasOwn(this.kit.lines, lineName) ? this.kit.lines[lineName] : undefined;
    if (!line) throw new Error(`The map kit has no line "${lineName}"`);
    const rng = this.rng.fork(`line:${lineName}:${cells.count()}`);
    const on = (x: number, y: number) => cells.inside(x, y) && (cells.get(x, y) || joined?.get(x, y) === true);
    cells.each((x, y) => {
      const joint = [on(x, y - 1) ? "n" : "", on(x + 1, y) ? "e" : "", on(x, y + 1) ? "s" : "", on(x - 1, y) ? "w" : ""].join("");
      const variants = line.variants?.[joint];
      this.put(line.layer, x, y, variants ? rng.pick(variants) : (line.tiles[joint] ?? line.tiles.any));
      if (line.solid) this.block(x, y);
    });
  }

  /**
   * An indoor room: a floor over `area` (cells, the walls go round it) with a wall seen from the front along the
   * top. `doors` are columns of the bottom wall left open, one cell deep.
   */
  room(roomName: string, area: CellRect, doors: readonly number[] = []) {
    const room = Object.hasOwn(this.kit.rooms, roomName) ? this.kit.rooms[roomName] : undefined;
    if (!room) throw new Error(`The map kit has no room "${roomName}"`);
    const rng = this.rng.fork(`room:${roomName}:${area.x}:${area.y}`);
    const { x, y, width, height } = area;
    const [right, bottom] = [x + width, y + height];
    for (let row = y - 1; row <= bottom; row++) {
      for (let col = x - 1; col <= right; col++) {
        const inside = col >= x && col < right && row >= y && row < bottom;
        if (inside || (row === bottom && doors.includes(col))) {
          this.put(room.layer, col, row, this.fillTile(room, rng));
          // The doorway stays clear. The floor is only walkable: furniture stands on it.
          if (inside) this.solid.set(col, row, false);
          else this.open(col, row);
          continue;
        }
        const vertical = row < y ? "n" : row === bottom ? "s" : "";
        const horizontal = col < x ? "w" : col === right ? "e" : "";
        this.put(room.wallLayer, col, row, room[`${vertical}${horizontal}` as "n" | "nw"]);
        this.block(col, row);
      }
    }
  }

  /** Whether a stamp fits at (x, y), its top left cell: inside the map and clear of `taken`. */
  fits(stampName: string, x: number, y: number, taken: Mask, margin = 0): boolean {
    const { width, height } = this.stampOf(stampName);
    for (let row = y - margin; row < y + height + margin; row++) {
      for (let col = x - margin; col < x + width + margin; col++) {
        const own = row >= y && row < y + height && col >= x && col < x + width;
        if (!taken.inside(col, row)) {
          if (own) return false;
        } else if (taken.get(col, row) || (own && this.keep.get(col, row))) return false;
      }
    }
    return true;
  }

  /** Draws a stamp with its top left cell at (x, y). With `taken`, only where it fits; says whether it was drawn. */
  stamp(stampName: string, x: number, y: number, options: PlaceOptions = {}): boolean {
    const stamp = this.stampOf(stampName);
    if (options.taken && !this.fits(stampName, x, y, options.taken, options.margin)) return false;
    for (const { layer, rows } of stamp.layers) {
      rows.forEach((row, dy) => row.forEach((tile, dx) => {
        if (tile !== "0" && tile !== ".") this.put(layer, x + dx, y + dy, tile);
      }));
    }
    stamp.solid.forEach((row, dy) => row.forEach((solid, dx) => {
      if (solid) this.block(x + dx, y + dy);
    }));
    options.taken?.rect({ x, y, width: stamp.width, height: stamp.height });
    return true;
  }

  /**
   * Scatters stamps over `area`: tries `area.count() * density` places and keeps the ones with room. What is
   * placed is added to `taken`.
   */
  scatter(area: Mask, stamps: readonly { stamp: string; weight: number }[], density: number, taken: Mask, margin = 0, name = "scatter"): number {
    const cells = area.list();
    if (cells.length === 0 || stamps.length === 0) return 0;
    const rng = this.rng.fork(`${name}:${cells.length}`);
    let placed = 0;
    for (let attempt = 0; attempt < Math.round(cells.length * density); attempt++) {
      const { x, y } = rng.pick(cells);
      const { stamp } = rng.weighted(stamps, (entry) => entry.weight);
      const { width, height } = this.stampOf(stamp);
      const inside = [0, 1].every((col) => [0, 1].every((row) => area.get(x + col * (width - 1), y + row * (height - 1))));
      if (inside && this.stamp(stamp, x, y, { taken, margin })) placed++;
    }
    return placed;
  }

  /** Adds an object to the map's object layer. Its number is given in order, or `id` for one that must not change. */
  object(object: NewObject, id?: number): TiledObject {
    const number = id ?? this.nextObject;
    this.nextObject = Math.max(this.nextObject, number + 1);
    const properties: TiledProperty[] = Object.entries(object.props ?? {}).map(([name, value]) => ({
      name,
      type: typeof value === "boolean" ? "bool" : typeof value === "number" ? (Number.isInteger(value) ? "int" : "float") : "string",
      value,
    }));
    const point = object.width === undefined && object.tile === undefined;
    const added: TiledObject = {
      id: number,
      name: object.name ?? "",
      type: object.class,
      x: object.x,
      y: object.y,
      width: object.width ?? (object.tile ? TILE : 0),
      height: object.height ?? (object.tile ? TILE : 0),
      ...(point ? { point: true } : {}),
      ...(object.tile ? { gid: this.gid(object.tile) } : {}),
      ...(properties.length > 0 ? { properties } : {}),
    };
    this.objects.push({ rotation: 0, visible: true, ...added } as TiledObject);
    return added;
  }

  /** The feet position, in pixels, of someone standing in the middle of a cell. */
  static feet(cell: Cell): Cell {
    return { x: cell.x * TILE + TILE / 2, y: cell.y * TILE + TILE - 4 };
  }

  static pixels(area: CellRect): CellRect {
    return { x: area.x * TILE, y: area.y * TILE, width: area.width * TILE, height: area.height * TILE };
  }

  /** The map as Tiled saves it, with its tilesets as files. Empty layers are left out. `collisionTile` marks what blocks. */
  toTiled(collisionTile: TileRef, properties: Record<string, string | number | boolean> = {}): TiledMap {
    const layers: TiledLayer[] = [];
    let id = 1;
    const base = { x: 0, y: 0, opacity: 1, visible: true };
    for (const spec of this.kit.layers) {
      const data = spec.collision ? Array.from(this.solid.cells, (cell) => (cell ? this.gid(collisionTile) : 0)) : this.grids.get(spec.name)!;
      if (!spec.collision && data.every((value) => value === 0)) continue;
      const props: TiledProperty[] = [
        ...(spec.sort ? [{ name: "sort", type: "string", value: spec.sort }] : []),
        ...(spec.collision ? [{ name: "collision", type: "bool", value: true }] : []),
      ];
      layers.push({
        ...base,
        id: id++,
        name: spec.name,
        type: "tilelayer",
        width: this.width,
        height: this.height,
        data,
        ...(spec.visible === false ? { visible: false } : {}),
        ...(spec.opacity !== undefined ? { opacity: spec.opacity } : {}),
        ...(props.length > 0 ? { properties: props } : {}),
      });
    }
    layers.push({ ...base, id: id++, name: "objects", type: "objectgroup", draworder: "topdown", objects: this.objects });
    const mapProps: TiledProperty[] = Object.entries(properties).map(([name, value]) => ({ name, type: typeof value === "boolean" ? "bool" : typeof value === "number" ? "int" : "string", value }));
    return {
      compressionlevel: -1,
      height: this.height,
      infinite: false,
      layers,
      nextlayerid: id,
      nextobjectid: this.nextObject,
      orientation: "orthogonal",
      ...(mapProps.length > 0 ? { properties: mapProps } : {}),
      renderorder: "right-down",
      tiledversion: "1.11.2",
      tileheight: TILE,
      tilesets: this.kit.tilesets.map(({ id: tileset, file }) => ({ firstgid: this.firstgids[tileset], source: file })),
      tilewidth: TILE,
      type: "map",
      version: "1.10",
      width: this.width,
    } as TiledMap;
  }
}
