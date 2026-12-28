import { describe, expect, it } from "vitest";
import { questFlag } from "@/lib/dialog/logic";
import { boardPlace } from "@/lib/quests/assign";
import { boardEntries, paginate } from "@/lib/quests/board";
import { buildQuestWorld } from "@/lib/quests/world";
import { addCounter, addItem, createState, setFlag } from "@/lib/state";
import { indexOf, items, posts, slots, templates } from "./fixtures";

const built = buildQuestWorld({ featured: {}, templates, items, slots, index: indexOf(posts("coding", 40)), lang: "en" });
const place = boardPlace("dev_board");

describe("boardEntries", () => {
  it("lists the open quests of the board in its stable order, all offered when nothing was started", () => {
    const entries = boardEntries(built, place, createState());
    expect(entries.map((entry) => entry.quest.id)).toEqual(built.assignment(createState()).pool[place]);
    expect(entries.length).toBeGreaterThan(10);
    expect(new Set(entries.map((entry) => entry.status))).toEqual(new Set(["offered"]));
    expect(entries[0].objectives.length).toBeGreaterThan(0);
  });

  it("puts quests ready to hand in first, then the ones in progress, then the rest", () => {
    const ids = built.assignment(createState()).pool[place];
    // Start the third (a talk quest, which is ready as soon as it is talked about?) and the fifth.
    let state = createState();
    for (const id of [ids[2], ids[4]]) state = setFlag(state, questFlag(id, "started"));
    // Make the fifth ready by giving it whatever it asks for.
    const fifth = built.catalog[ids[4]];
    for (const goal of fifth.objectives!) {
      if ("item" in goal.done) state = addItem(state, goal.done.item, goal.done.atLeast ?? 1);
      else if ("counter" in goal.done) state = addCounter(state, goal.done.counter, goal.done.atLeast ?? 1);
      else if ("flag" in goal.done) state = setFlag(state, goal.done.flag);
    }
    const entries = boardEntries(built, place, state);
    expect(entries[0]).toMatchObject({ status: "active", ready: true });
    expect(entries[0].quest.id).toBe(ids[4]);
    expect(entries[1].quest.id).toBe(ids[2]);
    expect(entries[1].status).toBe("active");
    expect(entries.slice(2).every((entry) => entry.status === "offered")).toBe(true);
    expect(entries).toHaveLength(ids.length);
  });

  it("leaves out a finished quest", () => {
    const ids = built.assignment(createState()).pool[place];
    const entries = boardEntries(built, place, setFlag(createState(), questFlag(ids[0], "done")));
    expect(entries.map((entry) => entry.quest.id)).not.toContain(ids[0]);
    expect(entries).toHaveLength(ids.length - 1);
  });

  it("is empty for a place that offers nothing", () => {
    expect(boardEntries(built, "board:none", createState())).toEqual([]);
  });
});

describe("paginate", () => {
  const list = Array.from({ length: 12 }, (_, n) => n);

  it("cuts a list into pages of the size asked, however long it is", () => {
    expect(paginate(list, 0, 5)).toEqual({ items: [0, 1, 2, 3, 4], page: 0, pages: 3 });
    expect(paginate(list, 1, 5).items).toEqual([5, 6, 7, 8, 9]);
    expect(paginate(list, 2, 5)).toEqual({ items: [10, 11], page: 2, pages: 3 });
    expect(paginate(Array.from({ length: 1000 }, (_, n) => n), 199, 5).items).toEqual([995, 996, 997, 998, 999]);
  });

  it("stays on a page that exists when the list shrinks under the player", () => {
    expect(paginate(list, 9, 5).page).toBe(2);
    expect(paginate(list, -3, 5).page).toBe(0);
    expect(paginate([], 4, 5)).toEqual({ items: [], page: 0, pages: 1 });
  });
});
