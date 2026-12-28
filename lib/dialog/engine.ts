import type { ItemCatalog } from "../items";
import type { QuestCatalog } from "../quests";
import { type GameState, itemCount } from "../state";
import type { Text } from "../text";
import { applyEffects, evaluate } from "./logic";
import type { ChoiceNode, Dialog, DialogNode, Effect, Expression, NamedConditions, RequestItemNode, SayNode } from "./types";

// The dialogue engine: pure functions over a dialogue, the game state and where the conversation is.
// No Phaser, no React, no timers. Each call returns the new session, the new state and the effects
// it applied, and runs on through everything that does not need the player (branches, effects) until
// it reaches something that does: a line, a question, a request for an item, or the end.

/** Branches and effects followed in a row without ever showing anything: more than this is a loop. */
export const MAX_SILENT_STEPS = 100;

/**
 * Something the engine refuses. `recoverable` ones are a wrong answer for what is on screen (a late
 * click, a disabled option): the conversation is fine and the answer is ignored. The others mean the
 * data cannot be followed (a loop, a missing node) and the conversation has to end.
 */
export class DialogError extends Error {
  constructor(
    message: string,
    readonly recoverable = false,
  ) {
    super(message);
    this.name = "DialogError";
  }
}

export type OptionView = {
  /** Index into the node's options. Pass it to `choose`. */
  index: number;
  text: Text;
  enabled: boolean;
};

/** What the player is looking at. */
export type DialogView =
  | { kind: "say"; node: string; speaker: Text; text: Text; expression?: Expression; code?: boolean }
  | { kind: "choice"; node: string; speaker: Text; text: Text; expression?: Expression; options: OptionView[] }
  | { kind: "request_item"; node: string; speaker: Text; text: Text; expression?: Expression; item: string }
  | { kind: "end" };

export type Session = {
  dialog: Dialog;
  view: DialogView;
};

export type StepResult = {
  session: Session;
  state: GameState;
  /** Every effect applied on the way, in order. */
  effects: Effect[];
};

export type EngineContext = {
  items: ItemCatalog;
  /** For the reward a `complete_quest` gives. */
  quests?: QuestCatalog;
  /** For `{ ref }` conditions. */
  conditions?: NamedConditions;
};

const END: DialogView = { kind: "end" };

function nodeAt(dialog: Dialog, id: string): DialogNode {
  const node = Object.hasOwn(dialog.nodes, id) ? dialog.nodes[id] : undefined;
  if (!node) throw new DialogError(`Dialog "${dialog.id}" has no node "${id}"`);
  return node;
}

function options(node: ChoiceNode, state: GameState, ctx: EngineContext): OptionView[] {
  const views: OptionView[] = [];
  node.options.forEach((option, index) => {
    const allowed = option.if === undefined || evaluate(option.if, state, ctx);
    if (allowed) views.push({ index, text: option.text, enabled: true });
    else if (option.ifFalse === "disable") views.push({ index, text: option.text, enabled: false });
  });
  return views;
}

function speaking(dialog: Dialog, node: SayNode | ChoiceNode | RequestItemNode) {
  const speaker = node.speaker ?? dialog.speaker;
  // The build makes sure of this: a script (no speaker) can only show lines that name their own.
  if (!speaker) throw new DialogError(`Dialog "${dialog.id}" shows a line with nobody saying it`);
  return { speaker, ...(node.expression ? { expression: node.expression } : {}) };
}

/** Moves to `id` and keeps going until the player has something to do. */
function settle(dialog: Dialog, id: string, state: GameState, ctx: EngineContext, effects: Effect[]): StepResult {
  let current = id;
  for (let steps = 0; steps <= MAX_SILENT_STEPS; steps++) {
    const node = nodeAt(dialog, current);
    switch (node.type) {
      case "say":
        return { session: { dialog, view: { kind: "say", node: current, text: node.text, ...speaking(dialog, node), ...(node.code ? { code: true } : {}) } }, state, effects };
      case "choice": {
        const shown = options(node, state, ctx);
        if (!shown.some((option) => option.enabled)) {
          throw new DialogError(`Dialog "${dialog.id}": node "${current}" has no option the player can pick right now`);
        }
        return {
          session: { dialog, view: { kind: "choice", node: current, text: node.text, ...speaking(dialog, node), options: shown } },
          state,
          effects,
        };
      }
      case "request_item":
        return {
          session: { dialog, view: { kind: "request_item", node: current, text: node.text, item: node.item, ...speaking(dialog, node) } },
          state,
          effects,
        };
      case "end":
        return { session: { dialog, view: END }, state, effects };
      case "effect": {
        const result = applyEffects(state, node.effects, ctx);
        state = result.state;
        effects.push(...result.applied);
        current = node.next;
        break;
      }
      case "branch":
        current = node.cases.find((entry) => evaluate(entry.if, state, ctx))?.next ?? node.else;
        break;
    }
  }
  throw new DialogError(`Dialog "${dialog.id}" loops through branches and effects without showing anything (stuck near "${current}")`);
}

/** Starts a conversation at the dialogue's first node. */
export function startDialog(dialog: Dialog, state: GameState, ctx: EngineContext): StepResult {
  return settle(dialog, dialog.start, state, ctx, []);
}

export const isFinished = (session: Session) => session.view.kind === "end";

function expectNode<T extends DialogNode["type"]>(session: Session, type: T): Extract<DialogNode, { type: T }> {
  const view = session.view;
  if (view.kind === "end") throw new DialogError(`Dialog "${session.dialog.id}" is over`, true);
  const node = nodeAt(session.dialog, view.node);
  if (node.type !== type) {
    throw new DialogError(`Dialog "${session.dialog.id}": node "${view.node}" is a ${node.type}, not a ${type}`, true);
  }
  return node as Extract<DialogNode, { type: T }>;
}

/** The player read a line and moves on. */
export function advance(session: Session, state: GameState, ctx: EngineContext): StepResult {
  const node = expectNode(session, "say");
  return settle(session.dialog, node.next, state, ctx, []);
}

/** The player picked option `index` (as given in the view). Hidden and disabled options are refused. */
export function choose(session: Session, index: number, state: GameState, ctx: EngineContext): StepResult {
  const node = expectNode(session, "choice");
  const view = session.view as Extract<DialogView, { kind: "choice" }>;
  const picked = view.options.find((option) => option.index === index);
  if (!picked) throw new DialogError(`Dialog "${session.dialog.id}": node "${view.node}" has no option ${index}`, true);
  if (!picked.enabled) throw new DialogError(`Dialog "${session.dialog.id}": option ${index} of "${view.node}" is not available`, true);
  return settle(session.dialog, node.options[index].next, state, ctx, []);
}

/** The player handed over `item` from the inventory. */
export function pickItem(session: Session, item: string, state: GameState, ctx: EngineContext): StepResult {
  const node = expectNode(session, "request_item");
  if (itemCount(state, item) < 1) {
    throw new DialogError(`Dialog "${session.dialog.id}": the hero has no "${item}" to hand over`, true);
  }
  const count = node.count ?? 1;
  if (item !== node.item || itemCount(state, item) < count) {
    return settle(session.dialog, node.onWrong, state, ctx, []);
  }
  const effects: Effect[] = [];
  if (node.consume !== false) {
    const take: Effect = { type: "take_item", item, count };
    const result = applyEffects(state, [take], ctx);
    state = result.state;
    effects.push(...result.applied);
  }
  return settle(session.dialog, node.onRight, state, ctx, effects);
}

/** The player closed the inventory without picking. */
export function cancelPick(session: Session, state: GameState, ctx: EngineContext): StepResult {
  const node = expectNode(session, "request_item");
  return settle(session.dialog, node.onCancel, state, ctx, []);
}
