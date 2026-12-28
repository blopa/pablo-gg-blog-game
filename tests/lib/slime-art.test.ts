// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { enemies as ENEMIES, gameDir, sourceOf } from "./content";

// The slime is not Sunnyside art: it was generated, cleaned up and recolored by script. These tests keep it
// inside the pack's palette (content/assets/PALETTE.md) and on the same frame grid as the goblin and the
// skeleton, so a redrawn strip that drifts is caught here and not by eye.

const assets = path.join(gameDir, "assets");
const slimeDir = path.join(assets, "characters", "slime");
const FRAME = { width: 96, height: 64 };
/** The last row a standing character occupies: feet at y=39 in characters.json, so row 38 is the lowest pixel. */
const GROUND_ROW = 38;

/** Art that was generated, not drawn with the pack: it cannot vouch for a color being "in the pack". */
const GENERATED = new Set(["slime", "mushroom", "spider", "bee"]);

/** The slime's whole palette, every color of it in the pack (see PALETTE.md). */
const SLIME_PALETTE = {
  "#181425": "outline and eyes",
  "#124e89": "shade",
  "#0099db": "body",
  "#2ce8f5": "highlight",
  "#c0cbdc": "landing dust",
  "#fee761": "attack sparks",
} as const;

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

const strips = readdirSync(slimeDir)
  .filter((name) => name.endsWith(".png"))
  .map((name) => {
    const match = /^slime_([a-z]+)_strip(\d+)\.png$/.exec(name);
    if (!match) throw new Error(`${name} is not named slime_<animation>_strip<frames>.png`);
    return { name, anim: match[1], frames: Number(match[2]), file: path.join(slimeDir, name) };
  });

describe("the slime art", () => {
  const images = new Map<string, Image>();
  const packColors = new Set<string>();

  beforeAll(async () => {
    for (const strip of strips) images.set(strip.anim, await load(strip.file));
    // Every color the rest of the pack uses, to check that the slime's are not invented.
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
    expect(strips.map((strip) => `${strip.anim}:${strip.frames}`).sort()).toEqual(["attack:7", "death:8", "hurt:5", "idle:8", "walk:7"]);
  });

  it("draws every eye as a one pixel wide, two pixel tall line, like every other eye in the game", () => {
    // The dark pixels inside the outline of each frame are the face: the eyes (a vertical pair each), the mouth
    // where it has one (a single dot) and, on the angry hurt frames, a squint (a diagonal pair). Nothing else,
    // and in particular no one-pixel eye. The lowest row is left out: dust around the feet can ring it.
    const pair = (x: number, y: number): [number, number][] => [[x, y], [x, y + 1]];
    const eyes = (...tops: [number, number][]) => tops.flatMap(([x, y]) => pair(x, y));
    const FACES: Record<string, [number, number][][]> = {
      idle: [
        eyes([46, 34], [52, 34]), eyes([46, 34], [52, 34]), eyes([47, 34], [52, 34]), eyes([46, 34], [51, 34]),
        [...eyes([46, 34], [51, 34]), [49, 36]], eyes([46, 34], [51, 34]), eyes([47, 34], [52, 34]), eyes([46, 34], [52, 34]),
      ],
      walk: [
        eyes([46, 34], [52, 34]), eyes([46, 34], [52, 34]), eyes([47, 29], [52, 29]), eyes([47, 25], [52, 25]), eyes([47, 23], [52, 23]),
        [...eyes([46, 31], [52, 31]), [49, 33]], [...eyes([46, 35], [51, 35]), [49, 37]],
      ],
      attack: [
        eyes([45, 34], [51, 34]), eyes([48, 31], [53, 31]), eyes([50, 33], [54, 33]),
        [...eyes([66, 31], [70, 31]), [68, 34]], [...eyes([66, 31], [70, 31]), [68, 34]],
        eyes([50, 33], [54, 33]), eyes([45, 34], [51, 34]),
      ],
      hurt: [
        eyes([46, 33], [52, 33]), [...eyes([48, 32], [53, 32]), [51, 34]], eyes([47, 34], [52, 34]),
        [[46, 33], [47, 34], [52, 34], [53, 33], [50, 35]], [[45, 33], [46, 34], [51, 34], [52, 33], [49, 35]],
      ],
      // The squash and the first flattening have eyes, then the puddle has none.
      death: [[...eyes([44, 33], [51, 33]), [48, 35]], eyes([46, 35], [52, 35]), eyes([45, 34], [51, 34]), eyes([45, 35], [51, 35]), [], [], [], []],
    };
    const key = ([x, y]: [number, number]) => `${x},${y}`;
    for (const strip of strips) {
      expect(FACES[strip.anim], strip.name).toHaveLength(strip.frames);
      const image = images.get(strip.anim)!;
      for (let frame = 0; frame < strip.frames; frame++) {
        const dark = new Set(pixelsOf(image, frame).filter((pixel) => pixel.color === "#181425").map((pixel) => `${pixel.x},${pixel.y}`));
        const opaque = new Set(pixelsOf(image, frame).map((pixel) => `${pixel.x},${pixel.y}`));
        const face = [...dark]
          .map((cell) => cell.split(",").map(Number) as [number, number])
          .filter(([x, y]) => y < GROUND_ROW && [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => opaque.has(`${x + dx},${y + dy}`))));
        expect(face.map(key).sort(), `${strip.name} frame ${frame}`).toEqual(FACES[strip.anim][frame].map(key).sort());
      }
    }
  });

  it("flattens in the death: the top edge sinks every frame to the puddle, which jumps two droplets and settles", () => {
    const death = images.get("death")!;
    const top = (frame: number) => Math.min(...pixelsOf(death, frame).map((pixel) => pixel.y));
    const width = (frame: number) => {
      const xs = pixelsOf(death, frame).map((pixel) => pixel.x);
      return Math.max(...xs) - Math.min(...xs) + 1;
    };
    // Frames 0 to 4 are the slime itself, getting lower and wider.
    for (let frame = 1; frame <= 4; frame++) {
      expect(top(frame), `frame ${frame}`).toBeGreaterThan(top(frame - 1));
      expect(width(frame), `frame ${frame}`).toBeGreaterThanOrEqual(width(frame - 1));
    }
    // Frames 5 and 6 throw droplets above the puddle, 7 is the puddle alone: three rows, nothing above them.
    for (const frame of [5, 6]) expect(top(frame), `frame ${frame}`).toBeLessThan(GROUND_ROW - 3);
    expect(top(7)).toBe(GROUND_ROW - 2);
    expect(width(7)).toBeGreaterThanOrEqual(width(4));
  });

  it("plays the death for about a second and leaves the puddle on screen before the corpse fades", () => {
    const death = sourceOf("slime").anims.find((anim) => anim.key === "death")!;
    expect(death.repeat).toBe(0);
    const ms = (1000 * strips.find((strip) => strip.anim === "death")!.frames) / death.frameRate;
    expect(ms).toBeGreaterThanOrEqual(800);
    expect(ms).toBeLessThanOrEqual(1200);
    // The enemy fades over its last half second (Enemy.ts): the animation is done well before.
    expect(ms).toBeLessThan(ENEMIES.slime.corpseMs - 500);
  });

  it("cuts into whole 96x64 frames, as many as the file name says", () => {
    for (const strip of strips) {
      const image = images.get(strip.anim)!;
      expect(image.height, strip.name).toBe(FRAME.height);
      expect(image.width, strip.name).toBe(strip.frames * FRAME.width);
    }
  });

  it("uses only its six colors, all of them colors the rest of the pack uses", () => {
    const used = new Set<string>();
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) for (const pixel of pixelsOf(images.get(strip.anim)!, frame)) used.add(pixel.color);
    }
    expect([...used].sort()).toEqual(Object.keys(SLIME_PALETTE).sort());
    for (const color of Object.keys(SLIME_PALETTE)) expect(packColors.has(color), `${color} (${SLIME_PALETTE[color as keyof typeof SLIME_PALETTE]}) is in the pack`).toBe(true);
  });

  it("has no half-transparent pixel: every pixel is a pack color or nothing, no blur from the generator", () => {
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        const soft = pixelsOf(images.get(strip.anim)!, frame).filter((pixel) => pixel.alpha !== 255);
        expect(soft, `${strip.name} frame ${frame}`).toEqual([]);
      }
    }
  });

  it("draws the outline in the pack's near-black, the same color as the goblin and the skeleton", () => {
    for (const strip of strips.filter((strip) => strip.anim === "idle")) {
      const dark = pixelsOf(images.get(strip.anim)!, 0).filter((pixel) => pixel.color === "#181425");
      // The outline (the whole silhouette) and the two eyes.
      expect(dark.length).toBeGreaterThan(30);
    }
  });

  it("puts something in every frame and keeps it off the frame's edge, so no frame bleeds into the next", () => {
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        const pixels = pixelsOf(images.get(strip.anim)!, frame);
        expect(pixels.length, `${strip.name} frame ${frame}`).toBeGreaterThan(0);
        expect(Math.min(...pixels.map((pixel) => pixel.x)), `${strip.name} frame ${frame}`).toBeGreaterThan(0);
        expect(Math.max(...pixels.map((pixel) => pixel.x)), `${strip.name} frame ${frame}`).toBeLessThan(FRAME.width - 1);
      }
    }
  });

  it("stands on the feet row in every resting frame, so the slime does not jump between animations", () => {
    for (const anim of ["idle", "hurt", "death"]) {
      const strip = strips.find((entry) => entry.anim === anim)!;
      for (let frame = 0; frame < strip.frames; frame++) {
        const lowest = Math.max(...pixelsOf(images.get(anim)!, frame).map((pixel) => pixel.y));
        expect(lowest, `${anim} frame ${frame}`).toBe(GROUND_ROW);
      }
    }
  });

  it("only leaves the ground in the hop, and never sinks below the landing dust", () => {
    const hop = images.get("walk")!;
    const lowest = (frame: number) => Math.max(...pixelsOf(hop, frame).map((pixel) => pixel.y));
    expect(lowest(0)).toBe(GROUND_ROW);
    // The two airborne frames are clearly off the ground.
    expect(lowest(3)).toBeLessThan(GROUND_ROW - 2);
    expect(lowest(4)).toBeLessThan(GROUND_ROW - 2);
    for (let frame = 0; frame < 7; frame++) expect(lowest(frame)).toBeLessThanOrEqual(GROUND_ROW + 1);
  });

  it("centers the body on the feet (x=48), so flipping a frame mirrors it around the slime", () => {
    for (const anim of ["idle", "hurt", "walk"]) {
      const strip = strips.find((entry) => entry.anim === anim)!;
      for (let frame = 0; frame < strip.frames; frame++) {
        const xs = pixelsOf(images.get(anim)!, frame)
          .filter((pixel) => pixel.color !== "#c0cbdc")
          .map((pixel) => pixel.x);
        const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
        expect(Math.abs(middle - 48), `${anim} frame ${frame}`).toBeLessThanOrEqual(1.5);
      }
    }
  });

  it("makes the dash reach forward past the body, which is what the enemy's reach is sized for", () => {
    const attack = images.get("attack")!;
    const bodyReach = (frame: number) => Math.max(...pixelsOf(attack, frame).filter((pixel) => pixel.color !== "#fee761").map((pixel) => pixel.x)) - 48;
    // Strike frames 3 and 4 (characters.json) are the dash: far longer than the windup frames before them.
    expect(bodyReach(3)).toBeGreaterThan(bodyReach(2) + 10);
    expect(bodyReach(4)).toBeGreaterThan(bodyReach(2) + 10);
    // And it shows its sparks only on the last strike frame.
    expect(pixelsOf(attack, 3).some((pixel) => pixel.color === "#fee761")).toBe(false);
    expect(pixelsOf(attack, 4).some((pixel) => pixel.color === "#fee761")).toBe(true);
  });
});
