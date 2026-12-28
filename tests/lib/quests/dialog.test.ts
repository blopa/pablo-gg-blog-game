import { describe, expect, it } from "vitest";
import { type DialogView, type Session, advance, choose, isFinished, startDialog } from "@/lib/dialog/engine";
import { applyEffects, questFlag } from "@/lib/dialog/logic";
import type { Dialog } from "@/lib/dialog/types";
import { validateDialog } from "@/lib/dialog/validate";
import type { Quest } from "@/lib/quests";
import { acceptEffects, giverPlace } from "@/lib/quests/assign";
import { MAX_OFFERS, bind, buildGiverDialog, metFlag, parseQuestDialog, questValues } from "@/lib/quests/dialog";
import { postReward, talkedFlag } from "@/lib/quests/generate";
import { type GameState, addCounter, createState, hasFlag } from "@/lib/state";
import { evaluate } from "@/lib/dialog/logic";
import { t } from "../dialog/fixtures";
import { readContent } from "../content";
import { dialogTemplate, handQuest, items } from "./fixtures";

const kill: Quest = handQuest("kill", {
  post: "coding/the-post",
  objectives: [{ text: t("Defeat 2"), done: { counter: "defeated.goblin", atLeast: 2 } }],
  reward: postReward("coding/the-post"),
});
const talk: Quest = handQuest("talk", { objectives: [{ text: t("Talk"), done: { flag: talkedFlag("talk") } }] });
const place = giverPlace("mira");
const ctx = (quests: Quest[]) => ({ items, quests: Object.fromEntries(quests.map((quest) => [quest.id, quest])) });

/** Plays a conversation: a small driver over the engine. */
function talkTo(dialog: Dialog, state: GameState, quests: Quest[]) {
  const context = ctx(quests);
  let result = startDialog(dialog, state, context);
  const log: string[] = [];
  const show = (view: DialogView) => (view.kind === "end" ? "(end)" : `${view.kind}: ${view.text.en}`);
  log.push(show(result.session.view));
  const self = {
    get state() {
      return result.state;
    },
    get view() {
      return result.session.view;
    },
    log,
    next() {
      result = advance(result.session, result.state, context);
      log.push(show(result.session.view));
      return self;
    },
    pick(label: string) {
      const view = result.session.view;
      if (view.kind !== "choice") throw new Error(`not a choice: ${view.kind}`);
      const option = view.options.find((entry) => entry.text.en === label);
      if (!option) throw new Error(`no "${label}" in ${view.options.map((entry) => entry.text.en).join(", ")}`);
      result = choose(result.session, option.index, result.state, context);
      log.push(show(result.session.view));
      return self;
    },
    options: () => (result.session.view.kind === "choice" ? result.session.view.options.map((entry) => entry.text.en) : []),
    effects: () => result.effects,
    session: (): Session => result.session,
  };
  return self;
}

const giver = (offers: { quest: Quest; crier?: boolean }[], extra: object = {}) => buildGiverDialog(dialogTemplate, { id: "giver.mira", idle: null, offers, ...extra }, place);

describe("bind", () => {
  it("fills holes in texts per language, in strings, and a lone hole bound to an object becomes the object", () => {
    const bound = bind(
      { a: t("Hi {name}", "Oi {name}"), b: "x-{id}", c: "{cond}", d: [{ flag: "{id}" }], e: "{who}" },
      { name: t("Pablo", "Pablão"), id: "7", cond: { flag: "f" }, who: t("Who", "Quem") },
    );
    expect(bound).toEqual({ a: { en: "Hi Pablo", "pt-br": "Oi Pablão" }, b: "x-7", c: { flag: "f" }, d: [{ flag: "7" }], e: { en: "Who", "pt-br": "Quem" } });
  });

  it("leaves a hole it has no value for, and does not touch the template", () => {
    const template = { text: t("Hi {nobody}") };
    expect(bind(template, {})).toEqual(template);
    expect(bind(template, { nobody: "x" })).toEqual({ text: { en: "Hi x", "pt-br": "Hi x (pt)" } });
    expect(template.text.en).toBe("Hi {nobody}");
  });
});

describe("buildGiverDialog", () => {
  it("builds a valid dialogue the engine runs like any other", () => {
    for (const offers of [[], [{ quest: kill }], [{ quest: kill }, { quest: talk }], [{ quest: kill, crier: true }]]) {
      const dialog = giver(offers);
      expect(validateDialog(JSON.parse(JSON.stringify(dialog)), "giver.mira", items, "giver.mira").errors, String(offers.length)).toEqual([]);
    }
  });

  it("says the idle lines when it has nothing to offer, from the template or from the Npc's own dialogue", () => {
    expect(talkTo(giver([]), createState(), []).log).toEqual(["say: Nothing today"]);
    const own: Dialog = { id: "mira_idle", speaker: t("Mira"), start: "a", nodes: { a: { type: "say", text: t("Own lines"), next: "end" }, end: { type: "end" } } };
    const dialog = giver([], { idle: own, speaker: own.speaker });
    expect(talkTo(dialog, createState(), []).log).toEqual(["say: Own lines"]);
    expect(dialog.speaker).toEqual(t("Mira"));
    // Its own node ids are kept apart from the template's ("menu" and "end" are the giver's).
    const clash: Dialog = { id: "c", speaker: t("C"), start: "menu", nodes: { menu: { type: "say", text: t("Its own menu"), next: "end" }, end: { type: "end" } } };
    expect(talkTo(giver([{ quest: kill }], { idle: clash }), createState(), [kill]).options()).toEqual(["Hand kill", "Bye"]);
    expect(talkTo(giver([], { idle: clash }), createState(), []).log).toEqual(["say: Its own menu"]);
  });

  it("asks which quest, lists them all with a way out, and offers one: accept starts it and remembers the giver", () => {
    const talking = talkTo(giver([{ quest: kill }, { quest: talk }]), createState(), [kill, talk]);
    expect(talking.options()).toEqual(["Hand kill", "Hand talk", "Bye"]);
    talking.pick("Hand kill");
    expect(talking.log.at(-1)).toBe("say: Do kill");
    talking.next();
    expect(talking.options()).toEqual(["Accept", "Not now"]);
    talking.pick("Accept");
    expect(hasFlag(talking.state, questFlag("kill", "started"))).toBe(true);
    expect(hasFlag(talking.state, "quest_at.npc:mira.kill")).toBe(true);
    talking.next();
    expect(talking.log.at(-1)).toBe("choice: What can I do for you?");
  });

  it("declining, or saying bye, starts nothing", () => {
    const talking = talkTo(giver([{ quest: kill }]), createState(), [kill]);
    talking.pick("Hand kill").next().pick("Not now");
    expect(hasFlag(talking.state, questFlag("kill", "started"))).toBe(false);
    talking.pick("Bye");
    expect(isFinished(talking.session())).toBe(true);
  });

  it("says it is in progress while the goals do not hold, and hands in once they do: the reward and the post come with it", () => {
    const started = applyEffects(createState(), acceptEffects("kill", place), ctx([kill])).state;
    const talking = talkTo(giver([{ quest: kill }]), started, [kill]);
    talking.pick("Hand kill");
    expect(talking.log.at(-1)).toBe("say: Still at Hand kill?");

    // Ready: the giver takes it at once, before asking anything.
    const done = talkTo(giver([{ quest: kill }, { quest: talk }]), addCounter(started, "defeated.goblin", 2), [kill, talk]);
    expect(done.log).toEqual(["say: You did it"]);
    done.next();
    expect(done.log.at(-1)).toBe("say: Thanks");
    expect(hasFlag(done.state, questFlag("kill", "done"))).toBe(true);
    expect(hasFlag(done.state, "post.coding/the-post")).toBe(true);
    // The book is asked to open by the reward's effect, which the scene turns into the overlay.
    expect(done.effects().map((effect) => effect.type)).toEqual(expect.arrayContaining(["complete_quest", "unlock_post", "open_book"]));
    expect(done.next().options()).toEqual(["Hand talk", "Bye"]);
  });

  it("lets the talk goal come true by coming back, and hands in in the same visit", () => {
    const started = applyEffects(createState(), acceptEffects("talk", place), ctx([talk])).state;
    expect(hasFlag(started, talkedFlag("talk"))).toBe(false);
    const talking = talkTo(giver([{ quest: talk }]), started, [talk]);
    talking.pick("Hand talk");
    expect(hasFlag(talking.state, talkedFlag("talk"))).toBe(true);
    expect(talking.log.at(-1)).toBe("say: You did it");
  });

  describe("with a dialogue of its own and a `talk` answer", () => {
    const own: Dialog = { id: "mira", speaker: t("Mira"), start: "a", nodes: { a: { type: "say", text: t("I'm Mira"), next: "end" }, end: { type: "end" } } };
    const chatty = { ...dialogTemplate, menu: { ...dialogTemplate.menu, talk: t("Just talking") } };
    const mira = (offers: { quest: Quest }[]) => buildGiverDialog(chatty, { id: "giver.mira", idle: own, offers }, place);

    it("introduces itself the first time, then asks; the next time it asks right away", () => {
      const first = talkTo(mira([{ quest: kill }]), createState(), [kill]);
      expect(first.log).toEqual(["say: I'm Mira"]);
      expect(first.next().options()).toEqual(["Hand kill", "Just talking", "Bye"]);
      expect(hasFlag(first.state, metFlag(place))).toBe(true);
      expect(metFlag(place)).toBe("met.mira");

      const second = talkTo(mira([{ quest: kill }]), first.state, [kill]);
      expect(second.options()).toEqual(["Hand kill", "Just talking", "Bye"]);
      expect(second.pick("Just talking").log.at(-1)).toBe("say: I'm Mira");
      expect(second.next().options()).toEqual(["Hand kill", "Just talking", "Bye"]);
    });

    it("only says its own lines when it has nothing to offer, and leaves room for them in the question", () => {
      expect(talkTo(mira([]), createState(), []).next().log).toEqual(["say: I'm Mira", "(end)"]);
      const many = Array.from({ length: 6 }, (_, n) => handQuest(`q${n}`));
      expect(talkTo(mira(many.map((quest) => ({ quest }))), createState(), many).next().options()).toHaveLength(5);
      expect(validateDialog(JSON.parse(JSON.stringify(mira([{ quest: kill }, { quest: talk }]))), "giver.mira", items, "giver.mira").errors).toEqual([]);
    });

    it("ends once the last quest is handed in", () => {
      const started = applyEffects(createState(), [...acceptEffects("kill", place), { type: "set_flag", flag: metFlag(place) }], ctx([kill])).state;
      const last = talkTo(mira([{ quest: kill }]), addCounter(started, "defeated.goblin", 2), [kill]);
      expect(last.next().next().log).toEqual(["say: You did it", "say: Thanks", "(end)"]);
    });
  });

  it("drops a finished quest from the question, and goes idle once nothing is left", () => {
    const finished = applyEffects(createState(), [{ type: "start_quest", quest: "kill" }, { type: "complete_quest", quest: "kill" }], ctx([kill])).state;
    const first = talkTo(giver([{ quest: kill }, { quest: talk }]), finished, [kill, talk]);
    expect(first.options()).toEqual(["Hand talk", "Bye"]);
    const second = talkTo(giver([{ quest: kill }]), finished, [kill]);
    expect(second.log).toEqual(["say: Nothing today"]);
  });

  it("makes the crier announce the post in place of the quest's description", () => {
    const talking = talkTo(giver([{ quest: kill, crier: true }]), createState(), [kill]);
    talking.pick("Hand kill");
    expect(talking.log.at(-1)).toBe("say: Hear ye! Hand kill");
  });

  it("offers at most four quests, and uses the quest's own words in Portuguese too", () => {
    const many = Array.from({ length: 6 }, (_, n) => handQuest(`q${n}`));
    const dialog = giver(many.map((quest) => ({ quest })));
    expect(talkTo(dialog, createState(), many).options()).toHaveLength(MAX_OFFERS + 1);
    const choice = dialog.nodes.pick as Extract<Dialog["nodes"][string], { type: "choice" }>;
    expect(choice.options[0].text).toEqual(t("Hand q0"));
  });
});

describe("questValues", () => {
  it("names the flags and the ready condition the template can use", () => {
    const values = questValues(kill, place, null);
    expect(values).toMatchObject({ quest: "kill", started_flag: "quest.kill.started", done_flag: "quest.kill.done", talked_flag: "quest.kill.talked", pin_flag: "quest_at.npc:mira.kill" });
    expect(evaluate(values.ready as never, addCounter(createState(), "defeated.goblin", 2))).toBe(true);
  });
});

describe("parseQuestDialog", () => {
  const raw = (extra: object = {}) => JSON.parse(JSON.stringify({ ...dialogTemplate, ...extra }));
  const errorsOf = (value: unknown) => parseQuestDialog(value, { items }).errors;

  it("accepts a template and builds sample conversations from it to check them", () => {
    const { template, errors } = parseQuestDialog(raw(), { items });
    expect(errors).toEqual([]);
    expect(template).not.toBeNull();
  });

  it("needs its parts, and both languages in every text", () => {
    expect(errorsOf(5)).toEqual(["quest-dialog.json: file: must be an object with speaker, idle, menu, crier, quest"]);
    expect(errorsOf({ ...raw(), speaker: { en: "x" }, menu: { text: t("q") }, crier: undefined, extra: 1 })).toEqual([
      "quest-dialog.json: file: extra is not a field the game knows (it knows speaker, idle, menu, crier, quest)",
      "quest-dialog.json: speaker: is missing the pt-br text",
      'quest-dialog.json: menu.bye: needs { "en", "pt-br" } texts',
      "quest-dialog.json: crier: must be { intro }",
    ]);
    expect(errorsOf(raw({ menu: { ...dialogTemplate.menu, talk: "hi" } }))).toEqual(['quest-dialog.json: menu.talk: needs { "en", "pt-br" } texts']);
  });

  it("refuses a graph with a start that is not a node, or a node called menu or end", () => {
    const quest = { start: "nope", nodes: { menu: { type: "end" } } };
    expect(errorsOf(raw({ quest }))).toEqual(['quest-dialog.json: quest: start "nope" is not one of its nodes', 'quest-dialog.json: quest: a node cannot be called "menu": those two are the giver\'s own (use them as targets)']);
  });

  it("finds a mistake in the graph by building a conversation from it, and says which one", () => {
    const broken = raw();
    broken.quest.nodes.ask.options[0].next = "nowhere";
    const errors = errorsOf(broken);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/^quest-dialog.json: \(built for a giver with two quests\) node "q1\.ask": option 1 next points to "q1\.nowhere", which does not exist/);
  });

  it("is valid in the real game", () => {
    const real = Object.fromEntries((readContent("items.json") as { id: string }[]).map((entry) => [entry.id, entry]));
    const { errors, warnings } = parseQuestDialog(readContent("quest-dialog.json"), { items: real as never });
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });
});
