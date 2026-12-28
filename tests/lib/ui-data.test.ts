import { describe, expect, it, vi } from "vitest";
import { NO_ATLAS } from "@/lib/atlas";
import { fetchUiData } from "@/lib/ui-data";

const files: Record<string, unknown> = {
  "/game/controls.json": { world: {}, menu: {}, help: [] },
  "/game/menus.json": { title: [], pause: [] },
  "/game/quests.json": [{ id: "a", title: { en: "A", "pt-br": "A" } }, { id: "b" }],
  "/game/conditions.json": { met: { flag: "met" } },
  "/game/items.json": [{ id: "herb" }],
  "/game/credits.json": [{ name: "Art", what: { en: "a", "pt-br": "a" }, url: "https://example.com" }],
  "/game/game.json": { quests: { boardPageSize: 3 } },
  "/game/quest-slots.json": { starterRegion: "general", givers: [], boards: [] },
  "/game/quest-templates.json": null,
};
const answer = (map: Record<string, unknown>) => vi.fn(async (input: string) => ({ ok: input in map, status: input in map ? 200 : 404, json: async () => map[input] }));

describe("fetchUiData", () => {
  it("fetches the files and turns the quest and item lists into catalogs by id", async () => {
    const fetchImpl = answer(files);
    const data = await fetchUiData(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(13);
    expect(data.atlas).toEqual(NO_ATLAS);
    expect(Object.keys(data.items)).toEqual(["herb"]);
    expect(data.credits).toHaveLength(1);
    expect(data.rules).toEqual({ giverShare: 0.4, boardPageSize: 3 });
    expect(data.templates).toBeNull();
    expect(data.slots.starterRegion).toBe("general");
    expect(Object.keys(data.quests)).toEqual(["a", "b"]);
    expect(data.conditions).toEqual({ met: { flag: "met" } });
    expect(data.menus).toEqual({ title: [], pause: [] });
    expect(data.controls.world).toEqual({});
  });

  it("reads from another base", async () => {
    const fetchImpl = answer(Object.fromEntries(Object.entries(files).map(([key, value]) => [key.replace("/game/", "/elsewhere/"), value])));
    await expect(fetchUiData(fetchImpl, "/elsewhere")).resolves.toBeTruthy();
  });

  it("lives without the optional files: no templates and no places means no generated quests", async () => {
    const rest = { ...files };
    delete rest["/game/quest-templates.json"];
    delete rest["/game/quest-slots.json"];
    const data = await fetchUiData(answer(rest));
    expect(data.templates).toBeNull();
    expect(data.slots).toEqual({ starterRegion: "", givers: [], boards: [] });
  });

  it("rejects naming the file that was not there", async () => {
    const rest = { ...files };
    delete rest["/game/menus.json"];
    await expect(fetchUiData(answer(rest))).rejects.toThrow("/game/menus.json answered 404");
  });

  it("rejects an items file or a credits file that is not a list", async () => {
    await expect(fetchUiData(answer({ ...files, "/game/items.json": {} }))).rejects.toThrow("items.json is not a list");
    await expect(fetchUiData(answer({ ...files, "/game/credits.json": {} }))).rejects.toThrow("credits.json is not a list");
  });

  it("rejects a quest file that is not a list", async () => {
    await expect(fetchUiData(answer({ ...files, "/game/quests.json": {} }))).rejects.toThrow("quests.json is not a list");
  });

  it("passes places, sounds and achievements (including generated ones) through fetchUiData", async () => {
    const places = {
      places: [
        { post: "coding/a", map: "post_coding_a", category: "coding", title: { en: "A", "pt-br": "A" }, date: "2024-03-01", biome: "woods", stars: 1, scraps: 0, champion: null },
        { post: "coding/b", map: "post_coding_b", category: "coding", title: { en: "B", "pt-br": "B" }, date: "2024-08-15", biome: "woods", stars: 2, scraps: 1, champion: null },
      ],
      exits: { coding: { map: "main", target: "whirl" }, "*": { map: "main", target: "whirl" } },
      biomes: { woods: { en: "Woods", "pt-br": "Mata" } },
      categories: { coding: { en: "Coding", "pt-br": "Codigo" } },
    };
    const sounds = { swing: [{ wave: "square", from: 400, ms: 60 }] };
    const achievements = {
      list: [{ id: "first", name: { en: "First", "pt-br": "Primeiro" }, description: { en: "Start", "pt-br": "Comece" }, icon: "ui/a.png", done: { flag: "started" } }],
      generated: {
        category: { name: { en: "All {category}", "pt-br": "Todos {category}" }, description: { en: "{count} posts", "pt-br": "{count} posts" }, icon: "ui/cat.png" },
        year: { name: { en: "Year {year}", "pt-br": "Ano {year}" }, description: { en: "{count} posts", "pt-br": "{count} posts" }, icon: "ui/yr.png" },
      },
    };
    const data = await fetchUiData(
      answer({
        ...files,
        "/game/places.json": places,
        "/game/sounds.json": sounds,
        "/game/achievements.json": achievements,
      }),
    );

    expect(data.places).toEqual(places);
    expect(data.sounds).toEqual(sounds);
    expect(data.achievements.map((entry) => entry.id)).toEqual(["first", "category.coding", "year.2024"]);
    expect(data.achievements[1].name).toEqual({ en: "All Coding", "pt-br": "Todos Codigo" });
    expect(data.achievements[2].posts).toEqual(["coding/a", "coding/b"]);
  });

  it("falls back cleanly when places, achievements and sounds are absent", async () => {
    const data = await fetchUiData(answer(files));
    expect(data.places).toEqual({ places: [], exits: {}, biomes: {}, categories: {} });
    expect(data.achievements).toEqual([]);
    expect(data.sounds).toEqual({});
  });
});
