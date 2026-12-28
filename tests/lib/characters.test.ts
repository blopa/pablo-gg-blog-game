import { describe, expect, it } from "vitest";
import { missingAnims, parseCharacters } from "@/lib/characters";
import { characters } from "./fixture-game";
import { readContent } from "./content";

const parse = (patch: (file: ReturnType<typeof characters>) => void = () => undefined) => {
  const file = characters();
  patch(file);
  return parseCharacters(file);
};

describe("parseCharacters", () => {
  it("reads a character with the defaults filled in, and its animation set resolved", () => {
    const { sources, errors } = parse();
    expect(errors).toEqual([]);
    const hero = sources.find((source) => source.id === "hero")!;
    expect(hero.frame).toEqual({ width: 16, height: 16 });
    expect(hero.feet).toEqual({ x: 8, y: 10 });
    expect(hero.body).toEqual({ width: 4, height: 3, offsetX: 6, offsetY: 8 });
    expect(hero.anims.map((anim) => anim.key)).toEqual(["idle", "walk", "attack", "roll", "hurt", "death"]);
    expect(hero.layers).toHaveLength(2);
  });

  it("takes the attack's frame rate from its animation, or from frameRates", () => {
    expect(parse().sources[0].attack).toEqual({ frames: 4, frameRate: 20, strikeFrom: 1, strikeTo: 2 });
    const { sources } = parse((file) => {
      (file.characters[0] as Record<string, unknown>).frameRates = { attack: 14 };
    });
    expect(sources[0].attack?.frameRate).toBe(14);
    expect(sources[0].anims.find((anim) => anim.key === "attack")?.frameRate).toBe(14);
  });

  it("lets a character have its own frame, feet and body", () => {
    const { sources, errors } = parse((file) => {
      Object.assign(file.characters[2], { frame: { width: 32, height: 32 }, feet: { x: 16, y: 20 } });
    });
    expect(errors).toEqual([]);
    expect(sources[2].frame).toEqual({ width: 32, height: 32 });
    expect(sources[2].feet).toEqual({ x: 16, y: 20 });
  });

  it("refuses a body wider than a tile: a boss 18 pixels wide once hung on a rock beside its way, and standing there was safe", () => {
    const wide = (width: number) => parse((file) => void Object.assign(file.characters[2], { body: { width, height: 6, offsetX: 4, offsetY: 8 } })).errors;
    expect(wide(16)).toEqual([]);
    expect(wide(18)).toEqual([expect.stringMatching(/body\.width \(18\) must be at most 16/)]);
  });

  it("takes inline animations instead of a set", () => {
    const { sources, errors } = parse((file) => {
      Object.assign(file.characters[2], { anims: [{ key: "idle", frameRate: 4, repeat: -1 }] });
    });
    expect(errors).toEqual([]);
    expect(sources[2].anims).toHaveLength(1);
  });

  it("lists every problem, each naming the character", () => {
    const { errors } = parse((file) => {
      Object.assign(file.characters[0], { layers: [] });
      Object.assign(file.characters[1], { anims: "nope" });
      Object.assign(file.characters[2], { id: "Bad Id" });
    });
    expect(errors).toEqual([
      expect.stringMatching(/^characters.json: character "hero": needs layers/),
      expect.stringMatching(/^characters.json: character "goblin": anims names the set "nope", which animSets does not have \(it has basic\)/),
      expect.stringMatching(/^characters.json: character #3: needs an id of lowercase letters/),
    ]);
  });

  it("rejects duplicate ids, unknown fields and a layer folder outside the assets", () => {
    const { errors } = parse((file) => {
      file.characters[1].id = "hero";
      Object.assign(file.characters[0], { colour: "red" });
      file.characters[2].layers = [{ dir: "../outside", prefix: "v_" }];
    });
    expect(errors.join("\n")).toMatch(/character "hero": appears twice/);
    expect(errors.join("\n")).toMatch(/colour is not a field the game knows/);
    expect(errors.join("\n")).toMatch(/dir must stay inside content\/assets/);
  });

  it("checks animations: keys, frame rates and repeat", () => {
    const { errors } = parse((file) => {
      file.animSets.basic = [{ key: "Idle", frameRate: 6, repeat: -1 }, { key: "walk", frameRate: 0, repeat: -1 }, { key: "walk", frameRate: 5, repeat: 0.5 }];
    });
    const text = errors.join("\n");
    expect(text).toMatch(/animation 1: needs a key like "walk"/);
    expect(text).toMatch(/animation 2: frameRate must be a number above 0/);
    expect(text).toMatch(/animation 3: repeat must be -1 \(loop\)/);
  });

  it("checks the attack: it needs an attack animation and a hit window inside the swing", () => {
    expect(parse((file) => Object.assign(file.characters[0], { attack: { frames: 4, strikeFrom: 0, strikeTo: 2 } })).errors.join("")).toMatch(/1 <= strikeFrom <= strikeTo < frames/);
    expect(parse((file) => Object.assign(file.characters[0], { attack: { frames: 4, strikeFrom: 3, strikeTo: 2 } })).errors.join("")).toMatch(/strike inside the swing/);
    expect(parse((file) => Object.assign(file.characters[0], { attack: { frames: 4, strikeFrom: 1, strikeTo: 4 } })).errors.join("")).toMatch(/strike inside the swing/);
    expect(parse((file) => Object.assign(file.characters[2], { attack: { frames: 4, strikeFrom: 1, strikeTo: 2 }, anims: [{ key: "idle", frameRate: 4, repeat: -1 }] })).errors.join("")).toMatch(/has an attack but no "attack" animation/);
  });

  it("puts the feet inside the frame, and frameRates only on animations that exist", () => {
    expect(parse((file) => Object.assign(file.characters[0], { feet: { x: 99, y: 1 } })).errors.join("")).toMatch(/feet \(99, 1\) must be inside the 16x16 frame/);
    expect(parse((file) => Object.assign(file.characters[0], { frameRates: { dance: 5 } })).errors.join("")).toMatch(/frameRates.dance: there is no "dance" animation/);
  });

  it("refuses something that is not a catalog", () => {
    expect(parseCharacters(null).errors).toEqual(["characters.json: must be an object with defaults, animSets and characters"]);
    expect(parseCharacters({ characters: [] }).errors).toEqual(["characters.json: characters: must be a list of characters"]);
  });

  it("tells which animations a character lacks", () => {
    const hero = parse().sources[0];
    expect(missingAnims(hero, ["idle", "dance"])).toEqual(["dance"]);
  });
});

describe("content/characters.json", () => {
  const { sources, errors } = parseCharacters(readContent("characters.json"));

  it("passes the checks", () => {
    expect(errors).toEqual([]);
    expect(sources.map((source) => source.id)).toEqual(expect.arrayContaining(["hero", "goblin", "skeleton", "slime", "mushroom", "spider", "bee", "gatsby", "feed"]));
  });

  it("gives the slime the skeleton's five animations, hopping and flinching a little faster, dying slower, and a dash for a swing", () => {
    const slime = sources.find((source) => source.id === "slime")!;
    expect(slime.layers).toEqual([{ dir: "characters/slime", prefix: "slime_" }]);
    expect(slime.anims.map((anim) => anim.key)).toEqual(["idle", "walk", "attack", "hurt", "death"]);
    const rate = (key: string) => slime.anims.find((anim) => anim.key === key)!.frameRate;
    expect(rate("walk")).toBe(9);
    expect(rate("hurt")).toBe(16);
    // Eight frames at 8 fps: the death takes a second, so the squash and the puddle can be seen.
    expect(rate("death")).toBe(8);
    // The strike frames are the two dash frames of the strip (see tests/lib/slime-art.test.ts).
    expect(slime.attack).toEqual({ frames: 7, frameRate: 12, strikeFrom: 3, strikeTo: 4 });
  });

  it("gives the mushroom the same five animations and timings as the slime, and a lunge for a swing", () => {
    const mushroom = sources.find((source) => source.id === "mushroom")!;
    expect(mushroom.layers).toEqual([{ dir: "characters/mushroom", prefix: "mushroom_" }]);
    expect(mushroom.anims.map((anim) => anim.key)).toEqual(["idle", "walk", "attack", "hurt", "death"]);
    const rate = (key: string) => mushroom.anims.find((anim) => anim.key === key)!.frameRate;
    expect(rate("walk")).toBe(9);
    expect(rate("hurt")).toBe(16);
    // Eight frames at 8 fps: the death takes a second, so the tip, the flat cap and the spores can be seen.
    expect(rate("death")).toBe(8);
    // The strike frames are the lunge and the lunge with sparks (see tests/lib/mushroom-art.test.ts).
    expect(mushroom.attack).toEqual({ frames: 7, frameRate: 12, strikeFrom: 3, strikeTo: 4 });
  });

  it("gives the spider the same five animations as the slime and the mushroom, scuttling a little faster, and a lunge for a swing", () => {
    const spider = sources.find((source) => source.id === "spider")!;
    expect(spider.layers).toEqual([{ dir: "characters/spider", prefix: "spider_" }]);
    expect(spider.anims.map((anim) => anim.key)).toEqual(["idle", "walk", "attack", "hurt", "death"]);
    const rate = (key: string) => spider.anims.find((anim) => anim.key === key)!.frameRate;
    // Eight walk frames at 12 fps: a step cycle in two thirds of a second (see tests/lib/spider-art.test.ts).
    expect(rate("walk")).toBe(12);
    expect(rate("hurt")).toBe(16);
    // Eight frames at 8 fps: the death takes a second (see tests/lib/spider-art.test.ts).
    expect(rate("death")).toBe(8);
    // The strike frames are the lunge and the lunge with sparks.
    expect(spider.attack).toEqual({ frames: 7, frameRate: 12, strikeFrom: 3, strikeTo: 4 });
  });

  it("gives the bee the five enemy animations, a fast wing flap, and a dart for a swing", () => {
    const bee = sources.find((source) => source.id === "bee")!;
    expect(bee.layers).toEqual([{ dir: "characters/bee", prefix: "bee_" }]);
    expect(bee.anims.map((anim) => anim.key)).toEqual(["idle", "walk", "attack", "hurt", "death"]);
    const rate = (key: string) => bee.anims.find((anim) => anim.key === key)!.frameRate;
    // The wings beat every frame: 8 fps while it hovers, 12 while it flies (see tests/lib/bee-art.test.ts).
    expect(rate("idle")).toBe(8);
    expect(rate("walk")).toBe(12);
    expect(rate("hurt")).toBe(16);
    // Six frames at 6 fps: the death takes a second.
    expect(rate("death")).toBe(6);
    // The strike frames are the dart forward.
    expect(bee.attack).toEqual({ frames: 7, frameRate: 12, strikeFrom: 3, strikeTo: 4 });
  });

  it("keeps the numbers the sheets always had: 96x64 frames, feet at 48,39, the same swings", () => {
    const hero = sources.find((source) => source.id === "hero")!;
    expect(hero.frame).toEqual({ width: 96, height: 64 });
    expect(hero.feet).toEqual({ x: 48, y: 39 });
    expect(hero.body).toEqual({ width: 10, height: 6, offsetX: 43, offsetY: 33 });
    expect(hero.attack).toEqual({ frames: 10, frameRate: 24, strikeFrom: 4, strikeTo: 6 });
    expect(sources.find((source) => source.id === "goblin")!.attack).toEqual({ frames: 9, frameRate: 14, strikeFrom: 4, strikeTo: 6 });
    expect(sources.find((source) => source.id === "skeleton")!.attack).toEqual({ frames: 7, frameRate: 12, strikeFrom: 4, strikeTo: 5 });
    expect(sources.find((source) => source.id === "villager")!.attack).toBeUndefined();
  });

  it("draws Pablo and the villager as base, shorthair and tools, in that order (the tools layer holds the far hand, so without it a villager has one)", () => {
    const prefixes = (id: string) => sources.find((source) => source.id === id)!.layers.map((layer) => layer.prefix);
    expect(prefixes("hero")).toEqual(["base_", "shorthair_", "tools_"]);
    expect(prefixes("villager")).toEqual(["base_", "shorthair_", "tools_"]);
  });
});
