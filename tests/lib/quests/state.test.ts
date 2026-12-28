import { describe, expect, it } from "vitest";
import { applyEffects, questFlag } from "@/lib/dialog/logic";
import { questEntries } from "@/lib/quests";
import { canTurnIn, questProgress, readyCondition, turnInEffects } from "@/lib/quests/state";
import { addCounter, addItem, createState, hasFlag, itemCount, setFlag } from "@/lib/state";
import { evaluate } from "@/lib/dialog/logic";
import { t } from "../dialog/fixtures";
import { handQuest, items } from "./fixtures";

const quest = handQuest("herbs", {
  objectives: [
    { text: t("Find 2 herbs"), done: { item: "herb", atLeast: 2 } },
    { text: t("Defeat 3"), done: { counter: "defeated.goblin", atLeast: 3 } },
  ],
  reward: [{ type: "take_item", item: "herb", count: 2 }, { type: "give_item", item: "herb", count: 5 }],
});
const started = setFlag(createState(), questFlag("herbs", "started"));
const ready = addCounter(addItem(started, "herb", 2), "defeated.goblin", 3);

describe("questProgress", () => {
  it("is locked until something offers it, then offered, active once started, and done once finished", () => {
    expect(questProgress(quest, createState()).status).toBe("locked");
    expect(questProgress(quest, createState(), { offered: true }).status).toBe("offered");
    expect(questProgress(quest, started, { offered: true }).status).toBe("active");
    expect(questProgress(quest, setFlag(started, questFlag("herbs", "done"))).status).toBe("done");
  });

  it("checks the goals whenever it is asked, so a state that changes is reflected with nothing else to update", () => {
    expect(questProgress(quest, started).objectives.map((goal) => goal.done)).toEqual([false, false]);
    const half = addItem(started, "herb", 2);
    expect(questProgress(quest, half).objectives.map((goal) => goal.done)).toEqual([true, false]);
    expect(questProgress(quest, half).ready).toBe(false);
    expect(questProgress(quest, ready).ready).toBe(true);
    // Losing what it asked for makes it not ready again.
    expect(questProgress(quest, addItem(started, "herb", 1)).objectives[0].done).toBe(false);
  });

  it("is never ready before it is started, and shows no goals once done", () => {
    expect(questProgress(quest, addCounter(addItem(createState(), "herb", 2), "defeated.goblin", 3)).ready).toBe(false);
    expect(questProgress(quest, setFlag(ready, questFlag("herbs", "done"))).objectives).toEqual([]);
  });

  it("calls a started quest with no goals ready", () => {
    const plain = handQuest("plain");
    expect(questProgress(plain, setFlag(createState(), questFlag("plain", "started"))).ready).toBe(true);
    expect(questProgress(plain, createState()).ready).toBe(false);
  });

  it("works for old saves: it only reads the flags that were always there", () => {
    const old = setFlag(setFlag(createState(), "quest.herbs.started"), "met_elder");
    expect(questProgress(quest, old).status).toBe("active");
    expect(questEntries(old, { herbs: quest })[0]).toMatchObject({ id: "herbs", status: "active", ready: false });
    expect(questEntries(ready, { herbs: quest })[0].ready).toBe(true);
  });
});

describe("readyCondition", () => {
  it("holds when all goals do, and (for a quest with none) once it is started", () => {
    const condition = readyCondition(quest);
    expect(evaluate(condition, started)).toBe(false);
    expect(evaluate(condition, ready)).toBe(true);
    expect(readyCondition(handQuest("one", { objectives: [{ text: t("x"), done: { flag: "x" } }] }))).toEqual({ flag: "x" });
    const none = readyCondition(handQuest("none"));
    expect(evaluate(none, createState())).toBe(false);
    expect(evaluate(none, setFlag(createState(), questFlag("none", "started")))).toBe(true);
  });
});

describe("handing in", () => {
  const ctx = { items, quests: { herbs: quest } };

  it("can only be done when active with every goal done", () => {
    expect(canTurnIn(questProgress(quest, createState(), { offered: true }))).toBe(false);
    expect(canTurnIn(questProgress(quest, started))).toBe(false);
    expect(canTurnIn(questProgress(quest, ready))).toBe(true);
    expect(canTurnIn(undefined)).toBe(false);
  });

  it("completes the quest and applies the reward", () => {
    const { state } = applyEffects(ready, turnInEffects("herbs"), ctx);
    expect(hasFlag(state, questFlag("herbs", "done"))).toBe(true);
    // Took 2, gave 5.
    expect(itemCount(state, "herb")).toBe(5);
  });

  it("applies the reward once: handing in again gives nothing more", () => {
    const first = applyEffects(ready, turnInEffects("herbs"), ctx).state;
    const second = applyEffects(first, turnInEffects("herbs"), ctx);
    expect(itemCount(second.state, "herb")).toBe(5);
    expect(second.applied).toEqual(turnInEffects("herbs"));
  });
});
