// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { PlaceInfo } from "@/lib/places/build";
import { NO_PLACES, type PlaceCatalog, exitOf, findExits, passagePlace, placeOfMap, placeOfPost, regionPlaces } from "@/lib/places/index";
import { postFlag } from "@/lib/post-ids";
import { createState } from "@/lib/state";

const info = (post: string, category: string, date: string): PlaceInfo => ({
  post,
  map: `post_${post.replace(/\W+/g, "_")}`,
  category,
  title: { en: `Title ${post}`, "pt-br": `Titulo ${post}` },
  date,
  biome: "woods",
  stars: 2,
  scraps: 2,
  champion: null,
});

const catalog: PlaceCatalog = {
  places: [
    info("coding/new", "coding", "2025-02-01"),
    info("funny/stray-one", "funny", "2025-01-15"),
    info("general/home-one", "general", "2025-01-10"),
    info("coding/old", "coding", "2024-12-01"),
    info("tips/stray-two", "tips", "2024-11-01"),
  ],
  exits: {
    coding: { map: "mineside", target: "coding_gate" },
    general: { map: "village", target: "home_gate" },
    "*": { map: "village", target: "home_gate" },
  },
  biomes: {},
  categories: {},
};

describe("regionPlaces", () => {
  it("returns a region's own places, and appends strays for the region that keeps '*'", () => {
    expect(regionPlaces(catalog, "coding").map((place) => place.post)).toEqual(["coding/new", "coding/old"]);
    expect(regionPlaces(catalog, "general").map((place) => place.post)).toEqual([
      "funny/stray-one",
      "general/home-one",
      "tips/stray-two",
    ]);
    // A category without an exit of its own only sees its own places.
    expect(regionPlaces(catalog, "funny").map((place) => place.post)).toEqual(["funny/stray-one"]);
  });

  it("does not include strays when '*' points to a different exit", () => {
    const separate: PlaceCatalog = {
      ...catalog,
      exits: { ...catalog.exits, "*": { map: "other", target: "stray_gate" } },
    };
    expect(regionPlaces(separate, "general").map((place) => place.post)).toEqual(["general/home-one"]);
  });
});

describe("passagePlace", () => {
  it("picks the nth unfound place of a region and skips pages already found", () => {
    const state = createState();
    expect(passagePlace(catalog, state, "coding", 1)).toBe("coding/new");
    expect(passagePlace(catalog, state, "coding", 2)).toBe("coding/old");
    expect(passagePlace(catalog, state, "coding", 3)).toBeNull();

    state.flags[postFlag("coding/new")] = true;
    expect(passagePlace(catalog, state, "coding", 1)).toBe("coding/old");
    expect(passagePlace(catalog, state, "coding", 2)).toBeNull();

    state.flags[postFlag("coding/old")] = true;
    expect(passagePlace(catalog, state, "coding", 1)).toBeNull();

    // Also skips unlocked strays in the stray-keeping region.
    state.flags[postFlag("funny/stray-one")] = true;
    expect(passagePlace(catalog, state, "general", 1)).toBe("general/home-one");
    expect(passagePlace(catalog, state, "general", 2)).toBe("tips/stray-two");
  });
});

describe("passagePlace, for how far the player is", () => {
  const place = (slug: string, stars: number, date: string) => ({ ...info(`coding/${slug}`, "coding", date), stars });
  const hard: PlaceCatalog = {
    ...catalog,
    places: [place("epic", 5, "2025-05-01"), place("long", 4, "2025-04-01"), place("short", 1, "2025-03-01"), place("older", 2, "2025-02-01")],
    ready: [0, 0, 3, 8, 14],
  };
  const nth = (pages: number) => {
    const state = createState();
    for (let page = 0; page < pages; page++) state.flags[postFlag(`games/found-${page}`)] = true;
    return [1, 2, 3, 4].map((slot) => passagePlace(hard, state, "coding", slot)?.replace("coding/", ""));
  };

  it("leads a new player to the newest place that fits, and to the gentlest of the rest after those", () => {
    expect(nth(0)).toEqual(["short", "older", "long", "epic"]);
  });

  it("moves the longer ones to the front as the pages come home, until it is newest first", () => {
    expect(nth(8)).toEqual(["long", "short", "older", "epic"]);
    expect(nth(14)).toEqual(["epic", "long", "short", "older"]);
  });

  it("still gives every lost place a passage of its own", () => {
    expect(new Set(nth(3)).size).toBe(4);
  });
});

describe("placeOfPost and placeOfMap", () => {
  it("finds a place by post id or map id and returns undefined when missing", () => {
    expect(placeOfPost(catalog, "coding/new")?.map).toBe("post_coding_new");
    expect(placeOfPost(catalog, "coding/missing")).toBeUndefined();

    expect(placeOfMap(catalog, "post_coding_old")?.post).toBe("coding/old");
    expect(placeOfMap(catalog, "post_unknown")).toBeUndefined();
  });
});

describe("exitOf", () => {
  it("returns a category's exit, falls back to '*', and returns undefined when none exist", () => {
    expect(exitOf(catalog, "coding")).toEqual({ map: "mineside", target: "coding_gate" });
    expect(exitOf(catalog, "funny")).toEqual({ map: "village", target: "home_gate" });
    expect(exitOf(NO_PLACES, "coding")).toBeUndefined();
  });
});

describe("findExits", () => {
  it("picks the first named list Passage per region, ignores @back and slotted ones, and sets '*'", () => {
    const maps = [
      {
        id: "hub",
        contract: {
          info: { region: "general" },
          passages: [
            { id: 1, name: "back_home", back: true, slot: 0 },
            { id: 2, name: "first_post", back: false, slot: 1 },
            { id: 3, name: "", back: false, slot: 0 },
            { id: 4, name: "hub_gate", back: false, slot: 0 },
            { id: 5, name: "hub_gate_second", back: false, slot: 0 },
            { id: 6, name: "games_gate", back: false, slot: 0, region: "games" },
          ],
        },
      },
      {
        id: "caves",
        contract: {
          info: { region: "coding" },
          passages: [
            { id: 7, name: "coding_gate", back: false, slot: 0 },
            { id: 8, name: "late_games_gate", back: false, slot: 0, region: "games" },
          ],
        },
      },
      {
        id: "nowhere",
        contract: {
          info: {},
          passages: [{ id: 9, name: "orphan_gate", back: false, slot: 0 }],
        },
      },
    ];

    expect(findExits(maps, "general")).toEqual({
      general: { map: "hub", target: "hub_gate" },
      games: { map: "hub", target: "games_gate" },
      coding: { map: "caves", target: "coding_gate" },
      "*": { map: "hub", target: "hub_gate" },
    });

    // When startRegion has no exit, "*" falls back to the first exit found.
    expect(findExits(maps, "unlisted")["*"]).toEqual({ map: "hub", target: "hub_gate" });

    // Empty when no map has a qualifying passage.
    expect(findExits([{ id: "empty", contract: { info: {}, passages: [] } }], "general")).toEqual({});
  });
});
