import { describe, expect, it } from "vitest";
import { ENEMY_BEHAVIOURS, parseEnemies } from "@/lib/enemies";
import { enemy, item } from "./fixture-game";
import { readContent, enemies as real, items as realItems, sources } from "./content";
import { parseItems } from "@/lib/items";

/** The three that hold a region shut, and the one behind them. */
const BOSSES = ["crawler", "paywall", "popup", "feed"];

const items = parseItems([item("herb"), item("coin")]).catalog;
const characters = new Set(["goblin", "skeleton"]);
const parse = (raw: unknown, chars: ReadonlySet<string> | null = characters, quests?: Set<string>) => parseEnemies(raw, chars, { items, quests });

describe("parseEnemies", () => {
  it("reads an enemy into the catalog by id", () => {
    const { catalog, errors } = parse([enemy(), enemy("brute")]);
    expect(errors).toEqual([]);
    expect(Object.keys(catalog)).toEqual(["goblin", "brute"]);
    expect(catalog.goblin).toMatchObject({ hp: 3, character: "goblin", behaviour: "melee", reach: { forward: 26 } });
  });

  it("lists every problem of every enemy, each naming the file and the enemy", () => {
    const { errors, catalog } = parse([{ ...enemy("a"), hp: 0 }, { ...enemy("b"), reach: { forward: 1 } }, { ...enemy("c"), idleMs: [9, 1] }, enemy("d")]);
    expect(errors).toEqual([
      "enemies.json: enemy \"a\": hp must be a number above 0 (got 0)",
      expect.stringMatching(/^enemies.json: enemy "b": reach.back must be a number \(got nothing\)/),
      expect.stringMatching(/^enemies.json: enemy "b": reach.up must be a number/),
      expect.stringMatching(/^enemies.json: enemy "b": reach.down must be a number/),
      expect.stringMatching(/^enemies.json: enemy "c": idleMs must be \[min, max\]/),
    ]);
    expect(Object.keys(catalog)).toEqual(["d"]);
  });

  it("wants every number, and tells a typo from a missing field", () => {
    const without: Record<string, unknown> = { ...enemy() };
    delete without.hp;
    expect(parse([{ ...without, hpp: 3 }]).errors).toEqual([
      expect.stringMatching(/hp must be a number \(got nothing\)/),
      expect.stringMatching(/hpp is not a field the game knows/),
    ]);
  });

  it("checks the character against characters.json when it knows it", () => {
    expect(parse([{ ...enemy(), character: "dragon" }]).errors).toEqual(['enemies.json: enemy "goblin": character "dragon" is not in characters.json (it has goblin or skeleton)']);
    expect(parse([{ ...enemy(), character: "dragon" }], null).errors).toEqual([]);
    expect(parse([{ ...enemy(), character: undefined }]).errors[0]).toMatch(/needs a character/);
  });

  it("knows the behaviours", () => {
    expect(ENEMY_BEHAVIOURS).toEqual(["melee", "guard", "ranged", "orbit"]);
    expect(parse([{ ...enemy(), behaviour: "guard" }]).errors).toEqual([]);
    expect(parse([{ ...enemy(), behaviour: "flying" }]).errors).toEqual(['enemies.json: enemy "goblin": behaviour must be melee, guard, ranged or orbit (got "flying")']);
  });

  it("wants the leash at least as long as the aggro radius", () => {
    expect(parse([{ ...enemy(), leash: 50 }]).errors[0]).toMatch(/leash \(50\) must be at least the aggroRadius \(90\)/);
  });

  it("rejects duplicate and malformed ids, and entries that are not objects", () => {
    const { errors } = parse([enemy(), enemy(), { ...enemy(), id: "Big Goblin" }, 7]);
    expect(errors).toEqual([
      'enemies.json: enemy "goblin": appears twice',
      expect.stringMatching(/enemy #3: needs an id of lowercase letters/),
      "enemies.json: enemy #4: is not an object",
    ]);
    expect(parse({}).errors).toEqual(["enemies.json: must be a list of enemies"]);
  });

  describe("tint and scale", () => {
    it("reads a tint and rejects one that is not #rrggbb", () => {
      expect(parse([{ ...enemy("brute"), tint: "#ff9a8a" }]).catalog.brute).toMatchObject({ tint: "#ff9a8a" });
      const { errors, catalog } = parse([{ ...enemy("a"), tint: "red" }, { ...enemy("c"), tint: "#12345" }]);
      expect(errors).toEqual(['enemies.json: enemy "a": tint must be a color like "#ff8080" (got "red")', 'enemies.json: enemy "c": tint must be a color like "#ff8080" (got "#12345")']);
      expect(catalog).toEqual({});
    });

    it("has no scale: a stretched sprite has bigger pixels than everything around it, so a bigger enemy is a bigger drawing", () => {
      expect(parse([{ ...enemy(), scale: 1.3 }]).errors).toEqual([expect.stringMatching(/scale is not a field the game knows/)]);
    });
  });

  describe("drops and what happens on defeat", () => {
    it("reads drops with a count and a chance, and defeat effects", () => {
      const { catalog, errors } = parse([{ ...enemy(), drops: [{ item: "herb" }, { item: "coin", count: 2, chance: 0.25 }], onDefeat: [{ type: "add_counter", counter: "kills", amount: 1 }] }]);
      expect(errors).toEqual([]);
      expect(catalog.goblin.drops).toHaveLength(2);
      expect(catalog.goblin.onDefeat).toEqual([{ type: "add_counter", counter: "kills", amount: 1 }]);
    });

    it("rejects a drop of an item that does not exist, a bad chance and a count of zero", () => {
      const { errors } = parse([{ ...enemy(), drops: [{ item: "gold" }, { item: "herb", chance: 2 }, { item: "herb", count: 0 }, { item: "herb", colour: 1 }] }]);
      expect(errors.join("\n")).toMatch(/enemy "goblin" drop 1: unknown item "gold"/);
      expect(errors.join("\n")).toMatch(/drop 2: chance must be at most 1/);
      expect(errors.join("\n")).toMatch(/drop 3: count must be a number above 0/);
      expect(errors.join("\n")).toMatch(/drop 4: colour is not a field the game knows/);
    });

    it("checks defeat effects like dialogue effects: items, quests and posts must exist", () => {
      const { errors } = parse([{ ...enemy(), onDefeat: [{ type: "give_item", item: "gold" }, { type: "start_quest", quest: "lost" }, { type: "dance" }] }], characters, new Set(["found"]));
      expect(errors.join("\n")).toMatch(/onDefeat effect 1: unknown item "gold"/);
      expect(errors.join("\n")).toMatch(/onDefeat effect 2: start_quest names the quest "lost"/);
      expect(errors.join("\n")).toMatch(/onDefeat effect 3: an effect needs a type/);
      expect(parse([{ ...enemy(), drops: "herb" }]).errors[0]).toMatch(/drops must be a list/);
    });
  });
});

describe("content/enemies.json", () => {
  const ids = Object.keys(real);
  const small = ids.filter((id) => !id.startsWith("champion_") && !BOSSES.includes(id));
  const champions = ids.filter((id) => id.startsWith("champion_"));

  it("passes the checks with every character and item it names", () => {
    const { errors } = parseEnemies(readContent("enemies.json"), new Set(sources.map((source) => source.id)), { items: realItems });
    expect(errors).toEqual([]);
  });

  it.each(ids)("%s has its own art, a counter of its own and coins or a heart to leave", (id) => {
    expect(ids.filter((other) => real[other].character === real[id].character)).toEqual([id]);
    expect(real[id].tint).toBeUndefined();
    // A quest or an achievement can ask for exactly this one.
    expect(real[id].onDefeat).toContainEqual({ type: "add_counter", counter: `defeated.${id}`, amount: 1 });
    expect(real[id].drops!.map((drop) => drop.item).sort()).toEqual(["coin", "heart"]);
  });

  it("sizes the slime, the mushroom, the spider and the bee to their small bodies", () => {
    for (const id of ["slime", "mushroom", "spider", "bee"]) expect(real[id].hurtbox.height, id).toBeLessThan(real.goblin.hurtbox.height);
    // The bee is 11x8 and darts 22px past the feet (see tests/lib/bee-art.test.ts).
    expect(real.bee.hurtbox.width).toBeLessThanOrEqual(11);
    expect(real.bee.hurtbox.height).toBeLessThanOrEqual(8);
    expect(real.bee.reach.forward).toBeLessThanOrEqual(22);
  });

  it("gives each small enemy one thing to do: the slime hops, the goblin swings, the spider and the bee circle, the mushroom stays put", () => {
    expect(real.slime.attacks!.map((attack) => attack.kind)).toEqual(["leap"]);
    expect(real.goblin.attacks!.map((attack) => attack.kind)).toEqual(["swing"]);
    expect([real.spider.behaviour, real.bee.behaviour]).toEqual(["orbit", "orbit"]);
    expect(real.mushroom).toMatchObject({ behaviour: "guard", chaseSpeed: 0 });
  });

  it("has variants that ask for something else than the enemy they come from", () => {
    for (const [variant, base] of [["goblin_scout", "goblin"], ["goblin_brute", "goblin"], ["skeleton_archer", "skeleton"], ["skeleton_knight", "skeleton"], ["spider_spitter", "spider"], ["mushroom_hopper", "mushroom"], ["bee_guard", "bee"]]) {
      expect(real[variant].attacks!.map((attack) => attack.kind), variant).not.toEqual(real[base].attacks!.map((attack) => attack.kind));
    }
    expect(real.goblin_scout.chaseSpeed).toBeGreaterThan(real.goblin.chaseSpeed);
    expect(real.goblin_brute.hp).toBeGreaterThan(real.goblin.hp);
    expect(real.skeleton_archer.behaviour).toBe("ranged");
  });

  it("keeps the order small, champion, boss: tougher, harder to stop, with more to do", () => {
    const most = (list: string[], value: (id: string) => number) => Math.max(...list.map(value));
    const least = (list: string[], value: (id: string) => number) => Math.min(...list.map(value));
    const hp = (id: string) => real[id].hp;
    const poise = (id: string) => real[id].poise ?? 0;
    const moves = (id: string) => real[id].attacks!.length;
    expect(BOSSES.every((id) => id in real)).toBe(true);
    expect(champions).toHaveLength(8);
    expect(least(champions, hp)).toBeGreaterThan(most(small, hp));
    expect(least(BOSSES, hp)).toBeGreaterThan(most(champions, hp));
    expect(least(champions, moves)).toBeGreaterThanOrEqual(3);
    expect(least(BOSSES, moves)).toBeGreaterThanOrEqual(4);
    expect(least(BOSSES, poise)).toBeGreaterThan(most(champions, poise));
    expect(most(BOSSES.slice(0, 3), hp)).toBeLessThan(real.feed.hp);
    for (const id of BOSSES) expect(real[id].phases!.length, id).toBeGreaterThan(0);
  });
});
