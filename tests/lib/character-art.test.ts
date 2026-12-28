import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { parseCharacters } from "@/lib/characters";
import { gameDir, readContent } from "./content";

// The art of every character of the game, measured: a drawing that touches the edge of its frame is a cut one
// (a sword without its point, a head without its top), and one that is stretched has pixels of another size than the
// rest. Both have been in the game, and neither is something a build can see.

const { sources } = parseCharacters(readContent("characters.json"));

type Strip = { id: string; file: string; frame: { width: number; height: number } };
const strips: Strip[] = sources.flatMap(({ id, layers, frame }) =>
  layers.flatMap(({ dir, prefix }) => {
    const folder = path.join(gameDir, "assets", dir);
    return readdirSync(folder)
      .filter((file) => file.startsWith(prefix) && file.endsWith(".png"))
      .map((file) => ({ id, file: path.join(folder, file), frame }));
  }),
);

describe("the characters' art", () => {
  it("keeps every frame clear of its box, so nothing is cut", async () => {
    const cut: string[] = [];
    for (const { file, frame } of new Map(strips.map((strip) => [strip.file, strip])).values()) {
      const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([info.height, info.width % frame.width], file).toEqual([frame.height, 0]);
      const seen = (x: number, y: number) => data[(y * info.width + x) * 4 + 3] > 0;
      for (let left = 0, index = 0; left < info.width; left += frame.width, index++) {
        const right = left + frame.width - 1;
        let touching = false;
        for (let x = left; x <= right; x++) touching ||= seen(x, 0) || seen(x, frame.height - 1);
        for (let y = 0; y < frame.height; y++) touching ||= seen(left, y) || seen(right, y);
        if (touching) cut.push(`${path.basename(file)} frame ${index + 1}`);
      }
    }
    expect(cut).toEqual([]);
  });

  it("gives every enemy a drawing of its own, never a stretched or dyed one", () => {
    const enemies = readContent("enemies.json") as { id: string; character: string; scale?: number; tint?: string }[];
    expect(enemies.filter((enemy) => enemy.scale !== undefined || enemy.tint !== undefined).map((enemy) => enemy.id)).toEqual([]);
    expect(new Set(enemies.map((enemy) => enemy.character)).size).toBe(enemies.length);
  });

  it("draws whatever is not from the pack in the pack's colors, with hard edges", async () => {
    const assets = path.join(gameDir, "assets");
    const pngs = (folder: string): string[] =>
      readdirSync(path.join(assets, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".png"))
        .map((file) => path.join(folder, file));
    /** The opaque colors of a picture, as numbers, and whether some of it is half transparent. */
    const colorsOf = async (file: string) => {
      const { data } = await sharp(path.join(assets, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const colors = new Set<number>();
      let soft = false;
      for (let at = 0; at < data.length; at += 4) {
        if (data[at + 3] === 255) colors.add((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]);
        else if (data[at + 3] > 0) soft = true;
      }
      return { colors, soft };
    };

    // props.png holds this game's own tiles, so it is measured and does not count as the pack.
    const own = "tilesets/props.png";
    const fromPack = ["characters/human", "characters/goblin", "characters/skeleton", "animals", "vfx", "tilesets"].flatMap(pngs).filter((file) => file !== own);
    const pack = new Set<number>();
    for (const file of fromPack) for (const color of (await colorsOf(file)).colors) pack.add(color);

    const drawn = [...pngs("characters").filter((file) => !fromPack.includes(file)), ...pngs("pages"), ...pngs("weather"), own];
    const wrong: string[] = [];
    for (const file of drawn) {
      const { colors, soft } = await colorsOf(file);
      const strange = [...colors].filter((color) => !pack.has(color)).map((color) => `#${color.toString(16).padStart(6, "0")}`);
      if (strange.length > 0 || soft) wrong.push(`${file}: ${strange.join(" ")}${soft ? " soft edges" : ""}`);
    }
    expect(wrong).toEqual([]);
  });
});
