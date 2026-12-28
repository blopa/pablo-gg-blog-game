import type { Rng } from "./mapgen/random";

// The puzzles of the maps, apart from Phaser. A Puzzle object is a rectangle with a kind; the Stones, Blocks
// and Plates in it are its pieces. Solving it sets a flag (puzzleFlag), and whatever waits for that flag (a
// Barrier, a Scrap, a Chest) opens or appears. Four kinds:
//
//   order    press the stones in the order something nearby says. A wrong one puts them all out.
//   echo     the stones light up one after another; press them back in the same order.
//   lights   pressing a stone turns it and the ones next to it on or off. Light them all.
//   blocks   push the blocks onto the plates.
//
// The build plays every puzzle of the generated places to the end (solveLights, solveBlocks), so none of them
// can be impossible.

export const PUZZLE_KINDS = ["order", "echo", "lights", "blocks"] as const;
export type PuzzleKind = (typeof PUZZLE_KINDS)[number];

/** The flag set when a puzzle is solved, kept in the save. */
export const puzzleFlag = (map: string, name: string) => `puzzle.${map}.${name}`;

// ------------------------------------------------------------------------------------------------
// order and echo: a sequence
// ------------------------------------------------------------------------------------------------

export type SequenceResult = { pressed: number[]; outcome: "right" | "wrong" | "solved" };

/**
 * Presses stone `id`. `order` is every stone's id in the order they go; `pressed` is what was pressed right so
 * far. A stone already lit does nothing. A wrong stone starts over, and when it is the first one of the order
 * it counts as the new start.
 */
export function pressInOrder(order: readonly number[], pressed: readonly number[], id: number): SequenceResult {
  if (pressed.includes(id)) return { pressed: [...pressed], outcome: "right" };
  if (order[pressed.length] !== id) return { pressed: id === order[0] ? [id] : [], outcome: "wrong" };
  const next = [...pressed, id];
  return { pressed: next, outcome: next.length === order.length ? "solved" : "right" };
}

/** Which stone is lit `ms` into the show of an echo: each one for `onMs`, then a gap. Null in the gaps and when it is over. */
export function echoAt(order: readonly number[], ms: number, onMs = 420, gapMs = 180): number | null {
  const step = Math.floor(ms / (onMs + gapMs));
  if (ms < 0 || step >= order.length) return null;
  return ms - step * (onMs + gapMs) < onMs ? order[step] : null;
}

export const echoLength = (order: readonly number[], onMs = 420, gapMs = 180) => order.length * (onMs + gapMs);

// ------------------------------------------------------------------------------------------------
// lights
// ------------------------------------------------------------------------------------------------

export type Spot = { id: number; x: number; y: number };

/** The stones each stone turns: itself and the ones up, down and beside it, at most `reach` pixels away. */
export function neighbours(stones: readonly Spot[], reach: number): Map<number, number[]> {
  return new Map(
    stones.map((stone) => [
      stone.id,
      stones.filter((other) => other.id === stone.id || (Math.hypot(other.x - stone.x, other.y - stone.y) <= reach && (Math.abs(other.x - stone.x) < 4 || Math.abs(other.y - stone.y) < 4))).map((other) => other.id),
    ]),
  );
}

/** The lit stones after pressing `id`. */
export function pressLight(lit: ReadonlySet<number>, links: ReadonlyMap<number, readonly number[]>, id: number): Set<number> {
  const next = new Set(lit);
  for (const other of links.get(id) ?? []) if (!next.delete(other)) next.add(other);
  return next;
}

/** The fewest presses that light every stone, or null when nothing does. Up to about 12 stones. */
export function solveLights(ids: readonly number[], links: ReadonlyMap<number, readonly number[]>, lit: ReadonlySet<number>): number[] | null {
  const bit = new Map(ids.map((id, index) => [id, 1 << index]));
  const mask = (list: Iterable<number>) => [...list].reduce((sum, id) => sum | (bit.get(id) ?? 0), 0);
  const all = (1 << ids.length) - 1;
  const start = mask(lit);
  const moves = ids.map((id) => mask(links.get(id) ?? [id]));
  let best: number[] | null = null;
  // Pressing twice is not pressing, and the order does not matter: every set of stones, once.
  for (let presses = 0; presses < 1 << ids.length; presses++) {
    let state = start;
    const chosen: number[] = [];
    for (let index = 0; index < ids.length; index++) {
      if (!(presses & (1 << index))) continue;
      state ^= moves[index];
      chosen.push(ids[index]);
    }
    if (state === all && (!best || chosen.length < best.length)) best = chosen;
  }
  return best;
}

/** Which stones start lit: everything lit, with a few presses taken back. Never solved already. */
export function scrambleLights(ids: readonly number[], links: ReadonlyMap<number, readonly number[]>, presses: number, rng: Rng): Set<number> {
  for (let attempt = 0; attempt < 20; attempt++) {
    let lit = new Set(ids);
    for (const id of rng.shuffle(ids).slice(0, Math.max(1, Math.min(presses, ids.length)))) lit = pressLight(lit, links, id);
    if (lit.size < ids.length) return lit;
  }
  return new Set();
}

// ------------------------------------------------------------------------------------------------
// blocks
// ------------------------------------------------------------------------------------------------

export type GridCell = { x: number; y: number };
export type Push = { block: GridCell; to: GridCell };

const STEPS: readonly GridCell[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const cellKey = ({ x, y }: GridCell) => `${x},${y}`;

/**
 * Which way a block goes when the hero leans on it from `feet`: away from him, along the axis he is walking on.
 * Null when he is not walking into it.
 */
export function pushDirection(feet: GridCell, block: GridCell, move: GridCell): GridCell | null {
  const across = Math.abs(move.x) >= Math.abs(move.y);
  const dir = across ? { x: Math.sign(move.x), y: 0 } : { x: 0, y: Math.sign(move.y) };
  if (dir.x === 0 && dir.y === 0) return null;
  const offset = { x: block.x - feet.x, y: block.y - feet.y };
  const ahead = offset.x * dir.x + offset.y * dir.y;
  const beside = Math.abs(across ? offset.y : offset.x);
  return ahead > 0 && beside < 0.7 ? dir : null;
}

/**
 * Pushes that put a block on every plate, for a hero who starts at `start` and may walk where `free` says, or
 * null when there are none (within `limit` states). A* over where the blocks are and which cells he can get to,
 * led by how many pushes each block is from a plate, so the answer has the fewest pushes. Cells are numbered,
 * since the build runs this thousands of times.
 */
export function solveBlocks(free: (cell: GridCell) => boolean, blocks: readonly GridCell[], plates: readonly GridCell[], start: GridCell, limit = 60000): Push[] | null {
  // The floor he could ever stand on, blocks aside.
  const floor = new Map([[cellKey(start), start]]);
  for (const queue = [start]; queue.length > 0; ) {
    const at = queue.pop()!;
    for (const step of STEPS) {
      const next = { x: at.x + step.x, y: at.y + step.y };
      if (floor.has(cellKey(next)) || !free(next)) continue;
      floor.set(cellKey(next), next);
      queue.push(next);
    }
  }
  const cells = [...floor.values()];
  const numbers = new Map(cells.map((cell, index) => [cellKey(cell), index]));
  const numberOf = (cell: GridCell) => numbers.get(cellKey(cell)) ?? -1;
  /** The cell on each side of each cell, or -1: right, left, down, up, as in STEPS. */
  const beside = cells.map((cell) => STEPS.map((step) => numberOf({ x: cell.x + step.x, y: cell.y + step.y })));
  const goals = plates.map(numberOf);
  const boxes = blocks.map(numberOf);
  if (goals.includes(-1) || boxes.includes(-1)) return null;

  const guess = pushesLeft(beside, goals);

  type Node = { boxes: number[]; hero: number; pushes: number; before: Node | null; push: Push | null };
  const seen = new Set<string>();
  const mark = new Int32Array(cells.length).fill(-1);
  const stack = new Int32Array(cells.length);
  let round = 0;
  // One list per total number of pushes a state would need at the very least. The guess never falls short by
  // more than it did a push earlier, so the lists are emptied in order.
  const queues: Node[][] = [];
  const add = (node: Node) => {
    const total = node.pushes + guess(node.boxes);
    if (total < Infinity) (queues[total] ??= []).push(node);
  };
  add({ boxes, hero: numberOf(start), pushes: 0, before: null, push: null });
  for (let total = 0; total < queues.length; total++) {
    for (let node = queues[total]?.pop(); node; node = queues[total].pop()) {
      const from = node;
      // Where he can walk now. Two places he can walk between are the same state, named by its lowest cell.
      round++;
      let lowest = from.hero;
      let size = 0;
      stack[size++] = from.hero;
      mark[from.hero] = round;
      while (size > 0) {
        const at = stack[--size];
        if (at < lowest) lowest = at;
        for (const next of beside[at]) {
          if (next === -1 || mark[next] === round || from.boxes.includes(next)) continue;
          mark[next] = round;
          stack[size++] = next;
        }
      }
      const key = `${from.boxes.toSorted((a, b) => a - b).join()}|${lowest}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (goals.every((goal) => from.boxes.includes(goal))) {
        const pushes: Push[] = [];
        for (let at: Node | null = from; at?.push; at = at.before) pushes.unshift(at.push);
        return pushes;
      }
      if (seen.size > limit) return null;
      from.boxes.forEach((box, index) => {
        for (let side = 0; side < 4; side++) {
          const to = beside[box][side];
          // He stands on the side opposite to where it goes.
          const behind = beside[box][side ^ 1];
          if (to === -1 || behind === -1 || mark[behind] !== round || from.boxes.includes(to)) continue;
          add({ boxes: from.boxes.with(index, to), hero: box, pushes: from.pushes + 1, before: from, push: { block: cells[box], to: cells[to] } });
        }
      });
    }
  }
  return null;
}

/**
 * The fewest pushes that could put a block on every plate if the blocks were not in each other's way, for blocks
 * anywhere: Infinity when one of the plates can no longer get one (every block it could have is in a corner).
 */
function pushesLeft(beside: readonly (readonly number[])[], goals: readonly number[]): (boxes: readonly number[]) => number {
  // Backwards from each plate: a block pulled off it one cell at a time, with room for whoever pulls.
  const distances = goals.map((goal) => {
    const distance = new Array<number>(beside.length).fill(Infinity);
    distance[goal] = 0;
    for (let queue = [goal]; queue.length > 0; ) {
      const following: number[] = [];
      for (const at of queue) {
        for (const to of beside[at].map((next, side) => (next !== -1 && beside[next][side] !== -1 ? next : -1))) {
          if (to === -1 || distance[to] < Infinity) continue;
          distance[to] = distance[at] + 1;
          following.push(to);
        }
      }
      queue = following;
    }
    return distance;
  });
  // The best way to share the blocks out between the plates. There are never more than a few of either.
  const share = (boxes: readonly number[], goal: number, used: number): number => {
    if (goal === goals.length) return 0;
    let best = Infinity;
    boxes.forEach((box, index) => {
      if (used & (1 << index) || distances[goal][box] === Infinity) return;
      best = Math.min(best, distances[goal][box] + share(boxes, goal + 1, used | (1 << index)));
    });
    return best;
  };
  return (boxes) => share(boxes, 0, 0);
}

/**
 * Block puzzles made backwards: the blocks start on the plates and get dragged off them, `pulls` times, so there
 * is always a way to push them back. Gives where they end up, or null when he could no longer get to `start`.
 */
export function draggedBlocks(free: (cell: GridCell) => boolean, plates: readonly GridCell[], start: GridCell, pulls: number, rng: { pick: <T>(list: readonly T[]) => T }): GridCell[] | null {
  const blocks = plates.map((plate) => ({ ...plate }));
  const at = (cell: GridCell) => blocks.some((block) => cellKey(block) === cellKey(cell));
  const clear = (cell: GridCell) => free(cell) && !at(cell);
  const reach = (from: GridCell) => {
    const seen = new Set([cellKey(from)]);
    for (const queue = [from]; queue.length > 0; ) {
      const cell = queue.pop()!;
      for (const step of STEPS) {
        const next = { x: cell.x + step.x, y: cell.y + step.y };
        if (seen.has(cellKey(next)) || !clear(next)) continue;
        seen.add(cellKey(next));
        queue.push(next);
      }
    }
    return seen;
  };
  if (at(start)) return null;
  let hero = start;
  for (let pull = 0; pull < pulls; pull++) {
    const seen = reach(hero);
    const ways = blocks.flatMap((block, index) =>
      STEPS.map((step) => ({ index, to: { x: block.x + step.x, y: block.y + step.y }, back: { x: block.x + step.x * 2, y: block.y + step.y * 2 } })).filter(({ to, back }) => seen.has(cellKey(to)) && clear(back)),
    );
    if (ways.length === 0) break;
    const { index, to, back } = rng.pick(ways);
    blocks[index] = to;
    hero = back;
  }
  return !at(start) && reach(hero).has(cellKey(start)) ? blocks : null;
}

/** Whether every plate has a block on it. */
export const platesCovered = (blocks: readonly GridCell[], plates: readonly GridCell[]) => plates.length > 0 && plates.every((plate) => blocks.some((block) => block.x === plate.x && block.y === plate.y));
