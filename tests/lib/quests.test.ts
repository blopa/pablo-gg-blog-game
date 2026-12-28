import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyEffects, questFlag } from "@/lib/dialog/logic";
import { isQuestDone, parseQuest, questEntries, type QuestCatalog } from "@/lib/quests";
import { addCounter, addItem, createState, hasFlag, itemCount, setFlag } from "@/lib/state";
import { items, t } from "./dialog/fixtures";
import { gameDir, readContent, items as realItems } from "./content";

const refs = { items };
const quest = (id: string, extra: object = {}) => ({ id, title: t("Title"), description: t("Description"), ...extra });

describe("parseQuest", () => {
  it("reads a quest with goals and a reward", () => {
    const raw = quest("herbs", { objectives: [{ text: t("Find it"), done: { item: "herb" } }], reward: [{ type: "give_item", item: "coin", count: 2 }] });
    const { quest: parsed, errors } = parseQuest(raw, "herbs", refs);
    expect(errors).toEqual([]);
    expect(parsed?.objectives).toHaveLength(1);
  });

  it("needs a title and a description in both languages", () => {
    const { errors } = parseQuest({ id: "q", title: { en: "Only English" }, description: "text" }, "q", refs);
    expect(errors).toEqual(["quests/q.json: quest: title is missing the pt-br text", expect.stringMatching(/^quests\/q.json: quest: description needs \{ "en", "pt-br" \} texts/)]);
  });

  it("wants the id to be the file name, an id, and the fields to be known ones", () => {
    expect(parseQuest(quest("other"), "q", refs).errors).toEqual(['quests/q.json: id: is "other" but the file is q.json']);
    expect(parseQuest(quest("Q Q"), "Q Q", refs).errors.join("")).toMatch(/a quest id is lowercase letters/);
    expect(parseQuest({ ...quest("q"), colour: "red" }, "q", refs).errors).toEqual(["quests/q.json: quest: colour is not a field the game knows (it knows id, title, description, objectives, reward, post, giver, region, story)"]);
    expect(parseQuest({ ...quest("q"), story: true }, "q", refs)).toMatchObject({ errors: [], quest: { story: true } });
    expect(parseQuest({ ...quest("q"), story: "yes" }, "q", refs).errors).toEqual(['quests/q.json: story: must be true or false (got "yes")']);
    expect(parseQuest(5, "q", refs).errors).toEqual(["quests/q.json: quest: must be an object"]);
  });

  it("checks goal conditions like any condition: items must exist, named conditions must exist", () => {
    const errors = parseQuest(quest("q", { objectives: [{ text: t("a"), done: { item: "gold" } }, { text: t("b"), done: { ref: "nope" } }, { text: { en: "c" }, done: { flag: "x" } }] }), "q", { ...refs, conditions: new Set(["met"]) }).errors;
    expect(errors).toEqual([
      'quests/q.json: objective 1 done: unknown item "gold" (items are in content/items.json)',
      'quests/q.json: objective 2 done: ref points to the condition "nope", which conditions.json does not have',
      "quests/q.json: objective 3: text is missing the pt-br text",
    ]);
  });

  it("checks the reward: items must exist and a reward may not complete a quest", () => {
    const errors = parseQuest(quest("q", { reward: [{ type: "give_item", item: "gold" }, { type: "complete_quest", quest: "other" }] }), "q", { ...refs, quests: new Set(["other"]) }).errors;
    expect(errors).toEqual(['quests/q.json: reward effect 1: unknown item "gold" (items are in content/items.json)', "quests/q.json: reward effect 2: a reward cannot complete a quest (it would chain rewards)"]);
    expect(parseQuest(quest("q", { reward: "gold" }), "q", refs).errors).toEqual(["quests/q.json: reward: must be a list of effects"]);
    expect(parseQuest(quest("q", { objectives: {} }), "q", refs).errors).toEqual(["quests/q.json: objectives: must be a list of { text, done }"]);
  });
});

describe("questEntries", () => {
  const catalog: QuestCatalog = {
    herbs: quest("herbs", { objectives: [{ text: t("Find it"), done: { item: "herb" } }, { text: t("Slay"), done: { counter: "kills", atLeast: 2 } }] }),
    cat: quest("cat"),
    zed: quest("zed"),
  };

  it("is empty without quest flags", () => {
    expect(questEntries(createState(), catalog)).toEqual([]);
    expect(questEntries(setFlag(createState(), "met_elder"), catalog)).toEqual([]);
  });

  it("reads the flags start_quest and complete_quest set: active first, then done, each in catalog order", () => {
    let state = createState();
    for (const flag of ["quest.zed.started", "quest.cat.started", "quest.cat.done", "quest.herbs.started", "quest.zed.done", "elder.done"]) state = setFlag(state, flag);
    state = setFlag(state, "quest.herbs.done", false);
    expect(questEntries(state, catalog).map(({ id, status }) => [id, status])).toEqual([
      ["herbs", "active"],
      ["cat", "done"],
      ["zed", "done"],
    ]);
  });

  it("counts a quest that is only done (never started) as done", () => {
    expect(questEntries(setFlag(createState(), "quest.cat.done"), catalog).map(({ id, status }) => [id, status])).toEqual([["cat", "done"]]);
  });

  it("copes with dots in a quest id (generated quests have them), and puts quests the catalog lacks last, by id", () => {
    const state = setFlag(setFlag(setFlag(createState(), "quest.post.coding.my-post.started"), "quest.b_gone.started"), "quest.cat.started");
    const entries = questEntries(state, catalog);
    expect(entries.map((entry) => entry.id)).toEqual(["cat", "b_gone", "post.coding.my-post"]);
    expect(entries[1].quest).toBeUndefined();
  });

  it("works out which goals hold now, for an active quest only", () => {
    let state = setFlag(createState(), "quest.herbs.started");
    expect(questEntries(state, catalog)[0].objectives.map((goal) => goal.done)).toEqual([false, false]);
    state = addCounter(addItem(state, "herb"), "kills", 2);
    expect(questEntries(state, catalog)[0].objectives.map((goal) => goal.done)).toEqual([true, true]);
    expect(questEntries(setFlag(state, "quest.herbs.done"), catalog)[0].objectives).toEqual([]);
  });

  it("evaluates goals that use named conditions", () => {
    const named: QuestCatalog = { q: quest("q", { objectives: [{ text: t("x"), done: { ref: "met" } }] }) };
    const state = setFlag(setFlag(createState(), "quest.q.started"), "met");
    expect(questEntries(state, named, { met: { flag: "met" } })[0].objectives[0].done).toBe(true);
    expect(questEntries(state, named)[0].objectives[0].done).toBe(false);
  });

  it("is a plain catalog, so generated quests of the same shape plug in by merging", () => {
    const generated: QuestCatalog = { "post.coding.my-post": quest("post.coding.my-post", { reward: [{ type: "unlock_post", post: "coding/my-post" }] }) };
    const state = setFlag(createState(), "quest.post.coding.my-post.started");
    expect(questEntries(state, { ...catalog, ...generated })[0].quest?.id).toBe("post.coding.my-post");
  });

  it("knows whether a quest is done", () => {
    expect(isQuestDone(setFlag(createState(), questFlag("cat", "done")), "cat")).toBe(true);
    expect(isQuestDone(createState(), "cat")).toBe(false);
  });
});

describe("quest rewards", () => {
  const catalog: QuestCatalog = { herbs: quest("herbs", { reward: [{ type: "give_item", item: "coin", count: 2 }, { type: "set_flag", flag: "rewarded" }] }) };
  const ctx = { items, quests: catalog };

  it("gives the reward the first time the quest is completed", () => {
    const first = applyEffects(createState(), [{ type: "start_quest", quest: "herbs" }, { type: "complete_quest", quest: "herbs" }], ctx);
    expect(hasFlag(first.state, questFlag("herbs", "done"))).toBe(true);
    expect(itemCount(first.state, "coin")).toBe(2);
    expect(hasFlag(first.state, "rewarded")).toBe(true);
  });

  it("reports the reward's effects after the one that completed the quest, so the scene can act on them", () => {
    const { applied } = applyEffects(createState(), [{ type: "complete_quest", quest: "herbs" }], ctx);
    expect(applied.map((effect) => effect.type)).toEqual(["complete_quest", "give_item", "set_flag"]);
  });

  it("gives nothing again when a quest that is already done is completed again", () => {
    const first = applyEffects(createState(), [{ type: "complete_quest", quest: "herbs" }], ctx).state;
    const again = applyEffects(first, [{ type: "complete_quest", quest: "herbs" }], ctx).state;
    expect(itemCount(again, "coin")).toBe(2);
  });

  it("gives nothing for a quest with no reward, or one the catalog does not know", () => {
    expect(applyEffects(createState(), [{ type: "complete_quest", quest: "cat" }], { items, quests: { cat: quest("cat") } }).applied).toHaveLength(1);
    expect(applyEffects(createState(), [{ type: "complete_quest", quest: "ghost" }], ctx).applied).toHaveLength(1);
    expect(applyEffects(createState(), [{ type: "complete_quest", quest: "constructor" }], ctx).applied).toHaveLength(1);
    expect(applyEffects(createState(), [{ type: "complete_quest", quest: "herbs" }], { items }).applied).toHaveLength(1);
  });
});

describe("content/quests", () => {
  const files = readdirSync(path.join(gameDir, "quests")).map((file) => file.replace(/\.json$/, ""));
  const conditions = new Set(Object.keys(readContent("conditions.json") as object));

  it.each(files)("%s passes the checks, with every item, named condition and quest it names", (id) => {
    const { quest: parsed, errors } = parseQuest(readContent(`quests/${id}.json`), id, { items: realItems, conditions, quests: new Set(files) });
    expect(errors).toEqual([]);
    expect(parsed?.id).toBe(id);
  });
});
