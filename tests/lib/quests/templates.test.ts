import { describe, expect, it } from "vitest";
import { hashString, hashWith } from "@/lib/quests/hash";
import { defeatCounterFor, fillText, parseTemplates, pickTemplate } from "@/lib/quests/templates";
import { t } from "../dialog/fixtures";
import { readContent } from "../content";
import { enemies, items, templates } from "./fixtures";

const refs = { items, enemies };
const template = (id: string, extra: object = {}) => ({ id, title: t("T {title}"), description: t("D {tags}"), objectives: [{ type: "talk", text: t("Talk about {tag}") }], ...extra });
const file = (extra: object = {}) => ({ defeatCounter: "defeated.{enemy}", default: [template("a")], ...extra });
const errorsOf = (raw: unknown) => parseTemplates(raw, refs).errors;

describe("hashString", () => {
  it("is the same every time and spreads", () => {
    expect(hashString("my-post")).toBe(hashString("my-post"));
    expect(hashString("my-post")).not.toBe(hashString("my-post2"));
    expect(hashString("")).toBe(0x811c9dc5);
    expect(hashWith("x", "a")).not.toBe(hashWith("x", "b"));
  });
});

describe("parseTemplates", () => {
  it("reads pools per category with every kind of goal", () => {
    const raw = file({
      categories: {
        coding: [
          template("b", { objectives: [{ type: "page", text: t("Find it") }, { type: "defeat", enemy: "goblin", count: 2, text: t("Defeat {count}") }, { type: "bring", item: "herb", count: 1, text: t("Bring {count} {item}") }], reward: [{ type: "heal", amount: 2 }] }),
        ],
      },
    });
    const { templates: parsed, errors } = parseTemplates(raw, refs);
    expect(errors).toEqual([]);
    expect(parsed?.default).toHaveLength(1);
    expect(parsed?.categories.coding[0].objectives.map((goal) => goal.type)).toEqual(["page", "defeat", "bring"]);
  });

  it("needs the counter pattern, a default pool and known fields", () => {
    expect(errorsOf(5)).toEqual(["quest-templates.json: must be an object with defeatCounter, default, categories"]);
    expect(errorsOf({ default: [template("a")], extra: 1 })).toEqual([
      "quest-templates.json: file: extra is not a field the game knows (it knows defeatCounter, default, categories)",
      'quest-templates.json: defeatCounter: must be the name of the counter an enemy raises when it dies, with {enemy} in it, like "defeated.{enemy}" (got nothing)',
    ]);
    expect(errorsOf(file({ default: [] }))).toEqual(["quest-templates.json: default: must be a list with at least one template"]);
  });

  it("needs both languages in every text", () => {
    const bad = template("a", { title: { en: "T" }, description: "x", objectives: [{ type: "talk", text: { "pt-br": "x" } }] });
    expect(errorsOf(file({ default: [bad] }))).toEqual([
      'quest-templates.json: template "a": title is missing the pt-br text',
      expect.stringMatching(/^quest-templates.json: template "a": description needs \{ "en", "pt-br" \} texts/),
      'quest-templates.json: template "a" objective 1: text is missing the en text',
    ]);
  });

  it("refuses a hole the text cannot use", () => {
    const bad = template("a", { title: t("{title} {count}"), objectives: [{ type: "talk", text: t("{item}") }] });
    expect(errorsOf(file({ default: [bad] }))).toEqual([
      'quest-templates.json: template "a": title has {count}, which is not a hole here (use {title}, {tag}, {tags}, {year}, {minutes})',
      'quest-templates.json: template "a" objective 1: text has {item}, which is not a hole here (use {title}, {tag}, {tags}, {year}, {minutes})',
    ]);
  });

  it("checks goals: the type, the count, the enemy, the item", () => {
    const goals = [
      { type: "fly", text: t("x") },
      { type: "defeat", enemy: "goblin", count: 0, text: t("x") },
      { type: "defeat", enemy: "dragon", count: 1, text: t("x") },
      { type: "bring", item: "gold", count: 1, text: t("x") },
      { type: "talk", text: t("x"), count: 3 },
      { type: "page", text: t("x"), item: "herb" },
    ];
    expect(errorsOf(file({ default: [template("a", { objectives: goals })] }))).toEqual([
      'quest-templates.json: template "a" objective 1: type must be page, talk, defeat, bring (got "fly")',
      'quest-templates.json: template "a" objective 2: count must be a whole number above zero (got 0)',
      'quest-templates.json: template "a" objective 3: unknown enemy "dragon" (enemies are in content/enemies.json)',
      'quest-templates.json: template "a" objective 4: unknown item "gold" (items are in content/items.json)',
      'quest-templates.json: template "a" objective 5: count is not a field of a talk goal (it has type, text)',
      'quest-templates.json: template "a" objective 6: item is not a field of a page goal (it has type, text)',
    ]);
  });

  it("fails a defeat goal for an enemy that never raises the counter, and says what to add", () => {
    const raw = file({ default: [template("a", { objectives: [{ type: "defeat", enemy: "ghost", count: 2, text: t("x") }] })] });
    expect(errorsOf(raw)).toEqual([
      'quest-templates.json: template "a" objective 1: defeats "ghost", but enemies.json enemy "ghost" does not raise the counter "defeated.ghost" in onDefeat ({ "type": "add_counter", "counter": "defeated.ghost", "amount": 1 })',
    ]);
  });

  it("keeps template ids unique across pools, and refuses effects that belong to the system", () => {
    const errors = errorsOf(file({ categories: { coding: [template("a")] }, default: [template("a", { reward: [{ type: "unlock_post", post: "a/b" }, { type: "give_item", item: "gold" }] })] }));
    expect(errors).toEqual([
      "quest-templates.json: template \"a\" reward effect 1: unlock_post does not belong in a template's reward (the post is unlocked and opened by itself, and a reward cannot start or complete quests)",
      'quest-templates.json: template "a" reward effect 2: unknown item "gold" (items are in content/items.json)',
      'quest-templates.json: template "a": appears twice (template ids are unique across all pools)',
    ]);
  });

  it("is valid in the real game, for both languages", () => {
    const real = readContent("enemies.json") as { id: string; onDefeat?: unknown[] }[];
    const realEnemies = Object.fromEntries(real.map((entry) => [entry.id, entry]));
    const realItems = Object.fromEntries((readContent("items.json") as { id: string }[]).map((entry) => [entry.id, entry]));
    const { templates: parsed, errors } = parseTemplates(readContent("quest-templates.json"), { items: realItems as never, enemies: realEnemies as never });
    expect(errors).toEqual([]);
    // Every category the blog has gets its own pool of at least two, so a post is not always the same quest.
    expect(Object.keys(parsed!.categories).sort()).toEqual(["coding", "collectibles", "events", "funny", "gadgets", "games", "general", "tips"]);
    for (const pool of Object.values(parsed!.categories)) expect(pool.length).toBeGreaterThanOrEqual(2);
  });
});

describe("pickTemplate", () => {
  it("picks from the category's pool, by the slug, the same every time", () => {
    const first = pickTemplate(templates, "coding", "some-post");
    expect(pickTemplate(templates, "coding", "some-post")).toBe(first);
    expect(["bugs", "deploy"]).toContain(first.id);
    const slugs = Array.from({ length: 40 }, (_, n) => `post-${n}`);
    expect(new Set(slugs.map((slug) => pickTemplate(templates, "coding", slug).id))).toEqual(new Set(["bugs", "deploy"]));
  });

  it("falls back to the default pool for a category with no pool", () => {
    expect(["news", "toll"]).toContain(pickTemplate(templates, "events", "x").id);
    expect(["news", "toll"]).toContain(pickTemplate({ ...templates, categories: { coding: [] } }, "coding", "x").id);
  });
});

describe("fillText and defeatCounterFor", () => {
  it("fills the holes per language and leaves unknown ones", () => {
    expect(fillText({ en: "Bring {count} {item} for {who}", "pt-br": "Traga {count} {item}" }, (lang) => ({ count: 2, item: lang === "en" ? "Herbs" : "Ervas" }))).toEqual({ en: "Bring 2 Herbs for {who}", "pt-br": "Traga 2 Ervas" });
  });

  it("names the counter an enemy raises", () => {
    expect(defeatCounterFor("defeated.{enemy}", "goblin")).toBe("defeated.goblin");
    expect(defeatCounterFor("{enemy}.{enemy}", "x")).toBe("x.x");
  });
});
