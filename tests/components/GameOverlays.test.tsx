import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlsContext } from "@/components/ControlsContext";
import GameOverlays, { type CategoryNames } from "@/components/GameOverlays";
import { MAP_TITLE_MS } from "@/components/MapTitle";
import { PANEL_SCREEN } from "@/components/overlayLayer";
import { type Atlas, NO_ATLAS } from "@/lib/atlas";
import { questFlag } from "@/lib/dialog/logic";
import { achievementFlag } from "@/lib/achievements";
import { postApi } from "@/lib/api";
import { type GameEvents, createEmitter } from "@/lib/events";
import { loadGameStrings } from "@/lib/strings";
import type { PlaceInfo } from "@/lib/places/build";
import { postFlag } from "@/lib/post-ids";
import { createSaveStore } from "@/lib/save";
import { createState, setFlag } from "@/lib/state";
import type { UiData } from "@/lib/ui-data";
import { mockMatchMedia, realUiData } from "./helpers";

const labels = loadGameStrings("en");
const categories: CategoryNames = { coding: "Coding Wing", general: "Front Page" };
const t = (en: string, ptBr = `${en} (pt)`) => ({ en, "pt-br": ptBr });

const samplePlaces: PlaceInfo[] = [
  {
    post: "coding/post-new",
    map: "post_coding_post_new",
    category: "coding",
    title: t("Newer Coding Post"),
    date: "2026-02-10",
    biome: "stack",
    stars: 3,
    scraps: 4,
    champion: null,
  },
  {
    post: "coding/post-old",
    map: "post_coding_post_old",
    category: "coding",
    title: t("Older Coding Post"),
    date: "2024-05-01",
    biome: "stack",
    stars: 2,
    scraps: 3,
    champion: null,
  },
];

const blogPost = (category: string, slug: string, title: string, content = "Post body text") => ({
  url: `/en/blog/${category}/${slug}/`,
  api: `/en/blog/${category}/${slug}.json`,
  title,
  subtitle: "A subtitle",
  date: "2025-03-01",
  category,
  tags: [],
  readingTime: 3,
  excerpt: "",
  translation: null,
  content,
});

function stubBlog(posts: ReturnType<typeof blogPost>[]) {
  const byPath = new Map<string, unknown>([
    ["/game/blog/en/blog.json", posts],
    ...posts.map((post): [string, unknown] => [`/game/blog${post.api}`, post]),
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => ({
      ok: byPath.has(input),
      status: byPath.has(input) ? 200 : 404,
      json: async () => byPath.get(input) ?? {},
    })),
  );
}

const press = (key: string) => fireEvent.keyDown(window, { key });

function mountOverlays(over: { data?: Partial<UiData>; play?: boolean } = {}) {
  const base = realUiData();
  const data: UiData = {
    ...base,
    places: {
      ...base.places,
      places: samplePlaces,
      exits: { coding: { map: "hub", target: "coding_door" }, "*": { map: "hub", target: "coding_door" } },
    },
    ...over.data,
  };
  const events = createEmitter<GameEvents>();
  const saves = createSaveStore();
  const pausedLog: boolean[] = [];
  events.on("game:pause", ({ paused }) => pausedLog.push(paused));

  const view = render(
    <ControlsContext.Provider value={data.controls}>
      <GameOverlays events={events} lang="en" labels={labels} saves={saves} categories={categories} data={data} ready />
    </ControlsContext.Provider>,
  );

  if (over.play !== false) {
    fireEvent.click(screen.getByRole("menuitem", { name: "New game" }));
    pausedLog.length = 0;
  }

  return { ...view, events, data, pausedLog };
}

beforeEach(() => {
  localStorage.clear();
  postApi.clear();
  HTMLElement.prototype.scrollBy = vi.fn() as never;
  HTMLElement.prototype.scrollTo = vi.fn() as never;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  postApi.clear();
});

describe("GameOverlays bus events", () => {
  it("shows and hides the boss bar on the boss event, with fallback name and coarse-pointer placement", () => {
    const media = mockMatchMedia({ "pointer: coarse": false });
    try {
      const { events } = mountOverlays();
      expect(screen.queryByRole("meter")).toBeNull();

      act(() => events.emit("boss", { name: t("The Crawler", "O Crawler"), hp: 40, max: 100 }));
      expect(screen.getByText("The Crawler")).toBeInTheDocument();
      const meter = screen.getByRole("meter", { name: labels.boss });
      expect(meter).toHaveAttribute("aria-valuenow", "40");
      expect(meter).toHaveAttribute("aria-valuemax", "100");
      expect(meter.closest(".bottom-10")).not.toBeNull();

      // Coarse pointer moves the boss bar to the top so touch buttons stay clear.
      act(() => media.set("pointer: coarse", true));
      expect(screen.getByRole("meter", { name: labels.boss }).closest(".top-32")).not.toBeNull();

      // Null name falls back to the default boss label.
      act(() => events.emit("boss", { name: null, hp: 15, max: 100 }));
      expect(screen.getByText(labels.boss)).toBeInTheDocument();

      // A dialog hides the boss bar while it is open.
      act(() => events.emit("dialog:open", { npc: "guide", view: { kind: "say", node: "a", speaker: t("Guide"), text: t("Hold on") } }));
      expect(screen.queryByRole("meter")).toBeNull();
      act(() => events.emit("dialog:close", { npc: "guide" }));
      expect(screen.getByRole("meter", { name: labels.boss })).toBeInTheDocument();

      act(() => events.emit("boss", null));
      expect(screen.queryByRole("meter")).toBeNull();
    } finally {
      media.restore();
    }
  });

  it("shows, updates and clears the scraps counter on the scraps event", () => {
    const { events } = mountOverlays();
    expect(screen.queryByRole("status", { name: new RegExp(labels.scraps) })).toBeNull();

    act(() => events.emit("scraps", { found: 2, all: 5 }));
    const chip = screen.getByRole("status", { name: `${labels.scraps}: 2/5` });
    expect(chip).toHaveTextContent("2/5");

    act(() => events.emit("scraps", { found: 5, all: 5 }));
    expect(screen.getByRole("status", { name: `${labels.scraps}: 5/5` })).toHaveAttribute("data-complete", "true");

    act(() => events.emit("scraps", null));
    expect(screen.queryByRole("status", { name: new RegExp(labels.scraps) })).toBeNull();
  });

  it("opens PlacesPanel on places:open, lists the region's places, and emits place:enter when one is chosen", () => {
    const { events, pausedLog } = mountOverlays();
    const entered: unknown[] = [];
    events.on("place:enter", (payload) => entered.push(payload));

    const state = setFlag(createState(), postFlag("coding/post-old"));
    act(() => events.emit("game:state", { state, slots: [] }));
    act(() => events.emit("places:open", { region: "coding" }));

    const dialog = screen.getByRole("dialog", { name: "Coding Wing" });
    expect(dialog).toBeInTheDocument();
    expect(pausedLog).toEqual([true]);

    const options = within(dialog).getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(within(options[0]).getByText("Newer Coding Post")).toBeInTheDocument();
    expect(within(options[0]).getByText(labels.places_new)).toBeInTheDocument();
    expect(within(options[1]).getByText("Older Coding Post")).toBeInTheDocument();
    expect(options[1]).toHaveAttribute("data-found", "true");

    fireEvent.click(within(options[0]).getByRole("button", { name: labels.prompt_enter }));
    expect(entered).toEqual([{ post: "coding/post-new" }]);
    expect(screen.queryByRole("dialog", { name: "Coding Wing" })).toBeNull();
    expect(pausedLog).toEqual([true, false]);
  });

  it("shows MapTitle on map:enter for named maps and post places, and hides it after its duration", () => {
    vi.useFakeTimers();
    const { events } = mountOverlays();

    act(() => events.emit("map:enter", { map: "square", name: t("The Square", "A Praça") }));
    expect(screen.getByText("The Square")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(MAP_TITLE_MS));
    expect(screen.queryByText("The Square")).toBeNull();

    // A post's place shows its biome name above the post title.
    act(() => events.emit("map:enter", { map: "post_coding_post_new", post: "coding/post-new" }));
    expect(screen.getByText("The Stack")).toBeInTheDocument();
    expect(screen.getByText("Newer Coding Post")).toBeInTheDocument();

    // A nameless map shows no title banner.
    act(() => events.emit("map:enter", { map: "empty_room" }));
    expect(screen.queryByText("Newer Coding Post")).toBeNull();
  });

  it("opens BookReader on book:open, renders the post, and closes on Escape", async () => {
    stubBlog([blogPost("coding", "post-new", "Newer Coding Post", "Hello from the book.")]);
    const { events, pausedLog } = mountOverlays();

    act(() => events.emit("book:open", { post: "coding/post-new" }));
    expect(screen.getByRole("dialog", { name: labels.book })).toBeInTheDocument();
    expect(pausedLog).toEqual([true]);

    expect(await screen.findByText("Hello from the book.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Newer Coding Post" })).toBeInTheDocument();

    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Newer Coding Post" })).toBeNull();
    expect(pausedLog).toEqual([true, false]);
  });

  it("passes the code look from a DialogView through to DialogBox", () => {
    const { events } = mountOverlays();
    const snippet = "line 1\n  line 2";
    act(() =>
      events.emit("dialog:open", {
        npc: "tablet",
        view: { kind: "say", node: "code", speaker: t("Tablet"), text: t(snippet), code: true },
      }),
    );
    const dialog = screen.getByRole("dialog", { name: labels.dialog });
    const visible = dialog.querySelector("p[aria-hidden='true']")!;
    expect(visible).toHaveClass("whitespace-pre-wrap", "font-mono");
  });
});

describe("GameOverlays pause and resume", () => {
  it("pauses on title, pause menu, journal, notice board, places and book, and resumes when each closes", () => {
    stubBlog([blogPost("coding", "post-new", "Newer Coding Post")]);
    const { events, pausedLog } = mountOverlays({ play: false });

    // Starts paused on the title screen, resumes when playing begins.
    expect(pausedLog).toEqual([true]);
    fireEvent.click(screen.getByRole("menuitem", { name: "New game" }));
    expect(pausedLog).toEqual([true, false]);

    // Pause menu.
    press("Escape");
    expect(screen.getByRole("dialog", { name: labels.pause })).toBeInTheDocument();
    expect(pausedLog.at(-1)).toBe(true);
    press("Escape");
    expect(pausedLog.at(-1)).toBe(false);

    // Journal.
    press("j");
    expect(screen.getByRole("dialog", { name: labels.journal })).toBeInTheDocument();
    expect(pausedLog.at(-1)).toBe(true);
    press("Escape");
    expect(pausedLog.at(-1)).toBe(false);

    // Notice board.
    act(() => events.emit("board:open", { place: "board:main" }));
    expect(screen.getByRole("dialog", { name: labels.board_title })).toBeInTheDocument();
    expect(pausedLog.at(-1)).toBe(true);
    press("Escape");
    expect(pausedLog.at(-1)).toBe(false);

    // Places panel.
    act(() => events.emit("places:open", { region: "coding" }));
    expect(screen.getByRole("dialog", { name: "Coding Wing" })).toBeInTheDocument();
    expect(pausedLog.at(-1)).toBe(true);
    press("Escape");
    expect(pausedLog.at(-1)).toBe(false);

    // Book reader.
    act(() => events.emit("book:open", { post: "coding/post-new" }));
    expect(screen.getByRole("dialog", { name: labels.book })).toBeInTheDocument();
    expect(pausedLog.at(-1)).toBe(true);
    press("Escape");
    expect(pausedLog.at(-1)).toBe(false);
  });

  it("opens AchievementsPanel from the pause menu, stays paused until both close, and reflects earned state", () => {
    const { events, data, pausedLog } = mountOverlays();
    const first = data.achievements[0];
    act(() => events.emit("game:state", { state: setFlag(createState(), achievementFlag(first.id)), slots: [] }));

    press("Escape");
    expect(pausedLog).toEqual([true]);
    fireEvent.click(screen.getByRole("menuitem", { name: labels.achievements }));

    const panel = screen.getByRole("dialog", { name: labels.achievements });
    expect(panel).toBeInTheDocument();
    expect(within(panel).getByText(`1 of ${data.achievements.length}`)).toBeInTheDocument();
    expect(within(panel).getAllByRole("option")[0]).toHaveAttribute("data-earned", "true");

    // Closing achievements returns to the pause menu without resuming the game yet.
    press("Escape");
    expect(screen.queryByRole("dialog", { name: labels.achievements })).toBeNull();
    expect(screen.getByRole("dialog", { name: labels.pause })).toBeInTheDocument();
    expect(pausedLog).toEqual([true]);

    // Closing the pause menu resumes the game.
    press("Escape");
    expect(screen.queryByRole("dialog", { name: labels.pause })).toBeNull();
    expect(pausedLog).toEqual([true, false]);
  });
});

describe("GameOverlays world map and goal", () => {
  const atlas: Atlas = {
    ...NO_ATLAS,
    width: 40,
    height: 20,
    rooms: [
      { map: "hub", name: t("The Hub"), region: "coding", x: 0, y: 0, width: 16, height: 16 },
      { map: "woods", name: t("The Woods"), x: 22, y: 0, width: 16, height: 16 },
    ],
    roads: [{ between: ["hub", "woods"], path: [[15, 8], [22, 8]] }],
    inside: { hut: { room: "hub", x: 3, y: 3 } },
    people: { guide: { room: "hub", x: 9, y: 9 } },
    passages: { coding: { room: "hub", x: 12, y: 5 }, "*": { room: "hub", x: 12, y: 5 } },
  };
  const quests = {
    first: { id: "first", title: t("Find the guide"), description: t("d"), story: true, objectives: [{ text: t("Talk to the guide"), done: { flag: "spoke.guide" } }] },
    page: { id: "page", title: t("Its page"), description: t("d"), post: "coding/post-new", objectives: [{ text: t("Go to the end of it"), done: { flag: postFlag("coding/post-new") } }] },
  };
  const started = (...ids: string[]) => ids.reduce((state, id) => setFlag(state, questFlag(id, "started")), createState());
  const mark = (name: string) => document.querySelector(`[data-mark="${name}"]`)?.getAttribute("transform") ?? null;
  const play = (state = started("first", "page")) => {
    const mounted = mountOverlays({ data: { atlas, quests } });
    act(() => mounted.events.emit("game:state", { state, slots: [] }));
    return mounted;
  };

  it("keeps the next goal of the story on screen, and the one of the post in its place", () => {
    const { events } = play();
    const goal = () => screen.getByRole("region", { name: labels.goal });
    expect(goal()).toHaveTextContent("Talk to the guide");
    act(() => events.emit("map:enter", { map: "post_coding_post_new", post: "coding/post-new" }));
    expect(goal()).toHaveTextContent("Go to the end of it");
    act(() => events.emit("map:enter", { map: "hub", name: t("The Hub") }));
    expect(goal()).toHaveTextContent("Talk to the guide");
    act(() => events.emit("game:state", { state: setFlag(started("first"), questFlag("first", "done")), slots: [] }));
    expect(screen.queryByRole("region", { name: labels.goal })).toBeNull();
  });

  it("opens the map with its key, holds the world still, and marks him and the goal", () => {
    const { events, pausedLog } = play();
    act(() => events.emit("map:enter", { map: "hub", name: t("The Hub") }));
    press("m");
    act(() => events.emit("hero:at", { map: "hub", x: 5 * 16 + 3, y: 6 * 16 + 9 }));
    expect(screen.getByRole("dialog", { name: labels.map })).toBeInTheDocument();
    expect(pausedLog).toEqual([true]);
    expect(mark("here")).toBe("translate(3 4)");
    expect(mark("goal")).toBe("translate(7 1)");
    expect(screen.getByText("0/2")).toBeInTheDocument();
    act(() => events.emit("hero:at", { map: "hut", x: 20, y: 20 }));
    expect(mark("here")).toBe("translate(1 1)");
    press("m");
    expect(screen.queryByRole("dialog", { name: labels.map })).toBeNull();
    expect(pausedLog).toEqual([true, false]);
  });

  it("shows the way in while he is in the place of a post, and opens from the pause menu too", () => {
    const { events } = play();
    act(() => events.emit("map:enter", { map: "post_coding_post_new", post: "coding/post-new" }));
    act(() => events.emit("hero:at", { map: "post_coding_post_new", x: 500, y: 500 }));
    press("Escape");
    fireEvent.click(screen.getByRole("menuitem", { name: labels.map }));
    expect(mark("here")).toBe("translate(10 3)");
  });

  it("does not greet him again with the name of the place after a panel was open", () => {
    vi.useFakeTimers();
    const { events } = play();
    act(() => events.emit("map:enter", { map: "hub", name: t("The Hub") }));
    act(() => void vi.advanceTimersByTime(MAP_TITLE_MS));
    press("j");
    press("Escape");
    expect(screen.queryByText("The Hub")).toBeNull();
  });
});

describe("GameOverlays book", () => {
  it("leafs through the posts found, newest first, and tells the game which were read", async () => {
    stubBlog([{ ...blogPost("coding", "a", "Post A"), date: "2025-01-01" }, { ...blogPost("tips", "b", "Post B"), date: "2025-02-01" }, { ...blogPost("tips", "locked", "Locked"), date: "2025-03-01" }]);
    const { events } = mountOverlays();
    const read: string[] = [];
    events.on("book:read", ({ post }) => read.push(post));
    act(() => events.emit("game:state", { state: ["coding/a", "tips/b"].reduce((state, id) => setFlag(state, postFlag(id)), createState()), slots: [] }));
    act(() => events.emit("book:open", { post: "coding/a" }));
    expect(await screen.findByRole("heading", { name: "Post A", level: 3 })).toBeInTheDocument();
    expect(screen.getByText("2/2")).toBeInTheDocument();
    expect(screen.queryByText("Locked")).toBeNull();
    fireEvent.scroll(screen.getByRole("region", { name: "Post A" }));
    expect(read).toEqual(["coding/a"]);
    fireEvent.click(screen.getByRole("button", { name: /Post B/ }));
    expect(await screen.findByRole("heading", { name: "Post B", level: 3 })).toBeInTheDocument();
  });
});

describe("GameOverlays panels", () => {
  // A panel in a row that grows with its content runs off the bottom of the screen: the end of a long journal could not be reached.
  it("gives every full-screen panel a row exactly as high as the screen, over the link back to the blog", () => {
    const { events } = mountOverlays();
    const expectLaidOut = () => expect(screen.getByRole("dialog").parentElement).toHaveClass(...PANEL_SCREEN.split(" "));
    for (const key of ["j", "m"]) {
      press(key);
      expectLaidOut();
      press("Escape");
    }
    act(() => events.emit("places:open", { region: "coding" }));
    expectLaidOut();
    press("Escape");
    act(() => events.emit("board:open", { place: "board:x" }));
    expectLaidOut();
    press("Escape");
    act(() => events.emit("book:open", { post: "coding/a" }));
    expectLaidOut();
    expect(PANEL_SCREEN).toContain("grid-rows-1");
  });
});
