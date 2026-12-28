import { describe, expect, it } from "vitest";
import { NO_ATLAS } from "@/lib/atlas";
import { questFlag } from "@/lib/dialog/logic";
import { postFlag } from "@/lib/post-ids";
import type { Quest, QuestCatalog } from "@/lib/quests";
import { type GameState, createState, setFlag } from "@/lib/state";
import { trackedQuest } from "@/lib/tracker";

const t = (en: string) => ({ en, "pt-br": en });
const quest = (id: string, more: Partial<Quest> = {}): Quest => ({ id, title: t(id), description: t(id), objectives: [{ text: t(`do ${id}`), done: { flag: `did.${id}` } }], ...more });
const catalog: QuestCatalog = Object.fromEntries(
  [
    quest("side"),
    quest("story_1", { story: true, objectives: [{ text: t("talk"), done: { flag: "spoke.baker" } }, { text: t("find pages"), done: { pages: 3 } }] }),
    quest("post.tips.hello", { post: "tips/hello" }),
  ].map((entry) => [entry.id, entry]),
);
const start = (...ids: string[]) => ids.reduce((state, id) => setFlag(state, questFlag(id, "started")), createState());
const atlas = { ...NO_ATLAS, people: { baker: { room: "square", x: 1, y: 2 } } };
const track = (state: GameState, post?: string) => trackedQuest(state, catalog, { atlas, post });

describe("trackedQuest", () => {
  it("is the main story, not whatever was started, and says where the next goal is", () => {
    expect(track(start("side", "story_1"))).toEqual({ quest: "story_1", title: t("story_1"), goal: t("talk"), count: null, at: { room: "square", x: 1, y: 2 } });
  });

  it("goes on to the next goal, with how far it is", () => {
    const state = ["spoke.baker", postFlag("tips/a")].reduce((now, flag) => setFlag(now, flag), start("story_1"));
    expect(track(state)).toMatchObject({ goal: t("find pages"), count: { have: 1, need: 3 }, at: null });
  });

  it("has no goal left when it only needs handing in", () => {
    const state = ["spoke.baker", "post.tips/a", "post.tips/b", "post.tips/c"].reduce((now, flag) => setFlag(now, flag), start("story_1"));
    expect(track(state)).toMatchObject({ quest: "story_1", goal: null, count: null, at: null });
  });

  it("is the quest of the post while he is in its place, and the story again outside", () => {
    const state = start("story_1", "post.tips.hello");
    expect(track(state, "tips/hello")).toMatchObject({ quest: "post.tips.hello" });
    expect(track(state)).toMatchObject({ quest: "story_1" });
    expect(track(start("story_1"), "tips/hello")).toMatchObject({ quest: "story_1" });
  });

  it("is nothing with no story quest open: done, not started, or gone from the game", () => {
    expect(track(createState())).toBeNull();
    expect(track(start("side"))).toBeNull();
    expect(track(setFlag(start("story_1"), questFlag("story_1", "done")))).toBeNull();
    expect(track(start("removed_long_ago"))).toBeNull();
  });
});
