// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { enemies as ENEMIES, gameDir, sourceOf } from "./content";

// The bee is not Sunnyside art: it was drawn as an 11x8 sprite by the game's author and laid out on the pack's frame grid
// by script, flying with a two-stroke wing flap (the author's wings up, and the same wings brought down onto its back).
// These tests keep it inside the pack's palette (content/assets/PALETTE.md), on the same frame grid as the goblin
// and the skeleton, and whole in every frame.

const assets = path.join(gameDir, "assets");
const beeDir = path.join(assets, "characters", "bee");
const FRAME = { width: 96, height: 64 };
/** The last row a standing character occupies: feet at y=39 in characters.json, so row 38 is the lowest pixel. */
const GROUND_ROW = 38;
/** Art that was generated or drawn outside the pack: it cannot vouch for a color being "in the pack". */
const GENERATED = new Set(["slime", "mushroom", "spider", "bee"]);

/** The bee's whole palette, every color of it in the pack (see PALETTE.md). */
const BEE_PALETTE = {
  "#181425": "outline, stripes and eyes",
  "#feae34": "stripes",
  "#fee761": "body and head",
  "#ffffff": "wings",
} as const;
const OUTLINE = "#181425";
const BODY = "#fee761";
const WING = "#ffffff";

type Image = { width: number; height: number; data: Buffer };

async function load(file: string): Promise<Image> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

/** The opaque pixels of one 96x64 frame of a strip: where they are and their color. */
function pixelsOf(image: Image, frame: number) {
  const pixels: { x: number; y: number; alpha: number; color: string }[] = [];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < FRAME.width; x++) {
      const at = (y * image.width + frame * FRAME.width + x) * 4;
      const alpha = image.data[at + 3];
      if (alpha > 0) pixels.push({ x, y, alpha, color: hex(image.data[at], image.data[at + 1], image.data[at + 2]) });
    }
  }
  return pixels;
}

/**
 * Where the bee's eye is, once per whole bee in the frame: two dark pixels, one on top of the other, with the head's
 * yellow on all six sides (left, right, above and below). A bee cut by the frame's edge loses it.
 */
function eyes(image: Image, frame: number): { x: number; y: number }[] {
  const colors = new Map(pixelsOf(image, frame).map((pixel) => [`${pixel.x},${pixel.y}`, pixel.color]));
  const at = (x: number, y: number) => colors.get(`${x},${y}`);
  const found: { x: number; y: number }[] = [];
  for (const key of colors.keys()) {
    const [x, y] = key.split(",").map(Number);
    if (at(x, y) !== OUTLINE || at(x, y + 1) !== OUTLINE) continue;
    const around = [at(x, y - 1), at(x, y + 2), at(x - 1, y), at(x + 1, y), at(x - 1, y + 1), at(x + 1, y + 1)];
    if (around.every((color) => color === BODY)) found.push({ x, y });
  }
  return found;
}

/** The box around a frame's opaque pixels. */
function boxOf(image: Image, frame: number) {
  const pixels = pixelsOf(image, frame);
  const xs = pixels.map((pixel) => pixel.x);
  const ys = pixels.map((pixel) => pixel.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), width: Math.max(...xs) - Math.min(...xs) + 1, height: Math.max(...ys) - Math.min(...ys) + 1 };
}

const strips = readdirSync(beeDir)
  .filter((name) => name.endsWith(".png"))
  .map((name) => {
    const match = /^bee_([a-z]+)_strip(\d+)\.png$/.exec(name);
    if (!match) throw new Error(`${name} is not named bee_<animation>_strip<frames>.png`);
    return { name, anim: match[1], frames: Number(match[2]), file: path.join(beeDir, name) };
  });

describe("the bee art", () => {
  const images = new Map<string, Image>();
  const packColors = new Set<string>();
  const strip = (anim: string) => strips.find((entry) => entry.anim === anim)!;

  beforeAll(async () => {
    for (const entry of strips) images.set(entry.anim, await load(entry.file));
    // Every color the rest of the pack uses, to check that the bee's are not invented.
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return GENERATED.has(entry.name) ? [] : walk(full);
        return entry.name.endsWith(".png") && entry.name !== "reference_example_scene.png" ? [full] : [];
      });
    for (const file of walk(assets)) {
      const image = await load(file);
      for (let at = 0; at < image.data.length; at += 4) {
        if (image.data[at + 3] === 255) packColors.add(hex(image.data[at], image.data[at + 1], image.data[at + 2]));
      }
    }
  }, 60_000);

  it("has the five animations an enemy plays, with the frame counts its names and the swing promise", () => {
    expect(strips.map((entry) => `${entry.anim}:${entry.frames}`).sort()).toEqual(["attack:7", "death:6", "hurt:5", "idle:6", "walk:8"]);
  });

  it("cuts into whole 96x64 frames, as many as the file name says", () => {
    for (const entry of strips) {
      const image = images.get(entry.anim)!;
      expect(image.height, entry.name).toBe(FRAME.height);
      expect(image.width, entry.name).toBe(entry.frames * FRAME.width);
    }
  });

  it("uses only its four colors, all of them colors the rest of the pack uses, and never pure black", () => {
    const used = new Set<string>();
    for (const entry of strips) {
      for (let frame = 0; frame < entry.frames; frame++) for (const pixel of pixelsOf(images.get(entry.anim)!, frame)) used.add(pixel.color);
    }
    expect([...used].sort()).toEqual(Object.keys(BEE_PALETTE).sort());
    expect(used.has("#000000")).toBe(false);
    for (const color of Object.keys(BEE_PALETTE)) expect(packColors.has(color), `${color} (${BEE_PALETTE[color as keyof typeof BEE_PALETTE]}) is in the pack`).toBe(true);
  });

  it("has no half-transparent pixel: every pixel is a pack color or nothing", () => {
    for (const entry of strips) {
      for (let frame = 0; frame < entry.frames; frame++) {
        const soft = pixelsOf(images.get(entry.anim)!, frame).filter((pixel) => pixel.alpha !== 255);
        expect(soft, `${entry.name} frame ${frame}`).toEqual([]);
      }
    }
  });

  it("shows one whole bee in every frame, with its 1x2 eye, and keeps it off the frame's edge", () => {
    for (const entry of strips) {
      for (let frame = 0; frame < entry.frames; frame++) {
        const image = images.get(entry.anim)!;
        expect(eyes(image, frame), `${entry.name} frame ${frame}`).toHaveLength(1);
        const box = boxOf(image, frame);
        expect(box.left, `${entry.name} frame ${frame}`).toBeGreaterThan(0);
        expect(box.right, `${entry.name} frame ${frame}`).toBeLessThan(FRAME.width - 1);
        expect(box.top, `${entry.name} frame ${frame}`).toBeGreaterThan(0);
      }
    }
  });

  it("is the 11x8 bee, smaller than the goblin, when its wings are up", () => {
    expect(boxOf(images.get("idle")!, 0)).toMatchObject({ width: 11, height: 8 });
  });

  it("flaps every frame while it idles and flies: wings up (8 rows tall), then down on its back (7 rows), and again", () => {
    for (const anim of ["idle", "walk"]) {
      const image = images.get(anim)!;
      for (let frame = 0; frame < strip(anim).frames; frame++) {
        expect(boxOf(image, frame).height, `${anim} frame ${frame}`).toBe(frame % 2 === 0 ? 8 : 7);
        // The wings are on top of the bee, above its eye.
        const eye = eyes(image, frame)[0];
        const wings = pixelsOf(image, frame).filter((pixel) => pixel.color === WING);
        expect(wings.length, `${anim} frame ${frame}`).toBe(4);
        for (const pixel of wings) expect(pixel.y, `${anim} frame ${frame}`).toBeLessThan(eye.y);
      }
    }
  });

  it("hovers: the idle bobs a pixel and the flight two, never below the feet row, and the hurt stays on it and the death lands one row under it", () => {
    const lowest = (anim: string) => Array.from({ length: strip(anim).frames }, (_, frame) => boxOf(images.get(anim)!, frame).bottom);
    expect(new Set(lowest("idle"))).toEqual(new Set([GROUND_ROW, GROUND_ROW - 1]));
    expect(new Set(lowest("walk"))).toEqual(new Set([GROUND_ROW, GROUND_ROW - 1, GROUND_ROW - 2]));
    // A loop starts and ends on the ground, so it does not jump when it starts again.
    for (const anim of ["idle", "walk"]) expect(lowest(anim)[0], anim).toBe(GROUND_ROW);
    for (const row of lowest("hurt")) expect(row, "hurt").toBe(GROUND_ROW);
    // The death falls over: the flipped bee, wings hanging under it, and the corpse lie one row under the feet row.
    for (const row of lowest("death")) expect(row, "death").toBeGreaterThanOrEqual(GROUND_ROW);
    for (const row of lowest("death")) expect(row, "death").toBeLessThanOrEqual(GROUND_ROW + 1);
    for (const row of lowest("attack")) expect(row).toBeLessThanOrEqual(GROUND_ROW);
  });

  it("centers the bee on the feet (x=48) while it idles and flies, so flipping a frame mirrors it around the bee", () => {
    for (const anim of ["idle", "walk"]) {
      for (let frame = 0; frame < strip(anim).frames; frame++) {
        const box = boxOf(images.get(anim)!, frame);
        expect(Math.abs((box.left + box.right) / 2 - 48), `${anim} frame ${frame}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it("rears back in the windup and darts forward on the strike frames, which is what the enemy's reach is sized for", () => {
    const attack = images.get("attack")!;
    const reach = (frame: number) => boxOf(attack, frame).right - 48;
    const rest = boxOf(images.get("idle")!, 0).right - 48;
    const { strikeFrom, strikeTo } = sourceOf("bee").attack!;
    for (let frame = 0; frame < strikeFrom; frame++) expect(reach(frame), `windup frame ${frame}`).toBeLessThan(rest);
    for (let frame = strikeFrom; frame <= strikeTo; frame++) expect(reach(frame), `strike frame ${frame}`).toBeGreaterThan(rest + 10);
    // The enemy's reach does not go past the bee, and covers the dart.
    const furthest = Math.max(reach(strikeFrom), reach(strikeTo));
    expect(ENEMIES.bee.reach.forward).toBeLessThanOrEqual(furthest);
    expect(ENEMIES.bee.reach.forward).toBeGreaterThanOrEqual(furthest - 4);
  });

  it("is knocked back in the hurt animation and comes back by the last frame: the white flash is done in code", () => {
    const hurt = images.get("hurt")!;
    const rest = boxOf(images.get("idle")!, 0).right;
    for (let frame = 0; frame < 4; frame++) expect(boxOf(hurt, frame).right, `frame ${frame}`).toBeLessThan(rest);
    expect(boxOf(hurt, 4).right).toBeGreaterThan(boxOf(hurt, 1).right);
    const rate = sourceOf("bee").anims.find((anim) => anim.key === "hurt")!.frameRate;
    expect((1000 * strip("hurt").frames) / rate).toBeGreaterThanOrEqual(ENEMIES.bee.hurtMs);
  });

  it("flips belly up in the death, wings hanging under it, then folds them away and lies there, wingless", () => {
    const death = images.get("death")!;
    const wingsAboveEye = (frame: number) => {
      const eye = eyes(death, frame)[0];
      return pixelsOf(death, frame).filter((pixel) => pixel.color === WING).every((pixel) => pixel.y < eye.y);
    };
    expect(wingsAboveEye(0)).toBe(true);
    expect(wingsAboveEye(1)).toBe(true);
    // Upside down: the wings are below the eye.
    const below = pixelsOf(death, 2).filter((pixel) => pixel.color === WING);
    expect(below.length).toBe(4);
    for (const pixel of below) expect(pixel.y).toBeGreaterThan(eyes(death, 2)[0].y);
    // The last frames are the body alone, six rows tall, and the corpse holds the last one.
    for (const frame of [4, 5]) {
      expect(pixelsOf(death, frame).some((pixel) => pixel.color === WING), `frame ${frame}`).toBe(false);
      expect(boxOf(death, frame).height, `frame ${frame}`).toBe(6);
    }
  });

  it("plays the death for about a second and leaves the body on screen before the corpse fades", () => {
    const death = sourceOf("bee").anims.find((anim) => anim.key === "death")!;
    expect(death.repeat).toBe(0);
    const ms = (1000 * strip("death").frames) / death.frameRate;
    expect(ms).toBeGreaterThanOrEqual(800);
    expect(ms).toBeLessThanOrEqual(1200);
    // The enemy fades over its last half second (Enemy.ts): the animation is done well before.
    expect(ms).toBeLessThan(ENEMIES.bee.corpseMs - 500);
  });
});
