import { describe, expect, it } from "vitest";
import {
  DialogError,
  type DialogView,
  MAX_SILENT_STEPS,
  advance,
  cancelPick,
  choose,
  isFinished,
  pickItem,
  startDialog,
} from "@/lib/dialog/engine";
import type { Dialog } from "@/lib/dialog/types";
import { addCounter, addItem, createState, hasFlag, itemCount, setFlag, getCounter, type GameState } from "@/lib/state";
import { unlockedPostIds } from "@/lib/post-ids";
import { elder, items, t } from "./fixtures";

const ctx = { items };
/** Starts the elder's dialogue for a hero who has met him, and reads past "Back again?" to the menu. */
const toMenu = (state: GameState = setFlag(createState(), "met_elder")) => {
  const start = startDialog(elder, state, ctx);
  return advance(start.session, start.state, ctx);
};
const say = (view: DialogView) => {
  if (view.kind !== "say") throw new Error(`expected a say, got ${view.kind}`);
  return view;
};
const choice = (view: DialogView) => {
  if (view.kind !== "choice") throw new Error(`expected a choice, got ${view.kind}`);
  return view;
};

describe("say", () => {
  it("shows a line with the dialogue's speaker and moves on to the next node", () => {
    let result = startDialog(elder, createState(), ctx);
    expect(say(result.session.view)).toMatchObject({ node: "intro", text: t("Hello."), speaker: t("Elder"), expression: "chat" });

    result = advance(result.session, result.state, ctx);
    expect(choice(result.session.view).node).toBe("menu");
  });

  it("lets a line name its own speaker", () => {
    const state = setFlag(setFlag(createState(), "met_elder"), "elder.done");
    const result = startDialog(elder, state, ctx);
    expect(say(result.session.view).speaker).toEqual(t("Grateful elder"));
  });

  it("goes from one line straight to the next", () => {
    const chain: Dialog = {
      id: "chain",
      speaker: t("A"),
      start: "a",
      nodes: { a: { type: "say", text: t("one"), next: "b" }, b: { type: "say", text: t("two"), next: "c" }, c: { type: "end" } },
    };
    let result = startDialog(chain, createState(), ctx);
    expect(say(result.session.view).text).toEqual(t("one"));
    result = advance(result.session, result.state, ctx);
    expect(say(result.session.view).text).toEqual(t("two"));
    result = advance(result.session, result.state, ctx);
    expect(isFinished(result.session)).toBe(true);
  });
});

describe("branch and conditions", () => {
  it("starts where the state says", () => {
    expect(say(startDialog(elder, createState(), ctx).session.view).node).toBe("intro");
    expect(say(startDialog(elder, setFlag(createState(), "met_elder"), ctx).session.view).node).toBe("back");
    expect(say(startDialog(elder, setFlag(createState(), "elder.done"), ctx).session.view).node).toBe("thanks_again");
  });

  it("takes the first case that holds, in order", () => {
    // Both flags set: "elder.done" is the first case.
    const state = setFlag(setFlag(createState(), "met_elder"), "elder.done");
    expect(say(startDialog(elder, state, ctx).session.view).node).toBe("thanks_again");
  });

  const conditionDialog = (condition: object): Dialog => ({
    id: "c",
    speaker: t("A"),
    start: "b",
    nodes: {
      b: { type: "branch", cases: [{ if: condition as never, next: "yes" }], else: "no" },
      yes: { type: "say", text: t("yes"), next: "end" },
      no: { type: "say", text: t("no"), next: "end" },
      end: { type: "end" },
    },
  });
  const answer = (condition: object, state: GameState) => say(startDialog(conditionDialog(condition), state, ctx).session.view).text.en;

  it("tests flags, items with a default and an explicit amount, and counters in every way", () => {
    let state = createState();
    expect(answer({ flag: "f" }, state)).toBe("no");
    expect(answer({ flag: "f" }, setFlag(state, "f"))).toBe("yes");

    expect(answer({ item: "herb" }, state)).toBe("no");
    state = addItem(state, "herb", 2);
    expect(answer({ item: "herb" }, state)).toBe("yes");
    expect(answer({ item: "herb", atLeast: 3 }, state)).toBe("no");
    expect(answer({ item: "herb", atLeast: 2 }, state)).toBe("yes");

    state = addCounter(createState(), "n", 3);
    expect(answer({ counter: "n", atLeast: 3 }, state)).toBe("yes");
    expect(answer({ counter: "n", atLeast: 4 }, state)).toBe("no");
    expect(answer({ counter: "n", atMost: 3 }, state)).toBe("yes");
    expect(answer({ counter: "n", atMost: 2 }, state)).toBe("no");
    expect(answer({ counter: "n", equals: 3 }, state)).toBe("yes");
    expect(answer({ counter: "n", equals: 2 }, state)).toBe("no");
    expect(answer({ counter: "n", atLeast: 2, atMost: 4 }, state)).toBe("yes");
    expect(answer({ counter: "n", atLeast: 2, atMost: 2 }, state)).toBe("no");
    expect(answer({ counter: "missing", equals: 0 }, createState())).toBe("yes");
  });

  it("combines with and, or and not, nested", () => {
    const state = setFlag(createState(), "a");
    expect(answer({ and: [{ flag: "a" }, { not: { flag: "b" } }] }, state)).toBe("yes");
    expect(answer({ and: [{ flag: "a" }, { flag: "b" }] }, state)).toBe("no");
    expect(answer({ or: [{ flag: "b" }, { flag: "a" }] }, state)).toBe("yes");
    expect(answer({ or: [{ flag: "b" }, { flag: "c" }] }, state)).toBe("no");
    expect(answer({ not: { or: [{ flag: "b" }, { flag: "c" }] } }, state)).toBe("yes");
    expect(answer({ not: { not: { flag: "a" } } }, state)).toBe("yes");
  });
});

describe("choice", () => {
  const atMenu = toMenu;

  it("hides an option whose condition fails and shows one marked ifFalse: disable greyed out", () => {
    const view = choice(atMenu().session.view);
    // met_elder is set, so "Secret" is shown only when counters or coins allow: it is hidden here.
    expect(view.options.map((option) => [option.index, option.text.en, option.enabled])).toEqual([
      [0, "Who are you?", true],
      [1, "I have an herb", false],
      [3, "Bye", true],
    ]);
  });

  it("enables the option once its condition holds, and keeps the original indexes", () => {
    const view = choice(atMenu(addItem(setFlag(createState(), "met_elder"), "herb", 1)).session.view);
    expect(view.options.find((option) => option.index === 1)?.enabled).toBe(true);
    const secret = choice(atMenu(addCounter(setFlag(createState(), "met_elder"), "talks", 5)).session.view);
    expect(secret.options.map((option) => option.index)).toEqual([0, 1, 2, 3]);
  });

  it("follows the option picked", () => {
    const start = atMenu();
    const result = choose(start.session, 0, start.state, ctx);
    expect(say(result.session.view).node).toBe("who");
    const back = advance(result.session, result.state, ctx);
    expect(choice(back.session.view).node).toBe("menu");
  });

  it("refuses an option that is hidden, disabled, or does not exist", () => {
    const start = atMenu();
    for (const index of [1, 2, 9, -1]) {
      expect(() => choose(start.session, index, start.state, ctx), `option ${index}`).toThrow(DialogError);
    }
    expect(() => choose(start.session, 1, start.state, ctx)).toThrow(/not available/);
    try {
      choose(start.session, 9, start.state, ctx);
    } catch (error) {
      expect((error as DialogError).recoverable).toBe(true);
    }
  });

  it("refuses to advance a choice or to choose on a line", () => {
    const start = atMenu();
    expect(() => advance(start.session, start.state, ctx)).toThrow(/is a choice, not a say/);
    const line = startDialog(elder, createState(), ctx);
    expect(() => choose(line.session, 0, line.state, ctx)).toThrow(/is a say, not a choice/);
  });

  it("fails loudly when no option can be picked at all", () => {
    const stuck: Dialog = {
      id: "stuck",
      speaker: t("A"),
      start: "c",
      nodes: {
        c: { type: "choice", text: t("?"), options: [{ text: t("a"), if: { flag: "x" }, next: "e" }, { text: t("b"), if: { flag: "y" }, ifFalse: "hide", next: "e" }] },
        e: { type: "end" },
      },
    };
    expect(() => startDialog(stuck, createState(), ctx)).toThrow(/no option the player can pick/);
  });
});

describe("effects", () => {
  it("hands pass_time to the game and changes nothing itself: the clock is the scene's", () => {
    const effect = { type: "pass_time", hours: 2 };
    const state = createState();
    const result = run([effect], state);
    expect(result.effects).toEqual([effect]);
    expect(result.state).toEqual(state);
  });

  const run = (effects: object[], state: GameState = createState()) => {
    const dialog: Dialog = {
      id: "fx",
      speaker: t("A"),
      start: "fx",
      nodes: { fx: { type: "effect", effects: effects as never, next: "s" }, s: { type: "say", text: t("after"), next: "e" }, e: { type: "end" } },
    };
    return startDialog(dialog, state, ctx);
  };

  it("sets and clears flags", () => {
    let result = run([{ type: "set_flag", flag: "a" }, { type: "set_flag", flag: "b", value: true }]);
    expect(hasFlag(result.state, "a") && hasFlag(result.state, "b")).toBe(true);
    result = run([{ type: "set_flag", flag: "a", value: false }], result.state);
    expect(hasFlag(result.state, "a")).toBe(false);
    expect(hasFlag(result.state, "b")).toBe(true);
  });

  it("adds and removes counters", () => {
    let result = run([{ type: "add_counter", counter: "n", amount: 5 }, { type: "add_counter", counter: "n", amount: -2 }]);
    expect(getCounter(result.state, "n")).toBe(3);
    result = run([{ type: "add_counter", counter: "n", amount: -3 }], result.state);
    expect(result.state.counters).toEqual({});
  });

  it("gives items, stacking the stackable ones and keeping a non-stackable one at a single copy", () => {
    let result = run([{ type: "give_item", item: "herb", count: 2 }, { type: "give_item", item: "herb" }]);
    expect(itemCount(result.state, "herb")).toBe(3);
    result = run([{ type: "give_item", item: "basket" }, { type: "give_item", item: "basket", count: 4 }]);
    expect(itemCount(result.state, "basket")).toBe(1);
  });

  it("takes items, up to what there is", () => {
    const owned = addItem(createState(), "herb", 2);
    expect(itemCount(run([{ type: "take_item", item: "herb" }], owned).state, "herb")).toBe(1);
    expect(itemCount(run([{ type: "take_item", item: "herb", count: 9 }], owned).state, "herb")).toBe(0);
    expect(run([{ type: "take_item", item: "coin" }], owned).state).toEqual(owned);
  });

  it("sets flags for quests: started and done", () => {
    const result = run([{ type: "start_quest", quest: "herbs" }, { type: "complete_quest", quest: "herbs" }]);
    expect(result.state.flags).toEqual({ "quest.herbs.started": true, "quest.herbs.done": true });
  });

  it("reports heal without touching the state, and every effect in order", () => {
    const result = run([{ type: "heal", amount: 2 }, { type: "set_flag", flag: "a" }]);
    expect(result.effects).toEqual([{ type: "heal", amount: 2 }, { type: "set_flag", flag: "a" }]);
    expect(result.state.flags).toEqual({ a: true });
  });

  it("unlocks a post as a flag the journal reads, once however often it is applied", () => {
    const result = run([{ type: "unlock_post", post: "coding/my-post" }, { type: "unlock_post", post: "coding/my-post" }]);
    expect(result.state.flags).toEqual({ "post.coding/my-post": true });
    expect(unlockedPostIds(result.state)).toEqual(["coding/my-post"]);
    expect(result.effects).toHaveLength(2);
  });

  it("reports open_book without touching the state, like heal", () => {
    const result = run([{ type: "open_book", post: "coding/my-post" }]);
    expect(result.state).toEqual(createState());
    expect(result.effects).toEqual([{ type: "open_book", post: "coding/my-post" }]);
  });

  it("never mutates the state it was given", () => {
    const before = createState();
    run([{ type: "set_flag", flag: "a" }, { type: "give_item", item: "herb" }], before);
    expect(before).toEqual(createState());
  });
});

describe("request_item", () => {
  const atAsk = (herbs: number) => {
    const start = toMenu(addItem(setFlag(createState(), "met_elder"), "herb", herbs));
    return choose(start.session, 1, start.state, ctx);
  };

  it("stops and asks for an item", () => {
    const ask = atAsk(2);
    expect(ask.session.view).toMatchObject({ kind: "request_item", node: "ask", item: "herb", text: t("Give me an herb.") });
  });

  it("takes the item and goes on the right branch for the right pick", () => {
    const ask = atAsk(3);
    const result = pickItem(ask.session, "herb", ask.state, ctx);
    expect(itemCount(result.state, "herb")).toBe(1);
    expect(itemCount(result.state, "coin")).toBe(3);
    expect(hasFlag(result.state, "elder.done")).toBe(true);
    expect(hasFlag(result.state, "quest.herbs.done")).toBe(true);
    expect(result.effects.map((effect) => effect.type)).toEqual(["take_item", "give_item", "complete_quest", "set_flag", "heal"]);
    expect(say(result.session.view).node).toBe("thanks");
  });

  it("goes on the wrong branch for another item, and keeps everything", () => {
    const state = addItem(addItem(setFlag(createState(), "met_elder"), "herb", 2), "coin", 1);
    const menu = toMenu(state);
    const start = choose(menu.session, 1, menu.state, ctx);
    const result = pickItem(start.session, "coin", start.state, ctx);
    expect(say(result.session.view).node).toBe("wrong");
    expect(result.state).toEqual(state);
  });

  it("counts too few of the right item as wrong", () => {
    // The request is for 2 herbs and the hero has 1: the option was greyed out, but pick anyway.
    const state = addItem(setFlag(createState(), "met_elder"), "herb", 1);
    const ask: Dialog = { ...elder, start: "ask" };
    const start = startDialog(ask, state, ctx);
    const result = pickItem(start.session, "herb", start.state, ctx);
    expect(say(result.session.view).node).toBe("wrong");
    expect(itemCount(result.state, "herb")).toBe(1);
  });

  it("goes on the cancel branch when the player closes the inventory", () => {
    const ask = atAsk(2);
    const result = cancelPick(ask.session, ask.state, ctx);
    expect(say(result.session.view).node).toBe("cancel");
    expect(result.state).toEqual(ask.state);
  });

  it("can leave the item with the NPC unconsumed", () => {
    const keep: Dialog = {
      id: "keep",
      speaker: t("A"),
      start: "r",
      nodes: {
        r: { type: "request_item", text: t("show me"), item: "herb", consume: false, onRight: "e", onWrong: "e", onCancel: "e" },
        e: { type: "end" },
      },
    };
    const state = addItem(createState(), "herb", 1);
    const result = pickItem(startDialog(keep, state, ctx).session, "herb", state, ctx);
    expect(itemCount(result.state, "herb")).toBe(1);
    expect(isFinished(result.session)).toBe(true);
  });

  it("refuses to hand over an item the hero does not have, and answers on the wrong node", () => {
    const ask = atAsk(2);
    expect(() => pickItem(ask.session, "coin", ask.state, ctx)).toThrow(/no "coin" to hand over/);
    expect(() => advance(ask.session, ask.state, ctx)).toThrow(/is a request_item, not a say/);
    const line = startDialog(elder, createState(), ctx);
    expect(() => pickItem(line.session, "herb", line.state, ctx)).toThrow(DialogError);
    expect(() => cancelPick(line.session, line.state, ctx)).toThrow(DialogError);
  });
});

describe("end, cycles and bad data", () => {
  it("is finished at an end node and refuses further answers", () => {
    const start = toMenu();
    const result = choose(start.session, 3, start.state, ctx);
    expect(result.session.view).toEqual({ kind: "end" });
    expect(isFinished(result.session)).toBe(true);
    expect(() => advance(result.session, result.state, ctx)).toThrow(/is over/);
  });

  it("lets a conversation circle back through its lines: the player can always leave", () => {
    let result = toMenu();
    for (let round = 0; round < 50; round++) {
      result = choose(result.session, 0, result.state, ctx);
      result = advance(result.session, result.state, ctx);
      expect(choice(result.session.view).node).toBe("menu");
    }
  });

  it("gives up on a loop of branches and effects that never shows anything instead of hanging", () => {
    const loop: Dialog = {
      id: "loop",
      speaker: t("A"),
      start: "a",
      nodes: {
        a: { type: "branch", cases: [{ if: { not: { flag: "never" } }, next: "b" }], else: "b" },
        b: { type: "effect", effects: [{ type: "add_counter", counter: "spins", amount: 1 }], next: "a" },
      },
    };
    expect(() => startDialog(loop, createState(), ctx)).toThrow(/loops through branches and effects/);
    expect(MAX_SILENT_STEPS).toBeGreaterThan(10);
    try {
      startDialog(loop, createState(), ctx);
    } catch (error) {
      expect((error as DialogError).recoverable).toBe(false);
    }
  });

  it("rejects a node id that does not exist, at the start and on the way", () => {
    expect(() => startDialog({ ...elder, start: "nope" }, createState(), ctx)).toThrow(/no node "nope"/);
    const broken: Dialog = { id: "b", speaker: t("A"), start: "a", nodes: { a: { type: "say", text: t("x"), next: "ghost" } } };
    const start = startDialog(broken, createState(), ctx);
    expect(() => advance(start.session, start.state, ctx)).toThrow(/no node "ghost"/);
  });

  it("does not mistake an inherited property for a node", () => {
    expect(() => startDialog({ ...elder, start: "toString" }, createState(), ctx)).toThrow(/no node "toString"/);
    expect(() => startDialog({ ...elder, start: "__proto__" }, createState(), ctx)).toThrow(/no node/);
  });
});
