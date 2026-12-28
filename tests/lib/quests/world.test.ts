import { describe, expect, it } from "vitest";
import { questFlag } from "@/lib/dialog/logic";
import { boardPlace, giverPlace, pinFlag } from "@/lib/quests/assign";
import { buildQuestWorld, placeRegion } from "@/lib/quests/world";
import { addCounter, createState, setFlag } from "@/lib/state";
import { handQuest, indexOf, items, posts, slots, summary, templates } from "./fixtures";

const world = (extra: object = {}) =>
  buildQuestWorld({ featured: {}, templates, items, slots, index: indexOf([...posts("coding", 30), ...posts("general", 6)]), lang: "en", ...extra });

describe("buildQuestWorld", () => {
  it("builds a catalog of every post's quest plus the hand-written ones, the one the journal and the effects read", () => {
    const featured = { mine: handQuest("mine", { post: "coding/coding-1" }), scripted: handQuest("scripted") };
    const built = world({ featured });
    expect(Object.keys(built.catalog)).toHaveLength(2 + 35);
    expect(built.catalog.scripted).toEqual(featured.scripted);
    expect(built.catalog["post.coding.coding-1"]).toBeUndefined();
    expect(built.catalog.mine.reward).toEqual([{ type: "unlock_post", post: "coding/coding-1" }, { type: "open_book", post: "coding/coding-1" }]);
  });

  it("has the same quests, in the same places, every time it is built", () => {
    const one = world();
    const two = world();
    expect(two.quests).toEqual(one.quests);
    expect(two.assignment(createState()).placeOf).toEqual(one.assignment(createState()).placeOf);
  });

  it("only has the hand-written quests when the blog could not be read", () => {
    const offline = world({ index: null, featured: { mine: handQuest("mine", { post: "coding/x" }) } });
    expect(Object.keys(offline.catalog)).toEqual(["mine"]);
    expect(offline.newest).toBeNull();
    expect(offline.warnings).toEqual([]);
  });

  it("lists what each place offers a save, a giver as many as it has slots", () => {
    const built = world();
    const state = createState();
    for (const npc of ["mira", "otto"]) expect(built.offered(giverPlace(npc), state).length).toBeLessThanOrEqual(npc === "mira" ? 2 : 3);
    expect(built.offered(giverPlace("mira"), state)).toHaveLength(2);
    expect(built.offered(boardPlace("dev_board"), state).length).toBeGreaterThan(5);
    expect(built.offered("npc:nobody", state)).toEqual([]);
  });

  it("gives the crier the newest post's quest, plus whatever you started with them", () => {
    const built = world();
    expect(built.offered(giverPlace("bell"), createState())).toEqual([built.newest]);
  });

  it("tells where a quest stands: offered where something offers it, locked where nothing does, active, done", () => {
    const built = world();
    const state = createState();
    const [first] = built.offered(giverPlace("otto"), state);
    expect(built.placeOf(first, state)).toBe(giverPlace("otto"));
    expect(built.progress(first, state)?.status).toBe("offered");

    const hidden = built.assignment(state).pool[giverPlace("otto")].find((id) => !built.offered(giverPlace("otto"), state).includes(id))!;
    expect(built.progress(hidden, state)?.status).toBe("locked");

    const started = setFlag(state, questFlag(first, "started"));
    expect(built.progress(first, started)?.status).toBe("active");
    expect(built.progress(first, setFlag(started, questFlag(first, "done")))?.status).toBe("done");
    expect(built.progress("post.coding.gone", state)).toBeUndefined();
  });

  it("follows a quest to where it was accepted", () => {
    const built = world();
    const state = createState();
    const onBoard = built.offered(boardPlace("dev_board"), state)[0];
    const accepted = setFlag(setFlag(state, questFlag(onBoard, "started")), pinFlag(giverPlace("mira"), onBoard));
    expect(built.placeOf(onBoard, accepted)).toBe(giverPlace("mira"));
    expect(built.offered(giverPlace("mira"), accepted)).toContain(onBoard);
    expect(built.offered(boardPlace("dev_board"), accepted)).not.toContain(onBoard);
  });

  it("reads the goals through the named conditions it was given", () => {
    const named = world({
      featured: { mine: handQuest("mine", { post: "coding/coding-1", objectives: [{ text: { en: "x", "pt-br": "x" }, done: { ref: "enough" } }] }) },
      conditions: { enough: { counter: "kills", atLeast: 2 } },
    });
    const state = setFlag(createState(), questFlag("mine", "started"));
    expect(named.progress("mine", state)?.ready).toBe(false);
    expect(named.progress("mine", addCounter(state, "kills", 2))?.ready).toBe(true);
  });

  it("reports the categories that have no region", () => {
    const built = world({ index: indexOf([summary("tips", "a"), summary("coding", "b")]) });
    expect(built.warnings).toEqual(['quests: no region in any map for "tips" (1 quest): they go to the "general" region']);
  });
});

describe("placeRegion", () => {
  const area = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  const regions = [
    { id: 1, rect: area(0, 0, 100, 100), region: "coding" },
    { id: 2, rect: area(0, 0, 40, 40), region: "games" },
  ] as never;
  const contract = (info: { region?: string } = {}) => ({ regions, info });

  it("takes the object's own region first", () => {
    expect(placeRegion({ x: 10, y: 10, region: "tips" }, contract({ region: "general" }))).toBe("tips");
  });

  it("then the Region rectangle it stands in, the smallest when they overlap", () => {
    expect(placeRegion({ x: 10, y: 10 }, contract({ region: "general" }))).toBe("games");
    expect(placeRegion({ x: 60, y: 60 }, contract({ region: "general" }))).toBe("coding");
  });

  it("then the map's region, and nothing when there is none", () => {
    expect(placeRegion({ x: 500, y: 500 }, contract({ region: "general" }))).toBe("general");
    expect(placeRegion({ x: 500, y: 500 }, contract())).toBeUndefined();
    expect(placeRegion({ x: 5, y: 5, region: "" }, { regions: [], info: {} })).toBeUndefined();
  });
});
