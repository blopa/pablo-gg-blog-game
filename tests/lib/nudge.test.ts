import { describe, expect, it } from "vitest";
import { NUDGE_REACH, cornerNudge } from "@/lib/nudge";

// A wall along y < 16 with a doorway at 32 <= x < 48.
const doorway = ({ x, y }: { x: number; y: number }) => y < 16 && !(x >= 32 && x < 48);
const hero = (x: number, y = 16) => ({ x, y, width: 10, height: 6 });
const up = { x: 0, y: -1 };

describe("cornerNudge", () => {
  it("slides a hero who walks at a door a little to its side, from either side", () => {
    expect(cornerNudge(hero(28), up, doorway)).toEqual({ x: 1, y: 0 });
    expect(cornerNudge(hero(43), up, doorway)).toEqual({ x: -1, y: 0 });
  });

  it("does nothing when the way is open, when he is too far off, or on a plain wall", () => {
    const still = { x: 0, y: 0 };
    expect(cornerNudge(hero(35), up, doorway)).toEqual(still);
    expect(cornerNudge(hero(32 - NUDGE_REACH - 1), up, doorway)).toEqual(still);
    expect(cornerNudge(hero(200), up, doorway)).toEqual(still);
    expect(cornerNudge(hero(28, 60), up, doorway)).toEqual(still);
  });

  it("does nothing when he stands still or walks diagonally", () => {
    for (const move of [{ x: 0, y: 0 }, { x: 1, y: -1 }]) expect(cornerNudge(hero(28), move, doorway)).toEqual({ x: 0, y: 0 });
  });

  it("works sideways too, and never slides him into something", () => {
    const turned = ({ x, y }: { x: number; y: number }) => doorway({ x: y, y: x });
    expect(cornerNudge({ x: 16, y: 28, width: 6, height: 10 }, { x: -1, y: 0 }, turned)).toEqual({ x: 0, y: 1 });
    // The doorway is there, but a post stands between him and it.
    const post = (point: { x: number; y: number }) => doorway(point) || (point.x >= 36 && point.x < 48);
    expect(cornerNudge(hero(28), up, post)).toEqual({ x: 0, y: 0 });
  });
});
