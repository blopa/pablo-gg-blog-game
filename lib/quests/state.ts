import type { Condition, Effect, NamedConditions } from "../dialog/types";
import { evaluate, questFlag } from "../dialog/logic";
import type { Quest } from "../quests";
import { type GameState, hasFlag } from "../state";
import type { Text } from "../text";

// The life of a quest, worked out from the game state alone, so every save keeps loading and nothing new is
// stored:
//
//   locked   not started, and nobody is offering it right now
//   offered  not started, and a giver or a board has it in reach (assign.ts offeredAt)
//   active   started (the flag start_quest set); `ready` once every goal holds
//   done     finished (the flag complete_quest set). Its reward was applied once, when it finished.
//
// Goals are conditions on the state, so they are checked whenever the state changes, by just asking.

export type QuestStatus = "locked" | "offered" | "active" | "done";

export type QuestProgress = {
  status: QuestStatus;
  /** Active, and every goal holds: it only needs handing in. A quest with no goals is ready as soon as it is active. */
  ready: boolean;
  objectives: { text: Text; done: boolean }[];
};

export type ProgressContext = {
  conditions?: NamedConditions;
  /** Whether a giver or a board offers it right now. */
  offered?: boolean;
};

export function questProgress(quest: Quest, state: GameState, ctx: ProgressContext = {}): QuestProgress {
  const done = hasFlag(state, questFlag(quest.id, "done"));
  const started = hasFlag(state, questFlag(quest.id, "started"));
  const status: QuestStatus = done ? "done" : started ? "active" : ctx.offered ? "offered" : "locked";
  const objectives = (quest.objectives ?? []).map((objective) => ({ text: objective.text, done: evaluate(objective.done, state, { conditions: ctx.conditions }) }));
  return { status, ready: status === "active" && objectives.every((objective) => objective.done), objectives: status === "done" ? [] : objectives };
}

/**
 * A condition that holds once the quest's goals do. A quest with no goals is ready once it is started
 * (the dialogue only asks while it is started, so this is always true there).
 */
export function readyCondition(quest: Quest): Condition {
  const goals = (quest.objectives ?? []).map((objective) => objective.done);
  if (goals.length === 0) return { flag: questFlag(quest.id, "started") };
  return goals.length === 1 ? goals[0] : { and: goals };
}

/** Whether a quest can be handed in now: it is active and every goal holds. */
export const canTurnIn = (progress: QuestProgress | undefined) => progress?.status === "active" && progress.ready;

/**
 * What handing a quest in does: it completes, and completing applies the reward the first time only
 * (applyEffects), so handing in twice, here or at a giver, gives nothing the second time.
 */
export const turnInEffects = (quest: string): Effect[] => [{ type: "complete_quest", quest }];
