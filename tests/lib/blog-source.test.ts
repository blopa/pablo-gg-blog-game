// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { PostDetail } from "@/lib/api";
import { type Blog, readBlog } from "@/lib/blog";
import { blogIndexes, blogPostIds, placePosts } from "@/lib/blog-source";
import type { Locale } from "@/lib/i18n";
import type { Quest } from "@/lib/quests";
import { boardPlace } from "@/lib/quests/assign";
import { parseTemplates } from "@/lib/quests/templates";
import { buildQuestWorld } from "@/lib/quests/world";
import { checkMapContract } from "@/lib/map-contract";
import { growPlaces } from "@/lib/places/generate";
import { passagePlace } from "@/lib/places/index";
import { postFlag } from "@/lib/post-ids";
import { createState, setFlag } from "@/lib/state";
import { readContent } from "./content";
import { collisionTile, kit, rules, tilecounts } from "./places/fixtures";
import { slots } from "./quests/fixtures";

// The blog as the game's build reads it, from tests/fixtures/blog (never the real posts): the posts of both
// languages as indexes, named by the English post. The middle part is the promise of the whole quest system:
// publish a post, change nothing in the game, and it is a quest and a place of its own.

let blog: Blog;
beforeEach(async () => {
  blog = await readBlog();
});

const indexes = () => blogIndexes(blog);

/** Publishes a post: the blog lists it from now on, newest first. */
const publish = (slug: string, category: string, date: string, lang: Locale = "en") => {
  const post: PostDetail = {
    url: `/${lang}/blog/${category}/${slug}/`,
    api: `/${lang}/blog/${category}/${slug}.json`,
    title: `Dummy ${slug}`,
    subtitle: "A dummy",
    date,
    category,
    tags: ["one", "two"],
    readingTime: 1,
    excerpt: "Words.",
    translation: null,
    content: "Words.",
  };
  blog[lang].posts = [...blog[lang].posts, post].sort((x, y) => y.date.localeCompare(x.date));
};

describe("blogIndexes", () => {
  it("lists the published posts of each language, and names a translation by the English post", async () => {
    const { en, "pt-br": pt } = indexes();
    expect(en.entries.map((entry) => entry.id)).toEqual(["games/second-post", "coding/hello-world", "coding/weird-date"]);
    expect(pt.entries.map((entry) => entry.id)).toEqual(["coding/hello-world"]);
    expect(pt.get("coding/hello-world")?.summary.title).toBe("Olá Mundo");
    expect(en.get("coding/hello-world")?.summary.url).toBe("/en/blog/coding/hello-world/");
  });
});

describe("blogPostIds", () => {
  it("is the ids of the English posts: what a dialogue may name", () => {
    expect(blogPostIds(blog)).toEqual(new Set(["games/second-post", "coding/hello-world", "coding/weird-date"]));
  });
});

describe("a post published after the game was made", () => {
  const real = Object.fromEntries((readContent("items.json") as { id: string }[]).map((entry) => [entry.id, entry]));
  const enemies = Object.fromEntries((readContent("enemies.json") as { id: string }[]).map((entry) => [entry.id, entry]));
  const parsed = parseTemplates(readContent("quest-templates.json"), { items: real as never, enemies: enemies as never }).templates!;
  const build = (index: ReturnType<typeof indexes>["en"]) => buildQuestWorld({ featured: {}, templates: parsed, items: real as never, slots, index, lang: "en" });

  it("becomes a quest in its category's region with nothing changed in content, and moves no other quest", async () => {
    const before = build(indexes().en);
    expect(Object.keys(before.catalog)).toEqual(["post.games.second-post", "post.coding.hello-world", "post.coding.weird-date"]);

    publish("brand-new-post", "coding", "2024-08-20");
    const after = build(indexes().en);

    const fresh = after.catalog["post.coding.brand-new-post"] as Quest;
    expect(fresh).toBeDefined();
    expect(fresh.title.en).toContain("Dummy brand-new-post");
    expect(fresh.region).toBe("coding");
    expect(fresh.post).toBe("coding/brand-new-post");
    // Its goal is the lost page itself, which opens the post when it is found.
    expect(fresh.objectives![0].done).toEqual({ flag: postFlag("coding/brand-new-post") });
    // It is the newest post, so the town crier has it.
    expect(after.newest).toBe(fresh.id);
    expect(after.placeOf(fresh.id, createState())).toBe("npc:bell");

    // Nothing that was there changed. Only the news the crier had before went back to where its hash puts it
    // (the crier is the one place that follows the date), and it is a coding or games quest on its own board or giver.
    const moved = Object.keys(before.catalog).filter((id) => after.placeOf(id, createState()) !== before.placeOf(id, createState()));
    expect(moved).toEqual([before.newest]);
    for (const id of Object.keys(before.catalog)) expect(after.catalog[id], id).toEqual(before.catalog[id]);
    expect(["npc:mira", "npc:otto", boardPlace("dev_board"), boardPlace("home_board")]).toContain(after.placeOf(before.newest!, createState()));
  });

  it("grows a place of its own, first in the whirls of its region, and redraws no other place", async () => {
    const grow = async () => growPlaces({ posts: placePosts(blog), rules, kit, tilecounts, collisionTile });
    const before = await grow();
    publish("brand-new-post", "coding", "2024-08-20");
    const after = await grow();
    expect(after.errors).toEqual([]);
    expect(after.places).toHaveLength(before.places.length + 1);

    const fresh = after.places.find((place) => place.info.post === "coding/brand-new-post")!;
    const contract = checkMapContract(fresh.map, {}, fresh.id).contract!;
    expect(contract.pages.map((page) => page.post)).toEqual(["coding/brand-new-post"]);
    expect(contract.info.name).toEqual({ en: "Dummy brand-new-post", "pt-br": "Dummy brand-new-post" });
    expect(contract.passages.some((passage) => passage.back)).toBe(true);

    const catalog = { places: after.places.map((place) => place.info), exits: { coding: { map: "hub", target: "whirl" } }, biomes: {}, categories: {} };
    expect(passagePlace(catalog, createState(), "coding", 1)).toBe("coding/brand-new-post");
    // With its page home the whirl leads to the next one.
    expect(passagePlace(catalog, setFlag(createState(), postFlag("coding/brand-new-post")), "coding", 1)).toBe("coding/hello-world");

    for (const place of before.places) expect(after.places.find((entry) => entry.id === place.id), place.id).toEqual(place);
  });

  it("moves nothing at all when it is not the newest, and is offered in the region of its category", async () => {
    const before = build(indexes().en);
    publish("older-post", "coding", "2024-01-05");
    const after = build(indexes().en);
    expect(after.newest).toBe(before.newest);
    for (const id of Object.keys(before.catalog)) expect(after.placeOf(id, createState()), id).toBe(before.placeOf(id, createState()));
    expect(after.catalog["post.coding.older-post"].region).toBe("coding");
    expect(["npc:mira", "npc:otto", boardPlace("dev_board")]).toContain(after.placeOf("post.coding.older-post", createState()));
  });

  it("is a quest of the Portuguese page too, from its own title", async () => {
    publish("novo-post", "games", "2024-08-20", "pt-br");
    const { "pt-br": pt } = indexes();
    const built = buildQuestWorld({ featured: {}, templates: parsed, items: real as never, slots, index: pt, lang: "pt-br" });
    expect(built.catalog["post.games.novo-post"]?.title["pt-br"]).toContain("Dummy novo-post");
  });
});

describe("placePosts", () => {
  it("turns the fixture posts into PlacePosts with both languages, sections, and English fallback when untranslated", async () => {
    const posts = placePosts(blog);
    expect(posts.map((entry) => entry.id)).toEqual(["games/second-post", "coding/hello-world", "coding/weird-date"]);

    const hello = posts.find((entry) => entry.id === "coding/hello-world")!;
    expect(hello.category).toBe("coding");
    expect(hello.date).toBe("2024-03-10");
    expect(hello.title).toEqual({ en: "Hello World", "pt-br": "Olá Mundo" });
    expect(hello.tags.en).toEqual(["react", "Next JS"]);
    expect(hello.tags["pt-br"].map((tag) => tag.toLowerCase())).toContain("acessórios");
    expect(hello.sections.length).toBeGreaterThan(0);
    for (const section of hello.sections) {
      expect(section.title.en.length).toBeGreaterThan(0);
      expect(section.title["pt-br"].length).toBeGreaterThan(0);
    }

    // A post without a Portuguese translation uses its English text for both languages.
    const untranslated = posts.find((entry) => entry.id === "games/second-post")!;
    expect(untranslated.category).toBe("games");
    expect(untranslated.title["pt-br"]).toBe(untranslated.title.en);
    expect(untranslated.subtitle["pt-br"]).toBe(untranslated.subtitle.en);
    expect(untranslated.tags["pt-br"]).toEqual(untranslated.tags.en);
    expect(untranslated.sections.length).toBeGreaterThan(0);
    for (const section of untranslated.sections) {
      expect(section.title["pt-br"]).toBe(section.title.en);
      expect(section.quote["pt-br"]).toBe(section.quote.en);
    }
  });
});
