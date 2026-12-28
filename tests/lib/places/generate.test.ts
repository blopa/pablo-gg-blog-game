// @vitest-environment node
import { describe, expect, it } from "vitest";
import { placeMapId } from "@/lib/places/build";
import { growPlaces } from "@/lib/places/generate";
import { collisionTile, kit, post, rules, tilecounts } from "./fixtures";

const base = { rules, kit, tilecounts, collisionTile };

describe("growPlaces", () => {
  it("sorts places newest first and by id within the same day", () => {
    const posts = [
      post("coding/beta", { date: "2024-05-10", sections: 2 }),
      post("games/oldest", { date: "2023-02-01", sections: 1, words: 80 }),
      post("coding/alpha", { date: "2024-05-10", sections: 2 }),
      post("tips/newest", { date: "2025-01-20", sections: 2 }),
    ];

    const { places, errors } = growPlaces({ ...base, posts });
    expect(errors).toEqual([]);
    expect(places.map((entry) => entry.info.post)).toEqual([
      "tips/newest",
      "coding/alpha",
      "coding/beta",
      "games/oldest",
    ]);
  });

  it("reports a clash with a hand-made map id", () => {
    const clash = post("coding/clash", { sections: 1, words: 90 });
    const id = placeMapId(clash.id);
    const { errors } = growPlaces({ ...base, posts: [clash], taken: new Set([id]) });
    expect(errors.some((message) => message.includes(clash.id) && message.includes(id))).toBe(true);
  });

  it("reports two posts that produce the same map id and builds only the first", () => {
    const first = post("coding/same-slug", { date: "2024-04-01", sections: 1, words: 90 });
    const second = post("coding/same_slug", { date: "2024-04-01", sections: 1, words: 90 });
    const id = placeMapId(first.id);

    const { places, errors } = growPlaces({ ...base, posts: [first, second] });
    expect(places).toHaveLength(1);
    expect(errors.some((message) => message.includes(first.id) && message.includes(second.id) && message.includes(id))).toBe(true);
  });

  it("turns an error inside buildPlace into an error message instead of crashing", () => {
    const broken = post("coding/broken-build", { date: "2024-06-02", sections: 2 });
    const good = post("games/good-build", { date: "2024-06-01", sections: 1, words: 90 });
    const badRules = {
      ...rules,
      biomes: {
        ...rules.biomes,
        stack: { ...rules.biomes.stack, ground: "missing_brush" },
      },
    };
    const { places, errors } = growPlaces({
      ...base,
      rules: badRules,
      posts: [broken, good],
    });
    expect(places.map((entry) => entry.info.post)).toEqual([good.id]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(broken.id);
    expect(errors[0]).toContain("could not be built");
    expect(errors[0]).toContain("missing_brush");
  });
});
