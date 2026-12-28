import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogController } from "@/lib/dialog/controller";
import type { Dialog, Effect } from "@/lib/dialog/types";
import { type GameEvents, createEmitter } from "@/lib/events";
import { addItem, createState, createStore, hasFlag, itemCount, setFlag } from "@/lib/state";
import { elder, items, t } from "./fixtures";

// Payloads of different events are read by the tests without a type per event.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

type Logged = { event: keyof GameEvents; payload: unknown };

function setup(initial = createState(), dialogs: Record<string, Dialog> = { elder }) {
  const events = createEmitter<GameEvents>();
  const store = createStore(initial);
  const log: Logged[] = [];
  for (const name of ["dialog:open", "dialog:view", "dialog:close", "inventory:open", "inventory:close"] as const) {
    events.on(name, (payload) => log.push({ event: name, payload }));
  }
  const effects: Effect[] = [];
  const active: boolean[] = [];
  const controller = new DialogController({
    store,
    items,
    events,
    loadDialog: (id) => dialogs[id],
    onEffect: (effect) => effects.push(effect),
    onActiveChange: (value) => active.push(value),
  });
  const names = () => log.map((entry) => entry.event);
  const last = (event: keyof GameEvents) => [...log].reverse().find((entry) => entry.event === event)?.payload as Loose;
  return { events, store, controller, log, names, last, effects, active };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("DialogController: a conversation", () => {
  it("opens with the first view and tells the world it is active", () => {
    const { controller, last, active } = setup();
    expect(controller.active).toBe(false);
    expect(controller.start("elder-npc", "elder")).toBe(true);
    expect(controller.active).toBe(true);
    expect(last("dialog:open")).toMatchObject({ npc: "elder-npc", view: { kind: "say", node: "intro" } });
    expect(active).toEqual([true]);
  });

  it("moves through lines and choices on the answers React sends, and closes at the end", () => {
    const { controller, events, last, names, active } = setup();
    controller.start("e", "elder");
    events.emit("dialog:answer", { type: "advance" });
    expect(last("dialog:view").view).toMatchObject({ kind: "choice", node: "menu" });
    events.emit("dialog:answer", { type: "choose", index: 3 });
    expect(names()).toEqual(["dialog:open", "dialog:view", "dialog:close"]);
    expect(last("dialog:close")).toEqual({ npc: "e" });
    expect(controller.active).toBe(false);
    expect(active).toEqual([true, false]);
  });

  it("writes the effects to the shared state and reports each one", () => {
    const { controller, events, store, effects } = setup();
    controller.start("e", "elder");
    events.emit("dialog:answer", { type: "advance" });
    expect(hasFlag(store.get(), "met_elder")).toBe(true);
    expect(effects).toEqual([{ type: "set_flag", flag: "met_elder" }, { type: "add_counter", counter: "talks", amount: 1 }]);
  });

  it("does not start a second conversation, or one that does not exist", () => {
    const { controller, log } = setup();
    expect(controller.start("e", "ghost")).toBe(false);
    expect(console.warn).toHaveBeenCalled();
    expect(controller.start("e", "elder")).toBe(true);
    expect(controller.start("f", "elder")).toBe(false);
    expect(log.filter((entry) => entry.event === "dialog:open")).toHaveLength(1);
  });

  it("ignores answers when nothing is open", () => {
    const { events, log, store } = setup();
    events.emit("dialog:answer", { type: "advance" });
    events.emit("overlay:close", { overlay: "dialog" });
    expect(log).toEqual([]);
    expect(store.get()).toEqual(createState());
  });

  it("ignores a wrong answer for what is on screen, and stays open", () => {
    const { controller, events, names } = setup();
    controller.start("e", "elder");
    events.emit("dialog:answer", { type: "choose", index: 0 });
    events.emit("dialog:answer", { type: "pick", item: "herb" });
    expect(names()).toEqual(["dialog:open"]);
    expect(controller.active).toBe(true);
  });

  it("closes when the player closes the box, keeping what already happened", () => {
    const { controller, events, store, names, active } = setup();
    controller.start("e", "elder");
    events.emit("dialog:answer", { type: "advance" });
    events.emit("overlay:close", { overlay: "dialog" });
    expect(names()).toEqual(["dialog:open", "dialog:view", "dialog:close"]);
    expect(hasFlag(store.get(), "met_elder")).toBe(true);
    expect(controller.active).toBe(false);
    expect(active).toEqual([true, false]);
    // And a new conversation can start.
    expect(controller.start("e", "elder")).toBe(true);
  });

  it("shows nothing and does not pause the world for a dialogue that ends at once", () => {
    const instant: Dialog = {
      id: "instant",
      speaker: t("A"),
      start: "fx",
      nodes: { fx: { type: "effect", effects: [{ type: "set_flag", flag: "seen" }], next: "end" }, end: { type: "end" } },
    };
    const { controller, log, store, active } = setup(createState(), { instant });
    expect(controller.start("n", "instant")).toBe(true);
    expect(log).toEqual([]);
    expect(active).toEqual([]);
    expect(controller.active).toBe(false);
    expect(hasFlag(store.get(), "seen")).toBe(true);
  });
});

describe("DialogController: asking for an item", () => {
  const atAsk = (herbs = 2) => {
    const ctx = setup(addItem(setFlag(createState(), "met_elder"), "herb", herbs));
    ctx.controller.start("e", "elder");
    ctx.events.emit("dialog:answer", { type: "advance" }); // "Back again?" to the menu
    ctx.events.emit("dialog:answer", { type: "choose", index: 1 });
    return ctx;
  };

  it("opens the inventory in pick mode with what the hero carries", () => {
    const { last, names } = atAsk(3);
    expect(names().slice(-2)).toEqual(["dialog:view", "inventory:open"]);
    expect(last("dialog:view").view).toMatchObject({ kind: "request_item", item: "herb" });
    expect(last("inventory:open")).toMatchObject({ mode: "pick", npc: "e", slots: [{ id: "herb", count: 3 }] });
  });

  it("takes the item, closes the inventory and carries on after a right pick", () => {
    const { events, store, last, names, effects } = atAsk(3);
    events.emit("dialog:answer", { type: "pick", item: "herb" });
    expect(names().slice(-2)).toEqual(["inventory:close", "dialog:view"]);
    expect(last("dialog:view").view).toMatchObject({ kind: "say", node: "thanks" });
    expect(itemCount(store.get(), "herb")).toBe(1);
    expect(itemCount(store.get(), "coin")).toBe(3);
    expect(effects.map((effect) => effect.type)).toContain("heal");
  });

  it("goes on after a wrong pick and after cancelling from the answer or from closing the inventory", () => {
    let ctx = atAsk(2);
    ctx.store.set(addItem(ctx.store.get(), "coin", 1));
    ctx.events.emit("dialog:answer", { type: "pick", item: "coin" });
    expect(ctx.last("dialog:view").view).toMatchObject({ node: "wrong" });

    ctx = atAsk(2);
    ctx.events.emit("dialog:answer", { type: "cancel" });
    expect(ctx.last("dialog:view").view).toMatchObject({ node: "cancel" });

    ctx = atAsk(2);
    ctx.events.emit("overlay:close", { overlay: "inventory" });
    expect(ctx.last("dialog:view").view).toMatchObject({ node: "cancel" });
    expect(ctx.names().filter((name) => name === "inventory:close")).toHaveLength(1);
  });

  it("closes the inventory too when the whole dialogue is closed while it is open", () => {
    const { events, names, controller } = atAsk(2);
    events.emit("overlay:close", { overlay: "dialog" });
    expect(names().slice(-2)).toEqual(["inventory:close", "dialog:close"]);
    expect(controller.active).toBe(false);
  });

  it("refuses a pick of something the hero does not have", () => {
    const { events, names } = atAsk(2);
    const before = names().length;
    events.emit("dialog:answer", { type: "pick", item: "coin" });
    expect(names()).toHaveLength(before);
  });
});

describe("DialogController: the inventory on its own", () => {
  it("opens read-only and closes", () => {
    const { controller, events, names, last, active } = setup(addItem(createState(), "herb", 2));
    expect(controller.openInventory()).toBe(true);
    expect(last("inventory:open")).toMatchObject({ mode: "browse", slots: [{ id: "herb", count: 2 }] });
    expect(controller.active).toBe(true);
    expect(controller.openInventory()).toBe(false);
    expect(controller.start("e", "elder")).toBe(false);

    events.emit("overlay:close", { overlay: "inventory" });
    expect(names()).toEqual(["inventory:open", "inventory:close"]);
    expect(controller.active).toBe(false);
    expect(active).toEqual([true, false]);
  });

  it("does not open over a conversation", () => {
    const { controller } = setup();
    controller.start("e", "elder");
    expect(controller.openInventory()).toBe(false);
  });

  it("ignores answers while only looking", () => {
    const { controller, events, names } = setup();
    controller.openInventory();
    events.emit("dialog:answer", { type: "pick", item: "herb" });
    expect(names()).toEqual(["inventory:open"]);
  });
});

describe("DialogController: broken data and teardown", () => {
  const spinning: Dialog = {
    id: "spin",
    speaker: t("A"),
    start: "s",
    nodes: {
      s: { type: "say", text: t("go"), next: "a" },
      a: { type: "branch", cases: [{ if: { not: { flag: "never" } }, next: "b" }], else: "b" },
      b: { type: "effect", effects: [{ type: "add_counter", counter: "n", amount: 1 }], next: "a" },
    },
  };

  it("closes a dialogue that loops on its way instead of leaving the player stuck", () => {
    const { controller, events, names } = setup(createState(), { spin: spinning });
    controller.start("n", "spin");
    events.emit("dialog:answer", { type: "advance" });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/loops through branches/));
    expect(names()).toEqual(["dialog:open", "dialog:close"]);
    expect(controller.active).toBe(false);
  });

  it("does not open a dialogue that loops at the start", () => {
    const { controller, log } = setup(createState(), { spin: { ...spinning, start: "a" } });
    expect(controller.start("n", "spin")).toBe(false);
    expect(log).toEqual([]);
    expect(controller.active).toBe(false);
  });

  it("stops listening when disposed", () => {
    const { controller, events, names } = setup();
    controller.start("e", "elder");
    controller.dispose();
    events.emit("dialog:answer", { type: "advance" });
    expect(names()).toEqual(["dialog:open"]);
    expect(controller.active).toBe(false);
  });
});
