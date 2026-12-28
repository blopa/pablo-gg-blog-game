import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogController } from "@/lib/dialog/controller";
import { advance, startDialog } from "@/lib/dialog/engine";
import type { Dialog } from "@/lib/dialog/types";
import { validateDialog } from "@/lib/dialog/validate";
import { type GameEvents, createEmitter } from "@/lib/events";
import type { QuestCatalog } from "@/lib/quests";
import { addItem, createState, createStore, hasFlag, itemCount } from "@/lib/state";
import { items, t } from "./fixtures";

// A script is a dialogue with no speaker whose nodes only branch and apply effects: it runs from start to
// end at once and shows nothing. Signs, triggers, chests and the menus all run them, through the same engine.

const script: Dialog = {
  id: "zone",
  start: "go",
  nodes: {
    go: { type: "branch", cases: [{ if: { flag: "seen" }, next: "end" }], else: "act" },
    act: { type: "effect", effects: [{ type: "set_flag", flag: "seen" }, { type: "give_item", item: "coin", count: 3 }], next: "end" },
    end: { type: "end" },
  },
};

const quests: QuestCatalog = { find: { id: "find", title: t("Find"), description: t("Find it"), reward: [{ type: "give_item", item: "herb" }] } };

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("scripts in the engine", () => {
  it("runs from start to end in one call, applying its effects, with nothing to show", () => {
    const result = startDialog(script, createState(), { items });
    expect(result.session.view).toEqual({ kind: "end" });
    expect(hasFlag(result.state, "seen")).toBe(true);
    expect(itemCount(result.state, "coin")).toBe(3);
    expect(result.effects.map((effect) => effect.type)).toEqual(["set_flag", "give_item"]);
  });

  it("branches on the state, so a script that already ran does nothing", () => {
    const first = startDialog(script, createState(), { items });
    const again = startDialog(script, first.state, { items });
    expect(itemCount(again.state, "coin")).toBe(3);
    expect(again.effects).toEqual([]);
  });

  it("follows a named condition in a branch", () => {
    const named: Dialog = { id: "n", start: "b", nodes: { b: { type: "branch", cases: [{ if: { ref: "met" }, next: "yes" }], else: "end" }, yes: { type: "effect", effects: [{ type: "set_flag", flag: "ok" }], next: "end" }, end: { type: "end" } } };
    const ctx = { items, conditions: { met: { flag: "met" } } };
    expect(hasFlag(startDialog(named, createState(), ctx).state, "ok")).toBe(false);
    expect(hasFlag(startDialog(named, { ...createState(), flags: { met: true } }, ctx).state, "ok")).toBe(true);
  });

  it("refuses to show a line nobody says", () => {
    const talking: Dialog = { id: "t", start: "hi", nodes: { hi: { type: "say", text: t("Hello"), next: "end" }, end: { type: "end" } } };
    expect(() => startDialog(talking, createState(), { items })).toThrow(/shows a line with nobody saying it/);
  });

  it("lets a line of a script name its own speaker, which is how a sign talks", () => {
    const sign: Dialog = { id: "s", start: "hi", nodes: { hi: { type: "say", speaker: t("Sign"), text: t("Beware"), next: "end" }, end: { type: "end" } } };
    const result = startDialog(sign, createState(), { items });
    expect(result.session.view).toMatchObject({ kind: "say", speaker: t("Sign") });
    expect(advance(result.session, result.state, { items }).session.view.kind).toBe("end");
  });

  it("gives a quest's reward when a dialogue completes it", () => {
    const finish: Dialog = { id: "f", start: "e", nodes: { e: { type: "effect", effects: [{ type: "complete_quest", quest: "find" }], next: "end" }, end: { type: "end" } } };
    const result = startDialog(finish, createState(), { items, quests });
    expect(itemCount(result.state, "herb")).toBe(1);
    expect(result.effects.map((effect) => effect.type)).toEqual(["complete_quest", "give_item"]);
  });
});

describe("scripts through the controller", () => {
  function setup(dialogs: Record<string, Dialog>, initial = createState()) {
    const events = createEmitter<GameEvents>();
    const store = createStore(initial);
    const opened: string[] = [];
    const effects: string[] = [];
    events.on("dialog:open", () => opened.push("open"));
    const controller = new DialogController({ store, items, quests, conditions: { met: { flag: "met" } }, events, loadDialog: (id) => dialogs[id], onEffect: (effect) => effects.push(effect.type) });
    return { controller, store, opened, effects };
  }

  it("runs a script without opening anything, and does not stay active", () => {
    const { controller, store, opened, effects } = setup({ zone: script });
    expect(controller.start("trigger_4", "zone")).toBe(true);
    expect(opened).toEqual([]);
    expect(controller.active).toBe(false);
    expect(itemCount(store.get(), "coin")).toBe(3);
    expect(effects).toEqual(["set_flag", "give_item"]);
  });

  it("applies effects from outside a conversation (a pickup, an enemy's defeat) with the same rules, quest rewards included", () => {
    const { controller, store, effects } = setup({});
    controller.apply([{ type: "give_item", item: "coin" }, { type: "complete_quest", quest: "find" }]);
    expect(itemCount(store.get(), "coin")).toBe(1);
    expect(itemCount(store.get(), "herb")).toBe(1);
    expect(effects).toEqual(["give_item", "complete_quest", "give_item"]);
  });

  it("does nothing for no effects", () => {
    const { controller, store, effects } = setup({});
    const before = store.get();
    controller.apply([]);
    expect(store.get()).toBe(before);
    expect(effects).toEqual([]);
  });

  it("applies the effects of a dialogue to the state the store holds now", () => {
    const { controller, store } = setup({ zone: script }, addItem(createState(), "coin", 4));
    controller.start("t", "zone");
    expect(itemCount(store.get(), "coin")).toBe(7);
  });
});

describe("validating scripts", () => {
  const check = (raw: unknown, refs = {}) => validateDialog(raw, "zone", items, "dialogs/zone.json", undefined, refs);

  it("accepts a dialogue with no speaker whose nodes only branch and apply effects", () => {
    expect(check(script).errors).toEqual([]);
    expect(check(script).dialog?.speaker).toBeUndefined();
  });

  it("refuses a line with no speaker, naming the node", () => {
    const talking = { id: "zone", start: "hi", nodes: { hi: { type: "say", text: t("x"), next: "end" }, end: { type: "end" } } };
    expect(check(talking).errors).toEqual(['dialogs/zone.json: node "hi": nobody says this: give the dialogue a speaker, or this node its own (a script with no speaker can only branch and apply effects)']);
    const own = { id: "zone", start: "hi", nodes: { hi: { type: "say", speaker: t("Sign"), text: t("x"), next: "end" }, end: { type: "end" } } };
    expect(check(own).errors).toEqual([]);
  });

  it("checks quests named by effects, and named conditions, when it knows them", () => {
    const withEffect = { ...script, nodes: { ...script.nodes, act: { type: "effect", effects: [{ type: "start_quest", quest: "ghost" }], next: "end" } } };
    expect(check(withEffect, { quests: new Set(["find"]) }).errors).toEqual(['dialogs/zone.json: node "act" effect 1: start_quest names the quest "ghost", which content/quests does not have']);
    const withRef = { ...script, nodes: { ...script.nodes, go: { type: "branch", cases: [{ if: { ref: "nope" }, next: "end" }], else: "act" } } };
    expect(check(withRef, { conditions: new Set(["met"]) }).errors).toEqual(['dialogs/zone.json: node "go" case 1 if: ref points to the condition "nope", which conditions.json does not have']);
  });

  it("does not check quest ids when it does not know them (a test of one file)", () => {
    const withEffect = { ...script, nodes: { ...script.nodes, act: { type: "effect", effects: [{ type: "start_quest", quest: "ghost" }], next: "end" } } };
    expect(check(withEffect).errors).toEqual([]);
  });
});
