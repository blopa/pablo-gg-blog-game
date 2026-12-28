import { describe, expect, it } from "vitest";
import type { Quest } from "@/lib/quests";
import {
  EMPTY_SLOTS,
  acceptEffects,
  assignQuests,
  boardPlace,
  giverPlace,
  isAssignable,
  offeredAt,
  pinFlag,
  pinsFromState,
  slotRegions,
} from "@/lib/quests/assign";
import { generateQuests } from "@/lib/quests/generate";
import { applyEffects, questFlag } from "@/lib/dialog/logic";
import { createState, setFlag } from "@/lib/state";
import { handQuest, indexOf, items, posts, slots, summary, templates } from "./fixtures";

const blog = (extra: ReturnType<typeof posts> = []) => [...posts("coding", 30), ...posts("general", 10), ...extra];
const make = (summaries: ReturnType<typeof posts>, featured: Record<string, Quest> = {}) =>
  generateQuests({ index: indexOf(summaries), featured, templates, items, regions: slotRegions(slots), starterRegion: "general", lang: "en" });
const assign = (quests: Quest[], extra: object = {}) => assignQuests({ quests, slots, giverShare: 0.4, ...extra });

describe("assignQuests", () => {
  it("gives every assignable quest a place in its own region: a giver of the region, or its board", () => {
    const quests = make(blog()).quests;
    const { placeOf, unreachable } = assign(quests);
    expect(unreachable).toEqual([]);
    for (const quest of quests) {
      const place = placeOf[quest.id];
      const allowed = quest.region === "coding" ? [giverPlace("mira"), giverPlace("otto"), boardPlace("dev_board")] : [boardPlace("home_board")];
      expect(allowed, quest.id).toContain(place);
    }
  });

  it("shares quests between givers and the board by giverShare, in proportion to their slots, and spreads them", () => {
    const coding = make(posts("coding", 400)).quests;
    const { pool } = assign(coding);
    const total = coding.length;
    const toGivers = (pool[giverPlace("mira")].length + pool[giverPlace("otto")].length) / total;
    expect(toGivers).toBeGreaterThan(0.3);
    expect(toGivers).toBeLessThan(0.5);
    // otto has 3 slots, mira 2: otto holds more.
    expect(pool[giverPlace("otto")].length).toBeGreaterThan(pool[giverPlace("mira")].length);
    expect(pool[boardPlace("dev_board")].length).toBeGreaterThan(total * 0.5);
    expect(assign(coding, { giverShare: 0 }).pool[giverPlace("mira")]).toEqual([]);
    expect(assign(coding, { giverShare: 1 }).pool[boardPlace("dev_board")]).toEqual([]);
  });

  it("puts every quest on the board of its region when the region has no giver", () => {
    const only: typeof slots = { ...slots, givers: [] };
    const { placeOf } = assignQuests({ quests: make(posts("coding", 20)).quests, slots: only, giverShare: 1 });
    expect(new Set(Object.values(placeOf))).toEqual(new Set([boardPlace("dev_board")]));
  });

  it("sends a quest of a region with no place to the start region, and reports one that has nowhere at all", () => {
    const quests = make(posts("games", 5)).quests;
    expect(new Set(Object.values(assign(quests).placeOf))).toEqual(new Set([boardPlace("home_board")]));
    const nowhere = assignQuests({ quests, slots: EMPTY_SLOTS, giverShare: 0.4 });
    expect(nowhere.placeOf).toEqual({});
    expect(nowhere.unreachable).toHaveLength(5);
  });

  it("lets a hand-written quest claim the giver it names", () => {
    const featured = { mine: handQuest("mine", { post: "coding/coding-1", giver: "otto" }), other: handQuest("other", { giver: "bell" }) };
    const { quests } = make(blog(), featured);
    const { placeOf, pool } = assign(quests);
    expect(placeOf.mine).toBe(giverPlace("otto"));
    expect(placeOf.other).toBe(giverPlace("bell"));
    expect(pool[giverPlace("otto")]).toContain("mine");
  });

  it("leaves scripted quests (no post, giver or region) to the dialogues that start them", () => {
    expect(isAssignable(handQuest("scripted"))).toBe(false);
    expect(isAssignable(handQuest("a", { post: "a/b" }))).toBe(true);
    expect(isAssignable(handQuest("a", { giver: "x" }))).toBe(true);
    expect(isAssignable(handQuest("a", { region: "coding" }))).toBe(true);
    expect(assign([handQuest("scripted")]).placeOf).toEqual({});
  });

  it("gives the town crier the quest of the newest post, and only the crier", () => {
    const list = blog([summary("coding", "fresh", { date: "2030-01-01" })]);
    const generated = make(list);
    expect(generated.newest).toBe("post.coding.fresh");
    const { placeOf, pool } = assign(generated.quests, { crierQuest: generated.newest });
    expect(placeOf["post.coding.fresh"]).toBe(giverPlace("bell"));
    expect(pool[giverPlace("bell")]).toEqual(["post.coding.fresh"]);
    // Nobody else is sent to the crier, whatever the region.
    expect(Object.entries(placeOf).filter(([, place]) => place === giverPlace("bell"))).toHaveLength(1);
  });

  it("keeps a quest where it was accepted, even when the hash would put it elsewhere", () => {
    const quests = make(blog()).quests;
    const base = assign(quests);
    const quest = quests.find((entry) => entry.region === "coding" && base.placeOf[entry.id] === boardPlace("dev_board"))!;
    const pinned = assign(quests, { pins: { [quest.id]: giverPlace("mira") } });
    expect(pinned.placeOf[quest.id]).toBe(giverPlace("mira"));
    // A pin to a place the map no longer has is ignored.
    expect(assign(quests, { pins: { [quest.id]: giverPlace("gone") } }).placeOf[quest.id]).toBe(base.placeOf[quest.id]);
  });
});

describe("publishing a post", () => {
  const before = make(blog());
  const published = make(blog([summary("coding", "published-today", { date: "2030-05-05" }), summary("general", "published-too", { date: "2030-05-06" })]));

  it("moves no existing quest: every quest already there keeps its giver or board, started or not", () => {
    const one = assign(before.quests);
    const two = assign(published.quests);
    expect(Object.keys(two.placeOf)).toHaveLength(Object.keys(one.placeOf).length + 2);
    for (const [id, place] of Object.entries(one.placeOf)) expect(two.placeOf[id], id).toBe(place);
  });

  it("keeps the order a place offers its quests in, with the new post slotted in by its hash and not put first", () => {
    const one = assign(before.quests).pool;
    const two = assign(published.quests).pool;
    for (const place of Object.keys(one)) expect(two[place].filter((id) => one[place].includes(id)), place).toEqual(one[place]);
  });

  it("never takes a started quest away from the giver that offered it, even when the crier moves to the newer post", () => {
    // The player started whatever the crier held (the newest post at the time) and two others.
    const crierBefore = before.newest!;
    const one = assign(before.quests, { crierQuest: crierBefore });
    const state = [crierBefore, ...before.quests.filter((q) => one.placeOf[q.id] === giverPlace("mira")).slice(0, 1).map((q) => q.id)].reduce(
      (now, id) => applyEffects(now, acceptEffects(id, one.placeOf[id]), { items }).state,
      createState(),
    );
    const startedIds = Object.keys(pinsFromState(state));
    expect(startedIds.length).toBe(2);

    const two = assign(published.quests, { crierQuest: published.newest, pins: pinsFromState(state) });
    expect(published.newest).not.toBe(crierBefore);
    for (const id of startedIds) expect(two.placeOf[id], id).toBe(one.placeOf[id]);
    // The new news is the crier's, and the crier still offers the quest the player started.
    expect(two.placeOf[published.newest!]).toBe(giverPlace("bell"));
    expect(offeredAt(two, giverPlace("bell"), state, published.catalog, 1, false)).toEqual([crierBefore, published.newest]);
    // A giver that counts started quests against its slots would have no room for it.
    expect(offeredAt(two, giverPlace("bell"), state, published.catalog, 1)).toEqual([crierBefore]);
  });

  it("only moves a quest that was never started when it stops being the newest post: back to where its hash puts it", () => {
    const one = assign(before.quests, { crierQuest: before.newest });
    const two = assign(published.quests, { crierQuest: published.newest });
    const moved = Object.keys(one.placeOf).filter((id) => two.placeOf[id] !== one.placeOf[id]);
    expect(moved).toEqual([before.newest]);
    expect(one.placeOf[before.newest!]).toBe(giverPlace("bell"));
  });
});

describe("offeredAt", () => {
  const generated = make(blog());
  const assignment = assign(generated.quests);
  const mira = giverPlace("mira");
  const pool = assignment.pool[mira];

  it("has plenty of quests for mira to hold", () => {
    expect(pool.length).toBeGreaterThan(3);
  });

  it("offers a giver as many quests as it has slots, the first of the pool", () => {
    expect(offeredAt(assignment, mira, createState(), generated.catalog, 2)).toEqual(pool.slice(0, 2));
  });

  it("keeps a started quest on offer and counts it against the slots", () => {
    const state = setFlag(createState(), questFlag(pool[3], "started"));
    expect(offeredAt(assignment, mira, state, generated.catalog, 2)).toEqual([pool[3], pool[0]]);
  });

  it("frees the slot of a finished quest for the next one in the pool", () => {
    const state = setFlag(setFlag(createState(), questFlag(pool[0], "started")), questFlag(pool[0], "done"));
    expect(offeredAt(assignment, mira, state, generated.catalog, 2)).toEqual([pool[1], pool[2]]);
  });

  it("offers the quests that name the giver before the rest", () => {
    const { quests, catalog } = make(blog(), { mine: handQuest("mine", { post: "coding/coding-5", giver: "mira" }) });
    const result = assign(quests);
    expect(offeredAt(result, mira, createState(), catalog, 2)[0]).toBe("mine");
  });

  it("lists everything on a board that is not done", () => {
    const board = boardPlace("dev_board");
    const all = assignment.pool[board];
    const state = setFlag(createState(), questFlag(all[0], "done"));
    expect(offeredAt(assignment, board, state, generated.catalog)).toEqual(all.slice(1));
    expect(offeredAt(assignment, "nowhere", state, generated.catalog)).toEqual([]);
  });
});

describe("pins", () => {
  it("are flags, so a save keeps them: accepting starts the quest and remembers the place", () => {
    const effects = acceptEffects("post.coding.x", giverPlace("mira"));
    expect(effects).toEqual([{ type: "start_quest", quest: "post.coding.x" }, { type: "set_flag", flag: "quest_at.npc:mira.post.coding.x" }]);
    expect(pinFlag(boardPlace("b"), "q")).toBe("quest_at.board:b.q");
    const state = applyEffects(createState(), effects, { items }).state;
    expect(pinsFromState(state)).toEqual({ "post.coding.x": "npc:mira" });
  });

  it("do not look like quest flags, whatever the giver is called", () => {
    // A giver called "done" must not make the pin flag read as "quest ... done".
    expect(pinFlag(giverPlace("done"), "q")).not.toMatch(/^quest\.(.+)\.(started|done)$/);
    expect(pinsFromState(setFlag(createState(), "quest_at.npc:done.q"))).toEqual({ q: "npc:done" });
  });

  it("ignore other flags and broken ones", () => {
    expect(pinsFromState(setFlag(setFlag(createState(), "quest_at.broken"), "met_elder"))).toEqual({});
  });
});
