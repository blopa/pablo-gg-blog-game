import { describe, expect, it, vi } from "vitest";
import PlaceObjects, { lampReach } from "@/lib/phaser/PlaceObjects";
import type { PlaceCatalog } from "@/lib/places/index";
import { createState, getCounter, hasFlag, markUsed, setFlag } from "@/lib/state";
import { fakeWorld, put } from "./fake-world";

const STILL = { x: 0, y: 0 };
const cell = (x: number, y: number) => ({ x: x * 16, y: y * 16, width: 16, height: 16 });
/** The middle of a cell, where feet stand. */
const on = (x: number, y: number) => ({ x: x * 16 + 8, y: y * 16 + 10 });

function build(objects: Parameters<typeof fakeWorld>[0], options?: Parameters<typeof fakeWorld>[1]) {
  const fake = fakeWorld(objects, options);
  const things = new PlaceObjects(fake.world);
  things.build();
  const step = (feet: { x: number; y: number } | null, { move = STILL, ms = 16, fight = null as string | null, free = true } = {}) => things.update(ms, { feet, move, free, fight });
  return { ...fake, things, step };
}

describe("barriers", () => {
  it("is open until its fight begins, and opens again when it is over, with a sound for both", () => {
    const { step, solids, seen } = build([put(2, "Arena", "pit", { x: 0, y: 0, width: 160, height: 160 }), put(9, "EnemySpawn", "one", { x: 80, y: 80 }, { kind: "goblin", arena: "pit" }), put(3, "Barrier", "gate", cell(5, 5), { arena: "pit" })]);
    expect(solids[0].on).toBe(false);
    step({ x: 80, y: 80 }, { fight: "pit" });
    expect(solids[0].on).toBe(true);
    step({ x: 80, y: 80 }, { fight: null });
    expect(solids[0].on).toBe(false);
    expect(seen.sounds).toEqual(["shut", "open"]);
  });

  it("opens a locked row as one, for the hero who comes with the key and is next to one of them", () => {
    const row = [put(2, "Barrier", "door", cell(5, 5), { flag: "key.hall", lock: true }), put(3, "Barrier", "door", cell(9, 5), { flag: "key.hall", lock: true })];
    const without = build(row);
    without.step(on(5, 6));
    expect(without.solids.map(({ on: shut }) => shut)).toEqual([true, true]);

    const withKey = build(row, { state: setFlag(createState(), "key.hall") });
    withKey.step(on(20, 20));
    expect(withKey.solids.map(({ on: shut }) => shut)).toEqual([true, true]);
    withKey.step(on(5, 6));
    expect(withKey.solids.map(({ on: shut }) => shut)).toEqual([false, false]);
    expect(withKey.seen.sounds).toEqual(["unlock"]);
  });

  it("opens when the last scrap is found", () => {
    const words = { text_en: "a", "text_pt-br": "b" };
    const { things, step, solids, seen, last, now } = build([put(2, "Barrier", "way", cell(9, 9), { scraps: true }), put(3, "Scrap", "one", { x: 40, y: 40 }, words), put(4, "Scrap", "two", { x: 100, y: 40 }, words)]);
    expect(last("scraps")).toEqual({ found: 0, all: 2 });
    step({ x: 40, y: 40 });
    things.refresh();
    expect(last("scraps")).toEqual({ found: 1, all: 2 });
    expect(solids[0].on).toBe(true);
    step({ x: 100, y: 40 });
    things.refresh();
    step({ x: 60, y: 60 });
    expect(solids[0].on).toBe(false);
    expect(Object.keys(now().world)).toEqual(["hall:3", "hall:4"]);
    expect(seen.sounds).toEqual(["scrap", "scrap", "open"]);
  });
});

describe("pages, passages and what breaks", () => {
  it("gives the page to the world when the hero walks over it, and hides one that is home already", () => {
    const page = put(2, "Page", "page", { x: 40, y: 40 }, { post: "coding/hello" });
    const lost = build([page]);
    lost.step({ x: 90, y: 40 });
    expect(lost.seen.pages).toEqual([]);
    lost.step({ x: 44, y: 40 });
    expect(lost.seen.pages).toEqual(["coding/hello"]);

    const home = build([page], { state: setFlag(createState(), "post.coding/hello") });
    home.step({ x: 40, y: 40 });
    expect(home.seen.pages).toEqual([]);
    expect(home.seen.sprites[0].sprite.visible).toBe(false);
  });

  it("leads each passage to its post, to the list, or back out, and hides one with nowhere to go", () => {
    const info = (post: string) => ({ post, map: `post_${post.replace("/", "_")}`, category: "games", title: { en: post, "pt-br": post }, date: "2020-01-01", biome: "woods", stars: 1, scraps: 1, champion: null });
    const places: PlaceCatalog = { places: [info("games/new"), info("games/old")], exits: { "*": { map: "hall", target: "way" }, games: { map: "hall", target: "way" } }, biomes: {}, categories: {} };
    const ways = [put(2, "Passage", "first", { x: 0, y: 0 }, { slot: 1 }), put(3, "Passage", "third", { x: 0, y: 0 }, { slot: 3 }), put(4, "Passage", "all", { x: 0, y: 0 }), put(5, "Passage", "out", { x: 0, y: 0 }, { to: "@back" })];
    const { things, seen, last, world } = build(ways, { places, region: "games" });
    const uses = things.uses();
    expect(uses.map(({ present }) => present)).toEqual([true, false, true, true]);
    uses[0].run();
    expect(seen.entered).toEqual(["games/new"]);
    uses[2].run();
    expect(last("places:open")).toEqual({ region: "games" });
    uses[3].run();
    expect(seen.left).toBe(1);

    // The page is home: the same whirl leads to the next one.
    world.apply((state) => setFlag(state, "post.games/new"));
    things.refresh();
    uses[0].run();
    expect(seen.entered).toEqual(["games/new", "games/old"]);
  });

  it("breaks what the sword reaches, once, and leaves what is in it", () => {
    const { things, seen, solids, now } = build([put(2, "Breakable", "pot", cell(3, 3), { item: "coin", count: 2 }), put(3, "Breakable", "pot", cell(8, 3), { item: "heart" })]);
    const left = (rect: { x: number }) => rect.x < 100;
    expect(things.strike(left)).toBe(true);
    expect(things.strike(left)).toBe(false);
    expect(seen.drops).toEqual(["coin x2"]);
    expect(solids.map(({ gone }) => gone)).toEqual([true, false]);
    expect(getCounter(now(), "stat.broken")).toBe(1);
  });
});

describe("puzzles of stones", () => {
  const stones = (kind: string, values: Record<string, unknown>[] = [{}, {}, {}]) => [
    put(2, "Puzzle", "ring", { x: 0, y: 0, width: 200, height: 100 }, { kind }),
    ...values.map((more, index) => put(10 + index, "Stone", `s${index}`, { x: 40 + index * 40, y: 50 }, { group: "ring", order: index + 1, ...more })),
  ];
  const FLOOR = { x: 20, y: 90 };
  const OUT = { x: 300, y: 300 };
  const at = (index: number) => ({ x: 40 + index * 40, y: 50 });
  /** Steps on a stone and off it again. */
  const press = (step: (feet: { x: number; y: number }) => void, ...order: number[]) => order.forEach((index) => (step(at(index)), step(FLOOR)));

  it("order: solved in the right order, put out by a wrong one, and it says how it goes the first time only", () => {
    const { step, now, seen, last } = build(stones("order"));
    step(FLOOR);
    expect(last("toast")).toEqual({ kind: "hint", label: "hint_order" });
    press(step, 0, 2);
    expect(seen.sounds).toEqual(["stone", "wrong"]);
    press(step, 0, 1);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(false);
    press(step, 2);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(true);
    expect(getCounter(now(), "stat.puzzles")).toBe(1);
    step(OUT);
    step(FLOOR);
    expect(seen.events.filter(([name]) => name === "toast")).toHaveLength(1);
  });

  it("starts over when the hero leaves it unsolved", () => {
    const { step, now } = build(stones("order"));
    press(step, 0, 1);
    step(OUT);
    press(step, 2);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(false);
    press(step, 0, 1, 2);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(true);
  });

  it("echo: shows the order by itself, once more when nobody answers, and after a mistake", () => {
    const { step, seen, now } = build(stones("echo"));
    /** Stands about until `count` more stones have lit up. Returns how long that took. */
    const watch = (count: number) => {
      const before = seen.sounds.length;
      let gone = 0;
      for (; seen.sounds.length < before + count && gone < 20_000; gone += 50) step(FLOOR, { ms: 50 });
      return gone;
    };
    expect(watch(3)).toBeLessThan(4000);
    // Then it is quiet for a while: it is his turn.
    expect(watch(3)).toBeGreaterThan(7000);
    expect(seen.sounds).toEqual(Array(6).fill("stone"));
    press(step, 1);
    expect(seen.sounds.at(-1)).toBe("wrong");
    expect(watch(3)).toBeLessThan(4000);
    press(step, 0, 1, 2);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(true);
  });

  it("lights: a lamp turns its neighbours over too, and all lit is solved", () => {
    const { step, now, seen } = build(stones("lights", [{ lit: true }, {}, {}]));
    const lit = () => seen.sprites.filter(({ slot }) => slot === "stone").map(({ sprite }) => sprite.anims.currentAnim?.key === "effect:stoneLit");
    step(FLOOR);
    expect(lit()).toEqual([true, false, false]);
    press(step, 0);
    expect(lit()).toEqual([false, true, false]);
    press(step, 0);
    press(step, 2);
    expect(lit()).toEqual([true, true, true]);
    expect(hasFlag(now(), "puzzle.hall.ring")).toBe(true);
  });

  it("stays solved: a stone pressed afterwards does nothing", () => {
    const { step, seen } = build(stones("order"), { state: setFlag(createState(), "puzzle.hall.ring") });
    press(step, 2, 0);
    expect(seen.sounds).toEqual([]);
  });

  it("measures how far a lamp reaches from the nearest other one", () => {
    expect(lampReach([{ x: 0, y: 0 }, { x: 32, y: 0 }, { x: 32, y: 48 }])).toBe(36);
    expect(lampReach([{ x: 0, y: 0 }])).toBe(0);
  });
});

describe("puzzles of blocks", () => {
  const room = [put(2, "Puzzle", "floor", { x: 0, y: 0, width: 160, height: 160 }, { kind: "blocks" }), put(3, "Block", "box", cell(4, 4), { group: "floor" }), put(4, "Plate", "plate", cell(6, 4), { group: "floor" })];
  const RIGHT = { x: 1, y: 0 };
  /** Leans on the block from its left until it has moved `times` tiles. */
  const push = (step: (feet: { x: number; y: number }, input: object) => void, times: number) => {
    for (let index = 0; index < times; index++) for (let ms = 0; ms <= 200; ms += 50) step({ x: (3 + index) * 16 + 12, y: 4 * 16 + 11 }, { move: RIGHT, ms: 50 });
  };

  it("moves a block a tile at a time for the hero who leans on it, and is solved on the plate", () => {
    const { step, solids, now, seen } = build(room);
    step({ x: 60, y: 75 }, { move: RIGHT, ms: 50 });
    expect(solids[0].rect).toEqual(cell(4, 4));
    push(step, 1);
    expect(solids[0].rect).toEqual(cell(5, 4));
    push(step, 2);
    expect(solids[0].rect).toEqual(cell(6, 4));
    expect(hasFlag(now(), "puzzle.hall.floor")).toBe(true);
    expect(seen.sounds).toEqual(["push", "push", "plate", "solved"]);
  });

  it("does not push into a wall, and puts the block back when he leaves", () => {
    const walled = build(room, { walls: ({ x }) => x > 80 });
    push(walled.step, 2);
    expect(walled.solids[0].rect).toEqual(cell(4, 4));

    const { step, solids } = build(room);
    push(step, 1);
    step({ x: 400, y: 400 });
    expect(solids[0].rect).toEqual(cell(4, 4));
  });

  it("finds the block on its plate when it was solved in another visit", () => {
    const { solids } = build(room, { state: setFlag(createState(), "puzzle.hall.floor") });
    expect(solids[0].rect).toEqual(cell(6, 4));
  });
});

describe("taking it all down", () => {
  it("destroys every picture and every wall, and clears the count of scraps", () => {
    const { things, solids, seen, last } = build([
      put(2, "Barrier", "gate", cell(5, 5), { flag: "x" }),
      put(3, "Breakable", "pot", cell(3, 3)),
      put(4, "Scrap", "one", { x: 40, y: 40 }, { text_en: "a", "text_pt-br": "b" }),
      put(5, "Puzzle", "floor", { x: 0, y: 0, width: 160, height: 160 }, { kind: "blocks" }),
      put(6, "Block", "box", cell(4, 4), { group: "floor" }),
      put(7, "Plate", "plate", cell(6, 4), { group: "floor" }),
    ]);
    things.destroy();
    expect(solids.every(({ gone }) => gone)).toBe(true);
    expect([...seen.images, ...seen.sprites.map(({ sprite }) => sprite)].filter(({ active }) => active)).toEqual([]);
    expect(last("scraps")).toBeNull();
  });

  it("does not show a scrap that was taken in another visit", () => {
    const { seen, last } = build([put(4, "Scrap", "one", { x: 40, y: 40 }, { text_en: "a", "text_pt-br": "b" })], { state: markUsed(createState(), "hall:4") });
    expect(seen.sprites[0].sprite.visible).toBe(false);
    expect(last("scraps")).toEqual({ found: 1, all: 1 });
  });
});

vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
