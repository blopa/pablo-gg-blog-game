import type { Rect } from "./combat";
import { TILE } from "./config";
import type { Vec } from "./input";
import { normalize } from "./input";

// How enemies get to the hero round whatever stands between them. One map of distances is made from the cell the
// hero is in, and everybody walks down it, so ten enemies cost the same as one. With nothing in between they go
// straight, which looks better than following cells. Pure: the scene says what is solid.

export type Cell = { x: number; y: number };
/** Whether a cell cannot be walked through. Outside the map is solid. */
export type Solid = (cell: Cell) => boolean;

/** How many steps from the hero the map of distances goes: a bit more than a big room. */
export const WAY_REACH = 34;

/** The box at the feet that touches walls. */
export type Body = { width: number; height: number };
const BODY: Body = { width: 10, height: 6 };

const key = ({ x, y }: Cell) => y * 4096 + x;
const SIDES: readonly Cell[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const AROUND: readonly Cell[] = [...SIDES, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }];

/** The cell somebody stands in: the middle of the box at the feet, not the line under them. */
export const cellAt = ({ x, y }: Vec): Cell => ({ x: Math.floor(x / TILE), y: Math.floor((y - BODY.height / 2) / TILE) });

/** Where the feet go to stand in the middle of a cell. */
const standing = ({ x, y }: Cell): Vec => ({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 + BODY.height / 2 });

export type Ways = {
  /** Steps to the hero from each cell somebody could walk from. */
  readonly steps: ReadonlyMap<number, number>;
  readonly solid: Solid;
};

/** The distances to `hero`, breadth first. */
export function waysTo(hero: Vec, solid: Solid, reach = WAY_REACH): Ways {
  const start = cellAt(hero);
  const steps = new Map([[key(start), 0]]);
  let edge = [start];
  for (let step = 1; step <= reach && edge.length > 0; step++) {
    const next: Cell[] = [];
    for (const at of edge) {
      for (const side of SIDES) {
        const cell = { x: at.x + side.x, y: at.y + side.y };
        if (steps.has(key(cell)) || solid(cell)) continue;
        steps.set(key(cell), step);
        next.push(cell);
      }
    }
    edge = next;
  }
  return { steps, solid };
}

/** Whether somebody of this size could go from one spot to another in a straight line without touching anything. */
export function isClear(from: Vec, to: Vec, solid: Solid, body: Body = BODY): boolean {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / (TILE / 4)));
  // Whoever already touches something (pushed into a corner by a hit) is not held by it.
  const own = cellAt(from);
  for (let index = 1; index <= count; index++) {
    const at = { x: from.x + ((to.x - from.x) * index) / count, y: from.y + ((to.y - from.y) * index) / count };
    const box: Rect = { x: at.x - body.width / 2, y: at.y - body.height, width: body.width, height: body.height };
    for (const x of [box.x, box.x + box.width - 0.01]) {
      for (const y of [box.y, box.y + box.height - 0.01]) {
        const cell = { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
        if (index < count && Math.abs(cell.x - own.x) + Math.abs(cell.y - own.y) <= 1 && index * (TILE / 4) < TILE / 2) continue;
        if (solid(cell)) return false;
      }
    }
  }
  return true;
}

/** Which way to walk from `feet` to get to the hero, or null when there is no way (or it is too long). */
export function wayFrom(ways: Ways, feet: Vec): Vec | null {
  const at = cellAt(feet);
  const here = ways.steps.get(key(at)) ?? Infinity;
  let best: { cell: Cell; steps: number } | null = null;
  for (const side of AROUND) {
    const cell = { x: at.x + side.x, y: at.y + side.y };
    const steps = ways.steps.get(key(cell));
    if (steps === undefined || steps >= here || (best && steps >= best.steps)) continue;
    // No cutting a corner: both cells beside a diagonal step have to be free.
    if (side.x !== 0 && side.y !== 0 && (ways.solid({ x: at.x + side.x, y: at.y }) || ways.solid({ x: at.x, y: at.y + side.y }))) continue;
    best = { cell, steps };
  }
  if (!best) return null;
  const to = standing(best.cell);
  return normalize({ x: to.x - feet.x, y: to.y - feet.y });
}
