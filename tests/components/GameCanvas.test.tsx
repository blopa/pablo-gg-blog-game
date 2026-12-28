import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { postApi } from "@/lib/api";
import { questFlag } from "@/lib/dialog/logic";
import { buildPostIndex } from "@/lib/api";
import { buildQuestWorld } from "@/lib/quests/world";
import type { Emitter, GameEvents } from "@/lib/events";
import { postFlag } from "@/lib/post-ids";
import { SAVE_KEY, SAVE_VERSION } from "@/lib/save";
import { addItem, createState, setFlag } from "@/lib/state";
import { loadGameStrings } from "@/lib/strings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPLASH_MIN_MS } from "@/lib/splash-hold";
import { mockGamepad, mockMatchMedia, realUiData } from "./helpers";

const destroy = vi.fn();
const createGame = vi.fn();

vi.mock("@/lib/phaser/createGame", () => ({ createGame: (...args: unknown[]) => createGame(...args) }));

import GameCanvas, { HINT_MS } from "@/components/GameCanvas";
import type { DialogView } from "@/lib/dialog/engine";

const labels = { ...loadGameStrings("en"), loading: "Loading...", error: "Broken", health: "Health" };
const t = (en: string, ptBr = `${en} (pt)`) => ({ en, "pt-br": ptBr });

beforeEach(() => {
  destroy.mockReset();
  createGame.mockReset().mockReturnValue({ destroy });
  localStorage.clear();
  postApi.clear();
  // jsdom does not scroll; the book reader does.
  HTMLElement.prototype.scrollBy = vi.fn() as never;
  HTMLElement.prototype.scrollTo = vi.fn() as never;
});
afterEach(() => {
  vi.unstubAllGlobals();
  postApi.clear();
});

const mount = async (lang: "en" | "pt-br" = "en", options: { play?: boolean } = {}) => {
  const view = render(<GameCanvas lang={lang} labels={lang === "en" ? labels : { ...loadGameStrings("pt-br") }} data={realUiData()} />);
  await waitFor(() => expect(createGame).toHaveBeenCalled());
  const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
  if (options.play) await play(bus);
  return { ...view, bus };
};

/** The world says it is ready, and the player picks New game on the title screen. */
const play = async (bus: Emitter<GameEvents>) => {
  act(() => bus.emit("game:ready", {}));
  fireEvent.click(await screen.findByRole("menuitem", { name: /New game|Novo jogo/ }));
};

const stubBlog = (posts: Record<string, unknown>[] = []) => {
  type Reply = { ok: boolean; status: number; json: () => Promise<unknown> };
  const fetch = vi.fn(async (path: string): Promise<Reply> => ({ ok: path === "/game/blog/en/blog.json", status: path === "/game/blog/en/blog.json" ? 200 : 404, json: async () => posts }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const blogPost = (category: string, slug: string, title: string, date = "2024-01-01") => ({
  url: `/en/blog/${category}/${slug}/`,
  api: `/en/blog/${category}/${slug}.json`,
  title,
  subtitle: "",
  date,
  category,
  tags: [],
  readingTime: 2,
  excerpt: "",
  translation: null,
});

const writeSave = (over: Record<string, unknown> = {}) =>
  localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({ version: SAVE_VERSION, state: createState(), hp: 4, map: "sandbox", position: { x: 1, y: 2 }, playedMs: 125_000, posts: [], savedAt: Date.UTC(2026, 0, 2, 10, 0), ...over }),
  );
const press = (key: string) => fireEvent.keyDown(window, { key });

describe("GameCanvas", () => {
  it("shows the loading text, then hands a container to the game, and keeps loading until the world is ready", async () => {
    render(<GameCanvas lang="en" labels={labels} data={realUiData()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading...");

    await waitFor(() => expect(createGame).toHaveBeenCalledTimes(1));
    expect(createGame.mock.calls[0][0]).toBeInstanceOf(HTMLElement);
    expect(screen.getByRole("status")).toHaveTextContent("Loading...");

    act(() => (createGame.mock.calls[0][1] as Emitter<GameEvents>).emit("game:ready", {}));
    await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
  });

  it("boots behind the GNAF splash, which hides once the world is ready", async () => {
    const { container } = render(<GameCanvas lang="en" labels={labels} data={realUiData()} />);
    const splash = container.querySelector(".gnaf-splash") as HTMLElement;
    expect(splash).not.toBeNull();
    expect(splash.hasAttribute("data-hidden")).toBe(false);
    expect(screen.getByRole("img", { name: /GNAF/ })).toBeInTheDocument();

    await waitFor(() => expect(createGame).toHaveBeenCalledTimes(1));
    act(() => (createGame.mock.calls[0][1] as Emitter<GameEvents>).emit("game:ready", {}));
    // Ready now, but the logo stays up for its minimum time first.
    expect(splash.hasAttribute("data-hidden")).toBe(false);
    await waitFor(() => expect(splash.hasAttribute("data-hidden")).toBe(true), { timeout: SPLASH_MIN_MS + 1500 });
  });

  it("gives the game the event bus and the save store it shares with the overlays", async () => {
    await mount();
    const [, bus, saves] = createGame.mock.calls[0];
    expect(typeof bus.emit).toBe("function");
    expect(saves).toEqual(expect.objectContaining({ load: expect.any(Function), save: expect.any(Function), clear: expect.any(Function) }));
  });

  it("destroys the game, with its canvas, when it unmounts", async () => {
    const { unmount } = render(<GameCanvas lang="en" labels={labels} data={realUiData()} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    unmount();
    expect(destroy).toHaveBeenCalledWith(true);
  });

  it("does not start a game that was unmounted before Phaser finished loading", async () => {
    const { unmount } = render(<GameCanvas lang="en" labels={labels} data={realUiData()} />);
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(createGame).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it("shows an error when the game fails to start", async () => {
    createGame.mockImplementation(() => {
      throw new Error("no webgl");
    });
    render(<GameCanvas lang="en" labels={labels} data={realUiData()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Broken");
    // The error is not left behind the logo.
    expect(document.querySelector(".gnaf-splash")?.hasAttribute("data-hidden")).toBe(true);
  });

  it("gives the game an event bus and shows the health it reports", async () => {
    const { bus } = await mount("en", { play: true });
    expect(screen.queryByRole("img", { name: /Health/ })).toBeNull();

    act(() => bus.emit("hud", { hp: 4, maxHp: 6 }));
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();

    act(() => bus.emit("hud", { hp: 1, maxHp: 6 }));
    expect(screen.getByRole("img", { name: "Health: 1/6" })).toBeInTheDocument();
  });

  it("stops listening to the game when it unmounts", async () => {
    const { unmount, bus } = await mount();
    unmount();
    expect(() => bus.emit("hud", { hp: 2, maxHp: 6 })).not.toThrow();
  });
});

describe("GameCanvas controls hint", () => {
  it("writes the hint along the bottom from the key bindings, in the page's language", async () => {
    await mount();
    const hint = screen.getByText(/Attack: Z or X/);
    expect(hint).toHaveTextContent("Move: ↑←↓→ or WASD · Attack: Z or X · Roll: Space or Shift · Talk or use: E · Use tool: C or Q · Paper plane: V or F · Inventory: I or Tab · Journal: J · Map: M · Pause: Esc · Gamepad works too.");
    expect(hint).toHaveClass("hidden", "md:block");
  });

  it("leaves once the game is well on its way, and not while the title screen waits", async () => {
    const { bus } = await mount();
    vi.useFakeTimers();
    try {
      act(() => void vi.advanceTimersByTime(HINT_MS * 2));
      expect(screen.getByText(/Attack: Z or X/)).toBeInTheDocument();
      act(() => bus.emit("game:start", { mode: "new" }));
      act(() => void vi.advanceTimersByTime(HINT_MS - 1));
      expect(screen.getByText(/Attack: Z or X/)).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1));
      expect(screen.queryByText(/Attack: Z or X/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not there on a phone, where the buttons have their names on them", async () => {
    const media = mockMatchMedia({ "pointer: coarse": true });
    try {
      await mount();
      expect(screen.queryByText(/Attack: Z or X/)).toBeNull();
    } finally {
      media.restore();
    }
  });

  it("follows the bindings it is given: rebinding a key rewrites the hint", async () => {
    const data = realUiData();
    data.controls.world.attack.keys = ["K"];
    render(<GameCanvas lang="en" labels={labels} data={data} />);
    expect(screen.getByText(/Attack: K/)).toBeInTheDocument();
    await waitFor(() => expect(createGame).toHaveBeenCalled());
  });

  it("is in Portuguese on the Portuguese page", async () => {
    await mount("pt-br");
    expect(screen.getByText(/Atacar: Z ou X/)).toBeInTheDocument();
  });

  it("fetches the menus and bindings from /game when it is not given them, and shows the title menu from them", async () => {
    const real = realUiData();
    const files: Record<string, unknown> = { "/game/controls.json": real.controls, "/game/menus.json": real.menus, "/game/quests.json": Object.values(real.quests), "/game/conditions.json": real.conditions, "/game/items.json": Object.values(real.items), "/game/credits.json": real.credits, "/game/game.json": {}, "/game/quest-slots.json": real.slots, "/game/quest-templates.json": null };
    vi.stubGlobal("fetch", vi.fn(async (path: string) => ({ ok: path in files, status: path in files ? 200 : 404, json: async () => files[path] })));
    render(<GameCanvas lang="en" labels={labels} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
    act(() => bus.emit("game:ready", {}));
    expect(await screen.findByRole("menuitem", { name: "New game" })).toBeInTheDocument();
  });

  it("shows an error when the menus and bindings cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    render(<GameCanvas lang="en" labels={labels} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Broken");
  });
});

describe("GameCanvas overlays", () => {
  const say: DialogView = { kind: "say", node: "a", speaker: t("Elder", "Ancião"), text: t("Hello", "Olá") };

  it("shows the talk hint while the hero stands next to someone, and hides it again", async () => {
    const { bus } = await mount("en", { play: true });
    expect(screen.queryByText("Talk")).toBeNull();
    act(() => bus.emit("prompt", { label: "prompt_talk", gamepad: false }));
    expect(screen.getByText("Talk").closest("p")).toHaveTextContent("E");
    expect(screen.getByText("Talk")).toBeInTheDocument();
    expect(screen.queryByText("A")).toBeNull();

    act(() => bus.emit("prompt", { label: "prompt_talk", gamepad: true }));
    expect(screen.getByText("A")).toBeInTheDocument();

    act(() => bus.emit("prompt", null));
    expect(screen.queryByText("Talk")).toBeNull();
  });

  it("opens a dialogue box on dialog:open, in the language of the page, and closes it on dialog:close", async () => {
    const { bus } = await mount("pt-br");
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    const box = screen.getByRole("dialog");
    expect(box).toHaveTextContent("Ancião");
    expect(box).toHaveAccessibleDescription("Olá");

    act(() => bus.emit("dialog:close", { npc: "elder" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("replaces the talk hint while a dialogue is open", async () => {
    const { bus } = await mount();
    act(() => bus.emit("prompt", { label: "prompt_talk", gamepad: false }));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    expect(screen.queryByText("Talk")).toBeNull();
  });

  it("answers advance on Enter once the line is complete", async () => {
    const { bus } = await mount();
    const answers: unknown[] = [];
    bus.on("dialog:answer", (answer) => answers.push(answer));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(answers).toEqual([{ type: "advance" }]);
  });

  it("types a repeated node again: every view is a new box", async () => {
    const { bus } = await mount();
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByRole("dialog").querySelector("p[aria-hidden='true']")).toHaveTextContent("Hello");
    act(() => bus.emit("dialog:view", { npc: "elder", view: say }));
    expect(screen.getByRole("dialog").querySelector("p[aria-hidden='true']")?.textContent).toBe("");
  });

  it("shows the options of a question, hides the ones the engine left out, and answers with the index picked", async () => {
    const { bus } = await mount();
    const answers: unknown[] = [];
    bus.on("dialog:answer", (answer) => answers.push(answer));
    const choice: DialogView = {
      kind: "choice",
      node: "menu",
      speaker: t("Elder"),
      text: t("What now?"),
      options: [
        { index: 0, text: t("Who?"), enabled: true },
        { index: 2, text: t("Herb"), enabled: false },
        { index: 3, text: t("Bye"), enabled: true },
      ],
    };
    act(() => bus.emit("dialog:open", { npc: "elder", view: choice }));
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByRole("listbox", { name: "Answers" })).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
    expect(screen.getByRole("option", { name: /Herb/ })).toHaveAttribute("aria-disabled", "true");

    fireEvent.keyDown(window, { key: "2" });
    expect(answers).toEqual([]);
    fireEvent.click(screen.getByRole("option", { name: /Bye/ }));
    expect(answers).toEqual([{ type: "choose", index: 3 }]);
  });

  it("lets the keyboard pick an answer: arrows to move, Enter to pick", async () => {
    const { bus } = await mount();
    const answers: unknown[] = [];
    bus.on("dialog:answer", (answer) => answers.push(answer));
    const choice: DialogView = {
      kind: "choice",
      node: "menu",
      speaker: t("Elder"),
      text: t("What now?"),
      options: [
        { index: 0, text: t("Who?"), enabled: true },
        { index: 1, text: t("Heal"), enabled: true },
        { index: 2, text: t("Bye"), enabled: true },
      ],
    };
    act(() => bus.emit("dialog:open", { npc: "elder", view: choice }));
    // The first Enter finishes the question, the arrows and the second Enter belong to the answers.
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(answers).toEqual([{ type: "choose", index: 1 }]);
  });

  it("closes the conversation on Escape", async () => {
    const { bus } = await mount();
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(closed).toEqual([{ overlay: "dialog" }]);
  });

  it("opens the inventory in browse mode, read-only, and tells the game when it is closed", async () => {
    const { bus } = await mount();
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() => bus.emit("inventory:open", { mode: "browse", slots: [{ id: "herb", name: t("Herb"), description: t("A herb"), icon: "ui/plant.png", count: 2 }] }));
    expect(screen.getByRole("dialog", { name: "Inventory" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Give" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(closed).toEqual([{ overlay: "inventory" }]);

    act(() => bus.emit("inventory:close", {}));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the inventory in pick mode over a request, with what was asked, and answers with the item", async () => {
    const { bus } = await mount();
    const answers: unknown[] = [];
    bus.on("dialog:answer", (answer) => answers.push(answer));
    const request: DialogView = { kind: "request_item", node: "ask", speaker: t("Elder"), text: t("Show me an herb."), item: "herb" };
    act(() => bus.emit("dialog:open", { npc: "elder", view: request }));
    act(() => bus.emit("inventory:open", { mode: "pick", npc: "elder", slots: [{ id: "herb", name: t("Herb"), description: t("A herb"), icon: "ui/plant.png", count: 2 }] }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByText(/Show me an herb/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Give" }));
    expect(answers).toEqual([{ type: "pick", item: "herb" }]);
  });

  it("cancels a request when the inventory is closed", async () => {
    const { bus } = await mount();
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() => bus.emit("inventory:open", { mode: "pick", slots: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(closed).toEqual([{ overlay: "inventory" }]);
  });
});

describe("GameCanvas title screen", () => {
  it("shows the title when the world is ready, with a disabled Continue when there is no save", async () => {
    const { bus } = await mount();
    expect(screen.queryByRole("dialog", { name: "The Lost Pages" })).toBeNull();
    act(() => bus.emit("game:ready", {}));
    expect(screen.getByRole("dialog", { name: "The Lost Pages" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Continue/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("No saved game yet.")).toBeInTheDocument();
  });

  it("shows the time played and the date of the save, and Continue starts from it", async () => {
    writeSave();
    const { bus } = await mount();
    const started: unknown[] = [];
    bus.on("game:start", (payload) => started.push(payload));
    act(() => bus.emit("game:ready", {}));
    expect(screen.getByText(/Played 2:05, saved Jan 2, 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Continue/ }));
    expect(started).toEqual([{ mode: "continue" }]);
    expect(screen.queryByRole("dialog", { name: "The Lost Pages" })).toBeNull();
  });

  it("starts a new game at once when there is no save", async () => {
    const { bus } = await mount();
    const started: unknown[] = [];
    bus.on("game:start", (payload) => started.push(payload));
    await play(bus);
    expect(started).toEqual([{ mode: "new" }]);
  });

  it("asks before a new game over a save, and starts it only when confirmed", async () => {
    writeSave();
    const { bus } = await mount();
    const started: unknown[] = [];
    bus.on("game:start", (payload) => started.push(payload));
    act(() => bus.emit("game:ready", {}));
    fireEvent.click(screen.getByRole("menuitem", { name: /New game/ }));
    expect(started).toEqual([]);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("menuitem", { name: /Yes, start over/ }));
    expect(started).toEqual([{ mode: "new" }]);
  });

  it("resets the save after confirmation: the stored save is gone and Continue is disabled again", async () => {
    writeSave();
    const { bus } = await mount();
    act(() => bus.emit("game:ready", {}));
    fireEvent.click(screen.getByRole("menuitem", { name: /Reset save/ }));
    expect(localStorage.getItem(SAVE_KEY)).not.toBeNull();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("menuitem", { name: "Delete the save" }));
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(screen.getByRole("menuitem", { name: /^Continue/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("No saved game yet.")).toBeInTheDocument();
  });

  it("does not open the pause menu with Escape, and has no HUD, while on the title screen", async () => {
    const { bus } = await mount();
    act(() => bus.emit("game:ready", {}));
    act(() => bus.emit("hud", { hp: 4, maxHp: 6 }));
    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Paused" })).toBeNull();
    expect(screen.queryByRole("img", { name: /Health/ })).toBeNull();
  });

  it("warns about blocked storage", async () => {
    const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const { bus } = await mount();
    act(() => bus.emit("game:ready", {}));
    expect(screen.getByRole("note")).toHaveTextContent("Your browser blocks saving");
    // And the game is still one click away.
    fireEvent.click(screen.getByRole("menuitem", { name: /New game/ }));
    expect(screen.queryByRole("dialog", { name: "The Lost Pages" })).toBeNull();
    spy.mockRestore();
  });

  it("is in Portuguese on the Portuguese page", async () => {
    const { bus } = await mount("pt-br");
    act(() => bus.emit("game:ready", {}));
    expect(screen.getByRole("dialog", { name: "As Páginas Perdidas" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Novo jogo/ })).toBeInTheDocument();
    expect(within(screen.getByRole("menuitem", { name: /Voltar pro blog/ })).getByRole("link")).toHaveAttribute("href", "https://pablo.gg/pt-br/");
  });
});

describe("GameCanvas holds the world still", () => {
  const pauses = (bus: Emitter<GameEvents>) => {
    const log: boolean[] = [];
    bus.on("game:pause", ({ paused }) => log.push(paused));
    return log;
  };

  it("pauses behind the title screen and resumes when the game starts", async () => {
    const { bus } = await mount();
    const log = pauses(bus);
    act(() => bus.emit("game:ready", {}));
    await play(bus);
    expect(log.at(-1)).toBe(false);
  });

  it("pauses while the pause menu is open, and resumes when it closes", async () => {
    const { bus } = await mount("en", { play: true });
    const log = pauses(bus);
    press("Escape");
    expect(log).toEqual([true]);
    press("Escape");
    expect(log).toEqual([true, false]);
  });

  it("stays paused while the journal is opened from the pause menu, until both are closed", async () => {
    const { bus } = await mount("en", { play: true });
    const log = pauses(bus);
    press("Escape");
    fireEvent.click(screen.getByRole("menuitem", { name: "Journal" }));
    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
    expect(log).toEqual([true]);
    press("Escape");
    expect(log).toEqual([true, false]);
  });
});

describe("GameCanvas pause menu", () => {
  it("opens with Escape and closes with Escape", async () => {
    await mount("en", { play: true });
    press("Escape");
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Paused" })).toBeNull();
  });

  it("opens with the gamepad's Start button", async () => {
    const pad = mockGamepad();
    await mount("en", { play: true });
    pad.hold({ start: true });
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument());
    pad.restore();
  });

  it("Resume closes it", async () => {
    await mount("en", { play: true });
    press("Escape");
    press("Enter");
    expect(screen.queryByRole("dialog", { name: "Paused" })).toBeNull();
  });

  it("Save now asks the game to save", async () => {
    const { bus } = await mount("en", { play: true });
    const saves: unknown[] = [];
    bus.on("game:save", (payload) => saves.push(payload));
    press("Escape");
    fireEvent.click(screen.getByRole("menuitem", { name: "Save now" }));
    expect(saves).toHaveLength(1);
    // The menu stays open, so the toast that answers is seen under it.
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
  });

  it("shows the save notice under the pause menu", async () => {
    const { bus } = await mount("en", { play: true });
    press("Escape");
    act(() => bus.emit("toast", { kind: "saved" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("opens the inventory from the menu, with what the game last reported, and Escape closes only the inventory", async () => {
    const { bus } = await mount("en", { play: true });
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() =>
      bus.emit("game:state", {
        state: addItem(createState(), "herb", 2),
        slots: [{ id: "herb", name: t("Herb"), description: t("A herb"), icon: "ui/plant.png", count: 2 }],
      }),
    );
    press("Escape");
    fireEvent.click(screen.getByRole("menuitem", { name: "Inventory" }));
    expect(screen.getByRole("dialog", { name: "Inventory" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Herb/ })).toBeInTheDocument();

    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Inventory" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
    // It was the menu's own inventory: the game was never told to close one.
    expect(closed).toEqual([]);
  });

  it("leaves to the blog through a link", async () => {
    await mount("en", { play: true });
    press("Escape");
    expect(within(screen.getByRole("menuitem", { name: "Back to the blog" })).getByRole("link")).toHaveAttribute("href", "https://pablo.gg/en/");
  });
});

describe("GameCanvas: Escape closes the top-most overlay first", () => {
  const say: DialogView = { kind: "say", node: "a", speaker: t("Elder"), text: t("Hello") };

  it("closes a conversation with Escape and does not also open the pause menu", async () => {
    const { bus } = await mount("en", { play: true });
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    press("Escape");
    expect(closed).toEqual([{ overlay: "dialog" }]);
    act(() => bus.emit("dialog:close", { npc: "elder" }));
    expect(screen.queryByRole("dialog", { name: "Paused" })).toBeNull();
    // Now nothing is open, so the next one is the pause menu's.
    press("Escape");
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
  });

  it("does not open the journal with J while a conversation is open", async () => {
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    press("j");
    expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
  });

  it("closes a book opened over a conversation first, then the conversation", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    const { bus } = await mount("en", { play: true });
    const closed: unknown[] = [];
    bus.on("overlay:close", (payload) => closed.push(payload));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    act(() => bus.emit("book:open", { post: "coding/my-post" }));
    expect(await screen.findByRole("dialog", { name: /Reading|My post/ })).toBeInTheDocument();

    press("Escape");
    expect(screen.queryByRole("dialog", { name: /Reading|My post/ })).toBeNull();
    // The conversation is still there, and was not told to close.
    expect(screen.getByRole("dialog", { name: "Conversation" })).toBeInTheDocument();
    expect(closed).toEqual([]);

    press("Escape");
    expect(closed).toEqual([{ overlay: "dialog" }]);
  });

  it("keeps the conversation from answering Enter while the book is over it", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    const { bus } = await mount("en", { play: true });
    const answers: unknown[] = [];
    bus.on("dialog:answer", (payload) => answers.push(payload));
    act(() => bus.emit("dialog:open", { npc: "elder", view: say }));
    // Finish the typing first, so the next Enter would advance.
    press("Enter");
    act(() => bus.emit("book:open", { post: "coding/my-post" }));
    press("Enter");
    press(" ");
    expect(answers).toEqual([]);
  });

  it("closes the journal, opened by J, with Escape or J, and only that", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    await mount("en", { play: true });
    press("j");
    expect(screen.getByRole("dialog", { name: "Journal" })).toBeInTheDocument();
    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Paused" })).toBeNull();
    press("J");
    press("J");
    expect(screen.queryByRole("dialog", { name: "Journal" })).toBeNull();
  });

  it("opens the journal with the gamepad's Back button", async () => {
    const pad = mockGamepad();
    await mount("en", { play: true });
    pad.hold({ back: true });
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Journal" })).toBeInTheDocument());
    pad.restore();
  });
});

describe("GameCanvas journal and book", () => {
  const blog = () =>
    stubBlog([
      blogPost("coding", "my-post", "My post", "2024-03-01"),
      blogPost("games", "other", "Other post", "2024-01-01"),
      blogPost("tips", "secret", "Secret post", "2020-01-01"),
    ]);
  const unlocked = () => ({ state: setFlag(setFlag(createState(), postFlag("coding/my-post")), "quest.herbs.started"), slots: [] });

  it("lists the posts unlocked, counted against the whole blog, as the game reports them", async () => {
    blog();
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("game:state", unlocked()));
    press("j");
    expect(await screen.findByText("Found 1/3")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /My post/ })).toBeInTheDocument();
    expect(screen.queryByText("Other post")).toBeNull();
    expect(screen.queryByText("Secret post")).toBeNull();
  });

  it("shows the quests set by the dialogue flags", async () => {
    blog();
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("game:state", unlocked()));
    press("j");
    press("ArrowRight");
    expect(screen.getByRole("list", { name: "Quests" })).toHaveTextContent("Herbs");
  });

  it("opens a post from the journal in the book, and Escape goes back to the journal", async () => {
    const fetch = blog();
    fetch.mockImplementation(async (path: string) => ({
      ok: true,
      status: 200,
      json: async () => (path === "/game/blog/en/blog.json" ? [blogPost("coding", "my-post", "My post")] : { ...blogPost("coding", "my-post", "My post"), content: "The body" }),
    }));
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("game:state", unlocked()));
    press("j");
    fireEvent.click(await screen.findByRole("option", { name: /My post/ }));
    expect(await screen.findByText("The body")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Read on the blog/ })).toHaveAttribute("href", "https://pablo.gg/en/blog/coding/my-post/");

    press("Escape");
    expect(screen.queryByText("The body")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Journal" })).toBeInTheDocument();
  });

  it("opens the book straight away on book:open, and tells the world to pause", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    const { bus } = await mount("en", { play: true });
    const log: boolean[] = [];
    bus.on("game:pause", ({ paused }) => log.push(paused));
    act(() => bus.emit("book:open", { post: "coding/my-post" }));
    expect(screen.getByRole("dialog", { name: /Reading/ })).toBeInTheDocument();
    expect(log).toEqual([true]);
    press("Escape");
    expect(log).toEqual([true, false]);
  });

  it("says why the posts are missing when the API is not there (next dev)", async () => {
    stubBlog([]).mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    await mount("en", { play: true });
    press("j");
    expect(await screen.findByRole("alert")).toHaveTextContent("The post files are written when the site is built");
  });

  it("uses the category names of the site", async () => {
    blog();
    render(<GameCanvas lang="en" labels={labels} categories={{ coding: "Coding stuff" }} data={realUiData()} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
    await play(bus);
    act(() => bus.emit("game:state", unlocked()));
    press("j");
    expect(await screen.findByRole("group", { name: "Coding stuff" })).toBeInTheDocument();
  });
});

describe("GameCanvas HUD", () => {
  const herb = { id: "herb", name: t("Herb", "Erva"), description: t("A herb"), icon: "ui/plant.png", count: 3 };

  it("shows the items the game reports", async () => {
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("game:state", { state: addItem(createState(), "herb", 3), slots: [herb] }));
    expect(within(screen.getByRole("list", { name: "Items" })).getByText("×3")).toBeInTheDocument();
  });

  it("shows a pickup toast in the language of the page, and the toast goes away by itself", async () => {
    // Fake timers that still move with the clock, so the async mount can finish.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { bus } = await mount("pt-br", { play: true });
      act(() => bus.emit("toast", { kind: "item", name: t("Herb", "Erva"), icon: "ui/plant.png", count: 3 }));
      expect(screen.getByText("Pegou Erva ×3")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4000));
      expect(screen.queryByText("Pegou Erva ×3")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows 'Post unlocked' with the title of the post", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    const { bus } = await mount("en", { play: true });
    await screen.findByRole("img", { name: /Health/ }).catch(() => undefined);
    act(() => bus.emit("toast", { kind: "post", post: "coding/my-post" }));
    await waitFor(() => expect(screen.getByText("Post unlocked: My post")).toBeInTheDocument());
  });

  it("falls back to the post's id while the blog is not loaded", async () => {
    stubBlog([]).mockRejectedValue(new TypeError("offline"));
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("toast", { kind: "post", post: "coding/my-post" }));
    expect(screen.getByText("Post unlocked: coding/my-post")).toBeInTheDocument();
  });

  it("shows Saved, and a clear message when the browser blocks saving", async () => {
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("toast", { kind: "saved" }));
    expect(screen.getByText("Saved")).toBeInTheDocument();
    act(() => bus.emit("toast", { kind: "unavailable" }));
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.getByText("Could not save: the browser blocks it.")).toBeInTheDocument();
  });

  it("hides while the journal or the book is open, and comes back", async () => {
    stubBlog([blogPost("coding", "my-post", "My post")]);
    const { bus } = await mount("en", { play: true });
    act(() => bus.emit("hud", { hp: 4, maxHp: 6 }));
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();

    press("j");
    expect(screen.queryByRole("img", { name: /Health/ })).toBeNull();
    press("Escape");
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();

    act(() => bus.emit("book:open", { post: "coding/my-post" }));
    expect(screen.queryByRole("img", { name: /Health/ })).toBeNull();
    press("Escape");
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();
  });

  it("stays out of the way of the back link and the controls hint", async () => {
    const { bus, container } = await mount("en", { play: true });
    act(() => bus.emit("hud", { hp: 4, maxHp: 6 }));
    const hud = screen.getByRole("img", { name: /Health/ }).closest(".pointer-events-none")!;
    expect(hud).toHaveClass("pointer-events-none");
    expect(container.querySelector(".pointer-events-auto")).toBeNull();
  });
});

describe("GameCanvas: quests from the blog", () => {
  const place = "board:village_board";
  const blogPosts = Array.from({ length: 8 }, (_, n) => blogPost("general", `post-${n + 1}`, `Post ${n + 1}`, `2024-02-${String(20 - n).padStart(2, "0")}`));
  const data = () => ({ ...realUiData(), quests: {}, slots: { starterRegion: "general", givers: [], boards: [{ board: "village_board", map: "sandbox", region: "general" }] } });
  /** The quests of the page, built the way the overlays build them. */
  const worldOf = () => {
    const ui = data();
    const index = buildPostIndex(blogPosts as never, "en");
    return buildQuestWorld({ featured: ui.quests, templates: ui.templates, items: ui.items, slots: ui.slots, rules: ui.rules, index, lang: "en", conditions: ui.conditions });
  };

  async function mountBoard() {
    stubBlog(blogPosts);
    const view = render(<GameCanvas lang="en" labels={labels} data={data()} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
    await play(bus);
    return { ...view, bus };
  }
  const openBoard = async (bus: Emitter<GameEvents>) => {
    act(() => bus.emit("board:open", { place }));
    return screen.findByRole("dialog", { name: "Notice board" });
  };

  it("opens a notice board with the quests of the blog's posts, a page at a time, and holds the world still", async () => {
    const { bus } = await mountBoard();
    const paused = vi.fn();
    bus.on("game:pause", paused);
    const board = await openBoard(bus);
    await waitFor(() => expect(within(board).getAllByRole("option")).toHaveLength(5));
    expect(within(board).getByText("Page 1 of 2")).toBeInTheDocument();
    const first = worldOf().catalog[worldOf().offered(place, createState())[0]];
    expect(within(board).getByText(first.title.en)).toBeInTheDocument();
    expect(paused).toHaveBeenLastCalledWith({ paused: true });
    fireEvent.click(within(board).getByRole("button", { name: "Next page" }));
    expect(within(board).getAllByRole("option")).toHaveLength(3);
    expect(within(board).getByText("Page 2 of 2")).toBeInTheDocument();
    press("Escape");
    expect(screen.queryByRole("dialog", { name: "Notice board" })).toBeNull();
    expect(paused).toHaveBeenLastCalledWith({ paused: false });
  });

  it("tells the game which quest was accepted and at which board", async () => {
    const { bus } = await mountBoard();
    const accepted = vi.fn();
    bus.on("quest:accept", accepted);
    const board = await openBoard(bus);
    const id = worldOf().offered(place, createState())[0];
    await waitFor(() => expect(within(board).getAllByRole("option")).toHaveLength(5));
    fireEvent.click(within(within(board).getAllByRole("option")[0]).getByRole("button", { name: "Accept" }));
    expect(accepted).toHaveBeenCalledWith({ quest: id, place });
  });

  it("shows a quest that is being worked on without a button, and one that is ready with Hand in", async () => {
    const { bus } = await mountBoard();
    const turned = vi.fn();
    bus.on("quest:turnin", turned);
    const world = worldOf();
    const [one, two] = world.offered(place, createState());
    let state = setFlag(setFlag(createState(), questFlag(one, "started")), questFlag(two, "started"));
    for (const goal of world.catalog[two].objectives!) {
      const done = goal.done;
      if ("item" in done) state = addItem(state, done.item, done.atLeast ?? 1);
      else if ("counter" in done) state = { ...state, counters: { ...state.counters, [done.counter]: done.atLeast ?? 1 } };
      else if ("flag" in done) state = setFlag(state, done.flag);
    }
    act(() => bus.emit("game:state", { state, slots: [] }));
    const board = await openBoard(bus);
    await waitFor(() => expect(within(board).getAllByRole("option")).toHaveLength(5));
    // The one ready to hand in comes first.
    const rows = within(board).getAllByRole("option");
    expect(within(rows[0]).getByText(world.catalog[two].title.en)).toBeInTheDocument();
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Hand in" }));
    expect(turned).toHaveBeenCalledWith({ quest: two });
    expect(within(rows[1]).getByText(world.catalog[one].title.en)).toBeInTheDocument();
    expect(within(rows[1]).getByText("In progress")).toBeInTheDocument();
    expect(within(rows[1]).queryByRole("button")).toBeNull();
  });

  it("works without the blog: the board is empty and nothing is broken", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    render(<GameCanvas lang="en" labels={labels} data={data()} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
    await play(bus);
    expect(await openBoard(bus)).toHaveTextContent("Nothing on the board right now.");
  });

  it("announces a quest that started, a goal that came true and a quest that finished", async () => {
    const { bus } = await mountBoard();
    act(() => bus.emit("toast", { kind: "quest", status: "started", title: t("Fetch the herb", "Pegue a erva") }));
    act(() => bus.emit("toast", { kind: "goal", text: t("Find an herb", "Achar uma erva") }));
    act(() => bus.emit("toast", { kind: "quest", status: "done", title: t("Fetch the herb", "Pegue a erva") }));
    expect(screen.getByText("New quest: Fetch the herb")).toBeInTheDocument();
    expect(screen.getByText("Goal done: Find an herb")).toBeInTheDocument();
    expect(screen.getByText("Quest done: Fetch the herb")).toBeInTheDocument();
  });

  it("finds the title screen even when the world was ready before the menus were fetched (a race the first run of the suite lost once)", async () => {
    const real = realUiData();
    const files: Record<string, unknown> = {
      "/game/controls.json": real.controls,
      "/game/menus.json": real.menus,
      "/game/quests.json": Object.values(real.quests),
      "/game/conditions.json": real.conditions,
      "/game/items.json": Object.values(real.items),
      "/game/credits.json": real.credits,
      "/game/game.json": {},
      "/game/quest-slots.json": real.slots,
      "/game/quest-templates.json": null,
    };
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      await gate;
      return { ok: path in files, status: path in files ? 200 : 404, json: async () => files[path] };
    }));
    render(<GameCanvas lang="en" labels={labels} />);
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    const bus = createGame.mock.calls[0][1] as Emitter<GameEvents>;
    // The game says it is ready while the overlays' files are still on their way: nobody is listening yet.
    act(() => bus.emit("game:ready", {}));
    expect(screen.queryByRole("menuitem", { name: "New game" })).toBeNull();
    await act(async () => release());
    expect(await screen.findByRole("menuitem", { name: "New game" })).toBeInTheDocument();
  });
});
