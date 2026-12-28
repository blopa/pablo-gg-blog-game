import { describe, expect, it } from "vitest";
import {
  type Achievement,
  type AchievementsFile,
  achievementFlag,
  buildAchievements,
  isEarned,
  newlyEarned,
  parseAchievements,
  progressOf,
} from "@/lib/achievements";
import { evaluate } from "@/lib/dialog/logic";
import type { ItemCatalog } from "@/lib/items";
import { postFlag } from "@/lib/post-ids";
import { type GameState, addCounter, addItem, createState, setFlag } from "@/lib/state";
import type { Text } from "@/lib/text";

const t = (en: string, ptBr = `${en} (pt)`): Text => ({ en, "pt-br": ptBr });

const catalog: ItemCatalog = {
  coin: { id: "coin", name: t("Coin"), description: t("A coin"), icon: "ui/coin.png", stackable: true },
  key: { id: "key", name: t("Key"), description: t("A key"), icon: "ui/key.png", stackable: false },
};

const refs = {
  items: catalog,
  conditions: new Set(["visited_all"]),
  categories: new Set(["coding", "games", "tips"]),
};

const sampleRaw = {
  list: [
    {
      id: "first_page",
      name: t("First page", "Primeira página"),
      description: t("Find your first post.", "Encontre seu primeiro post."),
      icon: "ui/letter.png",
      done: { pages: 1 },
    },
    {
      id: "secret_room",
      name: t("Hidden vault", "Cofre secreto"),
      description: t("Enter the hidden room.", "Entre na sala secreta."),
      icon: "ui/star.png",
      done: { flag: "entered_vault" },
      hidden: true,
    },
  ],
  generated: {
    category: {
      name: t("{category} scholar", "Estudioso de {category}"),
      description: t("Find all {count} {category} posts.", "Encontre todos os {count} posts de {category}."),
      icon: "ui/book.png",
    },
    year: {
      name: t("Class of {year}", "Turma de {year}"),
      description: t("Find all {count} posts from {year}.", "Encontre todos os {count} posts de {year}."),
      icon: "ui/calendar.png",
    },
  },
};

describe("parseAchievements", () => {
  it("parses a valid achievements file with list and generated templates", () => {
    const { file, errors } = parseAchievements(sampleRaw, refs, () => true);
    expect(errors).toEqual([]);
    expect(file).not.toBeNull();
    expect(file!.list.map((entry) => entry.id)).toEqual(["first_page", "secret_room"]);
    expect(file!.list[1].hidden).toBe(true);
    expect(file!.generated?.category?.icon).toBe("ui/book.png");
    expect(file!.generated?.year?.icon).toBe("ui/calendar.png");
  });

  it("allows omitting generated or keeping only one generated section", () => {
    const withoutGenerated = parseAchievements({ list: sampleRaw.list }, refs);
    expect(withoutGenerated.errors).toEqual([]);
    expect(withoutGenerated.file?.generated).toBeUndefined();

    const onlyCategory = parseAchievements({ list: [], generated: { category: sampleRaw.generated.category } }, refs);
    expect(onlyCategory.errors).toEqual([]);
    expect(onlyCategory.file?.generated?.category).toBeDefined();
    expect(onlyCategory.file?.generated?.year).toBeUndefined();
  });

  it("rejects non-object input and uses the given file name", () => {
    expect(parseAchievements([], refs, undefined, "custom.json")).toEqual({
      file: null,
      errors: ["custom.json: must be an object with list and generated"],
    });
  });

  it("collects every problem in one pass", () => {
    const broken = {
      extraTop: true,
      list: [
        "not an object",
        {
          id: "Bad Id",
          name: { en: "Only English" },
          description: null,
          icon: "",
          done: { item: "missing_item" },
          hidden: "yes",
          bonus: 1,
        },
        {
          id: "dup",
          name: t("One"),
          description: t("Desc"),
          icon: "ui/missing.png",
          done: { ref: "nope" },
        },
        {
          id: "dup",
          name: t("Two"),
          description: t("Desc"),
          icon: "ui/letter.png",
          done: { hasSave: true },
        },
      ],
      generated: {
        month: {},
        category: {
          name: t("{year} wrong"),
          description: { en: "" },
          icon: "ui/missing.png",
          extra: 1,
        },
        year: {
          name: t("{category} wrong"),
          description: t("All {unknown} posts"),
          icon: "",
        },
      },
    };

    const { file, errors } = parseAchievements(broken, refs, (icon) => icon === "ui/letter.png");
    expect(file).toBeNull();
    expect(errors).toEqual([
      expect.stringMatching(/^achievements\.json: file: extraTop is not a field/),
      expect.stringMatching(/^achievements\.json: achievement #1: is not an object/),
      expect.stringMatching(/^achievements\.json: achievement #2: needs an id of lowercase letters/),
      expect.stringMatching(/^achievements\.json: achievement #2: bonus is not a field/),
      expect.stringMatching(/^achievements\.json: achievement #2: name is missing the pt-br text/),
      expect.stringMatching(/^achievements\.json: achievement #2: description needs/),
      expect.stringMatching(/^achievements\.json: achievement #2: needs an icon/),
      expect.stringMatching(/^achievements\.json: achievement #2 done: unknown item "missing_item"/),
      expect.stringMatching(/^achievements\.json: achievement #2: hidden must be true or false/),
      expect.stringMatching(/^achievements\.json: achievement "dup": icon "ui\/missing\.png" does not exist/),
      expect.stringMatching(/^achievements\.json: achievement "dup" done: ref points to the condition "nope"/),
      expect.stringMatching(/^achievements\.json: achievement "dup": appears twice/),
      expect.stringMatching(/^achievements\.json: achievement "dup" done: hasSave only works in menus\.json/),
      expect.stringMatching(/^achievements\.json: generated: month is not a field/),
      expect.stringMatching(/^achievements\.json: generated\.category: extra is not a field/),
      expect.stringMatching(/^achievements\.json: generated\.category: name has \{year\}/),
      expect.stringMatching(/^achievements\.json: generated\.category: description is missing/),
      expect.stringMatching(/^achievements\.json: generated\.category: icon "ui\/missing\.png" does not exist/),
      expect.stringMatching(/^achievements\.json: generated\.year: name has \{category\}/),
      expect.stringMatching(/^achievements\.json: generated\.year: description has \{unknown\}/),
      expect.stringMatching(/^achievements\.json: generated\.year: needs an icon/),
    ]);
  });

  it("reports non-array list and non-object generated sections", () => {
    const { file, errors } = parseAchievements({ list: "bad", generated: [] }, refs);
    expect(file).toBeNull();
    expect(errors).toEqual([
      "achievements.json: list: must be a list of achievements",
      "achievements.json: generated: must be an object with category and year",
    ]);

    const badSub = parseAchievements({ list: [], generated: { category: "bad", year: 42 } }, refs);
    expect(badSub.file).toBeNull();
    expect(badSub.errors).toEqual([
      "achievements.json: generated.category: must be an object with name, description, icon",
      "achievements.json: generated.year: must be an object with name, description, icon",
    ]);
  });
});

describe("buildAchievements", () => {
  const parsed = parseAchievements(sampleRaw, refs).file as AchievementsFile;
  const categories: Record<string, Text> = {
    coding: t("Coding", "Programação"),
    games: t("Games", "Jogos"),
    tips: t("Tips", "Dicas"),
    events: t("Events", "Eventos"),
  };
  const categoryName = (category: string) => categories[category] ?? t(category, category);

  const posts = [
    { id: "coding/a", category: "coding", date: "2022-05-01" },
    { id: "coding/b", category: "coding", date: "2024-01-10" },
    { id: "coding/c", category: "coding", date: "2024-06-20" },
    { id: "games/a", category: "games", date: "2022-09-12" },
    { id: "games/b", category: "games", date: "2023-03-04" },
    { id: "tips/only", category: "tips", date: "2021-11-11" },
    { id: "events/a", category: "events", date: "2023-08-01" },
    { id: "events/b", category: "events", date: "bad-date" },
  ];

  it("orders list first, then categories biggest first, then years newest first, skipping sets under 2 posts", () => {
    const built = buildAchievements(parsed, posts, categoryName);
    expect(built.map((item) => item.id)).toEqual([
      "first_page",
      "secret_room",
      "category.coding",
      "category.events",
      "category.games",
      "year.2024",
      "year.2023",
      "year.2022",
    ]);
  });

  it("fills placeholders in both languages and sets done and posts for generated achievements", () => {
    const built = buildAchievements(parsed, posts, categoryName);
    const coding = built.find((item) => item.id === "category.coding")!;
    expect(coding.name).toEqual({ en: "Coding scholar", "pt-br": "Estudioso de Programação" });
    expect(coding.description).toEqual({
      en: "Find all 3 Coding posts.",
      "pt-br": "Encontre todos os 3 posts de Programação.",
    });
    expect(coding.posts).toEqual(["coding/a", "coding/b", "coding/c"]);
    expect(coding.done).toEqual({
      and: [{ flag: postFlag("coding/a") }, { flag: postFlag("coding/b") }, { flag: postFlag("coding/c") }],
    });

    const y2024 = built.find((item) => item.id === "year.2024")!;
    expect(y2024.name).toEqual({ en: "Class of 2024", "pt-br": "Turma de 2024" });
    expect(y2024.description).toEqual({
      en: "Find all 2 posts from 2024.",
      "pt-br": "Encontre todos os 2 posts de 2024.",
    });
    expect(y2024.posts).toEqual(["coding/b", "coding/c"]);
    expect(y2024.done).toEqual({
      and: [{ flag: postFlag("coding/b") }, { flag: postFlag("coding/c") }],
    });
  });

  it("grows the generated set when a new post is added later, while keeping already-earned flags earned", () => {
    const before = buildAchievements(parsed, posts, categoryName);
    const y2024Before = before.find((item) => item.id === "year.2024")!;

    let state = setFlag(setFlag(createState(), postFlag("coding/b")), postFlag("coding/c"));
    expect(newlyEarned([y2024Before], state)).toEqual([y2024Before]);
    state = setFlag(state, achievementFlag(y2024Before.id));
    expect(isEarned(state, y2024Before)).toBe(true);

    const after = buildAchievements(
      parsed,
      [...posts, { id: "games/new-2024", category: "games", date: "2024-12-01" }],
      categoryName,
    );
    const y2024After = after.find((item) => item.id === "year.2024")!;
    expect(y2024After.posts).toEqual(["coding/b", "coding/c", "games/new-2024"]);
    expect(evaluate(y2024After.done, state)).toBe(false);
    expect(isEarned(state, y2024After)).toBe(true);
    expect(newlyEarned([y2024After], state)).toEqual([]);
  });
});

describe("achievementFlag, isEarned and newlyEarned", () => {
  const make = (id: string, done: Achievement["done"]): Achievement => ({
    id,
    name: t(id),
    description: t(id),
    icon: "ui/star.png",
    done,
  });

  it("formats achievement flags and checks earned status", () => {
    const a = make("first_page", { pages: 1 });
    expect(achievementFlag("first_page")).toBe("achievement.first_page");
    expect(isEarned(createState(), a)).toBe(false);
    expect(isEarned(setFlag(createState(), achievementFlag("first_page")), a)).toBe(true);
  });

  it("finds unearned achievements whose condition holds across all condition forms", () => {
    const list: Achievement[] = [
      make("by_flag", { flag: "done_flag" }),
      make("by_item", { item: "coin", atLeast: 3 }),
      make("by_counter", { counter: "wins", atLeast: 2, atMost: 5 }),
      make("by_counter_eq", { counter: "exact", equals: 4 }),
      make("by_pages_all", { pages: 2 }),
      make("by_pages_cat", { pages: 2, in: "coding" }),
      make("by_and", { and: [{ flag: "done_flag" }, { item: "key" }] }),
      make("by_or", { or: [{ flag: "missing" }, { counter: "wins", atLeast: 2 }] }),
      make("by_not", { not: { flag: "blocked" } }),
      make("by_ref", { ref: "combo" }),
      make("by_missing_ref", { ref: "unknown" }),
      make("by_save", { hasSave: true }),
    ];

    const ctx = {
      conditions: { combo: { and: [{ pages: 2 }, { flag: "done_flag" }] } },
      hasSave: true,
    };

    let state: GameState = createState();
    state = setFlag(state, "done_flag");
    state = setFlag(state, postFlag("coding/one"));
    state = setFlag(state, postFlag("coding/two"));
    state = setFlag(state, "post.not-a-valid-post-id");
    state = addItem(state, "coin", 3);
    state = addItem(state, "key", 1);
    state = addCounter(state, "wins", 2);
    state = addCounter(state, "exact", 4);
    state = setFlag(state, achievementFlag("by_flag"));

    const expected = list.filter((item) => !isEarned(state, item) && evaluate(item.done, state, ctx));
    expect(newlyEarned(list, state, ctx)).toEqual(expected);
    expect(newlyEarned(list, state, ctx).map((item) => item.id)).not.toContain("by_flag");
    expect(newlyEarned(list, state, ctx).map((item) => item.id)).toContain("by_pages_cat");
    expect(newlyEarned(list, state, ctx).map((item) => item.id)).toContain("by_ref");
  });

  it("guards against circular named conditions", () => {
    const cyclic = make("loop", { ref: "a" });
    expect(() => newlyEarned([cyclic], createState(), { conditions: { a: { ref: "a" } } })).toThrow("loop");
  });

  it("handles 50 achievements cleanly without duplicating page scans", () => {
    const list: Achievement[] = Array.from({ length: 50 }, (_, index) =>
      make(`milestone_${index}`, index % 2 === 0 ? { pages: index + 1 } : { counter: "steps", atLeast: index + 1 }),
    );
    let state = addCounter(createState(), "steps", 10);
    for (let i = 0; i < 6; i++) state = setFlag(state, postFlag(`coding/p-${i}`));
    const earned = newlyEarned(list, state);
    expect(earned.map((item) => item.id)).toEqual([
      "milestone_0",
      "milestone_1",
      "milestone_2",
      "milestone_3",
      "milestone_4",
      "milestone_5",
      "milestone_7",
      "milestone_9",
    ]);
  });
});

describe("progressOf", () => {
  const make = (id: string, done: Achievement["done"], posts?: string[]): Achievement => ({
    id,
    name: t(id),
    description: t(id),
    icon: "ui/star.png",
    done,
    ...(posts ? { posts } : {}),
  });

  it("counts found posts for generated achievements", () => {
    const gen = make(
      "category.coding",
      { and: [{ flag: postFlag("coding/a") }, { flag: postFlag("coding/b") }, { flag: postFlag("coding/c") }] },
      ["coding/a", "coding/b", "coding/c"],
    );
    expect(progressOf(gen, createState())).toEqual({ have: 0, need: 3 });
    const partial = setFlag(setFlag(createState(), postFlag("coding/a")), postFlag("coding/c"));
    expect(progressOf(gen, partial)).toEqual({ have: 2, need: 3 });
  });

  it("reads counter with atLeast, capped at need and floored at 0", () => {
    const a = make("steps", { counter: "steps", atLeast: 5 });
    expect(progressOf(a, createState())).toEqual({ have: 0, need: 5 });
    expect(progressOf(a, addCounter(createState(), "steps", -3))).toEqual({ have: 0, need: 5 });
    expect(progressOf(a, addCounter(createState(), "steps", 3))).toEqual({ have: 3, need: 5 });
    expect(progressOf(a, addCounter(createState(), "steps", 12))).toEqual({ have: 5, need: 5 });

    expect(progressOf(make("cap", { counter: "steps", atMost: 3 }), createState())).toBeNull();
    expect(progressOf(make("eq", { counter: "steps", equals: 3 }), createState())).toBeNull();
    expect(progressOf(make("band", { counter: "steps", atLeast: 1, atMost: 3 }), createState())).toBeNull();
  });

  it("reads pages with or without category, capped at need", () => {
    const allPages = make("ten", { pages: 3 });
    const codingPages = make("coding_two", { pages: 2, in: "coding" });
    let state = setFlag(createState(), postFlag("coding/a"));
    state = setFlag(state, postFlag("games/a"));
    expect(progressOf(allPages, state)).toEqual({ have: 2, need: 3 });
    expect(progressOf(codingPages, state)).toEqual({ have: 1, need: 2 });

    state = setFlag(setFlag(state, postFlag("coding/b")), postFlag("coding/c"));
    expect(progressOf(allPages, state)).toEqual({ have: 3, need: 3 });
    expect(progressOf(codingPages, state)).toEqual({ have: 2, need: 2 });
  });

  it("reads item with atLeast capped at need, and returns null when atLeast is absent", () => {
    const coins = make("coins", { item: "coin", atLeast: 4 });
    expect(progressOf(coins, createState())).toEqual({ have: 0, need: 4 });
    expect(progressOf(coins, addItem(createState(), "coin", 2))).toEqual({ have: 2, need: 4 });
    expect(progressOf(coins, addItem(createState(), "coin", 9))).toEqual({ have: 4, need: 4 });

    expect(progressOf(make("single_key", { item: "key" }), createState())).toBeNull();
  });

  it("returns null for non-countable conditions", () => {
    expect(progressOf(make("f", { flag: "done" }), createState())).toBeNull();
    expect(progressOf(make("a", { and: [{ flag: "x" }, { flag: "y" }] }), createState())).toBeNull();
    expect(progressOf(make("o", { or: [{ flag: "x" }, { flag: "y" }] }), createState())).toBeNull();
    expect(progressOf(make("n", { not: { flag: "x" } }), createState())).toBeNull();
    expect(progressOf(make("r", { ref: "visited_all" }), createState())).toBeNull();
    expect(progressOf(make("s", { hasSave: true }), createState())).toBeNull();
  });
});
