import { describe, expect, it } from "vitest";
import type { QuestTemplates } from "@/lib/quests/templates";
import { generateQuests, isGeneratedQuest, postReward, questIdForPost, talkedFlag } from "@/lib/quests/generate";
import { t } from "../dialog/fixtures";
import { handQuest, indexOf, items, posts, summary, templates } from "./fixtures";

const input = (summaries = posts("coding", 6), extra: object = {}) => ({
  index: indexOf(summaries),
  featured: {},
  templates,
  items,
  regions: new Set(["general", "coding"]),
  starterRegion: "general",
  lang: "en" as const,
  ...extra,
});

describe("generateQuests", () => {
  it("makes one quest for every post that has no hand-written one, with an id that cannot be a file name", () => {
    const { quests, catalog } = generateQuests(input());
    expect(quests).toHaveLength(6);
    expect(quests.map((quest) => quest.id)).toEqual(Array.from({ length: 6 }, (_, n) => `post.coding.coding-${n + 1}`));
    for (const quest of quests) {
      expect(quest.id).toContain(".");
      expect(isGeneratedQuest(quest.id)).toBe(true);
      expect(catalog[quest.id]).toBe(quest);
    }
    expect(questIdForPost("coding/my-post")).toBe("post.coding.my-post");
  });

  it("is deterministic per slug: the same input gives the same quests, whatever else is in the blog", () => {
    const small = generateQuests(input(posts("coding", 3)));
    const big = generateQuests(input([...posts("coding", 3), ...posts("games", 5), summary("coding", "brand-new", { date: "2025-01-01" })]));
    const again = generateQuests(input(posts("coding", 3)));
    expect(again.quests).toEqual(small.quests);
    for (const quest of small.quests) expect(big.catalog[quest.id]).toEqual(quest);
  });

  it("fills the post's title and tags into the template, and puts the quest in the post's region", () => {
    const { catalog } = generateQuests(input([summary("coding", "alpha", { title: "Alpha", tags: ["go", "rust"] })]));
    const quest = catalog[questIdForPost("coding/alpha")];
    expect(quest.title.en).toMatch(/^(Bugs|Deploy): Alpha$/);
    expect(quest.region).toBe("coding");
    expect(quest.post).toBe("coding/alpha");
    const news = generateQuests(input([summary("events", "beta", { title: "Beta", tags: ["go", "rust"] })])).quests[0];
    expect(["News: Beta", "Toll: Beta"]).toContain(news.title.en);
    if (news.title.en === "News: Beta") expect(news.description.en).toBe("About Beta (go, rust)");
  });

  it("builds both languages of every text", () => {
    for (const quest of generateQuests(input(posts("coding", 8))).quests) {
      for (const text of [quest.title, quest.description, ...quest.objectives!.map((objective) => objective.text)]) {
        expect(text.en).not.toMatch(/\{\w+\}/);
        expect(text["pt-br"]).toBe(`${text.en} (pt)`.replace("Herb", "Erva"));
      }
    }
  });

  it("turns goals into conditions on the game state, and a bring goal into an item taken as part of the reward", () => {
    const bring = generateQuests(input(posts("coding", 12))).quests.find((quest) => quest.objectives![0].text.en.startsWith("Bring"))!;
    expect(bring.objectives![0].text.en).toBe("Bring 2 Herb");
    expect(bring.objectives![0].done).toEqual({ item: "herb", atLeast: 2 });
    expect(bring.reward).toEqual([{ type: "take_item", item: "herb", count: 2 }, { type: "heal", amount: 2 }, ...postReward("coding/" + bring.post!.split("/")[1])]);

    const toll = generateQuests(input([summary("events", "x")])).quests[0];
    if (toll.objectives![0].text.en.startsWith("Defeat")) expect(toll.objectives![0].done).toEqual({ counter: "defeated.goblin", atLeast: 3 });
    else expect(toll.objectives![0].done).toEqual({ flag: talkedFlag(toll.id) });
  });

  it("sends the player to the post's own place for a page goal, which already opens the post: only the thanks are left", () => {
    const page: QuestTemplates = { ...templates, categories: { coding: [{ id: "lost", title: t("{title}"), description: t("From {year}, {minutes} min"), objectives: [{ type: "page", text: t("Find it") }], reward: [{ type: "give_item", item: "herb", count: 2 }] }] } };
    const [quest] = generateQuests({ ...input([summary("coding", "x", { date: "2019-03-02", readingTime: 4 })]), templates: page }).quests;
    expect(quest.objectives![0].done).toEqual({ flag: "post.coding/x" });
    expect(quest.description.en).toBe("From 2019, 4 min");
    expect(quest.reward).toEqual([{ type: "give_item", item: "herb", count: 2 }]);
  });

  it("never says a post takes no time to read", () => {
    const words: QuestTemplates = { ...templates, categories: { coding: [{ id: "lost", title: t("{minutes}"), description: t("d"), objectives: [{ type: "page", text: t("Find it") }] }] } };
    expect(generateQuests({ ...input([summary("coding", "x", { readingTime: 0 })]), templates: words }).quests[0].title.en).toBe("1");
  });

  it("makes every quest unlock its post and open it in the book, last", () => {
    for (const quest of generateQuests(input(posts("coding", 6))).quests) {
      expect(quest.reward!.slice(-2)).toEqual(postReward(quest.post!));
    }
    expect(postReward("a/b")).toEqual([{ type: "unlock_post", post: "a/b" }, { type: "open_book", post: "a/b" }]);
  });

  it("lets a hand-written quest win over the generated one for the same post", () => {
    const featured = { mine: handQuest("mine", { post: "coding/coding-2", giver: "mira" }) };
    const { quests, catalog } = generateQuests(input(posts("coding", 3), { featured }));
    expect(quests.map((quest) => quest.id)).toEqual(["mine", "post.coding.coding-1", "post.coding.coding-3"]);
    expect(catalog["post.coding.coding-2"]).toBeUndefined();
  });

  it("gives a hand-written quest its post's reward, and its post's region unless it names one", () => {
    const featured = {
      a: handQuest("a", { post: "coding/coding-1", reward: [{ type: "give_item", item: "herb" }] }),
      b: handQuest("b", { post: "coding/coding-2", region: "general" }),
      c: handQuest("c", { post: "coding/coding-3", reward: [{ type: "unlock_post", post: "coding/coding-3" }] }),
      d: handQuest("d"),
    };
    const { catalog } = generateQuests(input(posts("coding", 3), { featured }));
    expect(catalog.a.reward).toEqual([{ type: "give_item", item: "herb" }, ...postReward("coding/coding-1")]);
    expect(catalog.a.region).toBe("coding");
    expect(catalog.b.region).toBe("general");
    // Already unlocks it: only the missing open_book is added.
    expect(catalog.c.reward).toEqual([{ type: "unlock_post", post: "coding/coding-3" }, { type: "open_book", post: "coding/coding-3" }]);
    // Scripted: nothing is added.
    expect(catalog.d).toEqual(featured.d);
  });

  it("sends a category with no region to the start region and warns once, naming the categories", () => {
    const { catalog, warnings } = generateQuests(input([...posts("tips", 2), ...posts("funny", 1), summary("coding", "ok")]));
    expect(catalog["post.tips.tips-1"].region).toBe("general");
    expect(catalog["post.funny.funny-1"].region).toBe("general");
    expect(catalog["post.coding.ok"].region).toBe("coding");
    expect(warnings).toEqual(['quests: no region in any map for "funny", "tips" (3 quests): they go to the "general" region']);
  });

  it("makes no generated quests without templates or without the blog, and keeps the hand-written ones", () => {
    const featured = { mine: handQuest("mine", { post: "coding/coding-1" }) };
    expect(generateQuests(input(posts("coding", 3), { templates: null, featured })).quests.map((quest) => quest.id)).toEqual(["mine"]);
    const offline = generateQuests(input(posts("coding", 3), { index: null, featured }));
    expect(offline.quests.map((quest) => quest.id)).toEqual(["mine"]);
    expect(offline.newest).toBeNull();
    expect(offline.warnings).toEqual([]);
  });

  it("names the quest of the newest post, whether it is generated or hand-written", () => {
    const list = [summary("coding", "old", { date: "2024-01-01" }), summary("coding", "fresh", { date: "2024-06-01" }), summary("coding", "mid", { date: "2024-03-01" })];
    expect(generateQuests(input(list)).newest).toBe("post.coding.fresh");
    expect(generateQuests(input(list, { featured: { mine: handQuest("mine", { post: "coding/fresh" }) } })).newest).toBe("mine");
    expect(generateQuests(input([])).newest).toBeNull();
  });
});
