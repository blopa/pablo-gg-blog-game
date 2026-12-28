import { TILE } from "../config";
import { type Cell, type CellRect, Mask } from "../mapgen/mask";
import { MapPainter } from "../mapgen/painter";
import type { Rng } from "../mapgen/random";
import type { Biome, PlaceRules } from "./catalog";
import type { Link, Plan, Room } from "./plan";

// What the steps of building a place share (build.ts, puzzle-rooms.ts): the map so far, and finding room in it.

export type Way = Link & { axis: "x" | "y"; /** The middle line of the road, and where it leaves one room and enters the other. */ at: number; start: number; end: number };

export const right = (area: CellRect) => area.x + area.width;
export const bottom = (area: CellRect) => area.y + area.height;
export const middle = (area: CellRect): Cell => ({ x: area.x + Math.floor(area.width / 2), y: area.y + Math.floor(area.height / 2) });

export type Work = {
  painter: MapPainter;
  plan: Plan;
  ways: Way[];
  open: Mask;
  /** Ground nothing more may be put on. */
  taken: Mask;
  biome: Biome;
  rules: PlaceRules;
  map: string;
  rng: Rng;
};

/** The cells across a road at `along` that are not blocked by anything, scanned out from its middle. */
export function acrossWay(work: Work, way: Way, along: number): Cell[] {
  const cells: Cell[] = [];
  const cell = (offset: number): Cell => (way.axis === "x" ? { x: along, y: way.at + offset } : { x: way.at + offset, y: along });
  for (const step of [-1, 1]) {
    for (let offset = step === 1 ? 0 : -1; Math.abs(offset) < 9; offset += step) {
      const at = cell(offset);
      if (work.painter.solid.get(at.x, at.y)) break;
      cells.push(at);
    }
  }
  return cells.sort((a, b) => a.x - b.x || a.y - b.y);
}

/**
 * Where to shut a road: the narrowest places across it, out of the rooms. The one nearest `room` first.
 */
export function narrow(work: Work, way: Way, room: Room): number[] {
  const at = way.axis === "x" ? middle(room.area).x : middle(room.area).y;
  const spots: { along: number; width: number }[] = [];
  for (let along = way.start; along <= way.end; along++) spots.push({ along, width: acrossWay(work, way, along).length });
  return spots.sort((a, b) => a.width - b.width || Math.abs(a.along - at) - Math.abs(b.along - at)).map((spot) => spot.along);
}

export const tileAt = (cell: Cell) => ({ x: cell.x * TILE, y: (cell.y + 1) * TILE, width: TILE, height: TILE });

/** A free cell of a room: far from its ways in when `deep`, with nothing around it, and not one to `avoid` if there is another. */
export function spotIn(work: Work, room: Room, rng: Rng, options: { deep?: boolean; margin?: number; near?: Cell; avoid?: (cell: Cell) => boolean } = {}): Cell {
  const { ways, taken, painter } = work;
  const { area } = room;
  const doors = ways.filter((way) => way.from === room.id || way.to === room.id).map((way): Cell => {
    const { x, y } = middle(area);
    if (way.axis === "x") return { x: way.end < x ? area.x : right(area), y: way.at };
    return { x: way.at, y: way.end < y ? area.y : bottom(area) };
  });
  const free = (x: number, y: number, margin: number) => {
    for (let dy = -margin; dy <= margin; dy++) for (let dx = -margin; dx <= margin; dx++) if (taken.get(x + dx, y + dy) || painter.solid.get(x + dx, y + dy)) return false;
    return true;
  };
  for (let margin = options.margin ?? 1; margin >= 0; margin--) {
    const cells: { cell: Cell; score: number }[] = [];
    for (let y = area.y + 1; y < bottom(area) - 1; y++) {
      for (let x = area.x + 1; x < right(area) - 1; x++) {
        if (!work.open.get(x, y) || !free(x, y, margin)) continue;
        const away = Math.min(12, ...doors.map((door) => Math.hypot(door.x - x, door.y - y)));
        const close = options.near ? -Math.hypot(options.near.x - x, options.near.y - y) * 2 : 0;
        const bad = options.avoid?.({ x, y }) ? -1000 : 0;
        cells.push({ cell: { x, y }, score: (options.deep ? away * 2 : Math.min(away, 4)) + close + bad + rng.next() * 5 });
      }
    }
    if (cells.length > 0) return cells.reduce((best, entry) => (entry.score > best.score ? entry : best)).cell;
  }
  return middle(area);
}

/** Marks a cell (and `margin` cells round it) as used, and gives it back. */
export function claim(work: Work, cell: Cell, margin = 0): Cell {
  work.taken.rect({ x: cell.x - margin, y: cell.y - margin, width: margin * 2 + 1, height: margin * 2 + 1 });
  return cell;
}

export const feet = (cell: Cell) => MapPainter.feet(cell);

