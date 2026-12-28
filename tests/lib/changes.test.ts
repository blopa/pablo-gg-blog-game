import { describe, expect, it } from "vitest";
import { diffStates, inventoryChanged } from "@/lib/changes";
import { questFlag } from "@/lib/dialog/logic";
import { postFlag } from "@/lib/post-ids";
import { addCounter, addItem, createState, removeItem, setFlag } from "@/lib/state";
import { items, t } from "./dialog/fixtures";

describe("diffStates", () => {
  it("reports nothing when nothing changed", () => {
    expect(diffStates(createState(), createState(), items)).toEqual({ gained: [], lost: false, unlocked: [], quests: { started: [], done: [], goals: [] } });
  });

  it("reports items gained, with how many more and what to show", () => {
    const before = addItem(createState(), "herb", 1);
    const after = addItem(addItem(before, "herb", 2), "basket");
    const { gained, lost } = diffStates(before, after, items);
    expect(lost).toBe(false);
    expect(gained).toEqual([
      { item: "herb", count: 2, name: items.herb.name, icon: "ui/plant.png" },
      { item: "basket", count: 1, name: items.basket.name, icon: "ui/basket.png" },
    ]);
  });

  it("reports items lost, and does not announce them as gains", () => {
    const before = addItem(createState(), "herb", 3);
    const result = diffStates(before, removeItem(before, "herb", 1), items);
    expect(result).toMatchObject({ gained: [], lost: true });
    expect(diffStates(before, createState(), items).lost).toBe(true);
  });

  it("does not announce an item the catalog does not know", () => {
    const after = addItem(createState(), "mystery");
    expect(diffStates(createState(), after, items).gained).toEqual([]);
  });

  it("reports posts that were just unlocked, not the ones already unlocked", () => {
    const before = setFlag(createState(), postFlag("coding/a"));
    const after = setFlag(setFlag(before, postFlag("tips/b")), "other_flag");
    expect(diffStates(before, after, items).unlocked).toEqual(["tips/b"]);
  });
});

describe("inventoryChanged", () => {
  it("is true for any change to the bag, a gain, a loss or an unknown item", () => {
    const base = addItem(createState(), "herb", 2);
    expect(inventoryChanged(base, addItem(base, "herb"))).toBe(true);
    expect(inventoryChanged(base, removeItem(base, "herb"))).toBe(true);
    expect(inventoryChanged(base, addItem(base, "mystery"))).toBe(true);
  });

  it("is false when the bag is the same", () => {
    const base = addItem(createState(), "herb", 2);
    expect(inventoryChanged(base, base)).toBe(false);
    expect(inventoryChanged(base, setFlag(base, "a"))).toBe(false);
    expect(inventoryChanged(base, { ...base, inventory: { herb: 2 } })).toBe(false);
  });
});

describe("diffStates and quests", () => {
  const goals = [
    { text: t("Find herbs"), done: { item: "herb", atLeast: 2 } as const },
    { text: t("Defeat three"), done: { counter: "kills", atLeast: 3 } as const },
  ];
  const catalog = { q: { id: "q", title: t("The quest"), description: t("d"), objectives: goals }, r: { id: "r", title: t("Other"), description: t("d") } };
  const lookup = { catalog };
  const started = setFlag(createState(), questFlag("q", "started"));

  it("reports nothing about quests when it is not given any", () => {
    expect(diffStates(createState(), started, items).quests).toEqual({ started: [], done: [], goals: [] });
  });

  it("reports a quest that started, and one that finished", () => {
    expect(diffStates(createState(), started, items, lookup).quests.started).toEqual([t("The quest")]);
    const done = setFlag(started, questFlag("q", "done"));
    expect(diffStates(started, done, items, lookup).quests).toEqual({ started: [], done: [t("The quest")], goals: [] });
    // Started and finished in one step: both.
    expect(diffStates(createState(), setFlag(setFlag(createState(), questFlag("r", "started")), questFlag("r", "done")), items, lookup).quests.done).toEqual([t("Other")]);
  });

  it("reports a goal of an active quest the moment it comes true, once", () => {
    const some = addItem(started, "herb", 2);
    expect(diffStates(started, some, items, lookup).quests.goals).toEqual([t("Find herbs")]);
    expect(diffStates(some, addItem(some, "herb", 1), items, lookup).quests.goals).toEqual([]);
    expect(diffStates(some, addCounter(some, "kills", 3), items, lookup).quests.goals).toEqual([t("Defeat three")]);
  });

  it("does not report goals of a quest that is not active, or that was already true when it started", () => {
    expect(diffStates(createState(), addItem(createState(), "herb", 2), items, lookup).quests.goals).toEqual([]);
    const had = addItem(createState(), "herb", 2);
    expect(diffStates(had, setFlag(had, questFlag("q", "started")), items, lookup).quests.goals).toEqual([]);
    const done = setFlag(started, questFlag("q", "done"));
    expect(diffStates(done, addItem(done, "herb", 2), items, lookup).quests.goals).toEqual([]);
  });
});
