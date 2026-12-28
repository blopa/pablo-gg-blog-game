import type { Condition, Effect, NamedConditions } from "./dialog/types";
import { evaluate, questFlag } from "./dialog/logic";
import { type LogicRefs, LogicChecker } from "./dialog/validate";
import { isId, isRecord, show } from "./schema";
import { isPostId } from "./post-ids";
import { type GameState, hasFlag } from "./state";
import { type Text, textProblem } from "./text";

// Quest definitions (content/quests/<id>.json). A quest's progress is not stored here: it is the two
// flags start_quest and complete_quest set (questFlag), so a quest is only its words, its objectives
// (conditions on the game state, checked while it is open) and an optional reward (effects applied the
// first time it is completed).
//
//   { "id", "title": Text, "description": Text,
//     "objectives"?: [ { "text": Text, "done": Condition } ],
//     "reward"?: [ Effect ] }
//
// Three optional fields say where a quest comes from. They only matter to the quest system (quests/):
//   "post"   the blog post it unlocks: "<category>/<slug>" of the English post. Completing the quest then
//            also unlocks the post and opens it in the book (quests/generate.ts adds those two effects).
//   "giver"  the Npc (a Tiled Npc with giver on) who offers it. Without it the quest is offered by whoever
//            the region's quests are shared out to (quests/assign.ts).
//   "region" the blog category whose part of the world offers it. Defaults to the category of its post.
// And "story": true marks the quests of the main story, whose next goal stays on screen (tracker.ts).
// A quest with no post, giver or region is scripted: only a dialogue that says start_quest ever starts it.
//
// Generated quests (one per blog post that has no hand-written quest, built at runtime from
// /{lang}/blog.json by quests/generate.ts) are the same Quest type. Their ids cannot clash with a file
// name (they contain a dot, "post.coding.my-post"), and the journal and the effects only ever see a
// QuestCatalog, so they are merged into it at runtime: `{ ...generated, ...featured }`.

export type Objective = { text: Text; done: Condition };

export type Quest = {
  id: string;
  title: Text;
  description: Text;
  objectives?: Objective[];
  /** Applied the first time the quest is completed. A quest that asks for items takes them here. */
  reward?: Effect[];
  /** The post it unlocks ("<category>/<slug>" of the English post). */
  post?: string;
  /** The Npc that offers it. */
  giver?: string;
  /** The blog category whose region offers it. */
  region?: string;
  /** Part of the main story: the goal the game keeps on screen (tracker.ts). */
  story?: boolean;
};

export type QuestCatalog = Readonly<Record<string, Quest>>;

const FIELDS = ["id", "title", "description", "objectives", "reward", "post", "giver", "region", "story"];

/** A blog category: lowercase letters, digits and hyphens. */
const CATEGORY = /^[a-z][a-z0-9-]*$/;

/**
 * Checks one quest file. `refs` holds what its conditions and effects may name; quest ids in `refs` are
 * not needed (a reward cannot complete a quest, and starting one is checked by the build).
 */
export function parseQuest(raw: unknown, expectedId: string, refs: LogicRefs, file = `quests/${expectedId}.json`): { quest: Quest | null; errors: string[] } {
  const check = new LogicChecker(file, refs);
  if (!isRecord(raw)) return { quest: null, errors: [`${file}: quest: must be an object`] };
  if (raw.id !== expectedId) check.error("id", `is ${show(raw.id)} but the file is ${expectedId}.json`);
  if (!isId(expectedId)) check.error("id", "a quest id is lowercase letters, digits and underscores");
  for (const key of Object.keys(raw)) if (!FIELDS.includes(key)) check.error("quest", `${key} is not a field the game knows (it knows ${FIELDS.join(", ")})`);
  for (const field of ["title", "description"] as const) {
    const problem = textProblem(raw[field]);
    if (problem) check.error("quest", `${field} ${problem}`);
  }
  if (raw.post !== undefined && !isPostId(raw.post)) check.error("post", `must be a post id like "coding/my-post": the category and slug of the English post (got ${show(raw.post)})`);
  if (raw.giver !== undefined && !isId(raw.giver)) check.error("giver", `must be the id of an Npc: lowercase letters, digits and underscores (got ${show(raw.giver)})`);
  if (raw.region !== undefined && !(typeof raw.region === "string" && CATEGORY.test(raw.region))) check.error("region", `must be a blog category like "coding" (got ${show(raw.region)})`);
  if (raw.story !== undefined && typeof raw.story !== "boolean") check.error("story", `must be true or false (got ${show(raw.story)})`);
  if (raw.objectives !== undefined) {
    if (!Array.isArray(raw.objectives)) check.error("objectives", "must be a list of { text, done }");
    else {
      raw.objectives.forEach((objective, index) => {
        const where = `objective ${index + 1}`;
        if (!isRecord(objective)) return check.error(where, "is not an object");
        const problem = textProblem(objective.text);
        if (problem) check.error(where, `text ${problem}`);
        check.condition(`${where} done`, objective.done);
      });
    }
  }
  if (raw.reward !== undefined) {
    if (!Array.isArray(raw.reward)) check.error("reward", "must be a list of effects");
    else {
      raw.reward.forEach((effect, index) => {
        const where = `reward effect ${index + 1}`;
        check.effect(where, effect);
        if (isRecord(effect) && effect.type === "complete_quest") check.error(where, "a reward cannot complete a quest (it would chain rewards)");
      });
    }
  }
  return { quest: check.errors.length === 0 ? (raw as unknown as Quest) : null, errors: check.errors };
}

export type QuestEntry = {
  id: string;
  status: "active" | "done";
  /** The quest's words, or undefined for a quest the catalog does not know (one removed since the save). */
  quest?: Quest;
  /** Each objective and whether it holds now. Empty for a done quest: it no longer matters. */
  objectives: { text: Text; done: boolean }[];
  /** An active quest whose goals all hold: it only needs handing in. */
  ready: boolean;
};

const QUEST_FLAG = /^quest\.(.+)\.(started|done)$/;

/**
 * THE one place that turns the game state into a quest list: it reads the flags start_quest and
 * complete_quest set and names each quest from the catalog. Active quests first, then done ones, each in
 * catalog order (unknown ids last, by id).
 */
export function questEntries(state: GameState, catalog: QuestCatalog, conditions?: NamedConditions): QuestEntry[] {
  const started = new Set<string>();
  const done = new Set<string>();
  for (const flag of Object.keys(state.flags)) {
    const match = QUEST_FLAG.exec(flag);
    if (match) (match[2] === "done" ? done : started).add(match[1]);
  }
  const order = Object.keys(catalog);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const sorted = (ids: Iterable<string>) => [...ids].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const entry = (status: QuestEntry["status"]) => (id: string): QuestEntry => {
    const quest = Object.hasOwn(catalog, id) ? catalog[id] : undefined;
    const objectives =
      status === "done" ? [] : (quest?.objectives ?? []).map((objective) => ({ text: objective.text, done: evaluate(objective.done, state, { conditions }) }));
    const ready = status === "active" && objectives.length > 0 && objectives.every((objective) => objective.done);
    return { id, status, ...(quest ? { quest } : {}), objectives, ready };
  };
  return [...sorted([...started].filter((id) => !done.has(id))).map(entry("active")), ...sorted(done).map(entry("done"))];
}

export const isQuestDone = (state: GameState, quest: string) => hasFlag(state, questFlag(quest, "done"));
