import type { Cell } from "../mapgen/mask";
import { Mask } from "../mapgen/mask";
import { MapPainter } from "../mapgen/painter";
import type { Rng } from "../mapgen/random";
import { type PuzzleKind, draggedBlocks, neighbours, puzzleFlag, scrambleLights, solveBlocks } from "../puzzles";
import { wordsClash } from "../stone-words";
import type { Room } from "./plan";
import { type Work, bottom, claim, feet, middle, right, spotIn, tileAt } from "./work";

// Sets up the puzzle of a room: the Puzzle object over it and its pieces. Every one of them is made from a
// solved state or tried out before it is kept, so it can always be solved.

/** How far apart the lamps stand, and how far one reaches: the ones beside it, not the ones across. */
const LAMP_STEP = 2;
export const LAMP_REACH = LAMP_STEP * 16 + 4;

type Make = (work: Work, room: Room, name: string, rng: Rng) => boolean;

/** Whether these cells are all free floor. */
const allFree = (work: Work, cells: readonly Cell[]) => cells.every(({ x, y }) => work.open.get(x, y) && !work.painter.solid.get(x, y) && !work.taken.get(x, y));

const order: Make = (work, room, name, rng) => {
  const { riddle } = room;
  if (!riddle) return false;
  const board = claim(work, spotIn(work, room, rng, { margin: 0 }));
  const text = (lines: readonly string[]) => lines.join("\n");
  work.painter.object({ class: "Sign", name: `${name}_tablet`, ...tileAt(board), tile: work.biome.tablet ?? work.biome.sign, props: { text_en: text(riddle.en.lines), "text_pt-br": text(riddle["pt-br"].lines), code: riddle.en.lines.length > 1 } });
  work.painter.block(board.x, board.y);
  // The words hang over the stones and are wider than them: none may cover another one, in either language.
  const placed: { x: number; y: number; word: string }[] = [];
  for (const { index } of rng.shuffle(riddle.en.words.map((_, index) => ({ index })))) {
    const [en, pt] = [riddle.en.words[index], riddle["pt-br"].words[index]];
    const word = pt.length > en.length ? pt : en;
    const at = claim(work, spotIn(work, room, rng, { margin: 2, avoid: (cell) => placed.some((other) => wordsClash({ ...feet(cell), word }, other)) }), 1);
    placed.push({ ...feet(at), word });
    work.painter.object({ class: "Stone", name: `${name}_stone_${index + 1}`, ...feet(at), props: { group: name, order: index + 1, label_en: en, "label_pt-br": pt } });
  }
  return true;
};

const echo: Make = (work, room, name, rng) => {
  const { x, y } = middle(room.area);
  const count = Math.min(5, 3 + Math.floor(work.plan.stars / 2));
  // Round the middle, so the show can be seen from where the hero stands.
  const cells = Array.from({ length: count }, (_, index): Cell => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / count;
    return { x: Math.round(x + Math.cos(angle) * 4), y: Math.round(y + Math.sin(angle) * 3) };
  });
  if (!allFree(work, cells)) return false;
  const turns = rng.shuffle(cells.map((_, index) => index + 1));
  cells.forEach((cell, index) => work.painter.object({ class: "Stone", name: `${name}_stone_${index + 1}`, ...feet(claim(work, cell, 1)), props: { group: name, order: turns[index] } }));
  return true;
};

const lights: Make = (work, room, name, rng) => {
  const { stars } = work.plan;
  const [cols, rows] = stars >= 4 ? [3, 3] : stars >= 2 ? [3, 2] : [2, 2];
  const from = { x: middle(room.area).x - Math.floor(((cols - 1) * LAMP_STEP) / 2), y: middle(room.area).y - Math.floor(((rows - 1) * LAMP_STEP) / 2) };
  const cells = Array.from({ length: cols * rows }, (_, index): Cell => ({ x: from.x + (index % cols) * LAMP_STEP, y: from.y + Math.floor(index / cols) * LAMP_STEP }));
  if (!allFree(work, cells)) return false;
  const lamps = cells.map((cell, index) => ({ id: index, ...feet(cell) }));
  const links = neighbours(lamps, LAMP_REACH);
  const lit = scrambleLights(lamps.map((lamp) => lamp.id), links, Math.min(1 + stars, 4), rng);
  cells.forEach((cell, index) => work.painter.object({ class: "Stone", name: `${name}_lamp_${index + 1}`, ...feet(claim(work, cell, 1)), props: { group: name, order: index + 1, lit: lit.has(index) } }));
  return true;
};

const blocks: Make = (work, room, name, rng) => {
  const { area } = room;
  const inside = new Mask(work.open.width, work.open.height).rect({ x: area.x + 1, y: area.y + 1, width: area.width - 2, height: area.height - 2 });
  const free = ({ x, y }: Cell) => inside.get(x, y) && work.open.get(x, y) && !work.painter.solid.get(x, y);
  const count = work.plan.stars >= 3 ? 2 : 1;
  const spots = inside.list().filter((cell) => free(cell) && !work.taken.get(cell.x, cell.y));
  // The hero comes in by any of the doors, so it is solved from the middle of the room, which they all lead to.
  const start = middle(area);
  let best: { blocks: Cell[]; plates: Cell[]; pushes: number } | null = null;
  for (let attempt = 0; attempt < 14 && spots.length > count; attempt++) {
    const plates = rng.shuffle(spots).slice(0, count);
    const boxes = draggedBlocks(free, plates, start, 14 + count * 8, rng);
    if (!boxes || boxes.some(({ x, y }) => work.taken.get(x, y))) continue;
    const pushes = solveBlocks(free, boxes, plates, start, 1500)?.length;
    if (!pushes || pushes < 3 || pushes > 7 + count * 3) continue;
    if (!best || pushes > best.pushes) best = { blocks: boxes, plates, pushes };
    if (best.pushes >= 5 + count) break;
  }
  if (!best) return false;
  for (const [index, plate] of best.plates.entries()) work.painter.object({ class: "Plate", name: `${name}_plate_${index + 1}`, ...MapPainter.pixels({ ...plate, width: 1, height: 1 }), props: { group: name } });
  for (const [index, box] of best.blocks.entries()) work.painter.object({ class: "Block", name: `${name}_block_${index + 1}`, ...tileAt(box), tile: work.biome.block, props: { group: name } });
  // The whole floor stays clear: a barrel in the wrong place would make it impossible.
  work.taken.rect({ x: area.x, y: area.y, width: right(area) - area.x, height: bottom(area) - area.y });
  return true;
};

const MAKERS: Record<PuzzleKind, Make> = { order, echo, lights, blocks };

/** Puts the puzzle in the room and returns the flag it sets. A kind with no room for it gives way to another. */
export function addPuzzle(work: Work, room: Room, kind: PuzzleKind, name: string, rng: Rng): string {
  for (const attempt of [kind, "echo", "lights", "blocks", "order"] as const) {
    if (!MAKERS[attempt](work, room, name, rng.fork(attempt))) continue;
    work.painter.object({ class: "Puzzle", name, ...MapPainter.pixels(room.area), props: { kind: attempt } });
    return puzzleFlag(work.map, name);
  }
  throw new Error(`No puzzle fits room ${room.id} of ${work.map}`);
}
