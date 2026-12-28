import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type DialogView, type StepResult, advance, cancelPick, choose, isFinished, pickItem, startDialog } from "@/lib/dialog/engine";
import { evaluate, questFlag } from "@/lib/dialog/logic";
import type { Dialog, NamedConditions } from "@/lib/dialog/types";
import { postFlag } from "@/lib/post-ids";
import type { Quest, QuestCatalog } from "@/lib/quests";
import { giverPlace } from "@/lib/quests/assign";
import { type QuestDialogTemplate, buildGiverDialog } from "@/lib/quests/dialog";
import { hourOf, minutesUntil } from "@/lib/sky";
import { type GameState, addCounter, addItem, createState, hasFlag, itemCount, setFlag } from "@/lib/state";
import { game, gameDir, items, readContent } from "./content";

// The story, played from the first line to the last with the real words: every conversation is walked with the
// real engine, so a quest that can never be finished or an answer that leads nowhere fails here.

const read = <T extends { id: string }>(folder: string): Record<string, T> =>
  Object.fromEntries(readdirSync(path.join(gameDir, folder)).map((file) => readContent(`${folder}/${file}`) as T).map((entry) => [entry.id, entry]));

const dialogs = read<Dialog>("dialogs");
const quests: QuestCatalog = read<Quest>("quests");
const conditions = readContent("conditions.json") as NamedConditions;
const template = readContent("quest-dialog.json") as QuestDialogTemplate;
const context = { items, quests, conditions };
const GIVERS = ["sam", "senior", "cida", "first", "mint", "digger", "drawer", "buurvrouw"];

const done = (state: GameState, quest: string) => hasFlag(state, questFlag(quest, "done"));
const started = (state: GameState, quest: string) => hasFlag(state, questFlag(quest, "started"));

/** Plays a dialogue to its end. At a question it gives the next of `answers`, or the last option once they run out. */
function play(dialog: Dialog, state: GameState, answers: string[] = []) {
  const left = [...answers];
  const said: string[] = [];
  let step: StepResult = startDialog(dialog, state, context);
  for (let guard = 0; !isFinished(step.session); guard++) {
    if (guard > 200) throw new Error(`${dialog.id} never ends`);
    const view: DialogView = step.session.view;
    if (view.kind === "end") break;
    said.push(view.text.en);
    if (view.kind === "choice") {
      const want = left[0];
      const option = want === undefined ? view.options.at(-1)! : view.options.find((entry) => entry.text.en.includes(want));
      // An answer that is not among these is for a question further on.
      if (option && want !== undefined) left.shift();
      step = choose(step.session, (option ?? view.options.at(-1)!).index, step.state, context);
    } else if (view.kind === "request_item") {
      // "Hand over: <item>" gives it from the bag; anything else closes the bag.
      const item = left[0]?.startsWith("Hand over: ") ? left.shift()!.slice("Hand over: ".length) : null;
      step = item === null ? cancelPick(step.session, step.state, context) : pickItem(step.session, item, step.state, context);
    } else step = advance(step.session, step.state, context);
  }
  expect(left, `${dialog.id}: nobody asked for these answers`).toEqual([]);
  return { state: step.state, said };
}

/** Talks to somebody the way the scene does: a giver's conversation is built from the quests it holds. */
function talk(npc: string, state: GameState, ...answers: string[]) {
  if (!GIVERS.includes(npc)) return play(dialogs[npc], state, answers);
  const offers = Object.values(quests).filter((quest) => quest.giver === npc && !done(state, quest.id)).map((quest) => ({ quest }));
  return play(buildGiverDialog(template, { id: `giver.${npc}`, idle: dialogs[npc], offers, speaker: dialogs[npc].speaker }, giverPlace(npc)), state, answers);
}

const withPages = (state: GameState, count: number, category = "general") => Array.from({ length: count }, (_, n) => postFlag(`${category}/post-${n}`)).reduce((now, flag) => setFlag(now, flag), state);

describe("the main story", () => {
  it("goes from the opening to the last page, one act at a time", () => {
    let { state } = play(dialogs.intro, createState());
    expect(started(state, "main_1_cart")).toBe(true);

    state = talk("gatsby", state).state;
    expect(done(state, "main_1_cart")).toBe(false);
    // Coming back with nothing does not move the story.
    state = talk("gatsby", state).state;
    expect(started(state, "main_2_teeth")).toBe(false);

    const acts: [string, string, (now: GameState) => GameState, string?][] = [
      ["main_1_cart", "main_2_teeth", (now) => withPages(now, 1)],
      ["main_2_teeth", "main_3_crawler", (now) => withPages(now, 3), "lair.stack"],
      ["main_3_crawler", "main_4_gap", (now) => setFlag(now, "arena.lair_stack.boss")],
      ["main_4_gap", "main_5_paywall", (now) => withPages(now, 8), "lair.queue"],
      ["main_5_paywall", "main_6_cookies", (now) => setFlag(now, "arena.lair_queue.boss")],
      ["main_6_cookies", "main_7_popup", (now) => withPages(now, 14), "lair.shortcut"],
      ["main_7_popup", "main_8_address", (now) => setFlag(now, "arena.lair_shortcut.boss")],
      ["main_8_address", "main_9_feed", (now) => withPages(now, 20), "lair.feed"],
    ];
    for (const [quest, next, reach, opens] of acts) {
      if (opens) expect(hasFlag(state, opens), `${opens} is still shut`).toBe(false);
      state = talk("gatsby", reach(state)).state;
      expect(done(state, quest), quest).toBe(true);
      expect(started(state, next), next).toBe(true);
      expect(done(state, next), `${next} waits for its goal`).toBe(false);
      if (opens) expect(hasFlag(state, opens), opens).toBe(true);
    }

    state = setFlag(state, "arena.endless_scroll.boss");
    state = talk("gatsby", state).state;
    expect(done(state, "main_9_feed")).toBe(false);
    state = play(dialogs.last_page, state).state;
    state = talk("gatsby", state).state;
    expect(done(state, "main_9_feed")).toBe(true);
    expect(hasFlag(state, "story.fed")).toBe(true);
    // And there is still something to say afterwards.
    expect(talk("gatsby", state, "What if I write a new one").said.join(" ")).toContain("New post, new place");
  });

  it("does not get stuck for a player who did everything before talking to anybody", () => {
    let state = withPages(createState(), 30);
    for (const map of ["lair_stack", "lair_queue", "lair_shortcut", "endless_scroll"]) state = setFlag(state, `arena.${map}.boss`);
    state = talk("gatsby", setFlag(state, "story.last_page")).state;
    for (const quest of Object.keys(quests).filter((id) => id.startsWith("main_"))) expect(done(state, quest), quest).toBe(true);
  });
});

describe("the four that eat", () => {
  it.each(["crawler_in", "paywall_in", "popup_in", "feed_in"])("%s says it all once, and is short with whoever comes back for another go", (id) => {
    const first = play(dialogs[id], createState());
    const second = play(dialogs[id], first.state);
    expect(first.said.length).toBeGreaterThan(1);
    expect(second.said).toHaveLength(1);
    expect(first.said).not.toContain(second.said[0]);
  });
});

describe("the trade", () => {
  const ROUND: [string, string, string, string][] = [
    ["mint", "parcel", "cartridge", "Give the parcel"],
    ["sam", "cartridge", "controller", "Give the cartridge"],
    ["drawer", "controller", "charger", "Give the controller"],
    ["first", "charger", "lanyard", "Give the charger"],
    ["digger", "lanyard", "rubber_chicken", "Hand over: lanyard"],
    ["cida", "rubber_chicken", "lunch_box", "Give the rubber chicken"],
    ["senior", "lunch_box", "rubber_duck", "Give the lunch box"],
    ["kid", "rubber_duck", "fingerboard", "Give the rubber duck"],
  ];

  it("goes all the way round, each one taking the last thing and giving the next", () => {
    let state = talk("buurvrouw", createState(), "Take the parcel").state;
    expect(itemCount(state, "parcel")).toBe(1);
    for (const [npc, wants, gives, answer] of ROUND) {
      expect(evaluate(quests.trade.objectives!.find((goal) => JSON.stringify(goal.done).includes(`trade.${npc}`))!.done, state)).toBe(false);
      state = talk(npc, state, answer).state;
      expect(itemCount(state, wants), `${npc} takes the ${wants}`).toBe(0);
      expect(itemCount(state, gives), `${npc} gives the ${gives}`).toBe(1);
    }
    expect(done(state, "trade")).toBe(true);
    expect(itemCount(state, "spare_heart")).toBe(1);
  });

  it("lets the gravedigger say no: the wrong thing goes back in the bag, and closing the bag is fine too", () => {
    let state = addItem(addItem(createState(), "lanyard"), "coin", 3);
    state = talk("digger", state, "Hand over: coin").state;
    expect([itemCount(state, "coin"), itemCount(state, "lanyard"), itemCount(state, "rubber_chicken")]).toEqual([3, 1, 0]);
    state = talk("digger", state).state;
    expect(itemCount(state, "lanyard")).toBe(1);
    state = talk("digger", state, "Just talking", "Hand over: lanyard").state;
    expect([itemCount(state, "lanyard"), itemCount(state, "rubber_chicken")]).toEqual([0, 1]);
  });

  it("can be turned down and done later, also after everybody has met Pablo", () => {
    let state = createState();
    for (const npc of [...GIVERS.filter((id) => id !== "buurvrouw"), "kid"]) state = talk(npc, state).state;
    state = talk("buurvrouw", state).state;
    expect(started(state, "trade")).toBe(false);
    state = talk("buurvrouw", state, "Take the parcel").state;
    state = talk("mint", state, "Just talking").state;
    expect(itemCount(state, "parcel")).toBe(1);
    state = talk("mint", state, "Just talking", "Give the parcel").state;
    expect(itemCount(state, "cartridge")).toBe(1);
  });
});

describe("the people", () => {
  it("each say something new the second time, and once the Feed is calm", () => {
    for (const npc of [...GIVERS, "cron", "kid", "keeper"]) {
      const first = talk(npc, createState());
      expect(first.said.length, npc).toBeGreaterThan(0);
      const after = play(dialogs[npc], setFlag(first.state, "story.fed"));
      if (npc !== "buurvrouw" && npc !== "keeper") expect(after.said, npc).not.toEqual(first.said);
    }
  });

  it("hand out their own quests, and the three tools come from three of them", () => {
    const TOOLS: [string, string, string, (state: GameState) => GameState][] = [
      ["sam", "sam_axe", "axe", (state) => withPages(state, 2, "games")],
      ["senior", "senior_pickaxe", "pickaxe", (state) => withPages(state, 2, "coding")],
      ["digger", "digger_shovel", "shovel", (state) => withPages(state, 1, "funny")],
    ];
    for (const [npc, quest, tool, reach] of TOOLS) {
      let state = talk(npc, createState(), quests[quest].title.en, "I'll do it").state;
      expect(started(state, quest), quest).toBe(true);
      expect(itemCount(state, tool)).toBe(0);
      state = talk(npc, reach(state)).state;
      expect(done(state, quest), quest).toBe(true);
      expect(itemCount(state, tool), tool).toBe(1);
    }
  });

  it("the kid pays for eight slimes", () => {
    let state = talk("kid", createState(), "Ok, eight").state;
    expect(started(state, "kid_slimes")).toBe(true);
    state = talk("kid", addCounter(state, "defeated.slime", 8)).state;
    expect(done(state, "kid_slimes")).toBe(true);
    expect(itemCount(state, "coin")).toBe(12);
  });

  it("Zenkai Zone sells what it can be paid for, once per collectible", () => {
    const poor = talk("keeper", addItem(createState(), "coin", 4), "Something to eat");
    expect(itemCount(poor.state, "coffee")).toBe(0);
    const fed = talk("keeper", addItem(createState(), "coin", 25), "Something to eat", "Coffee", "Coxinha").state;
    expect([itemCount(fed, "coffee"), itemCount(fed, "coxinha"), itemCount(fed, "coin")]).toEqual([1, 1, 8]);
    const rich = talk("keeper", addItem(createState(), "coin", 200), "What's behind the glass", "Poster", "Figure", "Handheld").state;
    expect([itemCount(rich, "poster"), itemCount(rich, "sealed_figure"), itemCount(rich, "handheld"), itemCount(rich, "coin")]).toEqual([1, 1, 1, 10]);
    expect(talk("keeper", rich, "What's behind the glass").said.join(" ")).toContain("Nothing left");
  });
});

describe("the night and the rain", () => {
  it("get a word out of the people who are out in it, and the usual one when it is over", () => {
    // What there is to be done with each of them first: until then they have something else on their mind.
    const known: Record<string, string[]> = { buurvrouw: [questFlag("trade", "started")], kid: [questFlag("kid_slimes", "started"), questFlag("kid_slimes", "done")], cron: [], digger: [], first: [] };
    for (const [npc, flags] of Object.entries(known)) {
      const met = flags.reduce((state, flag) => setFlag(state, flag), play(dialogs[npc], play(dialogs[npc], createState()).state).state);
      const usual = play(dialogs[npc], met).said;
      const wet = play(dialogs[npc], setFlag(met, "sky.rain")).said;
      const late = play(dialogs[npc], setFlag(met, "sky.night")).said;
      expect(wet, `${npc} in the rain`).not.toEqual(usual);
      expect(late, `${npc} at night`).not.toEqual(usual);
      expect(wet, npc).not.toEqual(late);
      expect(play(dialogs[npc], setFlag(setFlag(met, "sky.rain"), "sky.rain", false)).said, npc).toEqual(usual);
    }
  });

  it("can be slept through: a nap, until the morning, until it is dark, or not at all", () => {
    const slept = (answer: string) => {
      const dialog = dialogs.home_bed;
      const step = startDialog(dialog, createState(), context);
      if (step.session.view.kind !== "choice") throw new Error("the bed asks");
      const option = step.session.view.options.find((entry) => entry.text.en === answer)!;
      return choose(step.session, option.index, step.state, context).effects;
    };
    expect(slept("Not now")).toEqual([]);
    for (const [answer, time] of [["Five minutes", { hours: 2 }], ["Sleep until the morning", { until: 7 }], ["Sleep until it's dark", { until: 21 }]] as const) {
      expect(slept(answer), answer).toEqual([{ type: "pass_time", ...time }, { type: "heal", amount: "full" }]);
    }
    // The morning really is one, and the dark really is dark.
    const { night } = game.sky!;
    const noon = 12 * 60;
    expect(hourOf(noon + minutesUntil(noon, 7))).toBeGreaterThanOrEqual(night.to);
    expect(hourOf(noon + minutesUntil(noon, 21))).toBeGreaterThanOrEqual(night.from);
  });

  it("come with one hint, in both languages", () => {
    for (const locale of ["en", "pt-br"]) expect((readContent(`i18n/${locale}.json`) as Record<string, string>).hint_night, locale).toBeTruthy();
  });
});

describe("the words", () => {
  const texts = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(texts) : value && typeof value === "object" ? Object.values(value).flatMap(texts) : []);

  it("have no placeholders and no em dashes left", () => {
    const files = ["quest-templates.json", "quest-dialog.json", "items.json", "achievements.json"].map(readContent);
    for (const text of texts([dialogs, quests, files])) {
      expect(text).not.toMatch(/placeholder/i);
      expect(text).not.toContain("—");
    }
  });
});
