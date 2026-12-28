import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_FIGHT_RULES, DEFAULT_QUEST_RULES, DEFAULT_TOOL_RULES, EFFECT_SLOTS, fightRules, maxHpFor, parseGameManifest, questRules, toolRules } from "@/lib/manifest";
import { game as fixture } from "./fixture-game";
import { game as real, gameDir, readContent } from "./content";

const parse = (raw: unknown, refs = {}) => parseGameManifest(raw, refs);

describe("parseGameManifest", () => {
  it("reads a complete manifest", () => {
    const { manifest, errors } = parse(fixture());
    expect(errors).toEqual([]);
    expect(manifest).toMatchObject({ startMap: "main", hero: { maxHp: 6, character: "hero" }, interaction: { talkRange: 30 } });
  });

  it("names every wrong number by its path, with the file", () => {
    const raw = fixture();
    raw.hero.walkSpeed = -1;
    raw.hero.attack.reach.forward = "far" as never;
    raw.feedback.heroHitShake.intensity = 3;
    raw.interaction.talkRange = 0;
    expect(parse(raw).errors).toEqual([
      "game.json: game: interaction.talkRange must be a number above 0 (got 0)",
      "game.json: game: feedback.heroHitShake.intensity must be at most 1 (got 3)",
      "game.json: hero: walkSpeed must be a number above 0 (got -1)",
      'game.json: hero: attack.reach.forward must be a number (got "far")',
    ]);
  });

  it("flags a field it does not know and a section that is missing", () => {
    const raw = { ...fixture(), speedy: true } as Record<string, unknown>;
    delete raw.feedback;
    const errors = parse(raw).errors.join("\n");
    expect(errors).toMatch(/speedy is not a field the game knows/);
    expect(errors).toMatch(/feedback must be an object with flashMs/);
  });

  it("checks the start map, the hero's character and the title against what they point at", () => {
    const refs = { maps: new Set(["main", "cabin"]), characters: new Set(["hero"]), labels: new Set(["title"]) };
    expect(parse(fixture(), refs).errors).toEqual([]);
    const raw = { ...fixture(), startMap: "castle", title: "nope" };
    raw.hero.character = "dragon";
    expect(parse(raw, refs).errors).toEqual([
      'game.json: title: "nope" is not a key of content/i18n/*.json',
      'game.json: startMap: "castle" is not a map of content/maps (there are main or cabin)',
      'game.json: hero: character "dragon" is not in characters.json',
    ]);
  });

  it("refuses something that is not an object, and a hero that is not one", () => {
    expect(parse(null).errors).toEqual(["game.json: must be an object"]);
    expect(parse({ ...fixture(), hero: 3 }).errors.join("")).toMatch(/hero: must be an object/);
    expect(parse({ ...fixture(), title: "", startMap: "" }).errors.join("\n")).toMatch(/title: must be a key[\s\S]*startMap: must name a map/);
  });
});

describe("the quests section", () => {
  it("is optional, and its defaults are used when it is left out", () => {
    const { manifest, errors } = parse(fixture());
    expect(errors).toEqual([]);
    expect(manifest?.quests).toBeUndefined();
    expect(questRules(manifest!)).toEqual(DEFAULT_QUEST_RULES);
  });

  it("sets how quests are shared out and listed, and can set just one of them", () => {
    const { manifest, errors } = parse({ ...fixture(), quests: { boardPageSize: 3 } });
    expect(errors).toEqual([]);
    expect(questRules(manifest!)).toEqual({ giverShare: DEFAULT_QUEST_RULES.giverShare, boardPageSize: 3 });
  });

  it("names a wrong number or a field it does not know", () => {
    expect(parse({ ...fixture(), quests: { giverShare: 2, boardPageSize: 0, speed: 1 } }).errors).toEqual([
      "game.json: quests: giverShare must be at most 1 (got 2)",
      "game.json: quests: boardPageSize must be a number above 0 (got 0)",
      "game.json: quests: speed is not a field the game knows (it knows giverShare, boardPageSize)",
    ]);
    expect(parse({ ...fixture(), quests: 5 }).errors).toEqual(["game.json: quests: must be an object with giverShare and boardPageSize (got 5)"]);
  });
});

describe("content/game.json", () => {
  it("passes the checks", () => {
    expect(parseGameManifest(readContent("game.json")).errors).toEqual([]);
  });

  it("keeps the numbers the hero was tuned to", () => {
    expect(real.hero).toMatchObject({ walkSpeed: 62, rollSpeed: 135, rollMs: 540, rollCooldownMs: 180, maxHp: 6, hurtMs: 320, invulnMs: 1100, knockbackDecay: 9, deathMs: 1700 });
    expect(real.hero.hurtbox).toEqual({ width: 10, height: 20 });
    expect(real.hero.attack).toEqual({ damage: 1, reach: { forward: 40, back: 4, up: 22, down: 8 }, moveFactor: 0.3, cooldownMs: 40, knockback: 110 });
  });

  it("keeps the interaction and feedback numbers", () => {
    expect(real.interaction).toMatchObject({ talkRange: 30, resumeLockMs: 150 });
    expect(real.feedback).toMatchObject({ flashMs: 110, respawnFadeMs: 500, heroHitShake: { ms: 160, intensity: 0.006 }, enemyKillShake: { ms: 110, intensity: 0.003 } });
  });

  it("starts in a map that is there, on the title menu", () => {
    expect(existsSync(path.join(gameDir, "maps", `${real.startMap}.tmj`))).toBe(true);
    expect(real.title).toBe("title");
  });
});

describe("game.json tools and effects", () => {
  const base = () => JSON.parse(JSON.stringify(fixture()));
  const parse = (patch: (file: Record<string, unknown>) => void, refs = {}) => {
    const file = base();
    patch(file);
    return parseGameManifest(file, refs);
  };

  it("reads tools and effects, which are optional, and fills the defaults in", () => {
    expect(parse(() => undefined).errors).toEqual([]);
    const { manifest, errors } = parse((file) => {
      file.tools = { order: ["cutter", "digger"], reach: { forward: 20, back: 2, up: 10, down: 10 } };
      file.effects = { gateOpen: { image: "vfx/puff_strip6.png", frameRate: 12 } };
    });
    expect(errors).toEqual([]);
    expect(toolRules(manifest!)).toEqual({ order: ["cutter", "digger"], reach: { forward: 20, back: 2, up: 10, down: 10 } });
    expect(toolRules({})).toEqual(DEFAULT_TOOL_RULES);
    expect(toolRules({ tools: { order: ["digger"] } })).toEqual({ order: ["digger"], reach: DEFAULT_TOOL_RULES.reach });
  });

  it("checks the order against the tools the items provide, naming the tool", () => {
    const refs = { tools: new Set(["cutter", "digger"]) };
    expect(parse((file) => (file.tools = { order: ["cutter", "digger"] }), refs).errors).toEqual([]);
    expect(parse((file) => (file.tools = { order: ["cutter", "wand"] }), refs).errors).toEqual(['game.json: tools: order: "wand" is not a tool of any item in items.json (the tools are cutter or digger)']);
  });

  it("refuses a bad order, a repeated kind, a bad reach and a field it does not know", () => {
    expect(parse((file) => (file.tools = { order: "cutter" })).errors).toEqual([expect.stringMatching(/tools: order must be a list of tool kinds/)]);
    expect(parse((file) => (file.tools = { order: ["a", "a"] })).errors).toEqual(["game.json: tools: order lists a kind of tool twice"]);
    expect(parse((file) => (file.tools = { reach: { forward: 1 } })).errors).toEqual(expect.arrayContaining([expect.stringMatching(/tools: reach.back must be a number/)]));
    expect(parse((file) => (file.tools = { speed: 3 })).errors).toEqual(["game.json: tools: speed is not a field the game knows (it knows order, reach)"]);
    expect(parse((file) => (file.tools = [])).errors).toEqual([expect.stringMatching(/tools: must be an object/)]);
  });

  it("checks the sky with everything else", () => {
    expect(parse((file) => (file.sky = { dayMinutes: 0 })).errors).toEqual(expect.arrayContaining(["game.json: sky: dayMinutes must be a number above 0 (got 0)"]));
    expect(parse((file) => (file.sky = readContent("game.json") && (readContent("game.json") as { sky: unknown }).sky)).errors).toEqual([]);
  });

  it("checks every effect: a known name, a strip with its frame count in the name, a frame rate, and a file that exists", () => {
    const refs = { assetExists: (file: string) => file === "vfx/puff_strip6.png" };
    const ok = { image: "vfx/puff_strip6.png", frameRate: 12 };
    expect(parse((file) => (file.effects = { gateOpen: ok, dig: ok, digHint: ok }), refs).errors).toEqual([]);
    expect(parse((file) => (file.effects = { boom: ok })).errors).toEqual([`game.json: effects: boom is not an effect the game plays (it plays ${EFFECT_SLOTS.join(", ")})`]);
    expect(parse((file) => (file.effects = { dig: { image: "vfx/puff.png", frameRate: 12 } })).errors).toEqual([expect.stringMatching(/effects.dig: image must be an animation strip/)]);
    expect(parse((file) => (file.effects = { dig: { image: "vfx/gone_strip4.png", frameRate: 12 } }), refs).errors).toEqual(['game.json: effects.dig: image "vfx/gone_strip4.png" does not exist in content/assets']);
    expect(parse((file) => (file.effects = { dig: { image: "vfx/puff_strip6.png", frameRate: 0 } })).errors).toEqual([expect.stringMatching(/effects.dig: frameRate must be a number above 0/)]);
    expect(parse((file) => (file.effects = { dig: { ...ok, loop: true } })).errors).toEqual(["game.json: effects.dig: loop is not a field the game knows (it knows image, frameRate, light)"]);
    expect(parse((file) => (file.effects = { fire: { ...ok, light: 58 } })).errors).toEqual([]);
    expect(parse((file) => (file.effects = { fire: { ...ok, light: -1 } })).errors).toEqual(["game.json: effects.fire: light must be a number above 0 (got -1)"]);
    expect(parse((file) => (file.effects = [])).errors).toEqual([expect.stringMatching(/effects: must be an object/)]);
  });
});

describe("combo, dash, spin and throw in hero", () => {
  const base = () => JSON.parse(JSON.stringify(fixture()));
  const check = (patch: (hero: Record<string, unknown>) => void) => {
    const file = base();
    patch(file.hero);
    return parseGameManifest(file);
  };

  it("accepts valid combo, comboMs, bufferMs, dash, spin and throw definitions", () => {
    const { manifest, errors } = check((hero) => {
      hero.combo = [{ damage: 1, speed: 1.2, lunge: 40, knockback: 60, hitStopMs: 30 }];
      hero.comboMs = 350;
      hero.bufferMs = 150;
      hero.dash = { ms: 200, speed: 220, damage: 2, knockback: 120, hitStopMs: 50 };
      hero.spin = { chargeMs: 600, ms: 350, damage: 2, radius: 36, knockback: 160, hitStopMs: 70 };
      hero.throw = { cooldownMs: 400, speed: 180, lifeMs: 700, damage: 1, knockback: 50 };
    });
    expect(errors).toEqual([]);
    expect(manifest?.hero.combo).toHaveLength(1);
    expect(manifest?.hero.dash?.speed).toBe(220);
    expect(manifest?.hero.spin?.radius).toBe(36);
    expect(manifest?.hero.throw?.lifeMs).toBe(700);
  });

  it("rejects an empty or malformed combo and bad dash, spin and throw numbers", () => {
    expect(check((hero) => (hero.combo = [])).errors).toEqual([expect.stringMatching(/hero: combo must be a list of swings/)]);
    expect(check((hero) => (hero.combo = [{ damage: 0, speed: 0, lunge: -1, knockback: 0, hitStopMs: 0 }])).errors).toEqual([
      expect.stringMatching(/combo\[0\]\.damage must be a number above 0/),
      expect.stringMatching(/combo\[0\]\.speed must be a number above 0/),
      expect.stringMatching(/combo\[0\]\.lunge must be at least 0/),
    ]);
    expect(check((hero) => (hero.dash = { ms: 0, speed: 200, damage: 1, knockback: 0, hitStopMs: 0 })).errors).toEqual([expect.stringMatching(/dash\.ms must be a number above 0/)]);
    expect(check((hero) => (hero.spin = { chargeMs: 0, ms: 300, damage: 1, radius: 0, knockback: 0, hitStopMs: 0 })).errors).toEqual([
      expect.stringMatching(/spin\.chargeMs must be a number above 0/),
      expect.stringMatching(/spin\.radius must be a number above 0/),
    ]);
    expect(check((hero) => (hero.throw = { cooldownMs: -1, speed: 0, lifeMs: 0, damage: 1.5, knockback: 0 })).errors).toEqual([
      expect.stringMatching(/throw\.cooldownMs must be at least 0/),
      expect.stringMatching(/throw\.speed must be a number above 0/),
      expect.stringMatching(/throw\.lifeMs must be a number above 0/),
      expect.stringMatching(/throw\.damage must be a whole number/),
    ]);
  });
});

describe("fight, growth, breakables and effect slots", () => {
  const base = () => JSON.parse(JSON.stringify(fixture()));

  it("fills fightRules defaults and validates fight fields", () => {
    expect(fightRules({})).toEqual(DEFAULT_FIGHT_RULES);
    expect(fightRules({ fight: { attackers: 3 } })).toEqual({ attackers: 3, appearMs: DEFAULT_FIGHT_RULES.appearMs });
    expect(fightRules({ fight: { appearMs: 0 } })).toEqual({ attackers: DEFAULT_FIGHT_RULES.attackers, appearMs: 0 });

    expect(parseGameManifest({ ...base(), fight: { attackers: 3, appearMs: 250 } }).errors).toEqual([]);
    expect(parseGameManifest({ ...base(), fight: { attackers: 0, appearMs: -1, extra: 1 } }).errors).toEqual([
      "game.json: fight: attackers must be a number above 0 (got 0)",
      "game.json: fight: appearMs must be at least 0 (got -1)",
      "game.json: fight: extra is not a field the game knows (it knows attackers, appearMs)",
    ]);
    expect(parseGameManifest({ ...base(), fight: 3 }).errors).toEqual(["game.json: fight: must be an object with attackers and appearMs (got 3)"]);
  });

  it("scales maxHpFor at each step, caps at growth.maxHp, and never drops under hero.maxHp", () => {
    const manifest = { hero: { ...fixture().hero, maxHp: 6 }, growth: { pages: 5, maxHp: 12 } };
    expect(maxHpFor({ hero: manifest.hero }, 50)).toBe(6);
    expect(maxHpFor(manifest, 0)).toBe(6);
    expect(maxHpFor(manifest, 4)).toBe(6);
    expect(maxHpFor(manifest, 5)).toBe(8);
    expect(maxHpFor(manifest, 9)).toBe(8);
    expect(maxHpFor(manifest, 10)).toBe(10);
    expect(maxHpFor(manifest, 100)).toBe(12);
    // What he carries counts too, under the same ceiling.
    expect(maxHpFor(manifest, 0, 2)).toBe(8);
    expect(maxHpFor(manifest, 5, 2)).toBe(10);
    expect(maxHpFor(manifest, 100, 4)).toBe(12);
    expect(maxHpFor({ hero: manifest.hero }, 50, 2)).toBe(8);

    // Never returns less than the hero's own maxHp even when growth.maxHp is smaller.
    const smaller = { hero: manifest.hero, growth: { pages: 5, maxHp: 4 } };
    expect(maxHpFor(smaller, 0)).toBe(6);
    expect(maxHpFor(smaller, 25)).toBe(6);

    expect(parseGameManifest({ ...base(), growth: { pages: 5, maxHp: 20 } }).errors).toEqual([]);
    expect(parseGameManifest({ ...base(), growth: { pages: 0, maxHp: 1.5 } }).errors).toEqual([
      expect.stringMatching(/growth\.pages must be a number above 0/),
      expect.stringMatching(/growth\.maxHp must be a whole number/),
    ]);
  });

  it("validates breakables drops and checks items against refs", () => {
    const refs = { items: new Set(["coin", "heart"]) };
    expect(parseGameManifest({ ...base(), breakables: { drops: [{ item: "coin", chance: 0.5 }, { item: "heart", count: 2 }] } }, refs).errors).toEqual([]);
    expect(parseGameManifest({ ...base(), breakables: { drops: [{ item: "gem" }] } }, refs).errors).toEqual(['game.json: breakables.drops[0]: item "gem" is not in items.json']);
    expect(parseGameManifest({ ...base(), breakables: { drops: [{ item: "coin", count: 0, chance: 1.5 }] } }, refs).errors).toEqual([
      expect.stringMatching(/breakables\.drops\[0\]: count must be a number above 0/),
      expect.stringMatching(/breakables\.drops\[0\]: chance must be at most 1/),
    ]);
    expect(parseGameManifest({ ...base(), breakables: "none" }).errors).toEqual([expect.stringMatching(/breakables: must be/)]);
  });

  it("accepts every slot in EFFECT_SLOTS and rejects an unknown slot listing all known slots", () => {
    const strip = { image: "vfx/puff_strip4.png", frameRate: 10 };
    const all = Object.fromEntries(EFFECT_SLOTS.map((slot) => [slot, strip]));
    expect(parseGameManifest({ ...base(), effects: all }).errors).toEqual([]);

    const { errors } = parseGameManifest({ ...base(), effects: { sparkle: strip } });
    expect(errors).toEqual([`game.json: effects: sparkle is not an effect the game plays (it plays ${EFFECT_SLOTS.join(", ")})`]);
  });
});
