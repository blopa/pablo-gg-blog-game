// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { enemies as ENEMIES, gameDir, sourceOf } from "./content";

// The mushroom is not Sunnyside art: it was generated, cleaned up and recolored by script (like the slime). These
// tests keep it inside the pack's palette (content/assets/PALETTE.md) and on the same frame grid as the
// goblin and the skeleton, so a redrawn strip that drifts is caught here and not by eye.

const assets = path.join(gameDir, "assets");
const mushroomDir = path.join(assets, "characters", "mushroom");
const FRAME = { width: 96, height: 64 };
/** The last row a standing character occupies: feet at y=39 in characters.json, so row 38 is the lowest pixel. */
const GROUND_ROW = 38;
/** Art that was generated, not drawn with the pack: it cannot vouch for a color being "in the pack". */
const GENERATED = new Set(["slime", "mushroom", "spider", "bee"]);

/** The mushroom's whole palette, every color of it in the pack (see PALETTE.md). */
const MUSHROOM_PALETTE = {
  "#181425": "outline and eyes",
  "#e43b44": "cap",
  "#a22633": "cap shade",
  "#ead4aa": "stem and cap spots",
  "#c28569": "stem shade",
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

const strips = readdirSync(mushroomDir)
  .filter((name) => name.endsWith(".png"))
  .map((name) => {
    const match = /^mushroom_([a-z]+)_strip(\d+)\.png$/.exec(name);
    if (!match) throw new Error(`${name} is not named mushroom_<animation>_strip<frames>.png`);
    return { name, anim: match[1], frames: Number(match[2]), file: path.join(mushroomDir, name) };
  });

describe("the mushroom art", () => {
  const images = new Map<string, Image>();
  const packColors = new Set<string>();

  beforeAll(async () => {
    for (const strip of strips) images.set(strip.anim, await load(strip.file));
    // Every color the rest of the pack uses, to check that the mushroom's are not invented.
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
    // The dark pixels inside the outline of each frame are the face: the eyes (a vertical pair each), the squints
    // of the hurt frames (a flat pair, or an X), and a few leftovers where the outline of a leaning pose bends
    // (listed after the eyes). Every frame that faces the front or the side has the same two eyes, three pixels
    // apart: the generator drew the far eye of the side frames fused into the outline, which flipped to the left
    // looked like a one-pixel eye next to the real one, so those were redrawn. In particular there is no one-pixel
    // eye. The lowest row is left out: dust around the feet can ring it.
    const pair = (x: number, y: number): [number, number][] => [[x, y], [x, y + 1]];
    const eyes = (...tops: [number, number][]) => tops.flatMap(([x, y]) => pair(x, y));
    const FACES: Record<string, [number, number][][]> = {
      // The face rides with the cap: it rises two pixels and comes back down (see the idle bob test below).
      idle: [
        eyes([47, 35], [50, 35]), eyes([47, 34], [50, 34]), eyes([47, 34], [50, 34]), eyes([47, 33], [50, 33]),
        eyes([47, 33], [50, 33]), eyes([47, 34], [50, 34]), eyes([47, 34], [50, 34]), eyes([47, 35], [50, 35]),
      ],
      walk: [
        eyes([47, 34], [50, 34]), eyes([47, 34], [50, 34]), [...eyes([47, 34], [50, 34]), [44, 33], [51, 33]],
        eyes([47, 31], [50, 31]), eyes([47, 31], [50, 31]), eyes([47, 33], [50, 33]), eyes([47, 36], [50, 36]),
      ],
      attack: [
        eyes([47, 34], [50, 34]), eyes([47, 34], [50, 34]), [...eyes([48, 33], [51, 33]), [52, 30], [50, 36]],
        [...eyes([50, 33], [53, 33]), [47, 35]], [...eyes([50, 33], [53, 33]), [47, 35]],
        [...eyes([48, 33], [51, 33]), [52, 30], [50, 36]], eyes([47, 34], [50, 34]),
      ],
      hurt: [
        eyes([47, 34], [50, 34]), [...eyes([47, 34], [50, 34]), [51, 33]], [[47, 34], [48, 34], [49, 34], [51, 34], [52, 34]],
        [[47, 34], [48, 34], [51, 34], [52, 34], [44, 36]],
        [[44, 33], [46, 33], [50, 33], [52, 33], [45, 34], [51, 34], [44, 35], [46, 35], [50, 35], [52, 35]],
      ],
      // Standing, then tipping over (one eye, seen from the side), then the flat cap and the burst, which have no face
      // (only the dark seams between the pieces).
      death: [
        eyes([47, 35], [50, 35]), eyes([50, 36]), eyes([50, 36]),
        [[47, 36], [52, 36], [44, 37], [50, 37]], [[47, 36], [52, 36], [44, 37], [50, 37]], [], [], [],
      ],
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

  it("falls over in the death: the cap sinks to a flat dome, bursts into spores and settles into the remains", () => {
    const death = images.get("death")!;
    const top = (frame: number) => Math.min(...pixelsOf(death, frame).map((pixel) => pixel.y));
    const lowest = (frame: number) => Math.max(...pixelsOf(death, frame).map((pixel) => pixel.y));
    // Frames 0 to 4 are the mushroom itself, getting lower: standing, tipping (held two frames), a flat dome (two).
    for (let frame = 1; frame <= 4; frame++) expect(top(frame), `frame ${frame}`).toBeGreaterThanOrEqual(top(frame - 1));
    expect(top(1)).toBeGreaterThan(top(0));
    expect(top(3)).toBeGreaterThan(top(1));
    // Frames 5 and 6 throw spores above the remains, 7 is the remains alone, lower than the burst.
    for (const frame of [5, 6]) expect(top(frame), `frame ${frame}`).toBeLessThan(GROUND_ROW - 4);
    expect(top(7)).toBeGreaterThan(top(5));
    // The corpse lies on the ground, not in the air, in every frame.
    for (let frame = 0; frame < 8; frame++) expect(lowest(frame), `frame ${frame}`).toBe(GROUND_ROW);
    // The red cap is still there when it lies flat, and the remains are what is left of the stem.
    const colors = (frame: number) => new Set(pixelsOf(death, frame).map((pixel) => pixel.color));
    expect(colors(3).has("#e43b44")).toBe(true);
    expect(colors(7).has("#ead4aa")).toBe(true);
  });

  it("plays the death for about a second and leaves the remains on screen before the corpse fades", () => {
    const death = sourceOf("mushroom").anims.find((anim) => anim.key === "death")!;
    expect(death.repeat).toBe(0);
    const ms = (1000 * strips.find((strip) => strip.anim === "death")!.frames) / death.frameRate;
    expect(ms).toBeGreaterThanOrEqual(800);
    expect(ms).toBeLessThanOrEqual(1200);
    // The enemy fades over its last half second (Enemy.ts): the animation is done well before.
    expect(ms).toBeLessThan(ENEMIES.mushroom.corpseMs - 500);
  });

  it("cuts into whole 96x64 frames, as many as the file name says", () => {
    for (const strip of strips) {
      const image = images.get(strip.anim)!;
      expect(image.height, strip.name).toBe(FRAME.height);
      expect(image.width, strip.name).toBe(strip.frames * FRAME.width);
    }
  });

  it("uses only its seven colors, all of them colors the rest of the pack uses", () => {
    const used = new Set<string>();
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) for (const pixel of pixelsOf(images.get(strip.anim)!, frame)) used.add(pixel.color);
    }
    expect([...used].sort()).toEqual(Object.keys(MUSHROOM_PALETTE).sort());
    for (const color of Object.keys(MUSHROOM_PALETTE)) expect(packColors.has(color), `${color} (${MUSHROOM_PALETTE[color as keyof typeof MUSHROOM_PALETTE]}) is in the pack`).toBe(true);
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

  it("bobs the idle cap up two pixels and back down, as one rigid piece with the same shading in every frame", () => {
    // The first idle was a mix of cap shapes (a dark top row in some frames, a different rim in others), so the cap
    // flickered instead of moving. Now every frame has the exact same cap, and only its height changes.
    const idle = images.get("idle")!;
    const capTop = (frame: number) => Math.min(...pixelsOf(idle, frame).map((pixel) => pixel.y));
    const capRows = (frame: number) => {
      const top = capTop(frame);
      return pixelsOf(idle, frame)
        .filter((pixel) => pixel.y < top + 9)
        .map((pixel) => `${pixel.x},${pixel.y - top},${pixel.color}`)
        .sort();
    };
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(capTop)).toEqual([25, 24, 24, 23, 23, 24, 24, 25]);
    for (let frame = 1; frame < 8; frame++) expect(capRows(frame), `idle frame ${frame}`).toEqual(capRows(0));
  });

  it("outlines the whole silhouette: no cap or stem pixel touches the outside on its sides or top", () => {
    // The generator let the cap's shade run into the silhouette in a few frames, so the edge had no outline and
    // looked jagged. The spore bursts and the remains of the death are loose pieces, not a silhouette.
    const body = new Set(["#e43b44", "#a22633", "#ead4aa", "#c28569"]);
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        if (strip.anim === "death" && frame >= 5) continue;
        const pixels = pixelsOf(images.get(strip.anim)!, frame);
        const at = new Set(pixels.map((pixel) => `${pixel.x},${pixel.y}`));
        const open = pixels
          .filter((pixel) => body.has(pixel.color))
          .filter((pixel) => [[-1, 0], [1, 0], [0, -1]].some(([dx, dy]) => !at.has(`${pixel.x + dx},${pixel.y + dy}`)))
          // The landing dust of the squashed hop is not stem.
          .map((pixel) => `${pixel.x},${pixel.y}`);
        expect(open, `${strip.name} frame ${frame}`).toEqual([]);
      }
    }
  });

  it("keeps the cap spots cream and inside the red, not tan: no stray stem-shade pixel in the cap", () => {
    // The generator's cap spots came out as the shade of the stem in a few frames, one pixel of a two pixel spot.
    const red = new Set(["#e43b44", "#a22633"]);
    for (const strip of strips) {
      for (let frame = 0; frame < strip.frames; frame++) {
        const pixels = pixelsOf(images.get(strip.anim)!, frame);
        const at = new Map(pixels.map((pixel) => [`${pixel.x},${pixel.y}`, pixel.color]));
        const strays = pixels.filter((pixel) => {
          if (pixel.color !== "#c28569") return false;
          const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => at.get(`${pixel.x + dx},${pixel.y + dy}`));
          return around.filter((color) => color && red.has(color)).length >= 3;
        });
        expect(strays, `${strip.name} frame ${frame}`).toEqual([]);
      }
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

  it("stands on the feet row in every resting frame, so the mushroom does not jump between animations", () => {
    for (const anim of ["idle", "hurt", "death"]) {
      const strip = strips.find((entry) => entry.anim === anim)!;
      for (let frame = 0; frame < strip.frames; frame++) {
        const lowest = Math.max(...pixelsOf(images.get(anim)!, frame).map((pixel) => pixel.y));
        expect(lowest, `${anim} frame ${frame}`).toBe(GROUND_ROW);
      }
    }
    // The windup and the lean of the attack stand there too: only the hop of the walk leaves the ground.
    const attack = images.get("attack")!;
    for (let frame = 0; frame < 7; frame++) {
      const lowest = Math.max(...pixelsOf(attack, frame).map((pixel) => pixel.y));
      expect(lowest, `attack frame ${frame}`).toBe(GROUND_ROW);
    }
  });

  it("only leaves the ground in the hop, and never sinks below the landing dust", () => {
    const hop = images.get("walk")!;
    const lowest = (frame: number) => Math.max(...pixelsOf(hop, frame).map((pixel) => pixel.y));
    expect(lowest(0)).toBe(GROUND_ROW);
    // The two airborne frames are clearly off the ground, the second one higher.
    expect(lowest(3)).toBeLessThanOrEqual(GROUND_ROW - 2);
    expect(lowest(4)).toBeLessThan(lowest(3));
    for (let frame = 0; frame < 7; frame++) expect(lowest(frame)).toBeLessThanOrEqual(GROUND_ROW + 1);
  });

  it("centers the body on the feet (x=48), so flipping a frame mirrors it around the mushroom", () => {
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

  it("leans forward into the lunge and bursts into sparks on the last strike frame, which is what the enemy's reach is sized for", () => {
    const attack = images.get("attack")!;
    const bodyReach = (frame: number) => Math.max(...pixelsOf(attack, frame).filter((pixel) => pixel.color !== "#fee761").map((pixel) => pixel.x)) - 48;
    const reach = (frame: number) => Math.max(...pixelsOf(attack, frame).map((pixel) => pixel.x)) - 48;
    // Strike frames 3 and 4 (characters.json) are the lunge: the body is further forward than in the windup.
    expect(bodyReach(3)).toBeGreaterThan(bodyReach(2) + 2);
    expect(bodyReach(4)).toBe(bodyReach(3));
    // And it shows its sparks only on the last strike frame, which reach well past the body.
    expect(pixelsOf(attack, 3).some((pixel) => pixel.color === "#fee761")).toBe(false);
    expect(pixelsOf(attack, 4).some((pixel) => pixel.color === "#fee761")).toBe(true);
    expect(reach(4)).toBeGreaterThanOrEqual(bodyReach(4) + 8);
    // The enemy's reach covers the sparks (and the swing's two frames are the strike).
    expect(ENEMIES.mushroom.reach.forward).toBeGreaterThanOrEqual(reach(4));
  });
});
