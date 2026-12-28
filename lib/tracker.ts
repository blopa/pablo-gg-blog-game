import { countOf } from "./achievements";
import { type Atlas, type Spot, goalSpot } from "./atlas";
import { evaluate } from "./dialog/logic";
import type { NamedConditions } from "./dialog/types";
import { type QuestCatalog, questEntries } from "./quests";
import type { GameState } from "./state";
import type { Text } from "./text";

// The one goal the game keeps on screen, and where it is on the world map. In the place of a post that is
// the quest of the post; anywhere else it is the main story ("story": true in quests/<id>.json). The other
// quests are in the journal: a list of everything on screen is a list nobody reads.

export type Tracked = {
  quest: string;
  title: Text;
  /** The next goal, or null when they are all done and it only needs handing in. */
  goal: Text | null;
  /** How far a goal that counts something is. */
  count: { have: number; need: number } | null;
  at: Spot | null;
};

export type TrackerContext = {
  conditions?: NamedConditions;
  /** The post whose place the hero is in. */
  post?: string;
  atlas: Atlas;
};

export function trackedQuest(state: GameState, catalog: QuestCatalog, { conditions, post, atlas }: TrackerContext): Tracked | null {
  const active = questEntries(state, catalog, conditions).filter(({ status, quest }) => status === "active" && quest);
  const entry = (post && active.find(({ quest }) => quest!.post === post)) || active.find(({ quest }) => quest!.story);
  if (!entry?.quest) return null;
  const { id, quest } = entry;
  const next = quest.objectives?.find((objective) => !evaluate(objective.done, state, { conditions }));
  return { quest: id, title: quest.title, goal: next?.text ?? null, count: next ? countOf(next.done, state) : null, at: next ? goalSpot(atlas, next.done) : null };
}
