// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkMapContract } from "@/lib/map-contract";
import { buildPlace } from "@/lib/places/build";
import { biomeOf } from "@/lib/places/catalog";
import { checkPlace } from "@/lib/places/check";
import { cut } from "@/lib/places/outline";
import { getProperty } from "@/lib/tiled";
import { collisionTile, enemyIdSet, itemIdSet, kit, mapRefs, post, postFromMarkdown, rules, tilecounts } from "./fixtures";

const build = (entry: ReturnType<typeof post>) => buildPlace({ post: entry, rules, kit, tilecounts, collisionTile });

const fillerWords = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`).join(" ");

describe("buildPlace", () => {
  it("produces byte-for-byte the same map for the same post", () => {
    const entry = post("coding/repeat-check", { sections: 4, words: 900, code: true });
    const first = build(entry);
    const second = build(entry);
    expect(JSON.stringify(first.map)).toBe(JSON.stringify(second.map));
    expect(first.info).toEqual(second.info);
  });

  it("sets map properties, one Page for the post, matching scraps and a '@back' Passage", () => {
    const entry = post("games/contract-check", { sections: 4, words: 800 });
    const { map, info } = build(entry);

    expect(getProperty(map, "name_en")).toBe(cut(entry.title.en, 60));
    expect(getProperty(map, "name_pt-br")).toBe(cut(entry.title["pt-br"], 60));
    expect(getProperty(map, "region")).toBe(entry.category);
    expect(getProperty(map, "post")).toBe(entry.id);

    const { contract, errors } = checkMapContract(map, mapRefs);
    expect(errors).toEqual([]);
    expect(contract.pages).toHaveLength(1);
    expect(contract.pages[0].post).toBe(entry.id);
    expect(contract.scraps).toHaveLength(info.scraps);
    expect(contract.passages.some((passage) => passage.back)).toBe(true);

    const rawObjects = map.layers.flatMap((layer) => layer.objects ?? []);
    expect(rawObjects.some((object) => (object.class || object.type) === "Passage" && getProperty(object, "to") === "@back")).toBe(true);
  });

  it("says in the map what the sky does in its biome, and nothing when it is open", () => {
    const skies = Object.values(rules.biomes).map((biome) => biome.sky);
    expect(skies).toContain("none");
    expect(skies).toContain(undefined);
    for (const [category, id] of Object.entries(rules.categories)) {
      if (category === "*") continue;
      expect(getProperty(build(post(`${category}/sky-check`)).map, "sky"), category).toBe(rules.biomes[id].sky);
    }
  });

  it("builds valid maps for tiny, headingless, 12-heading and code posts", () => {
    const tiny = postFromMarkdown("general/tiny-note", {
      en: "A tiny note about fixing one stubborn bolt on Friday.",
      pt: "Uma nota curta sobre apertar um parafuso teimoso na sexta.",
    });

    const headingless = postFromMarkdown("tips/no-headings", {
      en: [
        `${fillerWords(180, "alpha")}.`,
        `${fillerWords(180, "bravo")}.`,
        `${fillerWords(180, "cedar")}.`,
      ].join("\n\n"),
      pt: [
        `${fillerWords(180, "alvor")}.`,
        `${fillerWords(180, "brisa")}.`,
        `${fillerWords(180, "cedro")}.`,
      ].join("\n\n"),
    });

    const twelveHeadings = postFromMarkdown("events/twelve-parts", {
      en: Array.from(
        { length: 12 },
        (_, i) => `## Stage ${i + 1}\n\n${fillerWords(60, `stage${i + 1}word`)}.`,
      ).join("\n\n"),
      pt: Array.from(
        { length: 12 },
        (_, i) => `## Etapa ${i + 1}\n\n${fillerWords(60, `etapa${i + 1}item`)}.`,
      ).join("\n\n"),
    });

    const withCode = postFromMarkdown("coding/code-walk", {
      en: [
        "## Setup",
        "Prepare the local grid before placing doors across rooms.",
        "",
        "```ts",
        "function tracePath(rooms, seed) {",
        "  const route = connectRooms(rooms);",
        "  return verifyRoute(route, seed);",
        "}",
        "```",
        "",
        "## Checking",
        "Walk every corridor to make sure no switch sits behind a wall.",
      ].join("\n"),
      pt: [
        "## Inicio",
        "Prepara a grade local antes de colocar portas entre salas.",
        "",
        "## Revisao",
        "Percorre cada corredor para garantir que nada fique preso.",
      ].join("\n"),
    });

    for (const entry of [tiny, headingless, twelveHeadings, withCode]) {
      const { map } = build(entry);
      expect(checkPlace(map), entry.id).toEqual([]);
      expect(checkMapContract(map, mapRefs).errors, entry.id).toEqual([]);
    }
  });

  it("gives a valid map for every category of places.json and for an unlisted category", () => {
    const listed = Object.keys(rules.categories).filter((key) => key !== "*");
    for (const category of listed) {
      const entry = post(`${category}/cat-sample`, { category, sections: 3, words: 600 });
      const { map, info } = build(entry);
      expect(info.biome).toBe(biomeOf(rules, category).id);
      expect(checkPlace(map), category).toEqual([]);
      expect(checkMapContract(map, mapRefs).errors, category).toEqual([]);
    }

    const fallback = post("unlisted/cat-sample", { category: "unlisted", sections: 2, words: 300 });
    const { map, info } = build(fallback);
    expect(info.biome).toBe(biomeOf(rules, "unlisted").id);
    expect(checkPlace(map)).toEqual([]);
    expect(checkMapContract(map, { enemy: enemyIdSet, item: itemIdSet }).errors).toEqual([]);
  });

  it("passes checkPlace across 40 varied generated posts", () => {
    const categories = Object.keys(rules.categories).filter((key) => key !== "*");
    const dates = ["2017-01-10", "2017-07-15", "2019-01-20", "2020-04-12", "2022-07-04", "2024-10-18"];
    for (let i = 0; i < 40; i++) {
      const category = categories[i % categories.length];
      const sections = (i % 6) + 1;
      const words = [40, 110, 320, 850, 1700, 2900][i % 6];
      const entry = post(`${category}/batch-${i}`, {
        category,
        sections,
        words,
        date: dates[i % dates.length],
        images: i % 3 === 0 ? 2 : 0,
        code: i % 4 === 0,
      });
      const { map } = build(entry);
      expect(checkPlace(map), entry.id).toEqual([]);
    }
  });

  it("gives champions' rooms something to stand behind, and keeps the middle clear for the fight and the page", () => {
    const categories = Object.keys(rules.categories).filter((key) => key !== "*");
    let rooms = 0;
    let withCover = 0;
    for (let i = 0; i < 24; i++) {
      const { map, plan } = build(post(`${categories[i % categories.length]}/cover-${i}`, { category: categories[i % categories.length], sections: 4, words: 1800 }));
      const wall = map.layers.find((layer) => getProperty(layer, "collision") === true)!.data as number[];
      const shut = (x: number, y: number) => wall[y * map.width + x] !== 0;
      for (const { area } of plan.rooms.filter((room) => room.kind === "champion")) {
        rooms++;
        const [cx, cy] = [area.x + Math.floor(area.width / 2), area.y + Math.floor(area.height / 2)];
        for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) expect(shut(x, y), `${i}: ${x},${y}`).toBe(false);
        // Away from the walls of the room, at the height of the middle's neighbours.
        let inside = 0;
        for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 6; x <= cx + 6; x++) if (shut(x, y)) inside++;
        if (inside >= 9) withCover++;
      }
    }
    expect(rooms).toBe(24);
    expect(withCover).toBeGreaterThan(rooms / 3);
  });
});
