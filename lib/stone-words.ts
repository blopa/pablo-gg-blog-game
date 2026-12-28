import type { Rect } from "./map-contract";

// The word over a stone of an "order" puzzle. It is drawn into the game's own small canvas, so the letters
// must sit on whole pixels: the pixel font has one 8x8 square per letter, and no other size of it is sharp.

/** The size (and the width of every letter) of the pixel font, in the game's pixels. */
export const WORD_SIZE = 8;
/** Where the bottom of a word stands, from the stone's own spot: just above the top of its art. */
const WORD_BOTTOM = -12;
/** How much of the stone's art shows on every side of its spot, for a word that would hang over it. */
const STONE = { left: -9, top: -11, width: 18, height: 16 };

type At = { x: number; y: number };

/** The space a word takes over the stone at a spot (with its outline). */
export function wordRect({ x, y }: At, word: string): Rect {
  const width = [...word].length * WORD_SIZE;
  return { x: Math.round(x - width / 2) - 1, y: y + WORD_BOTTOM - WORD_SIZE - 1, width: width + 2, height: WORD_SIZE + 2 };
}

const touch = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether the word of one of these stones would cover the other's word, or the other stone. */
export function wordsClash(a: At & { word: string }, b: At & { word: string }): boolean {
  const [over, under] = [wordRect(a, a.word), wordRect(b, b.word)];
  const stone = ({ x, y }: At): Rect => ({ x: x + STONE.left, y: y + STONE.top, width: STONE.width, height: STONE.height });
  return touch(over, under) || touch(over, stone(b)) || touch(under, stone(a));
}
