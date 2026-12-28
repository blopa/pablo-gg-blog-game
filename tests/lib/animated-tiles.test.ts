import { describe, expect, it } from "vitest";
import { frameAt, tileAnimations } from "@/lib/animated-tiles";
import { readContent } from "./content";

const tileset = (firstgid: number, tiles: object[]) => ({ name: "t", firstgid, tilewidth: 16, tileheight: 16, tilecount: 100, columns: 10, image: "x.png", imagewidth: 160, imageheight: 160, tiles });

describe("tileAnimations", () => {
  it("lists each animated tile with its frames as gids of the map and the length of a loop", () => {
    const animations = tileAnimations([tileset(11, [{ id: 3, animation: [{ tileid: 3, duration: 800 }, { tileid: 6, duration: 400 }] }])] as never);
    expect(animations.get(14)).toEqual({ gid: 14, frames: [{ gid: 14, duration: 800 }, { gid: 17, duration: 400 }], total: 1200 });
    expect(animations.size).toBe(1);
  });

  it("skips tiles with no animation, an empty one, or no time in it", () => {
    const animations = tileAnimations([tileset(1, [{ id: 0 }, { id: 1, animation: [] }, { id: 2, animation: [{ tileid: 3, duration: 0 }] }])] as never);
    expect(animations.size).toBe(0);
  });

  it("reads every tileset of the map, each from its own firstgid", () => {
    const anim = [{ tileid: 0, duration: 100 }, { tileid: 1, duration: 100 }];
    const animations = tileAnimations([tileset(1, [{ id: 0, animation: anim }]), tileset(101, [{ id: 0, animation: anim }])] as never);
    expect([...animations.keys()]).toEqual([1, 101]);
    expect(animations.get(101)?.frames.map((frame) => frame.gid)).toEqual([101, 102]);
  });
});

describe("frameAt", () => {
  const animation = { gid: 1, frames: [{ gid: 1, duration: 800 }, { gid: 4, duration: 400 }], total: 1200 };

  it("shows each frame for its duration and loops", () => {
    expect(frameAt(animation, 0)).toBe(1);
    expect(frameAt(animation, 799)).toBe(1);
    expect(frameAt(animation, 800)).toBe(4);
    expect(frameAt(animation, 1199)).toBe(4);
    expect(frameAt(animation, 1200)).toBe(1);
    expect(frameAt(animation, 1200 * 50 + 900)).toBe(4);
  });

  it("copes with a time before zero", () => {
    expect(frameAt(animation, -100)).toBe(4);
  });
});

describe("the animated tiles of sunnyside.tsj", () => {
  const tsj = readContent("maps/tilesets/sunnyside.tsj") as { tiles: { id: number; animation?: unknown[] }[] };

  it("has 25 animated tiles, all of which the helper picks up", () => {
    const animations = tileAnimations([{ ...(tsj as object), firstgid: 1 }] as never);
    expect(tsj.tiles.filter((tile) => tile.animation).length).toBe(25);
    expect(animations.size).toBe(25);
  });

  it("alternates two frames of 800 ms", () => {
    const animations = tileAnimations([{ ...(tsj as object), firstgid: 1 }] as never);
    const first = animations.get(148)!;
    expect(first.frames).toEqual([{ gid: 148, duration: 800 }, { gid: 151, duration: 800 }]);
    expect(frameAt(first, 0)).toBe(148);
    expect(frameAt(first, 900)).toBe(151);
  });
});
