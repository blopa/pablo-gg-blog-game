import { describe, expect, it } from "vitest";
import { createRng } from "@/lib/mapgen/random";
import { draggedBlocks, echoAt, echoLength, neighbours, platesCovered, pressInOrder, pressLight, puzzleFlag, pushDirection, scrambleLights, solveBlocks, solveLights } from "@/lib/puzzles";

/** Three by three stones, 32 px apart: ids 1 to 9, row by row. */
const grid = Array.from({ length: 9 }, (_, index) => ({ id: index + 1, x: (index % 3) * 32, y: Math.floor(index / 3) * 32 }));

/** `#` wall, `@` hero, `o` block, `x` plate, anything else floor. */
function room(rows: string[]) {
  const find = (mark: string) => rows.flatMap((row, y) => [...row].flatMap((char, x) => (char === mark ? [{ x, y }] : [])));
  return { free: ({ x, y }: { x: number; y: number }) => rows[y]?.[x] !== undefined && rows[y][x] !== "#", blocks: find("o"), plates: find("x"), start: find("@")[0] };
}
const solve = (rows: string[]) => {
  const { free, blocks, plates, start } = room(rows);
  return solveBlocks(free, blocks, plates, start);
};

describe("a sequence of stones", () => {
  it("goes on with the right stone and ends with the last", () => {
    expect(pressInOrder([5, 2, 9], [], 5)).toEqual({ pressed: [5], outcome: "right" });
    expect(pressInOrder([5, 2, 9], [5, 2], 9)).toEqual({ pressed: [5, 2, 9], outcome: "solved" });
  });

  it("puts them all out on a wrong one, unless it is the first of the order", () => {
    expect(pressInOrder([5, 2, 9], [5], 9)).toEqual({ pressed: [], outcome: "wrong" });
    expect(pressInOrder([5, 2, 9], [], 2)).toEqual({ pressed: [], outcome: "wrong" });
  });

  it("does nothing for a stone that is already lit", () => {
    expect(pressInOrder([5, 2, 9], [5, 2], 5)).toEqual({ pressed: [5, 2], outcome: "right" });
  });

  it("shows an echo one stone at a time, with gaps", () => {
    expect(echoAt([5, 2], 0, 100, 50)).toBe(5);
    expect(echoAt([5, 2], 120, 100, 50)).toBeNull();
    expect(echoAt([5, 2], 160, 100, 50)).toBe(2);
    expect(echoAt([5, 2], 300, 100, 50)).toBeNull();
    expect(echoAt([5, 2], -1, 100, 50)).toBeNull();
    expect(echoLength([5, 2], 100, 50)).toBe(300);
  });
});

describe("lights", () => {
  const links = neighbours(grid, 40);

  it("turns a stone and the ones beside it, not the ones across a corner", () => {
    expect(links.get(5)?.toSorted()).toEqual([2, 4, 5, 6, 8]);
    expect(links.get(1)?.toSorted()).toEqual([1, 2, 4]);
    expect([...pressLight(new Set([1, 2]), links, 1)].toSorted()).toEqual([4]);
  });

  it("finds the fewest presses, and says when there are none", () => {
    const ids = grid.map((stone) => stone.id);
    const lit = pressLight(new Set(ids), links, 5);
    expect(solveLights(ids, links, lit)).toEqual([5]);
    // Two stones that always turn together can never differ.
    expect(solveLights([1, 2], new Map([[1, [1, 2]], [2, [1, 2]]]), new Set([1]))).toBeNull();
  });

  it("scrambles into something unsolved that can be solved", () => {
    const ids = grid.map((stone) => stone.id);
    for (let seed = 0; seed < 25; seed++) {
      const lit = scrambleLights(ids, links, 3, createRng(seed));
      expect(lit.size).toBeLessThan(ids.length);
      const presses = solveLights(ids, links, lit);
      expect(presses).not.toBeNull();
      expect(presses!.length).toBeLessThanOrEqual(3);
      expect(presses!.reduce((state, id) => pressLight(state, links, id), lit).size).toBe(ids.length);
    }
  });
});

describe("blocks", () => {
  it("finds the fewest pushes", () => {
    expect(solve(["######", "#@o.x#", "######"])).toHaveLength(2);
    expect(solve(["######", "#....#", "#@o..#", "#...x#", "######"])).toHaveLength(3);
  });

  it("knows when a block is stuck", () => {
    expect(solve(["#####", "#o..#", "#.@x#", "#####"])).toBeNull();
    expect(solve(["#####", "#x.o#", "#@..#", "#####"])).toBeNull();
  });

  it("walks round and uses one block per plate", () => {
    const pushes = solve(["#######", "#.....#", "#.o.o.#", "#x...x#", "#..@..#", "#######"]);
    expect(pushes).not.toBeNull();
    expect(pushes!.length).toBe(4);
  });

  it("gives up past its limit instead of running for ever", () => {
    const { free, blocks, plates, start } = room(["#######", "#.....#", "#.o.o.#", "#x...x#", "#..@..#", "#######"]);
    expect(solveBlocks(free, blocks, plates, start, 2)).toBeNull();
  });

  it("is covered only when every plate has a block", () => {
    expect(platesCovered([{ x: 1, y: 1 }], [{ x: 1, y: 1 }])).toBe(true);
    expect(platesCovered([{ x: 1, y: 1 }], [{ x: 1, y: 1 }, { x: 2, y: 1 }])).toBe(false);
    expect(platesCovered([{ x: 1, y: 1 }], [])).toBe(false);
  });

  it("moves away from whoever leans on it, and only when they do", () => {
    expect(pushDirection({ x: 0, y: 0 }, { x: 1, y: 0.2 }, { x: 1, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(pushDirection({ x: 0, y: 2 }, { x: 0, y: 1 }, { x: 0.1, y: -1 })).toEqual({ x: 0, y: -1 });
    expect(pushDirection({ x: 2, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 })).toBeNull();
    expect(pushDirection({ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 1, y: 0 })).toBeNull();
    expect(pushDirection({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 })).toBeNull();
  });
});

it("names the flag of a puzzle after its map", () => {
  expect(puzzleFlag("post_a", "room_2")).toBe("puzzle.post_a.room_2");
});

describe("solveBlocks: extra cases", () => {
  it("finds the fewest pushes around an interior wall on a hand-checked layout", () => {
    // Must go down 3, right 2, up 1 around the central wall (6 pushes total).
    const layout = [
      "#######",
      "#.....#",
      "#.o#..#",
      "#..#..#",
      "#..#x.#",
      "#.....#",
      "#@....#",
      "#######",
    ];
    const { free, blocks, plates, start } = room(layout);
    const pushes = solveBlocks(free, blocks, plates, start);
    expect(pushes).not.toBeNull();
    expect(pushes).toHaveLength(6);

    const moved = blocks.map((block) => ({ ...block }));
    for (const push of pushes!) {
      const index = moved.findIndex((block) => block.x === push.block.x && block.y === push.block.y);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(free(push.to)).toBe(true);
      moved[index] = push.to;
    }
    expect(platesCovered(moved, plates)).toBe(true);
  });

  it("returns null when a block is trapped in a corner away from its plate", () => {
    expect(solve(["######", "#.##.#", "#.#o.#", "#...x#", "#@...#", "######"])).toBeNull();
    expect(solve(["#####", "#..o#", "#x..#", "#@..#", "#####"])).toBeNull();
  });

  it("solves a two-block, two-plate puzzle where the blocks start in each other's way", () => {
    const layout = [
      "########",
      "#......#",
      "#@oo.xx#",
      "#......#",
      "#......#",
      "########",
    ];
    const { free, blocks, plates, start } = room(layout);
    const pushes = solveBlocks(free, blocks, plates, start);
    expect(pushes).not.toBeNull();
    expect(pushes).toHaveLength(8);

    const moved = blocks.map((block) => ({ ...block }));
    for (const push of pushes!) {
      const index = moved.findIndex((block) => block.x === push.block.x && block.y === push.block.y);
      expect(index).toBeGreaterThanOrEqual(0);
      moved[index] = push.to;
    }
    expect(platesCovered(moved, plates)).toBe(true);
  });
});

describe("draggedBlocks", () => {
  it("always produces a layout solvable by solveBlocks and never leaves a block on start", () => {
    const { free, plates, start } = room([
      "#########",
      "#.......#",
      "#..x.x..#",
      "#.......#",
      "#...@...#",
      "#########",
    ]);
    let generated = 0;
    for (let seed = 0; seed < 40; seed++) {
      const placed = draggedBlocks(free, plates, start, 8, createRng(seed));
      if (!placed) continue;
      generated++;
      expect(placed.some((block) => block.x === start.x && block.y === start.y)).toBe(false);
      const solution = solveBlocks(free, placed, plates, start);
      expect(solution, `seed ${seed}`).not.toBeNull();
      expect(solution!.length).toBeLessThanOrEqual(8);
    }
    expect(generated).toBeGreaterThan(20);
  });

  it("returns null when the hero starts standing on a plate", () => {
    const { free, start } = room([
      "#####",
      "#...#",
      "#.@.#",
      "#...#",
      "#####",
    ]);
    expect(draggedBlocks(free, [start], start, 4, createRng(1))).toBeNull();
  });
});
