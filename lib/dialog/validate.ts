import type { ItemCatalog } from "../items";
import { isPostId } from "../post-ids";
import { textProblem } from "../text";
import {
  type Dialog,
  EXPRESSIONS,
  NODE_TYPES,
  isBlocking,
  nodeTargets,
} from "./types";

// Checks a dialogue file the way the build needs it: every problem in one go, so the author fixes them
// all in one pass. Errors fail the build; warnings (a node nothing leads to) are only printed. The
// condition and effect checks (LogicChecker) are shared by every file that uses conditions or effects:
// quests, enemies, menus and the named conditions.

export type DialogReport = {
  /** The dialogue, typed, when there are no errors. */
  dialog: Dialog | null;
  errors: string[];
  warnings: string[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPositiveInt = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value > 0;

export const CONDITION_KEYS = ["flag", "item", "counter", "and", "or", "not", "pages", "ref", "hasSave"] as const;
export const EFFECT_TYPES = ["set_flag", "add_counter", "give_item", "take_item", "start_quest", "complete_quest", "heal", "unlock_post", "open_book", "pass_time"] as const;

/** The ids ("<category>/<slug>") of the posts the blog has, when the build can know them. */
export type BlogPosts = ReadonlySet<string>;

/** What conditions and effects may point at. Anything left out is not checked (a unit test of one file). */
export type LogicRefs = {
  items: ItemCatalog;
  posts?: BlogPosts;
  /** Quest ids: start_quest and complete_quest must name one. */
  quests?: ReadonlySet<string>;
  /** Names of conditions.json: `{ ref }` must name one. */
  conditions?: ReadonlySet<string>;
  /** The blog's categories, for `{ pages, in }`. */
  categories?: ReadonlySet<string>;
  /** `{ hasSave }` only means something in the menus. */
  allowHasSave?: boolean;
};

export class LogicChecker {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  private readonly items: ItemCatalog;
  private readonly posts?: BlogPosts;
  constructor(
    private readonly file: string,
    private readonly refs: LogicRefs,
  ) {
    this.items = refs.items;
    this.posts = refs.posts;
  }

  post(where: string, id: unknown, effect: string) {
    if (!isPostId(id)) {
      return this.error(where, `${effect} needs a post id like "coding/my-post": the category and slug of the English post (got ${JSON.stringify(id)})`);
    }
    if (!this.posts) {
      this.warnings.push(`${this.file}: ${where}: could not check that the post "${id}" exists (the blog data is not available)`);
    } else if (!this.posts.has(id)) {
      this.error(where, `${effect} points to the post "${id}", which the blog does not have (use the category and slug of the English post)`);
    }
  }

  error(where: string, message: string) {
    this.errors.push(`${this.file}: ${where}: ${message}`);
  }

  text(where: string, field: string, value: unknown) {
    const problem = textProblem(value);
    if (problem) this.error(where, `${field} ${problem}`);
  }

  item(where: string, id: unknown) {
    if (typeof id !== "string" || !Object.hasOwn(this.items, id)) {
      this.error(where, `unknown item ${JSON.stringify(id)} (items are in content/items.json)`);
    }
  }

  condition(where: string, value: unknown) {
    if (!isRecord(value)) return this.error(where, "a condition must be an object like { \"flag\": \"name\" }");
    const keys = CONDITION_KEYS.filter((key) => key in value);
    if (keys.length !== 1) {
      return this.error(where, `a condition needs exactly one of ${CONDITION_KEYS.join(", ")} (got ${keys.length === 0 ? "none" : keys.join(" and ")})`);
    }
    const [key] = keys;
    if (key === "ref") {
      if (typeof value.ref !== "string" || value.ref === "") this.error(where, "ref must name a condition of conditions.json");
      else if (this.refs.conditions && !this.refs.conditions.has(value.ref)) {
        this.error(where, `ref points to the condition "${value.ref}", which conditions.json does not have`);
      }
      return;
    }
    if (key === "pages") {
      if (!isPositiveInt(value.pages)) this.error(where, "pages must be a whole number above zero");
      if (value.in !== undefined && (typeof value.in !== "string" || (this.refs.categories && !this.refs.categories.has(value.in)))) this.error(where, `in must be a blog category (got ${JSON.stringify(value.in)})`);
      return;
    }
    if (key === "hasSave") {
      if (!this.refs.allowHasSave) this.error(where, "hasSave only works in menus.json");
      else if (typeof value.hasSave !== "boolean") this.error(where, "hasSave must be true or false");
      return;
    }
    if (key === "flag") {
      if (typeof value.flag !== "string" || value.flag === "") this.error(where, "flag must be a name");
    } else if (key === "item") {
      this.item(where, value.item);
      if (value.atLeast !== undefined && !isPositiveInt(value.atLeast)) this.error(where, "atLeast must be a whole number above zero");
    } else if (key === "counter") {
      if (typeof value.counter !== "string" || value.counter === "") this.error(where, "counter must be a name");
      for (const bound of ["atLeast", "atMost", "equals"]) {
        if (value[bound] !== undefined && !Number.isInteger(value[bound])) this.error(where, `${bound} must be a whole number`);
      }
      if (value.atLeast === undefined && value.atMost === undefined && value.equals === undefined) {
        this.error(where, "a counter condition needs atLeast, atMost or equals");
      }
    } else if (key === "and" || key === "or") {
      const parts = value[key];
      if (!Array.isArray(parts) || parts.length === 0) this.error(where, `${key} needs a list of conditions`);
      else parts.forEach((part, index) => this.condition(`${where}.${key}[${index}]`, part));
    } else {
      this.condition(`${where}.not`, value.not);
    }
  }

  effect(where: string, value: unknown) {
    if (!isRecord(value) || typeof value.type !== "string" || !(EFFECT_TYPES as readonly string[]).includes(value.type)) {
      return this.error(where, `an effect needs a type: ${EFFECT_TYPES.join(", ")}`);
    }
    switch (value.type) {
      case "set_flag":
        if (typeof value.flag !== "string" || value.flag === "") this.error(where, "set_flag needs a flag name");
        if (value.value !== undefined && typeof value.value !== "boolean") this.error(where, "set_flag value must be true or false");
        break;
      case "add_counter":
        if (typeof value.counter !== "string" || value.counter === "") this.error(where, "add_counter needs a counter name");
        if (typeof value.amount !== "number" || !Number.isInteger(value.amount) || value.amount === 0) {
          this.error(where, "add_counter needs a whole amount that is not zero (negative takes away)");
        }
        break;
      case "give_item":
      case "take_item":
        this.item(where, value.item);
        if (value.count !== undefined && !isPositiveInt(value.count)) this.error(where, `${value.type} count must be a whole number above zero`);
        break;
      case "start_quest":
      case "complete_quest":
        if (typeof value.quest !== "string" || value.quest === "") this.error(where, `${value.type} needs a quest id`);
        else if (this.refs.quests && !this.refs.quests.has(value.quest)) {
          this.error(where, `${value.type} names the quest "${value.quest}", which content/quests does not have`);
        }
        break;
      case "unlock_post":
      case "open_book":
        this.post(where, value.post, value.type);
        break;
      case "heal":
        if (value.amount !== "full" && !isPositiveInt(value.amount)) this.error(where, 'heal needs an amount: a whole number of half hearts, or "full"');
        break;
      case "pass_time": {
        const hours = (key: "hours" | "until", from: number) => value[key] === undefined || (typeof value[key] === "number" && value[key] >= from && value[key] <= 24);
        if ((value.hours === undefined) === (value.until === undefined)) this.error(where, 'pass_time needs either "hours" (how many go by) or "until" (the hour of the day it will be)');
        else if (!hours("hours", 0.1) || !hours("until", 0)) this.error(where, "pass_time: hours and until go up to 24");
        break;
      }
    }
  }

  /** Whether the dialogue has a speaker of its own (a script does not). */
  hasSpeaker = true;

  node(id: string, node: unknown) {
    const where = `node "${id}"`;
    if (!isRecord(node) || typeof node.type !== "string" || !(NODE_TYPES as readonly string[]).includes(node.type)) {
      return this.error(where, `needs a type: ${NODE_TYPES.join(", ")}`);
    }
    if (node.speaker !== undefined) this.text(where, "speaker", node.speaker);
    if (node.speaker === undefined && !this.hasSpeaker && (node.type === "say" || node.type === "choice" || node.type === "request_item")) {
      this.error(where, "nobody says this: give the dialogue a speaker, or this node its own (a script with no speaker can only branch and apply effects)");
    }
    if (node.expression !== undefined && !(EXPRESSIONS as readonly string[]).includes(node.expression as string)) {
      this.error(where, `unknown expression ${JSON.stringify(node.expression)} (use ${EXPRESSIONS.join(", ")})`);
    }
    switch (node.type) {
      case "say":
        this.text(where, "text", node.text);
        break;
      case "choice": {
        this.text(where, "text", node.text);
        const list = node.options;
        if (!Array.isArray(list) || list.length < 2 || list.length > 5) {
          this.error(where, `a choice needs 2 to 5 options (has ${Array.isArray(list) ? list.length : "none"})`);
          break;
        }
        list.forEach((option, index) => {
          const at = `${where} option ${index + 1}`;
          if (!isRecord(option)) return this.error(at, "is not an object");
          this.text(at, "text", option.text);
          if (option.if !== undefined) this.condition(`${at} if`, option.if);
          if (option.ifFalse !== undefined && option.ifFalse !== "hide" && option.ifFalse !== "disable") {
            this.error(at, 'ifFalse must be "hide" or "disable"');
          }
        });
        if (list.every((option) => isRecord(option) && option.if !== undefined)) {
          this.error(where, "needs at least one option without an if, or the player could be left with nothing to pick");
        }
        break;
      }
      case "branch": {
        if (!Array.isArray(node.cases) || node.cases.length === 0) this.error(where, "a branch needs a list of cases");
        else {
          node.cases.forEach((entry, index) => {
            if (!isRecord(entry)) return this.error(where, `case ${index + 1} is not an object`);
            this.condition(`${where} case ${index + 1} if`, entry.if);
          });
        }
        break;
      }
      case "effect":
        if (!Array.isArray(node.effects) || node.effects.length === 0) this.error(where, "needs a list of effects");
        else node.effects.forEach((effect, index) => this.effect(`${where} effect ${index + 1}`, effect));
        break;
      case "request_item":
        this.text(where, "text", node.text);
        this.item(where, node.item);
        if (node.count !== undefined && !isPositiveInt(node.count)) this.error(where, "count must be a whole number above zero");
        if (node.consume !== undefined && typeof node.consume !== "boolean") this.error(where, "consume must be true or false");
        break;
      case "end":
        break;
    }
  }
}

/** The ids a node leads to, read from untrusted data (so no assumption that the fields are strings). */
function rawTargets(node: Record<string, unknown>): { field: string; id: unknown }[] {
  switch (node.type) {
    case "say":
    case "effect":
      return [{ field: "next", id: node.next }];
    case "choice":
      return Array.isArray(node.options) ? node.options.map((option, i) => ({ field: `option ${i + 1} next`, id: isRecord(option) ? option.next : undefined })) : [];
    case "branch":
      return [
        ...(Array.isArray(node.cases) ? node.cases.map((entry, i) => ({ field: `case ${i + 1} next`, id: isRecord(entry) ? entry.next : undefined })) : []),
        { field: "else", id: node.else },
      ];
    case "request_item":
      return [
        { field: "onRight", id: node.onRight },
        { field: "onWrong", id: node.onWrong },
        { field: "onCancel", id: node.onCancel },
      ];
    default:
      return [];
  }
}

/**
 * Validates `raw` (the parsed JSON of `<expectedId>.json`). `items` is the item catalog, which items
 * named in conditions and effects must exist in. `file` only decorates the messages. `posts` is the set
 * of post ids the blog has: with it, a post that does not exist is an error; without it (the build could
 * not read the blog) the ids are only checked for their shape, with a warning.
 */
export function validateDialog(
  raw: unknown,
  expectedId: string,
  items: ItemCatalog,
  file = `${expectedId}.json`,
  posts?: BlogPosts,
  refs: Omit<LogicRefs, "items" | "posts"> = {},
): DialogReport {
  const check = new LogicChecker(file, { ...refs, items, posts });
  const warnings = check.warnings;
  const fail = () => ({ dialog: null, errors: check.errors, warnings });

  if (!isRecord(raw)) {
    check.error("dialog", "must be an object");
    return fail();
  }
  if (raw.id !== expectedId) check.error("id", `is ${JSON.stringify(raw.id)} but the file is ${expectedId}.json`);
  // No speaker makes it a script: then every line it shows must name its own speaker.
  if (raw.speaker !== undefined) check.text("dialog", "speaker", raw.speaker);
  else check.hasSpeaker = false;
  if (typeof raw.start !== "string") check.error("dialog", "needs a start node id");
  if (!isRecord(raw.nodes) || Object.keys(raw.nodes).length === 0) {
    check.error("dialog", "needs nodes");
    return fail();
  }
  const nodes = raw.nodes;

  for (const [id, node] of Object.entries(nodes)) {
    check.node(id, node);
    if (isRecord(node)) {
      for (const { field, id: target } of rawTargets(node)) {
        if (typeof target !== "string") check.error(`node "${id}"`, `${field} must name a node`);
        else if (!Object.hasOwn(nodes, target)) check.error(`node "${id}"`, `${field} points to "${target}", which does not exist`);
      }
    }
  }
  if (typeof raw.start === "string" && !Object.hasOwn(nodes, raw.start)) check.error("dialog", `start "${raw.start}" is not a node`);
  if (check.errors.length > 0) return fail();

  // From here the graph is well formed, so it can be walked.
  const typed = raw as unknown as Dialog;

  // A cycle of branches and effects never shows anything: the engine would give up on it at runtime.
  const silent = (id: string) => !isBlocking(typed.nodes[id]) && typed.nodes[id].type !== "end";
  const state = new Map<string, "visiting" | "done">();
  const walk = (id: string, path: string[]): boolean => {
    if (!silent(id)) return true;
    if (state.get(id) === "done") return true;
    if (state.get(id) === "visiting") {
      check.error(`node "${id}"`, `is part of a loop that never shows anything: ${[...path.slice(path.indexOf(id)), id].join(" -> ")}`);
      return false;
    }
    state.set(id, "visiting");
    const ok = nodeTargets(typed.nodes[id]).every((target) => walk(target, [...path, id]));
    state.set(id, "done");
    return ok;
  };
  for (const id of Object.keys(typed.nodes)) if (silent(id) && !state.has(id)) walk(id, []);

  const reached = new Set<string>();
  const queue = [typed.start];
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    queue.push(...nodeTargets(typed.nodes[id]));
  }
  for (const id of Object.keys(typed.nodes)) {
    if (!reached.has(id)) warnings.push(`${file}: node "${id}" is unreachable: nothing leads to it`);
  }
  if (![...reached].some((id) => typed.nodes[id].type === "end")) {
    warnings.push(`${file}: no end node can be reached, so the conversation can only be closed by walking away`);
  }

  return check.errors.length > 0 ? fail() : { dialog: typed, errors: [], warnings };
}

