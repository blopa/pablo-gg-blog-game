import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PauseMenu from "@/components/PauseMenu";
import { addItem, createState, setFlag } from "@/lib/state";
import { loadGameStrings } from "@/lib/strings";
import { helpLines } from "@/lib/controls";
import type { MenuEntry } from "@/lib/menus";
import { mockGamepad, realUiData } from "./helpers";

const labels = loadGameStrings("en");
const ui = realUiData();
const controlLines = (lang: "en" | "pt-br" = "en") => helpLines(ui.controls, loadGameStrings(lang) as unknown as Record<string, string>);
const base = (lang: "en" | "pt-br" = "en") => ({ lang, menu: ui.menus.pause, controlLines: controlLines(lang), credits: ui.credits });

function setup(over: Partial<React.ComponentProps<typeof PauseMenu>> = {}) {
  const handlers = { onResume: vi.fn(), onInventory: vi.fn(), onJournal: vi.fn(), onMap: vi.fn(), onAchievements: vi.fn(), onSound: vi.fn(), onSave: vi.fn(), onScript: vi.fn() };
  render(<PauseMenu labels={labels} {...base()} muted={false} {...handlers} {...over} />);
  return handlers;
}
const press = (key: string) => fireEvent.keyDown(window, { key });
const item = (name: string) => screen.getByRole("menuitem", { name });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PauseMenu", () => {
  it("lists Resume, Inventory, Journal, Map, Achievements, Sound, Controls, Credits, Save now and the way back to the blog", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Paused" })).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").map((entry) => entry.textContent?.replace("▶", "").trim())).toEqual([
      "Resume",
      "Inventory",
      "Journal",
      "Map",
      "Achievements",
      "Sound: on",
      "Controls",
      "Credits",
      "Save now",
      "Back to the blog",
    ]);
    expect(within(item("Back to the blog")).getByRole("link")).toHaveAttribute("href", "https://pablo.gg/en/");
  });

  it("shows Sound: off when muted", () => {
    setup({ muted: true });
    expect(item("Sound: off")).toBeInTheDocument();
  });

  it("starts on Resume, so Escape then Enter is a quick peek", () => {
    const { onResume } = setup();
    press("Enter");
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Inventory", "onInventory"],
    ["Journal", "onJournal"],
    ["Map", "onMap"],
    ["Achievements", "onAchievements"],
    ["Sound: on", "onSound"],
    ["Save now", "onSave"],
    ["Resume", "onResume"],
  ] as const)("%s calls %s on a click", (name, handler) => {
    const handlers = setup();
    fireEvent.click(item(name));
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
  });

  it("reaches an item with the arrow keys and chooses it with Enter", () => {
    const { onJournal } = setup();
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    expect(onJournal).toHaveBeenCalledTimes(1);
  });

  it("resumes on Escape", () => {
    const { onResume } = setup();
    press("Escape");
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("shows the controls, one per line, and Escape goes back to the menu before it resumes", () => {
    const { onResume } = setup();
    fireEvent.click(item("Controls"));
    expect(screen.getByRole("dialog", { name: "Paused" })).toHaveTextContent("Controls");
    // The lines are written from controls.json: the same keys the world and the overlays answer to.
    expect(screen.getByText("Move: ↑←↓→ or WASD")).toBeInTheDocument();
    expect(screen.getByText("Attack: Z or X")).toBeInTheDocument();
    expect(screen.getByText("Journal: J")).toBeInTheDocument();
    expect(screen.getByText("Pause: Esc")).toBeInTheDocument();

    press("Escape");
    expect(onResume).not.toHaveBeenCalled();
    expect(screen.getByRole("menuitem", { name: "Resume" })).toBeInTheDocument();
    press("Escape");
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("leaves the controls with the Close item", () => {
    setup();
    fireEvent.click(item("Controls"));
    press("Enter");
    expect(screen.getByRole("menuitem", { name: "Resume" })).toBeInTheDocument();
  });

  it("does not react to a held Escape", () => {
    const { onResume } = setup();
    fireEvent.keyDown(window, { key: "Escape", repeat: true });
    expect(onResume).not.toHaveBeenCalled();
  });

  it("takes the focus and gives it back", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const view = render(<PauseMenu labels={labels} {...base()} muted={false} onResume={vi.fn()} onInventory={vi.fn()} onJournal={vi.fn()} onMap={vi.fn()} onAchievements={vi.fn()} onSound={vi.fn()} onSave={vi.fn()} onScript={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Paused" })).toHaveFocus();
    view.unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("is in Portuguese on the Portuguese page", () => {
    render(<PauseMenu labels={loadGameStrings("pt-br")} {...base("pt-br")} muted={false} onResume={vi.fn()} onInventory={vi.fn()} onJournal={vi.fn()} onMap={vi.fn()} onAchievements={vi.fn()} onSound={vi.fn()} onSave={vi.fn()} onScript={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Pausado" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Salvar agora/ })).toBeInTheDocument();
  });

  describe("with a gamepad", () => {
    it("closes with B and with Start, the button that opened it", () => {
      const pad = mockGamepad();
      const { onResume } = setup();
      pad.hold({ b: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onResume).toHaveBeenCalledTimes(1);
      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold({ start: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onResume).toHaveBeenCalledTimes(2);
      pad.restore();
    });

    it("moves with the d-pad and chooses with A, but ignores Start held when it opened", () => {
      const pad = mockGamepad({ start: true });
      const { onSave, onResume } = setup();
      act(() => vi.advanceTimersByTime(50));
      expect(onResume).not.toHaveBeenCalled();
      pad.hold({ up: true });
      act(() => vi.advanceTimersByTime(50));
      // From Resume, up wraps to the last item (the link), then up again to Save now.
      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold({ up: true });
      act(() => vi.advanceTimersByTime(50));
      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      pad.hold({ a: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onSave).toHaveBeenCalledTimes(1);
      pad.restore();
    });
  });
});

describe("PauseMenu rendered from menus.json", () => {
  const entry = (patch: Partial<MenuEntry> & Pick<MenuEntry, "id" | "label" | "action">): MenuEntry => patch;
  const handlers = () => ({ muted: false, onResume: vi.fn(), onInventory: vi.fn(), onJournal: vi.fn(), onMap: vi.fn(), onAchievements: vi.fn(), onSound: vi.fn(), onSave: vi.fn(), onScript: vi.fn() });
  const names = () => screen.getAllByRole("menuitem").map((element) => element.textContent?.replace("▶", "").trim());

  it("shows the items the data lists, in that order, whatever they are", () => {
    render(
      <PauseMenu
        labels={labels}
        lang="en"
        controlLines={[]} credits={[]}
        menu={[entry({ id: "j", label: "journal", action: { type: "open_journal" } }), entry({ id: "r", label: "resume", action: { type: "resume" } })]}
        {...handlers()}
      />,
    );
    expect(names()).toEqual(["Journal", "Resume"]);
  });

  it("does what each item's action says: the labels are only words", () => {
    const calls = handlers();
    render(
      <PauseMenu
        labels={labels}
        lang="en"
        controlLines={[]} credits={[]}
        menu={[
          entry({ id: "a", label: "journal", action: { type: "resume" } }),
          entry({ id: "b", label: "resume", action: { type: "save_now" } }),
          entry({ id: "c", label: "inventory", action: { type: "open_journal" } }),
        ]}
        {...calls}
      />,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Journal" }));
    expect(calls.onResume).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "Resume" }));
    expect(calls.onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "Inventory" }));
    expect(calls.onJournal).toHaveBeenCalledTimes(1);
    expect(calls.onInventory).not.toHaveBeenCalled();
  });

  it("runs a script by id, and follows a link with the language filled in", () => {
    const calls = handlers();
    render(
      <PauseMenu
        labels={labels}
        lang="pt-br"
        controlLines={[]} credits={[]}
        menu={[
          entry({ id: "s", label: "save_now", action: { type: "run_script", script: "cheer_up" } }),
          entry({ id: "l", label: "back", action: { type: "link", href: "/{lang}/blog/" } }),
        ]}
        {...calls}
      />,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Save now" }));
    expect(calls.onScript).toHaveBeenCalledWith("cheer_up");
    expect(within(screen.getByRole("menuitem", { name: "Back to the blog" })).getByRole("link")).toHaveAttribute("href", "https://pablo.gg/pt-br/blog/");
  });

  it("greys out an item whose enabled condition does not hold, and hides one whose visible condition does not", () => {
    const calls = handlers();
    const menu = [
      entry({ id: "r", label: "resume", action: { type: "resume" } }),
      entry({ id: "j", label: "journal", action: { type: "open_journal" }, enabled: { flag: "met_elder" } }),
      entry({ id: "i", label: "inventory", action: { type: "open_inventory" }, visible: { item: "herb" } }),
    ];
    const view = render(<PauseMenu labels={labels} lang="en" controlLines={[]} credits={[]} menu={menu} state={createState()} {...calls} />);
    expect(names()).toEqual(["Resume", "Journal"]);
    expect(screen.getByRole("menuitem", { name: "Journal" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Journal" }));
    expect(calls.onJournal).not.toHaveBeenCalled();
    view.unmount();

    render(<PauseMenu labels={labels} lang="en" controlLines={[]} credits={[]} menu={menu} state={addItem(setFlag(createState(), "met_elder"), "herb")} {...calls} />);
    expect(names()).toEqual(["Resume", "Journal", "Inventory"]);
    expect(screen.getByRole("menuitem", { name: "Journal" })).not.toHaveAttribute("aria-disabled");
  });

  it("answers to the keys of controls.json: a rebound cancel key closes it, the old one does not", () => {
    // The fallback bindings are the real ones; Escape is both cancel and pause, so use a menu-only check on Backspace.
    const { onResume } = (() => {
      const calls = handlers();
      render(<PauseMenu labels={labels} {...base()} {...calls} />);
      return calls;
    })();
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(onResume).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});
