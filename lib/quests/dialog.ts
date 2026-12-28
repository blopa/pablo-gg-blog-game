import type { ItemCatalog } from "../items";
import type { Condition, Dialog, DialogNode } from "../dialog/types";
import { validateDialog } from "../dialog/validate";
import type { Quest } from "../quests";
import { questFlag } from "../dialog/logic";
import { MAX_GIVER_SLOTS } from "../map-contract";
import { Report, isRecord, show } from "../schema";
import { LANGS, type Text, isText, textProblem } from "../text";
import type { Locale } from "../i18n";
import { pinFlag } from "./assign";
import { talkedFlag } from "./generate";
import { readyCondition } from "./state";

// Quest conversations are not written one by one: content/quest-dialog.json holds a small dialogue
// template, and a giver's whole conversation is built from it when you talk to them. It is an ordinary
// dialogue graph (the engine runs it like any other), with holes the quest fills in:
//
//   { "speaker": Text,                          who talks when the Npc has no dialogue of its own
//     "idle":  { "start", "nodes" },            what they say when they have nothing to offer
//     "menu":  { "text", "bye", "talk"? },      the question when they offer quests, its way out, and the answer
//                                               that leads to the Npc's own dialogue
//     "crier": { "intro": Text },               what the town crier says in place of the quest's description
//     "quest": { "start", "nodes" } }           the graph of one quest, built once per quest
//
// Inside "quest" (and "idle"), the node ids "menu" and "end" are the giver's: "menu" goes back to the
// question (or to "idle" once nothing is left to offer) and "end" ends the conversation. Any other id is the
// graph's own. A quest whose goals hold is handed in before the question is asked.
//
// With "talk", an Npc that has a dialogue of its own says it the first time you meet (the flag met.<npc>), and
// again whenever you pick that answer; the question follows it.
//
// Holes: {title}, {description} and {intro} in texts; {quest} (the quest's id) in effects; and
// the flags {started_flag}, {done_flag}, {talked_flag} and {pin_flag} (where it was accepted), plus
// "{ready}" standing alone as a condition that holds once the quest's goals do.

export type Graph = { start: string; nodes: Record<string, DialogNode> };

export type QuestDialogTemplate = {
  speaker: Text;
  idle: Graph;
  menu: { text: Text; bye: Text; talk?: Text };
  crier: { intro: Text };
  quest: Graph;
};

/** A giver can offer this many quests at once: a choice has at most 5 options and one is the way out. */
export const MAX_OFFERS = MAX_GIVER_SLOTS;

const FIELDS = ["speaker", "idle", "menu", "crier", "quest"];

type Values = Record<string, string | Text | object>;

const isTextLike = (value: unknown): value is Text => isRecord(value) && isText(value);

/** Fills the holes of a template, anywhere in it. A text is filled per language; a lone "{name}" bound to an object becomes that object. */
export function bind(value: unknown, values: Values): unknown {
  const fillString = (text: string, lang: Locale | null): unknown => {
    const lone = /^\{(\w+)\}$/.exec(text);
    if (lone && Object.hasOwn(values, lone[1])) {
      const bound = values[lone[1]];
      if (typeof bound === "string") return bound;
      if (isTextLike(bound)) return lang ? bound[lang] : bound;
      return bound;
    }
    return text.replace(/\{(\w+)\}/g, (hole, name: string) => {
      if (!Object.hasOwn(values, name)) return hole;
      const bound = values[name];
      if (typeof bound === "string") return bound;
      return isTextLike(bound) && lang ? bound[lang] : hole;
    });
  };
  if (typeof value === "string") return fillString(value, null);
  if (Array.isArray(value)) return value.map((entry) => bind(entry, values));
  if (isTextLike(value)) return Object.fromEntries(LANGS.map((lang) => [lang, fillString(value[lang], lang)]));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, bind(entry, values)]));
  return value;
}

/** Every node id a node leads to, as the fields that hold them. */
function retarget(node: DialogNode, to: (id: string) => string): DialogNode {
  switch (node.type) {
    case "say":
    case "effect":
      return { ...node, next: to(node.next) };
    case "choice":
      return { ...node, options: node.options.map((option) => ({ ...option, next: to(option.next) })) };
    case "branch":
      return { ...node, cases: node.cases.map((entry) => ({ ...entry, next: to(entry.next) })), else: to(node.else) };
    case "request_item":
      return { ...node, onRight: to(node.onRight), onWrong: to(node.onWrong), onCancel: to(node.onCancel) };
    case "end":
      return node;
  }
}

/** A graph's nodes under `prefix.`; the ids in `reserved` stay the giver's own (the template graphs' "menu" and "end"). */
function prefixed(graph: Graph, prefix: string, reserved: readonly string[]): { start: string; nodes: Record<string, DialogNode> } {
  const to = (id: string) => (reserved.includes(id) ? id : `${prefix}.${id}`);
  return { start: to(graph.start), nodes: Object.fromEntries(Object.entries(graph.nodes).map(([id, node]) => [`${prefix}.${id}`, retarget(node, to)])) };
}

/** The flag that says the hero has been introduced to a giver. */
export const metFlag = (place: string) => `met.${place.slice(place.indexOf(":") + 1)}`;

/** What the giver needs to know about each quest it offers. */
export type OfferedQuest = { quest: Quest; crier?: boolean };

export type GiverInput = {
  /** The dialogue id: "giver.<npc>". */
  id: string;
  speaker?: Text;
  /** The Npc's own idle dialogue (a file of content/dialogs), or null for the template's. */
  idle: Dialog | null;
  /** The quests on offer now, at most MAX_OFFERS. */
  offers: OfferedQuest[];
};

/** The values one quest fills into the template. */
export function questValues(quest: Quest, place: string, crier: Text | null): Values {
  return {
    quest: quest.id,
    title: quest.title,
    description: quest.description,
    intro: crier ? (bind(crier, { title: quest.title }) as Text) : quest.description,
    started_flag: questFlag(quest.id, "started"),
    done_flag: questFlag(quest.id, "done"),
    talked_flag: talkedFlag(quest.id),
    pin_flag: pinFlag(place, quest.id),
    ready: readyCondition(quest),
  };
}

/**
 * The whole conversation of a giver: a question listing the quests on offer (each leading into that quest's
 * own graph), or the idle dialogue when nothing is left. Finished quests drop out of the question while it
 * is open, so a quest handed in is not offered again.
 */
export function buildGiverDialog(template: QuestDialogTemplate, input: GiverInput, place: string): Dialog {
  // Its own lines are one more answer, and a choice has room for five.
  const talk = input.idle && template.menu.talk;
  const offers = input.offers.slice(0, talk ? MAX_OFFERS - 1 : MAX_OFFERS);
  const nodes: Record<string, DialogNode> = { end: { type: "end" } };

  const idle = input.idle ? prefixed({ start: input.idle.start, nodes: input.idle.nodes }, "idle", []) : prefixed(template.idle, "idle", ["end"]);
  Object.assign(nodes, idle.nodes);

  const options: Extract<DialogNode, { type: "choice" }>["options"] = [];
  const open: Condition[] = [];
  const ready: { if: Condition; next: string }[] = [];
  offers.forEach(({ quest, crier }, index) => {
    const graph = bind(template.quest, questValues(quest, place, crier ? template.crier.intro : null)) as Graph;
    const sub = prefixed(graph, `q${index + 1}`, ["menu", "end"]);
    Object.assign(nodes, sub.nodes);
    const left: Condition = { not: { flag: questFlag(quest.id, "done") } };
    options.push({ text: quest.title, if: left, next: sub.start });
    open.push(left);
    // A quest with no goals is ready the moment it is accepted: it waits for the hero to ask.
    if (quest.objectives?.length) ready.push({ if: { and: [{ flag: questFlag(quest.id, "started") }, left, readyCondition(quest)] }, next: sub.start });
  });
  if (talk) options.push({ text: talk, next: idle.start });
  options.push({ text: template.menu.bye, next: "end" });

  // Nothing on offer: straight to the idle lines. Otherwise "menu" asks, unless every quest was handed in meanwhile.
  const conversation = { id: input.id, speaker: input.speaker ?? template.speaker, nodes };
  if (offers.length === 0) return { ...conversation, start: idle.start };
  nodes.menu = { type: "branch", cases: [...ready, { if: { or: open }, next: "pick" }], else: talk ? "end" : idle.start };
  nodes.pick = { type: "choice", text: template.menu.text, options };
  if (!talk) return { ...conversation, start: "menu" };

  // The Npc's own dialogue leads back to the question instead of ending the conversation.
  for (const [id, node] of Object.entries(idle.nodes)) if (node.type === "end") nodes[id] = { type: "branch", cases: [{ if: { or: open }, next: "pick" }], else: "end" };
  nodes.hello = { type: "branch", cases: [{ if: { flag: metFlag(place) }, next: "menu" }], else: "meet" };
  nodes.meet = { type: "effect", effects: [{ type: "set_flag", flag: metFlag(place) }], next: idle.start };
  return { ...conversation, start: "hello" };
}

export type DialogRefs = { items: ItemCatalog };

/** Reads quest-dialog.json: its shape, then the dialogues it builds for a sample quest, checked like any dialogue. */
export function parseQuestDialog(raw: unknown, refs: DialogRefs, file = "quest-dialog.json"): { template: QuestDialogTemplate | null; errors: string[]; warnings: string[] } {
  const report = new Report(file);
  const fail = () => ({ template: null, errors: report.errors, warnings: [] as string[] });
  if (!isRecord(raw)) {
    report.error("file", `must be an object with ${FIELDS.join(", ")}`);
    return fail();
  }
  for (const key of Object.keys(raw)) if (!FIELDS.includes(key)) report.error("file", `${key} is not a field the game knows (it knows ${FIELDS.join(", ")})`);
  const text = (where: string, value: unknown) => {
    const problem = textProblem(value);
    if (problem) report.error(where, problem);
  };
  text("speaker", raw.speaker);
  const graph = (name: string, value: unknown) => {
    if (!isRecord(value) || typeof value.start !== "string" || !isRecord(value.nodes) || Object.keys(value.nodes).length === 0) {
      report.error(name, `must be { "start": "<node>", "nodes": { ... } } (got ${show(value)})`);
      return;
    }
    if (!Object.hasOwn(value.nodes, value.start)) report.error(name, `start "${value.start}" is not one of its nodes`);
    for (const id of Object.keys(value.nodes)) if (id === "menu" || id === "end") report.error(name, `a node cannot be called "${id}": those two are the giver's own (use them as targets)`);
  };
  graph("idle", raw.idle);
  graph("quest", raw.quest);
  if (!isRecord(raw.menu)) report.error("menu", "must be { text, bye, talk? }");
  else {
    text("menu.text", raw.menu.text);
    text("menu.bye", raw.menu.bye);
    if (raw.menu.talk !== undefined) text("menu.talk", raw.menu.talk);
  }
  if (!isRecord(raw.crier)) report.error("crier", "must be { intro }");
  else text("crier.intro", raw.crier.intro);
  if (report.errors.length > 0) return fail();

  // Build conversations from a sample quest and run them through the dialogue checks: a dangling target or a
  // missing translation in the template shows up here, not when a player talks to someone.
  const template = raw as unknown as QuestDialogTemplate;
  const sample = (id: string, goals: boolean): Quest => ({
    id,
    title: { en: "Sample", "pt-br": "Exemplo" },
    description: { en: "Sample quest", "pt-br": "Missão de exemplo" },
    ...(goals ? { objectives: [{ text: { en: "Goal", "pt-br": "Meta" }, done: { flag: "sample_goal" } }] } : {}),
  });
  const warnings: string[] = [];
  const cases: { name: string; input: GiverInput }[] = [
    { name: "a giver with two quests", input: { id: "sample_giver", idle: null, offers: [{ quest: sample("sample_a", true) }, { quest: sample("sample_b", false) }] } },
    { name: "the town crier", input: { id: "sample_crier", idle: null, offers: [{ quest: sample("sample_c", true), crier: true }] } },
    { name: "a giver with nothing to offer", input: { id: "sample_idle", idle: null, offers: [] } },
  ];
  for (const { name, input } of cases) {
    const dialog = buildGiverDialog(template, input, "npc:sample");
    const result = validateDialog(JSON.parse(JSON.stringify(dialog)), dialog.id, refs.items, file);
    for (const error of result.errors) report.errors.push(error.replace(`${file}: `, `${file}: (built for ${name}) `));
    warnings.push(...result.warnings.filter((warning) => !/unreachable/.test(warning)).map((warning) => warning.replace(`${file}: `, `${file}: (built for ${name}) `)));
  }
  return { template: report.errors.length === 0 ? template : null, errors: report.errors, warnings };
}
