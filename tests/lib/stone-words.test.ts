import { describe, expect, it } from "vitest";
import { WORD_SIZE, wordRect, wordsClash } from "@/lib/stone-words";

describe("wordRect", () => {
  it("is one square of the pixel font per letter, centred over the stone, on whole pixels", () => {
    expect(wordRect({ x: 100, y: 50 }, "HTML")).toEqual({ x: 83, y: 29, width: 4 * WORD_SIZE + 2, height: WORD_SIZE + 2 });
    expect(Number.isInteger(wordRect({ x: 100, y: 50 }, "CSS").x)).toBe(true);
  });

  it("counts letters, not bytes", () => {
    expect(wordRect({ x: 0, y: 0 }, "ação").width).toBe(4 * WORD_SIZE + 2);
  });

  it("ends above the stone's art", () => {
    const rect = wordRect({ x: 0, y: 0 }, "Me");
    expect(rect.y + rect.height).toBeLessThanOrEqual(-10);
  });
});

describe("wordsClash", () => {
  const at = (x: number, y: number, word: string) => ({ x: x * 16 + 8, y: y * 16 + 12, word });

  it("says when two words in one row run into each other", () => {
    expect(wordsClash(at(0, 0, "javascript"), at(3, 0, "HTML"))).toBe(true);
    expect(wordsClash(at(0, 0, "HTML"), at(4, 0, "CSS"))).toBe(false);
  });

  it("says when a word would cover the stone behind it", () => {
    expect(wordsClash(at(0, 1, "javascript"), at(2, 0, "a"))).toBe(true);
    expect(wordsClash(at(2, 0, "a"), at(0, 1, "javascript"))).toBe(true);
    expect(wordsClash(at(0, 1, "CSS"), at(2, 0, "a"))).toBe(false);
  });

  it("lets stones stand close when their rows are far enough apart", () => {
    expect(wordsClash(at(0, 0, "javascript"), at(0, 3, "javascript"))).toBe(false);
  });
});
