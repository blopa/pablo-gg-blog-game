import type { Text } from "../text";

// A dialogue is data: a graph of nodes in a JSON file (content/dialogs/<id>.json), validated at
// build time (validate.ts) and run by the engine (engine.ts). Nothing in it is code, so it can be saved,
// diffed and written by someone who is not a programmer.

/** The little icons the Sunnyside pack has for a character's mood, shown beside the speaker's name. */
export const EXPRESSIONS = ["alerted", "attack", "chat", "confused", "love", "stress", "working"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/**
 * A test on the game state. Exactly one of these keys per condition:
 *   { flag }                         the flag is set
 *   { item, atLeast? }               the hero carries at least `atLeast` (default 1)
 *   { counter, atLeast?, atMost?, equals? }   the counter is in range (all that are given must hold)
 *   { and: [...] } { or: [...] }     all / any of
 *   { not }                          the opposite
 *   { pages, in? }                   at least this many posts are back in the archive (of the blog category `in`)
 *   { ref }                          the named condition of content/conditions.json holds
 *   { hasSave }                      a saved game exists (true) or not (false); menus only
 */
export type Condition =
  | { flag: string }
  | { item: string; atLeast?: number }
  | { counter: string; atLeast?: number; atMost?: number; equals?: number }
  | { and: Condition[] }
  | { or: Condition[] }
  | { not: Condition }
  | { pages: number; in?: string }
  | { ref: string }
  | { hasSave: boolean };

/** content/conditions.json: conditions with a name, for Tiled objects and anything else that wants to share one. */
export type NamedConditions = Readonly<Record<string, Condition>>;

/**
 * What a node (or an enemy's defeat, a pickup, a quest's reward) changes in the game. `start_quest` and
 * `complete_quest` set the quest's flags (questFlag in logic.ts); completing a quest also applies its
 * reward the first time.
 */
export type Effect =
  | { type: "set_flag"; flag: string; value?: boolean }
  | { type: "add_counter"; counter: string; amount: number }
  | { type: "give_item"; item: string; count?: number }
  | { type: "take_item"; item: string; count?: number }
  | { type: "start_quest"; quest: string }
  | { type: "complete_quest"; quest: string }
  | { type: "heal"; amount: number | "full" }
  /** Unlocks a blog post in the journal. `post` is "<category>/<slug>" of the English post (post-ids.ts). */
  | { type: "unlock_post"; post: string }
  /** Opens the reader on a blog post right away. It does not unlock it: pair it with `unlock_post`. */
  | { type: "open_book"; post: string }
  /** The hours go by (a bed): so many of them, or until it is that hour of the day. Exactly one of the two. */
  | { type: "pass_time"; hours?: number; until?: number };

export type ChoiceOption = {
  text: Text;
  /** The option is offered only while this holds. */
  if?: Condition;
  /** What to do with the option when `if` is false: leave it out (default) or show it greyed out. */
  ifFalse?: "hide" | "disable";
  next: string;
};

type Speaking = {
  /** Overrides the dialogue's speaker for this line. */
  speaker?: Text;
  expression?: Expression;
};

export type SayNode = Speaking & { type: "say"; text: Text; next: string; /** The text is code: shown as it is, in a code font. */ code?: boolean };

export type ChoiceNode = Speaking & { type: "choice"; text: Text; options: ChoiceOption[] };

export type BranchNode = { type: "branch"; cases: { if: Condition; next: string }[]; else: string };

export type EffectNode = { type: "effect"; effects: Effect[]; next: string };

/**
 * The speaker asks for an item. The engine stops, the interface opens the inventory, and the player
 * picks something or cancels. Picking `item` (with at least `count` in the bag) takes `count` of it
 * unless `consume` is false, and goes to `onRight`; any other pick goes to `onWrong`; cancelling to `onCancel`.
 */
export type RequestItemNode = Speaking & {
  type: "request_item";
  /** What the speaker says while asking. */
  text: Text;
  item: string;
  count?: number;
  consume?: boolean;
  onRight: string;
  onWrong: string;
  onCancel: string;
};

export type EndNode = { type: "end" };

export type DialogNode = SayNode | ChoiceNode | BranchNode | EffectNode | RequestItemNode | EndNode;

/**
 * A dialogue, or a script: a dialogue with no speaker whose nodes only branch and apply effects runs from
 * start to end at once, with nothing on screen. Signs, triggers, chests and the menus run scripts.
 */
export type Dialog = {
  /** Same as the file name without .json. */
  id: string;
  /** Who talks unless a node says otherwise. Optional: a script has nobody talking. */
  speaker?: Text;
  start: string;
  nodes: Record<string, DialogNode>;
};

export const NODE_TYPES = ["say", "choice", "branch", "effect", "request_item", "end"] as const;

/** Where a node leads, whatever its type. */
export function nodeTargets(node: DialogNode): string[] {
  switch (node.type) {
    case "say":
    case "effect":
      return [node.next];
    case "choice":
      return node.options.map((option) => option.next);
    case "branch":
      return [...node.cases.map((entry) => entry.next), node.else];
    case "request_item":
      return [node.onRight, node.onWrong, node.onCancel];
    case "end":
      return [];
  }
}

/** The node types that stop and wait for the player. The rest are followed straight through. */
export const isBlocking = (node: DialogNode) => node.type === "say" || node.type === "choice" || node.type === "request_item";
