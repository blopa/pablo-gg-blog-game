// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { enemies as ENEMIES, gameDir, sourceOf } from "./content";

// The spider is not Sunnyside art: it was generated, cleaned up and recolored by script (like the slime and the
// mushroom). These tests keep it inside the pack's palette (content/assets/PALETTE.md) and on the same frame
// grid as the goblin and the skeleton, so a redrawn strip that drifts is caught here and not by eye.

const assets = path.join(gameDir, "assets");
const spiderDir = path.join(assets, "characters", "spider");
const FRAME = { width: 96, height: 64 };
/** The last row a standing character occupies: feet at y=39 in characters.json, so row 38 is the lowest pixel. */
const GROUND_ROW = 38;
/** Art that was generated, not drawn with the pack: it cannot vouch for a color being "in the pack". */
const GENERATED = new Set(["slime", "mushroom", "spider", "bee"]);

/** The spider's whole palette, every color of it in the pack (see PALETTE.md). */
const SPIDER_PALETTE = {
  "#181425": "outline",
  "#262b44": "shade (the belly and the left of the back)",
  "#3a4466": "body",
  "#5a6988": "highlight",
  "#e43b44": "eyes and the marks on the back",
  "#fee761": "attack sparks",
} as const;
const OUTLINE = "#181425";
const BODY = new Set(["#262b44", "#3a4466", "#5a6988"]);
const RED = "#e43b44";
const SHADE = "#262b44";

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

const strips = readdirSync(spiderDir)
  .filter((name) => name.endsWith(".png"))
  .map((name) => {
    const match = /^spider_([a-z]+)_strip(\d+)\.png$/.exec(name);
    if (!match) throw new Error(`${name} is not named spider_<animation>_strip<frames>.png`);
    return { name, anim: match[1], frames: Number(match[2]), file: path.join(spiderDir, name) };
  });

describe("the spider art", () => {
  const images = new Map<string, Image>();
  const packColors = new Set<string>();
  const frameCount = (anim: string) => strips.find((strip) => strip.anim === anim)!.frames;

  beforeAll(async () => {
    for (const strip of strips) images.set(strip.anim, await load(strip.file));
    // Every color the rest of the pack uses, to check that the spider's are not invented.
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
    expect(strips.map((strip) => `${strip.anim}:${strip.frames}`).sort()).toEqual(["attack:7", "death:8", "hurt:5", "idle:8", "walk:8"]);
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
    expect([...used].sort()).toEqual(Object.keys(SPIDER_PALETTE).sort());
    for (const color of Object.keys(SPIDER_PALETTE)) expect(packColors.has(color), `${color} (${SPIDER_PALETTE[color as keyof typeof SPIDER_PALETTE]}) is in the pack`).toBe(true);
  });

  it("has no half-transparent pixel: every pixel is a pack color or nothing, no blur from the generator", () => {
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        const soft = pixelsOf(images.get(strip.anim)!, frame).filter((pixel) => pixel.alpha !== 255);
        expect(soft, `${strip.name} frame ${frame}`).toEqual([]);
      }
    }
  });

  it("keeps the generator's shadows, dust and speed lines out: only the attack has yellow, and only on the sparks frame", () => {
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        const sparks = pixelsOf(images.get(strip.anim)!, frame).filter((pixel) => pixel.color === "#fee761");
        if (strip.anim === "attack" && frame === 4) {
          expect(sparks.length, "the strike burst").toBeGreaterThan(15);
          // Nothing trails behind the lunge (the generator drew speed lines there): it all bursts in front.
          expect(Math.min(...sparks.map((pixel) => pixel.x)), "no speed line behind the body").toBeGreaterThan(50);
        } else {
          expect(sparks, `${strip.name} frame ${frame}`).toEqual([]);
        }
      }
    }
  });

  it("outlines the whole silhouette: no body pixel touches the outside on its sides or top", () => {
    // The generator let the shade run into the silhouette in a few frames, so the edge had no outline and looked
    // jagged. The dust above the collapse of the death is loose pieces, not a silhouette.
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        if (strip.anim === "death" && frame === 5) continue;
        const pixels = pixelsOf(images.get(strip.anim)!, frame);
        const at = new Set(pixels.map((pixel) => `${pixel.x},${pixel.y}`));
        const open = pixels
          .filter((pixel) => BODY.has(pixel.color))
          .filter((pixel) => [[-1, 0], [1, 0], [0, -1]].some(([dx, dy]) => !at.has(`${pixel.x + dx},${pixel.y + dy}`)))
          .map((pixel) => `${pixel.x},${pixel.y}`);
        expect(open, `${strip.name} frame ${frame}`).toEqual([]);
      }
    }
  });

  it("draws the eyes red, one pixel wide and two tall, like every other eye in the game", () => {
    // The spider's eyes are red (a near-black eye would vanish on a dark body). The generator drew them as single
    // dots, so each one with shade under it was grown down a pixel. What is left over is a far eye that sits against
    // the outline in the three-quarter view, which has no room to grow (listed below), and the red marks of the back.
    const key = (x: number, y: number) => `${x},${y}`;
    const lone = (anim: string, frame: number) => {
      const pixels = pixelsOf(images.get(anim)!, frame);
      const color = new Map(pixels.map((pixel) => [key(pixel.x, pixel.y), pixel.color]));
      return pixels
        .filter((pixel) => pixel.color === RED && color.get(key(pixel.x, pixel.y + 1)) === SHADE && color.get(key(pixel.x, pixel.y - 1)) !== RED)
        .map((pixel) => key(pixel.x, pixel.y));
    };
    for (const strip of strips) {
      if (strip.anim === "death") continue;
      for (let frame = 0; frame < strip.frames; frame++) expect(lone(strip.anim, frame), `${strip.name} frame ${frame}`).toEqual([]);
    }
    // The resting face: two vertical pairs, three pixels apart, riding with the body (see the bob below).
    const idle = images.get("idle")!;
    const bob = [0, -1, -1, 0, 1, 1, 0, 0];
    for (let frame = 0; frame < 8; frame++) {
      const eyes = pixelsOf(idle, frame)
        .filter((pixel) => pixel.color === RED && pixel.y >= 33 + bob[frame])
        .map((pixel) => key(pixel.x, pixel.y))
        .sort();
      const y = 33 + bob[frame];
      expect(eyes, `idle frame ${frame}`).toEqual([key(46, y), key(46, y + 1), key(49, y), key(49, y + 1)].sort());
    }
  });

  it("bobs the idle body up and down by a pixel, as one piece, while the legs stay planted", () => {
    // The generator's five idle frames differ by a leg pixel: standing still. The body is now drawn from the first
    // one, a pixel up, a pixel down and back, so it breathes; the legs outside the body do not move.
    const idle = images.get("idle")!;
    const bob = [0, -1, -1, 0, 1, 1, 0, 0];
    const top = (frame: number) => Math.min(...pixelsOf(idle, frame).map((pixel) => pixel.y));
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(top)).toEqual([25, 24, 24, 25, 26, 26, 25, 25]);
    // The red marks and eyes are the same pixels in every frame, just moved with the body.
    const reds = (frame: number) =>
      pixelsOf(idle, frame)
        .filter((pixel) => pixel.color === RED)
        .map((pixel) => `${pixel.x},${pixel.y - bob[frame]}`)
        .sort();
    for (let frame = 1; frame < 8; frame++) expect(reds(frame), `idle frame ${frame}`).toEqual(reds(0));
    // The feet: everything on the two lowest rows outside the body's columns is the same in every frame.
    const feet = (frame: number) =>
      pixelsOf(idle, frame)
        .filter((pixel) => pixel.y >= GROUND_ROW - 1 && (pixel.x < 43 || pixel.x > 52))
        .map((pixel) => `${pixel.x},${pixel.y},${pixel.color}`)
        .sort();
    for (let frame = 1; frame < 8; frame++) expect(feet(frame), `idle frame ${frame}`).toEqual(feet(0));
  });

  it("walks with one body: the body, its marks and its eyes are the same pixels in every walk frame", () => {
    // The generator redrew the body in every walk frame, a pixel wider here and a pixel higher there, with the
    // eyes and marks wandering about: played back it wobbled. Now only the legs move.
    const walk = images.get("walk")!;
    const body = (frame: number) =>
      pixelsOf(walk, frame)
        .filter((pixel) => pixel.x >= 43 && pixel.x <= 54 && pixel.y <= 35)
        .map((pixel) => `${pixel.x},${pixel.y},${pixel.color}`)
        .sort();
    expect(body(0).filter((pixel) => pixel.endsWith(RED)).length, "the marks and the eyes").toBeGreaterThan(4);
    for (let frame = 1; frame < frameCount("walk"); frame++) expect(body(frame), `walk frame ${frame}`).toEqual(body(0));
  });

  it("steps instead of sliding: feet lift and land, and a planted foot only moves backwards", () => {
    // The generator's legs barely moved and some ended in the air, so the spider seemed to slide. The walk is now
    // two groups of legs half a cycle apart: one group stands while the other lifts and swings forwards.
    const walk = images.get("walk")!;
    const frames = frameCount("walk");
    /** The feet on the ground in a frame: the runs of pixels on the ground row, by their middle x. */
    const feet = (frame: number) => {
      const xs = pixelsOf(walk, frame)
        .filter((pixel) => pixel.y === GROUND_ROW)
        .map((pixel) => pixel.x)
        .sort((a, b) => a - b);
      const runs: number[][] = [];
      for (const x of xs) {
        const last = runs.at(-1);
        if (last && x === last.at(-1)! + 1) last.push(x);
        else runs.push([x]);
      }
      return runs.map((run) => (run[0] + run.at(-1)!) / 2);
    };
    const counts = Array.from({ length: frames }, (_, frame) => feet(frame).length);
    expect(Math.min(...counts), "always standing on at least two feet").toBeGreaterThanOrEqual(2);
    expect(counts.filter((count) => count < 4).length, "frames with feet in the air").toBeGreaterThanOrEqual(frames / 2);
    for (let frame = 0; frame < frames; frame++) {
      const next = (frame + 1) % frames;
      expect(feet(next), `walk frame ${frame} -> ${next} moves its feet`).not.toEqual(feet(frame));
      // A foot that is down in both frames is planted: the spider walks right (forwards), so it slides back.
      for (const x of feet(frame)) {
        const same = feet(next).filter((other) => Math.abs(other - x) <= 1);
        for (const other of same) expect(other, `walk frame ${frame} -> ${next}, the foot at x=${x}`).toBeLessThanOrEqual(x);
      }
    }
  });

  it("has the same long legs in every animation: the belly is lifted off the ground as in the walk", () => {
    // The walk was redrawn with long, spindly legs and the other animations kept the generator's stubs, so the
    // legs grew and shrank when the spider started or stopped. The body's lowest color (below it is outline) is
    // at least 3 rows above the ground in every standing frame, 4 in the walk.
    const clearance = (anim: string, frame: number) =>
      GROUND_ROW - Math.max(...pixelsOf(images.get(anim)!, frame).filter((pixel) => pixel.color !== OUTLINE && pixel.color !== "#fee761").map((pixel) => pixel.y));
    for (let frame = 0; frame < frameCount("walk"); frame++) expect(clearance("walk", frame), `walk frame ${frame}`).toBe(4);
    for (const anim of ["idle", "hurt", "attack"]) {
      for (let frame = 0; frame < frameCount(anim); frame++) expect(clearance(anim, frame), `${anim} frame ${frame}`).toBeGreaterThanOrEqual(3);
    }
    // The death starts from the standing spider (the rest is it falling over).
    expect(clearance("death", 0)).toBeGreaterThanOrEqual(3);
  });

  it("stands on the feet row in every resting frame, and the walk keeps its legs on the ground", () => {
    for (const anim of ["idle", "hurt", "death", "walk", "attack"]) {
      for (let frame = 0; frame < frameCount(anim); frame++) {
        const lowest = Math.max(...pixelsOf(images.get(anim)!, frame).map((pixel) => pixel.y));
        expect(lowest, `${anim} frame ${frame}`).toBe(GROUND_ROW);
      }
    }
  });

  it("centers the body on the feet (x=48), so flipping a frame mirrors it around the spider", () => {
    for (const anim of ["idle", "hurt", "walk"]) {
      for (let frame = 0; frame < frameCount(anim); frame++) {
        const xs = pixelsOf(images.get(anim)!, frame).map((pixel) => pixel.x);
        const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
        expect(Math.abs(middle - 48), `${anim} frame ${frame}`).toBeLessThanOrEqual(1.5);
      }
    }
  });

  it("is a small monster, as wide and tall as the slime and the mushroom", () => {
    const idle = images.get("idle")!;
    for (let frame = 0; frame < 8; frame++) {
      const pixels = pixelsOf(idle, frame);
      const width = Math.max(...pixels.map((pixel) => pixel.x)) - Math.min(...pixels.map((pixel) => pixel.x)) + 1;
      const height = GROUND_ROW - Math.min(...pixels.map((pixel) => pixel.y)) + 1;
      expect(width, `idle frame ${frame}`).toBeLessThanOrEqual(18);
      expect(height, `idle frame ${frame}`).toBeLessThanOrEqual(15);
    }
  });

  it("lunges forward and bursts into sparks on the last strike frame, which is what the enemy's reach is sized for", () => {
    const attack = images.get("attack")!;
    const bodyReach = (frame: number) => Math.max(...pixelsOf(attack, frame).filter((pixel) => pixel.color !== "#fee761").map((pixel) => pixel.x)) - 48;
    const reach = (frame: number) => Math.max(...pixelsOf(attack, frame).map((pixel) => pixel.x)) - 48;
    // Strike frames 3 and 4 (characters.json) are the lunge: the body is further forward than in the windup.
    expect(bodyReach(3)).toBeGreaterThan(bodyReach(2) + 2);
    expect(bodyReach(4)).toBe(bodyReach(3));
    // And it shows its sparks only on the last strike frame, which reach well past the body.
    expect(reach(4)).toBeGreaterThanOrEqual(bodyReach(4) + 8);
    // The enemy's reach covers the sparks (and the swing's two frames are the strike).
    expect(ENEMIES.spider.reach.forward).toBeGreaterThanOrEqual(reach(4));
    // The swing winds up and comes back down on the same frames, so it does not jump when it ends.
    expect(sourceOf("spider").attack).toMatchObject({ frames: 7, strikeFrom: 3, strikeTo: 4 });
  });

  it("falls over in the death: standing, belly up (held), tipped (held), the collapse in its dust, then the remains", () => {
    const death = images.get("death")!;
    const same = (a: number, b: number) => JSON.stringify(pixelsOf(death, a)) === JSON.stringify(pixelsOf(death, b));
    const top = (frame: number) => Math.min(...pixelsOf(death, frame).map((pixel) => pixel.y));
    expect(same(1, 2)).toBe(true);
    expect(same(3, 4)).toBe(true);
    expect(same(1, 3)).toBe(false);
    // The collapse throws dust above the remains; the remains are the last two frames, held while the corpse lies there.
    expect(top(5)).toBeLessThan(GROUND_ROW - 8);
    expect(same(6, 7)).toBe(true);
    expect(top(6)).toBeGreaterThan(top(5));
    // The remains are flat: a lot lower than the standing spider, and still the spider's own colors (the red eyes).
    expect(GROUND_ROW - top(6) + 1).toBeLessThanOrEqual(8);
    expect(pixelsOf(death, 6).some((pixel) => pixel.color === RED)).toBe(true);
    expect(pixelsOf(death, 6).some((pixel) => pixel.color === OUTLINE)).toBe(true);
  });

  it("plays the death for about a second and leaves the remains on screen before the corpse fades", () => {
    const death = sourceOf("spider").anims.find((anim) => anim.key === "death")!;
    expect(death.repeat).toBe(0);
    const ms = (1000 * frameCount("death")) / death.frameRate;
    expect(ms).toBeGreaterThanOrEqual(800);
    expect(ms).toBeLessThanOrEqual(1200);
    // The enemy fades over its last half second (Enemy.ts): the animation is done well before.
    expect(ms).toBeLessThan(ENEMIES.spider.corpseMs - 500);
  });

  it("flinches in the hurt animation: the face and pose only, the white flash is done in code", () => {
    const hurt = images.get("hurt")!;
    // The generator tinted nothing here (the palette check above) and the last frames squint, so there are fewer
    // red eyes than in the resting face.
    const eyes = (frame: number) => pixelsOf(hurt, frame).filter((pixel) => pixel.color === RED && pixel.y >= 31).length;
    expect(eyes(0)).toBeGreaterThan(eyes(4));
    expect(strips.find((strip) => strip.anim === "hurt")!.frames).toBe(5);
  });
});
