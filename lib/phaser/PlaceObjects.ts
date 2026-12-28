import type Phaser from "phaser";
import type { Rect } from "../combat";
import { TILE } from "../config";
import { DEPTH, feetDepth } from "../depth";
import type { Vec } from "../input";
import type { BarrierObject, BreakableObject, PageObject, PassageObject, PuzzleZone, ScrapObject, StoneObject } from "../map-contract";
import { passagePlace, regionPlaces } from "../places/index";
import { type GridCell, echoAt, echoLength, neighbours, platesCovered, pressInOrder, pressLight, pushDirection, puzzleFlag } from "../puzzles";
import { hasFlag, isUsed, markUsed, objectKey, setFlag } from "../state";
import { WORD_SIZE, wordRect } from "../stone-words";
import { inRect, isBarrierShut, isPresent, rollDrops, scrapsLeft } from "../world-objects";
import { postFlag } from "../post-ids";
import { INK, type Solid, type World } from "./world";

// The things of a map that react by themselves: barriers, barrels, scraps, pages, passages and puzzles. The
// rules are in world-objects.ts, puzzles.ts and places/index.ts; this draws them and tells them where the hero is.

/** Flat on the ground: over the map's floor and under everyone. */
const GROUND = DEPTH.below + 0.3;
/** How close the hero's feet must be to step on a stone, or to take something. */
const STEP = 9;
const TAKE = 13;
/** A key turns when the hero is this close to the lock. */
const LOCK_RANGE = 24;
/** How long he leans on a block before it gives. */
const PUSH_MS = 160;
const SLIDE_MS = 150;
/** An echo starts this long after walking in or getting it wrong, and again when nothing was pressed for a while. */
const ECHO_WAIT_MS = 650;
const ECHO_AGAIN_MS = 7000;

type Barrier = { object: BarrierObject; image: Phaser.GameObjects.Image | null; solid: Solid; shut: boolean };
type Breakable = { object: BreakableObject; image: Phaser.GameObjects.Image | null; solid: Solid };
type Taken<T> = { object: T; sprite: Phaser.GameObjects.Sprite | null; present: boolean };
type Way = { object: PassageObject; sprite: Phaser.GameObjects.Sprite | null; present: boolean; post: string | null };
type Stone = { object: StoneObject; sprite: Phaser.GameObjects.Sprite | null; label: Phaser.GameObjects.Text | null; lit: boolean };
type Box = { image: Phaser.GameObjects.Image | null; solid: Solid; home: GridCell; at: GridCell };
type Plate = { sprite: Phaser.GameObjects.Sprite | null; at: GridCell; down: boolean };
type Puzzle = {
  zone: PuzzleZone;
  flag: string;
  solved: boolean;
  /** The hero is in the room. */
  inside: boolean;
  stones: Stone[];
  boxes: Box[];
  plates: Plate[];
  /** Ids of the stones pressed right so far, or lit (lights). */
  pressed: number[];
  /** The stone under his feet, so standing on it counts once. */
  under: number | null;
  /** Time into the echo's show (below zero: until it starts), or null when it is not showing. */
  show: number | null;
  idle: number;
  push: { box: Box; dir: GridCell; ms: number } | null;
};

const cellOf = (rect: Rect): GridCell => ({ x: Math.floor(rect.x / TILE), y: Math.floor(rect.y / TILE) });
const cellRect = ({ x, y }: GridCell): Rect => ({ x: x * TILE, y: y * TILE, width: TILE, height: TILE });
const same = (a: GridCell, b: GridCell) => a.x === b.x && a.y === b.y;

/** Something of these to use with the interact key. */
export type PassageUse = { key: string; feet: Vec; prompt: string; present: boolean; run: () => void };

export default class PlaceObjects {
  private barriers: Barrier[] = [];
  private breakables: Breakable[] = [];
  private scraps: Taken<ScrapObject>[] = [];
  private pages: Taken<PageObject>[] = [];
  private ways: Way[] = [];
  private puzzles: Puzzle[] = [];
  private left = 0;
  private told = "";

  constructor(private readonly world: World) {}

  // -- Building ---------------------------------------------------------------------------------------------

  build() {
    const { world } = this;
    const { contract } = world;
    this.barriers = contract.barriers.map((object) => ({ object, image: world.tileImage(object), solid: world.solid(object.rect), shut: true }));
    this.breakables = contract.breakables.map((object) => ({ object, image: world.tileImage(object), solid: world.solid({ ...object.rect, x: object.rect.x + 2, y: object.rect.y + 5, width: object.rect.width - 4, height: object.rect.height - 6 }) }));
    this.scraps = contract.scraps.map((object) => ({ object, sprite: world.sprite("scrap", object.x, object.y + 2), present: false }));
    this.pages = contract.pages.map((object) => ({ object, sprite: world.sprite("page", object.x, object.y + 2), present: false }));
    this.ways = contract.passages.map((object) => ({ object, sprite: world.sprite("passage", object.x, object.y + 5), present: false, post: null }));
    this.puzzles = contract.puzzles.map((zone) => this.buildPuzzle(zone));
    this.refresh();
    this.updateBarriers(null, null, false);
  }

  private buildPuzzle(zone: PuzzleZone): Puzzle {
    const { world } = this;
    const flag = puzzleFlag(world.mapId, zone.name);
    const solved = hasFlag(world.state(), flag);
    const plates = zone.plates.map((plate): Plate => ({ at: cellOf(plate.rect), down: false, sprite: world.sprite("plate", plate.x, plate.y)?.setDepth(GROUND) ?? null }));
    const puzzle: Puzzle = {
      zone,
      flag,
      solved,
      inside: false,
      stones: zone.stones.map((object) => ({ object, sprite: world.sprite("stone", object.x, object.y + 5)?.setDepth(GROUND) ?? null, label: this.label(object), lit: false })),
      boxes: zone.blocks.map((object, index) => {
        const home = cellOf(object.rect);
        // Solved in another visit: they stay on their plates.
        const at = solved && plates[index] ? plates[index].at : home;
        const image = world.tileImage(object);
        const box: Box = { image, solid: world.solid(cellRect(at)), home, at };
        this.place(box);
        return box;
      }),
      plates,
      pressed: [],
      under: null,
      show: null,
      idle: 0,
      push: null,
    };
    this.startOver(puzzle, false);
    return puzzle;
  }

  /** A stone's word, standing clear above the stone. */
  private label(stone: StoneObject): Phaser.GameObjects.Text | null {
    const { label } = stone;
    if (!label) return null;
    const { stage: scene } = this.world;
    const font = getComputedStyle(document.documentElement).getPropertyValue("--font-press-start").trim() || "monospace";
    const lang = (scene.game.registry.get("lang") as keyof typeof label | undefined) ?? "en";
    const rect = wordRect(stone, label[lang]);
    // The outline takes one pixel on every side, and Phaser leaves room for it inside the text's own box.
    return scene.add
      .text(rect.x, rect.y, label[lang], { fontFamily: font, fontSize: `${WORD_SIZE}px`, color: "#ffffff", stroke: "#181425", strokeThickness: 2, resolution: 1 })
      .setDepth(DEPTH.above - 2);
  }

  destroy() {
    for (const { image, solid } of [...this.barriers, ...this.breakables]) {
      image?.destroy();
      solid.destroy();
    }
    for (const { sprite } of [...this.scraps, ...this.pages, ...this.ways]) sprite?.destroy();
    for (const { stones, boxes, plates } of this.puzzles) {
      for (const { sprite, label } of stones) {
        sprite?.destroy();
        label?.destroy();
      }
      for (const { image, solid } of boxes) {
        image?.destroy();
        solid.destroy();
      }
      for (const { sprite } of plates) sprite?.destroy();
    }
    this.barriers = [];
    this.breakables = [];
    this.scraps = [];
    this.pages = [];
    this.ways = [];
    this.puzzles = [];
    this.told = "";
    this.world.emit("scraps", null);
  }

  /** What the passages of this map do, for the interact key. */
  uses(): PassageUse[] {
    const { world } = this;
    return this.ways.map((way) => ({
      key: objectKey(world.mapId, way.object.id),
      feet: { x: way.object.x, y: way.object.y },
      prompt: way.object.prompt,
      get present() {
        return way.present;
      },
      run: () => {
        world.sfx("passage");
        if (way.object.back) world.leavePlace();
        else if (way.post) world.enterPlace(way.post);
        else world.emit("places:open", { region: this.regionOf(way.object) });
      },
    }));
  }

  private regionOf = (way: PassageObject) => way.region ?? this.world.contract.info.region ?? "";

  // -- What the state decides -------------------------------------------------------------------------------

  /** The state changed: what is there, what was taken, which places are still to be found. */
  refresh() {
    const { world } = this;
    const state = world.state();
    const ctx = { conditions: world.rt.conditions };
    const show = <T extends { when: ScrapObject["when"]; id: number }>(entry: Taken<T>, gone: boolean) => {
      const present = isPresent(entry.object.when, state, ctx) && !gone;
      if (present && !entry.present) entry.sprite?.setAlpha(1);
      entry.present = present;
      entry.sprite?.setVisible(present);
    };
    for (const entry of this.scraps) show(entry, isUsed(state, objectKey(world.mapId, entry.object.id)));
    for (const entry of this.pages) show(entry, hasFlag(state, postFlag(entry.object.post)));
    for (const way of this.ways) {
      const { object } = way;
      way.post = object.back || object.slot === 0 ? null : passagePlace(world.rt.places, state, this.regionOf(object), object.slot);
      const leads = object.back || (object.slot === 0 ? regionPlaces(world.rt.places, this.regionOf(object)).length > 0 : way.post !== null);
      way.present = leads && isPresent(object.when, state, ctx);
      way.sprite?.setVisible(way.present);
    }
    this.left = scrapsLeft(state, world.mapId, world.contract.scraps);
    const all = this.scraps.length;
    const told = `${all - this.left}/${all}`;
    if (told !== this.told) {
      this.told = told;
      world.emit("scraps", all > 0 ? { found: all - this.left, all } : null);
    }
  }

  private updateBarriers(fight: string | null, feet: Vec | null, effects = true) {
    const { world } = this;
    const state = world.state();
    const ctx = { conditions: world.rt.conditions };
    let heard = false;
    for (const barrier of this.barriers) {
      const { object } = barrier;
      const { rect } = object;
      const near = feet !== null && Math.hypot(Math.max(rect.x - feet.x, 0, feet.x - rect.x - rect.width), Math.max(rect.y - feet.y, 0, feet.y - rect.y - rect.height)) < LOCK_RANGE;
      const shut = isPresent(object.when, state, ctx) && isBarrierShut(state, object, { fight, scrapsLeft: this.left, near }, barrier.shut);
      if (shut === barrier.shut && effects) continue;
      // A row of them opens as one: the one the hero touched lets the others know.
      if (!shut && object.lock) for (const other of this.barriers) if (other !== barrier && other.object.flag === object.flag && other.shut) this.setBarrier(other, false, effects);
      this.setBarrier(barrier, shut, effects);
      if (!effects || heard) continue;
      heard = true;
      world.sfx(shut ? "shut" : object.lock ? "unlock" : "open");
    }
  }

  private setBarrier(barrier: Barrier, shut: boolean, effects: boolean) {
    barrier.shut = shut;
    barrier.solid.set(shut);
    barrier.image?.setVisible(shut);
    if (effects) this.world.effect("poof", barrier.object.x, barrier.object.y + 2, { over: 1 });
  }

  // -- Every update -----------------------------------------------------------------------------------------

  /** `move` is where the hero is walking to, and `free` whether he is on his feet with nothing else to do. */
  update(dtMs: number, input: { feet: Vec | null; move: Vec; free: boolean; fight: string | null }) {
    const { feet } = input;
    this.updateBarriers(input.fight, feet);
    if (!feet) return;
    this.takeThings(feet);
    for (const puzzle of this.puzzles) {
      const inside = inRect(feet, puzzle.zone.rect);
      if (inside !== puzzle.inside) this.enter(puzzle, inside);
      if (!inside || puzzle.solved) continue;
      if (puzzle.zone.kind === "blocks") this.updateBlocks(puzzle, dtMs, input);
      else this.updateStones(puzzle, dtMs, feet);
    }
  }

  private takeThings(feet: Vec) {
    const { world } = this;
    const near = ({ x, y }: Vec, range: number) => Math.hypot(x - feet.x, y - feet.y) <= range;
    for (const { object, present } of this.scraps) {
      if (!present || !near(object, TAKE)) continue;
      world.sfx("scrap");
      world.apply((state) => markUsed(state, objectKey(world.mapId, object.id)));
      world.emit("toast", { kind: "scrap", text: object.text, found: this.scraps.length - this.left, all: this.scraps.length });
    }
    for (const { object, present } of this.pages) if (present && near(object, TAKE)) world.takePage(object.post);
  }

  /** The hero hit something: whatever breaks there breaks. Returns whether anything did. */
  strike(reaches: (rect: Rect) => boolean): boolean {
    const { world } = this;
    const broken = this.breakables.filter(({ object }) => reaches({ ...object.rect, y: object.rect.y + 2, height: object.rect.height - 2 }));
    for (const { object, image, solid } of broken) {
      image?.destroy();
      solid.destroy();
      world.effect("poof", object.x, object.y + 2);
      const drops = object.item ? [{ item: object.item, count: object.count }] : rollDrops(world.rt.game.breakables?.drops, Math.random).slice(0, 1);
      for (const drop of drops) world.drop({ x: object.x, y: object.y - 3 }, drop.item, drop.count);
    }
    if (broken.length === 0) return false;
    this.breakables = this.breakables.filter((entry) => !broken.includes(entry));
    world.sfx("break");
    world.count("broken", broken.length);
    return true;
  }

  // -- Puzzles ----------------------------------------------------------------------------------------------

  private enter(puzzle: Puzzle, inside: boolean) {
    const { world } = this;
    puzzle.inside = inside;
    puzzle.push = null;
    if (puzzle.solved) return;
    if (!inside) return this.startOver(puzzle, true);
    puzzle.idle = 0;
    if (puzzle.zone.kind === "echo") puzzle.show = -ECHO_WAIT_MS;
    const seen = `hint.${puzzle.zone.kind}`;
    if (hasFlag(world.state(), seen)) return;
    world.apply((state) => setFlag(state, seen));
    world.emit("toast", { kind: "hint", label: `hint_${puzzle.zone.kind}` });
  }

  /** Puts a puzzle back as it was. */
  private startOver(puzzle: Puzzle, effects: boolean) {
    const { zone } = puzzle;
    puzzle.pressed = zone.kind === "lights" ? zone.stones.filter((stone) => stone.lit).map((stone) => stone.id) : [];
    puzzle.under = null;
    puzzle.show = null;
    puzzle.push = null;
    if (!puzzle.solved) {
      for (const box of puzzle.boxes) {
        if (same(box.at, box.home)) continue;
        if (effects) this.world.effect("poof", box.at.x * TILE + 8, box.at.y * TILE + 14);
        box.at = box.home;
        this.place(box);
      }
    }
    this.drawPlates(puzzle);
    this.drawStones(puzzle);
  }

  private solve(puzzle: Puzzle) {
    const { world } = this;
    puzzle.solved = true;
    puzzle.show = null;
    for (const stone of puzzle.stones) world.effect("hit", stone.object.x, stone.object.y - 2, { origin: { x: 0.5, y: 0.5 } });
    for (const { at } of puzzle.plates) world.effect("hit", at.x * TILE + 8, at.y * TILE + 4, { origin: { x: 0.5, y: 0.5 }, over: 20 });
    this.drawStones(puzzle);
    world.sfx("solved");
    world.count("puzzles");
    world.apply((state) => setFlag(state, puzzle.flag));
  }

  private drawStones(puzzle: Puzzle, shown: number | null = null) {
    for (const stone of puzzle.stones) {
      const lit = puzzle.solved || stone.object.id === shown || puzzle.pressed.includes(stone.object.id);
      if (lit === stone.lit || !stone.sprite) continue;
      stone.lit = lit;
      stone.sprite.play(`effect:${lit ? "stoneLit" : "stone"}`);
    }
  }

  private updateStones(puzzle: Puzzle, dtMs: number, feet: Vec) {
    const { world } = this;
    const { zone } = puzzle;
    const order = zone.stones.map((stone) => stone.id);
    // Its own note for each stone, so an echo can be heard as well as seen.
    const pitch = (id: number) => 1 + order.indexOf(id) * 0.16;

    if (puzzle.show !== null) {
      const before = echoAt(order, puzzle.show);
      puzzle.show += dtMs;
      const now = echoAt(order, puzzle.show);
      if (now !== before) {
        this.drawStones(puzzle, now);
        if (now !== null) world.sfx("stone", pitch(now));
      }
      if (puzzle.show >= echoLength(order)) puzzle.show = null;
    } else if (zone.kind === "echo" && puzzle.pressed.length === 0) {
      puzzle.idle += dtMs;
      if (puzzle.idle > ECHO_AGAIN_MS) {
        puzzle.idle = 0;
        puzzle.show = 0;
      }
    }

    const on = zone.stones.find((stone) => Math.hypot(stone.x - feet.x, stone.y - feet.y) <= STEP)?.id ?? null;
    if (on === puzzle.under) return;
    puzzle.under = on;
    if (on === null) return;
    puzzle.show = null;
    puzzle.idle = 0;
    if (zone.kind === "lights") {
      const links = neighbours(zone.stones, lampReach(zone.stones));
      puzzle.pressed = [...pressLight(new Set(puzzle.pressed), links, on)];
      world.sfx("stone", pitch(on));
      this.drawStones(puzzle);
      if (puzzle.pressed.length === order.length) this.solve(puzzle);
      return;
    }
    const known = puzzle.pressed.includes(on);
    const result = pressInOrder(order, puzzle.pressed, on);
    puzzle.pressed = result.pressed;
    this.drawStones(puzzle);
    if (result.outcome === "solved") return this.solve(puzzle);
    if (known) return;
    world.sfx(result.outcome === "wrong" ? "wrong" : "stone", result.outcome === "wrong" ? 1 : pitch(on));
    if (result.outcome === "wrong" && zone.kind === "echo") {
      puzzle.pressed = [];
      this.drawStones(puzzle);
      puzzle.show = -ECHO_WAIT_MS;
    }
  }

  private updateBlocks(puzzle: Puzzle, dtMs: number, { feet, move, free }: { feet: Vec | null; move: Vec; free: boolean }) {
    const lean = feet && free && Math.hypot(move.x, move.y) > 0.3 ? this.leaning(puzzle, feet, move) : null;
    if (!lean) {
      puzzle.push = null;
      return;
    }
    const going = puzzle.push && puzzle.push.box === lean.box && same(puzzle.push.dir, lean.dir);
    puzzle.push = { ...lean, ms: going ? puzzle.push!.ms + dtMs : 0 };
    if (puzzle.push.ms < PUSH_MS) return;
    puzzle.push = null;
    const { box, dir } = lean;
    const to = { x: box.at.x + dir.x, y: box.at.y + dir.y };
    const inside = inRect({ x: to.x * TILE + 8, y: to.y * TILE + 8 }, puzzle.zone.rect);
    if (!inside || this.world.walled({ x: to.x * TILE + 8, y: to.y * TILE + 8 }) || puzzle.boxes.some((other) => same(other.at, to))) return;
    box.at = to;
    this.place(box, true);
    this.world.sfx("push");
    const down = puzzle.plates.filter((plate) => plate.down).length;
    this.drawPlates(puzzle);
    if (puzzle.plates.filter((plate) => plate.down).length > down) this.world.sfx("plate");
    if (platesCovered(puzzle.boxes.map(({ at }) => at), puzzle.plates.map(({ at }) => at))) this.solve(puzzle);
  }

  /** The block the hero is walking into, and which way. */
  private leaning(puzzle: Puzzle, feet: Vec, move: Vec): { box: Box; dir: GridCell } | null {
    // In tiles, from the middle of his feet to the middle of each block.
    const at = { x: feet.x / TILE - 0.5, y: (feet.y - 2) / TILE - 0.5 };
    for (const box of puzzle.boxes) {
      if (Math.abs(box.at.x - at.x) > 1.15 || Math.abs(box.at.y - at.y) > 1.15) continue;
      const dir = pushDirection(at, box.at, move);
      if (dir) return { box, dir };
    }
    return null;
  }

  private place({ image, solid, at }: Box, slide = false) {
    const x = at.x * TILE + TILE / 2;
    const y = (at.y + 1) * TILE;
    solid.move(cellRect(at));
    if (!image) return;
    this.world.stage.tweens.killTweensOf(image);
    if (slide) this.world.stage.tweens.add({ targets: image, x, y, duration: SLIDE_MS, onUpdate: () => image.setDepth(feetDepth(image.y - 3)) });
    else image.setPosition(x, y).setDepth(feetDepth(y - 3));
  }

  private drawPlates({ plates, boxes }: Pick<Puzzle, "plates" | "boxes">) {
    for (const plate of plates) {
      const down = boxes.some((box) => same(box.at, plate.at));
      if (down !== plate.down) plate.sprite?.play(`effect:${down ? "plateDown" : "plate"}`);
      plate.down = down;
    }
  }

  /** Outlines for the debug switch of the scene. */
  drawBoxes(g: Phaser.GameObjects.Graphics) {
    g.lineStyle(1, INK.good, 1);
    for (const { zone } of this.puzzles) g.strokeRect(zone.rect.x, zone.rect.y, zone.rect.width, zone.rect.height);
  }
}

/** How far a lamp reaches: to the nearest other one, and a bit. Lamps stand in rows, so that is the ones beside it. */
export function lampReach(lamps: readonly Vec[]): number {
  let nearest = Infinity;
  for (const a of lamps) for (const b of lamps) if (a !== b) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
  return Number.isFinite(nearest) ? nearest + 4 : 0;
}
