// @vitest-environment node
import { describe, expect, it } from "vitest";
import { biomeOf, parsePlaceRules } from "@/lib/places/catalog";
import { categoryIds, placeRefs, rawPlaces, rules } from "./fixtures";

type MutablePlaces = Record<string, unknown> & {
  biomes: Record<string, Record<string, unknown>>;
  categories: Record<string, string>;
  champions: Record<string, string[]>;
  loot: Record<string, string>;
};

const clonePlaces = (): MutablePlaces => structuredClone(rawPlaces) as MutablePlaces;

describe("parsePlaceRules", () => {
  it("parses the real content/places.json cleanly", () => {
    const parsed = parsePlaceRules(rawPlaces, { ...placeRefs, categories: categoryIds });
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).not.toBeNull();
    expect(Object.keys(parsed.rules!.biomes).length).toBeGreaterThan(0);
    expect(parsed.rules!.categories["*"]).toBeDefined();
  });

  it("reports an unknown enemy and names the field", () => {
    const data = clonePlaces();
    const foes = data.biomes.woods.foes as { kind: string; weight: number }[];
    foes[0].kind = "unknown_foe";
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("biomes.woods.foes[0]"))).toBe(true);
  });

  it("reports a sky it does not know", () => {
    const data = clonePlaces();
    (data.biomes.woods as { sky?: string }).sky = "cloudy";
    expect(parsePlaceRules(data, placeRefs).errors).toEqual([expect.stringMatching(/biomes.woods: sky must be open, roof or none \(got "cloudy"\)/)]);
  });

  it("reports an unknown stamp and names the field", () => {
    const data = clonePlaces();
    const scatter = data.biomes.woods.scatter as { stamps: { stamp: string; weight: number }[] }[];
    scatter[0].stamps[0].stamp = "missing_stamp";
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("biomes.woods.scatter[0]") && message.includes("missing_stamp"))).toBe(true);
  });

  it("reports an unknown brush and names the field", () => {
    const data = clonePlaces();
    data.biomes.woods.ground = "missing_brush";
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("biomes.woods.ground") && message.includes("missing_brush"))).toBe(true);
  });

  it("reports a list of page counts that goes down, since a harder place cannot need fewer pages", () => {
    const data = clonePlaces() as MutablePlaces & { ready: unknown };
    for (const bad of [[0, 5, 3], [0, -1], "3", [0, 1.5]]) {
      data.ready = bad;
      expect(parsePlaceRules(data, placeRefs).errors.some((message) => message.includes("ready"))).toBe(true);
    }
    expect(rules.ready).toEqual([...rules.ready].sort((a, b) => a - b));
  });

  it("reports an unknown item and names the field", () => {
    const data = clonePlaces();
    data.loot.coin = "missing_item";
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("loot.coin") && message.includes("missing_item"))).toBe(true);
  });

  it("reports a star level that no enemy covers and names the field", () => {
    const data = clonePlaces();
    const foes = data.biomes.woods.foes as { kind: string; weight: number; stars?: [number, number] }[];
    data.biomes.woods.foes = [{ kind: foes[0].kind, weight: 1, stars: [1, 4] }];
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("biomes.woods.foes") && message.includes("5 stars"))).toBe(true);
  });

  it("reports a missing category default '*'", () => {
    const data = clonePlaces();
    delete data.categories["*"];
    const { rules: out, errors } = parsePlaceRules(data, placeRefs);
    expect(out).toBeNull();
    expect(errors.some((message) => message.includes("categories") && message.includes("*"))).toBe(true);
  });
});

describe("biomeOf", () => {
  it("returns the biome of a listed category and falls back to '*' for others", () => {
    expect(biomeOf(rules, "coding").id).toBe(rules.categories.coding);
    expect(biomeOf(rules, "games").id).toBe(rules.categories.games);
    expect(biomeOf(rules, "unlisted").id).toBe(rules.categories["*"]);
    // Inherited Object.prototype properties must also fall back to "*".
    expect(biomeOf(rules, "toString").id).toBe(rules.categories["*"]);
  });
});
