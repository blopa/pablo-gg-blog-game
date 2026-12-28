import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Journal from "@/components/Journal";
import type { BlogState } from "@/components/useBlog";
import { GameApiError, type PostSummary, buildPostIndex } from "@/lib/api";
import { questFlag } from "@/lib/dialog/logic";
import { postFlag, readFlag } from "@/lib/post-ids";
import { buildQuestWorld } from "@/lib/quests/world";
import { type GameState, createState, setFlag } from "@/lib/state";
import { loadGameStrings } from "@/lib/strings";
import { mockGamepad, realUiData } from "./helpers";

const labels = loadGameStrings("en");
const { quests: realQuests, conditions: realConditions } = realUiData();

const post = (category: string, slug: string, date: string, title: string, subtitle = ""): PostSummary => ({
  url: `/en/blog/${category}/${slug}/`,
  api: `/en/blog/${category}/${slug}.json`,
  title,
  subtitle,
  date,
  category,
  tags: [],
  readingTime: 4,
  excerpt: "",
  translation: null,
});

const index = buildPostIndex(
  [
    post("coding", "newest", "2024-03-01", "The newest", "A subtitle"),
    post("games", "g-1", "2024-02-01", "A game post"),
    post("coding", "older", "2022-01-01", "An older coding post"),
    post("tips", "secret-tip", "2021-01-01", "A secret tip"),
  ],
  "en",
);
const ready: BlogState = { status: "ready", index };

const unlock = (...ids: string[]): GameState => ids.reduce((state, id) => setFlag(state, postFlag(id)), createState());
const categories: Record<string, string> = { coding: "Coding", games: "Games", tips: "Tips" };

function setup(state: GameState, blog: BlogState = ready) {
  const handlers = { onOpenPost: vi.fn(), onRetry: vi.fn(), onClose: vi.fn() };
  render(<Journal labels={labels} lang="en" state={state} quests={realQuests} conditions={realConditions} blog={blog} categoryLabel={(category) => categories[category] ?? category} {...handlers} />);
  return handlers;
}
const press = (key: string) => fireEvent.keyDown(window, { key });
const option = (name: RegExp | string) => screen.getByRole("option", { name });
const current = () => document.getElementById(screen.getByRole("listbox").getAttribute("aria-activedescendant")!)!;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Journal: posts", () => {
  it("counts what was found against every post of the blog", () => {
    setup(unlock("coding/newest", "games/g-1"));
    expect(screen.getByText("Found 2/4")).toBeInTheDocument();
  });

  it("lists unlocked posts with title, subtitle, date and reading time, grouped by category, newest first", () => {
    setup(unlock("coding/older", "coding/newest", "games/g-1"));
    const groups = screen.getAllByRole("group");
    expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual(["Coding", "Games"]);
    const [first, second] = within(groups[0]).getAllByRole("option");
    expect(first).toHaveTextContent("The newest");
    expect(first).toHaveTextContent("A subtitle");
    expect(first).toHaveTextContent("Mar 1, 2024");
    expect(first).toHaveTextContent("4 min read");
    expect(second).toHaveTextContent("An older coding post");
  });

  it("marks the posts found and not read to the end yet", () => {
    setup(setFlag(unlock("coding/newest", "coding/older"), readFlag("coding/older")));
    expect(option(/The newest/)).toHaveTextContent("not read yet");
    expect(option(/An older coding post/)).not.toHaveTextContent("not read yet");
  });

  it("does not name a locked post anywhere", () => {
    setup(unlock("coding/newest"));
    expect(screen.queryByText(/secret tip/i)).toBeNull();
    expect(screen.queryByText(/A game post/)).toBeNull();
    expect(document.body.textContent).not.toContain("secret-tip");
  });

  it("says so when nothing is found yet, and still shows the total", () => {
    setup(createState());
    expect(screen.getByText(/No posts found yet/)).toBeInTheDocument();
    expect(screen.getByText("Found 0/4")).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("starts on the first post and moves with the arrows and W and S, stopping at the ends", () => {
    setup(unlock("coding/older", "coding/newest", "games/g-1"));
    expect(current()).toBe(option(/The newest/));
    press("ArrowDown");
    expect(current()).toBe(option(/An older coding post/));
    press("s");
    expect(current()).toBe(option(/A game post/));
    press("ArrowDown");
    expect(current()).toBe(option(/A game post/));
    press("ArrowUp");
    press("w");
    press("w");
    expect(current()).toBe(option(/The newest/));
  });

  it("opens the post in the book on Enter, Space or a click: by its id", () => {
    const { onOpenPost } = setup(unlock("coding/older", "coding/newest"));
    press("Enter");
    expect(onOpenPost).toHaveBeenLastCalledWith("coding/newest");
    press("ArrowDown");
    press(" ");
    expect(onOpenPost).toHaveBeenLastCalledWith("coding/older");
    fireEvent.click(option(/The newest/));
    expect(onOpenPost).toHaveBeenLastCalledWith("coding/newest");
    expect(onOpenPost).toHaveBeenCalledTimes(3);
  });

  it("does not open anything on a held Enter", () => {
    const { onOpenPost } = setup(unlock("coding/newest"));
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(onOpenPost).not.toHaveBeenCalled();
  });

  it("follows the mouse", () => {
    setup(unlock("coding/older", "coding/newest"));
    fireEvent.mouseEnter(option(/An older coding post/));
    expect(current()).toBe(option(/An older coding post/));
  });

  it("writes dates in the language of the page", () => {
    render(
      <Journal labels={loadGameStrings("pt-br")} lang="pt-br" state={unlock("coding/newest")} quests={realQuests} blog={ready} categoryLabel={() => "Código"} onOpenPost={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByText(/1 de mar\. de 2024/)).toBeInTheDocument();
    expect(screen.getByText("Achou 1/4")).toBeInTheDocument();
  });

  describe("while the blog is not there", () => {
    it("says it is loading", () => {
      setup(unlock("coding/newest"), { status: "loading" });
      expect(screen.getByRole("status")).toHaveTextContent("Loading posts...");
      expect(screen.queryByText(/Found/)).toBeNull();
    });

    it.each([
      ["network", "No connection"],
      ["not_found", "This post is not here yet"],
      ["http", "could not be opened"],
    ] as const)("shows a %s error in words, with Try again", (kind, text) => {
      const { onRetry } = setup(createState(), { status: "error", error: new GameApiError(kind, "x") });
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("retries on Enter too", () => {
      const { onRetry, onOpenPost } = setup(createState(), { status: "error", error: new GameApiError("network", "x") });
      press("Enter");
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onOpenPost).not.toHaveBeenCalled();
    });
  });
});

describe("Journal: quests", () => {
  const withQuests = () => ["quest.main_1_cart.started", "quest.main_1_cart.done", "quest.lost_cat.started"].reduce((state, flag) => setFlag(state, flag), createState());

  it("switches to the quests with the tab, Left and Right, or A and D", () => {
    setup(withQuests());
    expect(screen.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
    press("ArrowRight");
    expect(screen.getByRole("tab", { name: "Quests" })).toHaveAttribute("aria-selected", "true");
    press("ArrowLeft");
    expect(screen.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
    press("d");
    expect(screen.getByRole("tab", { name: "Quests" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Posts" }));
    expect(screen.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
  });

  it("lists active quests, then done ones, from the quest flags, named by the quest files", () => {
    setup(withQuests());
    press("ArrowRight");
    const items = within(screen.getByRole("list", { name: "Quests" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Lost catIn progress", "The cart never arrivedDone"]);
  });

  it("says there are no quests yet", () => {
    setup(createState());
    press("ArrowRight");
    expect(screen.getByText("No quests yet.")).toBeInTheDocument();
  });

  it("does not open a post with Enter on the quests tab", () => {
    const { onOpenPost } = setup(unlock("coding/newest"));
    press("ArrowRight");
    press("Enter");
    expect(onOpenPost).not.toHaveBeenCalled();
  });
});

describe("Journal: closing and focus", () => {
  it.each(["Escape", "j", "J"])("closes on %s", (key) => {
    const { onClose } = setup(createState());
    press(key);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with the button", () => {
    const { onClose } = setup(createState());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("takes the focus when it opens and gives it back", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const { unmount } = render(<Journal labels={labels} lang="en" state={createState()} quests={realQuests} blog={ready} categoryLabel={(c) => c} onOpenPost={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Journal" })).toHaveFocus();
    unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  describe("with a gamepad", () => {
    const tap = (pad: ReturnType<typeof mockGamepad>, buttons: Parameters<ReturnType<typeof mockGamepad>["hold"]>[0]) => {
      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold(buttons);
      act(() => vi.advanceTimersByTime(50));
    };

    it("moves with the d-pad, opens with A, changes tab with left and right, closes with B and with Back", () => {
      const pad = mockGamepad();
      const { onOpenPost, onClose } = setup(unlock("coding/older", "coding/newest"));
      tap(pad, { down: true });
      expect(current()).toBe(option(/An older coding post/));
      tap(pad, { a: true });
      expect(onOpenPost).toHaveBeenCalledWith("coding/older");
      tap(pad, { right: true });
      expect(screen.getByRole("tab", { name: "Quests" })).toHaveAttribute("aria-selected", "true");
      tap(pad, { b: true });
      expect(onClose).toHaveBeenCalledTimes(1);
      tap(pad, { back: true });
      expect(onClose).toHaveBeenCalledTimes(2);
      pad.restore();
    });
  });
});

describe("Journal: quests", () => {
  const quests = () => {
    fireEvent.click(screen.getByRole("tab", { name: "Quests" }));
    return screen.getByRole("tabpanel");
  };

  it("shows the quest's title from content/quests, not its id, with its description while it is going", () => {
    setup(setFlag(createState(), "quest.main_1_cart.started"));
    const panel = quests();
    expect(within(panel).getByText("The cart never arrived")).toBeInTheDocument();
    expect(within(panel).queryByText("Main 1 cart")).toBeNull();
    expect(within(panel).getByText(/Everything I've written was on one cart/)).toBeInTheDocument();
    expect(within(panel).getByText("In progress")).toBeInTheDocument();
  });

  it("is in Portuguese on the Portuguese page", () => {
    render(<Journal labels={loadGameStrings("pt-br")} lang="pt-br" state={setFlag(createState(), "quest.main_1_cart.started")} quests={realQuests} blog={ready} categoryLabel={(c) => c} onOpenPost={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Missões" }));
    expect(screen.getByText("A carroça que não chegou")).toBeInTheDocument();
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
  });

  it("ticks each goal the game state satisfies, from its condition", () => {
    const state = setFlag(setFlag(createState(), "quest.main_1_cart.started"), "story.gatsby");
    const panel = (setup(state), quests());
    const goals = within(within(panel).getByRole("list", { name: "Goals" }));
    expect(goals.getByText("Ask at the Archive, the big house west of the square").closest("li")).toHaveTextContent("☑");
    expect(goals.getByText("Step into the paper whirl on the square and bring one page home").closest("li")).toHaveTextContent("☐");
  });

  it("counts a goal on a counter, as the slime quest does", () => {
    const state = { ...setFlag(createState(), "quest.kid_slimes.started"), counters: { "defeated.slime": 3 } };
    const panel = (setup(state), quests());
    expect(within(panel).getByText("Beat eight slimes, any slimes").closest("li")).toHaveTextContent("☐");
  });

  it("shows a done quest struck through, with no goals", () => {
    const panel = (setup(setFlag(setFlag(createState(), "quest.main_1_cart.started"), "quest.main_1_cart.done")), quests());
    expect(within(panel).getByText("The cart never arrived")).toHaveClass("line-through");
    expect(within(panel).getByText("Done")).toBeInTheDocument();
    expect(within(panel).queryByRole("list", { name: "Goals" })).toBeNull();
  });

  it("falls back to a readable name for a quest the files do not have (one removed since the save)", () => {
    const panel = (setup(setFlag(createState(), "quest.long_gone.started")), quests());
    expect(within(panel).getByText("Long gone")).toBeInTheDocument();
  });
});

describe("Journal: generated quests", () => {
  // Every post of the blog is a quest (quests/world.ts): the journal reads them from the same catalog.
  const world = buildQuestWorld({
    featured: realQuests,
    templates: realUiData().templates,
    items: realUiData().items,
    slots: { starterRegion: "general", givers: [], boards: [{ board: "b", map: "m", region: "general" }] },
    index,
    lang: "en",
  });
  const first = world.quests.find((quest) => quest.id.startsWith("post."))!;
  const goal = first.objectives![0];
  const started = setFlag(createState(), questFlag(first.id, "started"));

  function show(state: GameState, lang: "en" | "pt-br" = "en") {
    render(<Journal labels={loadGameStrings(lang)} lang={lang} state={state} quests={world.catalog} conditions={realConditions} blog={ready} categoryLabel={(c) => c} onOpenPost={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: lang === "en" ? "Quests" : "Missões" }));
    return screen.getByRole("tabpanel");
  }

  it("shows the title and description of the generated quest of a post, with its goals unticked", () => {
    const panel = show(started);
    expect(within(panel).getByText(first.title.en)).toBeInTheDocument();
    expect(within(panel).getByText(first.description.en)).toBeInTheDocument();
    expect(within(panel).getByText(goal.text.en).closest("li")).toHaveTextContent("☐");
    expect(within(panel).getByText("In progress")).toBeInTheDocument();
  });

  it("ticks a goal when the game state satisfies it, and says the quest is ready to hand in when all of them do", () => {
    let state = started;
    for (const objective of first.objectives!) {
      const done = objective.done;
      if ("item" in done) state = { ...state, inventory: { ...state.inventory, [done.item]: done.atLeast ?? 1 } };
      else if ("counter" in done) state = { ...state, counters: { ...state.counters, [done.counter]: done.atLeast ?? 1 } };
      else if ("flag" in done) state = setFlag(state, done.flag);
    }
    const panel = show(state);
    expect(within(panel).getByText(goal.text.en).closest("li")).toHaveTextContent("☑");
    expect(within(panel).getByText("Ready to hand in")).toBeInTheDocument();
    expect(within(panel).queryByText("In progress")).toBeNull();
  });

  it("lists a finished generated quest as done, without its goals", () => {
    const panel = show(setFlag(started, questFlag(first.id, "done")));
    expect(within(panel).getByText(first.title.en)).toHaveClass("line-through");
    expect(within(panel).getByText("Done")).toBeInTheDocument();
    expect(within(panel).queryByText(goal.text.en)).toBeNull();
  });

  it("speaks Portuguese: the template's Portuguese words with the post's title", () => {
    const panel = show(started, "pt-br");
    expect(within(panel).getByText(first.title["pt-br"])).toBeInTheDocument();
    expect(first.title["pt-br"]).toContain(index.get(first.post!)!.summary.title);
    expect(first.title["pt-br"]).not.toBe(first.title.en);
  });

  it("does not crash on the quest of a post that was deleted since the save: it is named from its id", () => {
    const panel = show(setFlag(setFlag(createState(), "quest.post.coding.deleted-long-ago.started"), "quest.gone_for_good.done"));
    expect(within(panel).getByText("Coding deleted long ago")).toBeInTheDocument();
    expect(within(panel).getByText("Gone for good")).toBeInTheDocument();
  });
});
