import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TitleScreen from "@/components/TitleScreen";
import { loadGameStrings } from "@/lib/strings";
import { helpLines } from "@/lib/controls";
import type { MenuEntry } from "@/lib/menus";
import { mockGamepad, realUiData } from "./helpers";

const labels = loadGameStrings("en");
const ui = realUiData();
const controlLines = helpLines(ui.controls, labels as unknown as Record<string, string>);
const ptLabels = loadGameStrings("pt-br");
const SAVE = { playedMs: 3_909_000, savedAt: Date.UTC(2026, 4, 1, 12, 30) };

function setup(over: Partial<Parameters<typeof TitleScreen>[0]> = {}) {
  const onStart = vi.fn();
  const onReset = vi.fn();
  const view = render(<TitleScreen labels={labels} lang="en" summary={null} storageBlocked={false} menu={ui.menus.title} controlLines={controlLines} credits={ui.credits} onStart={onStart} onReset={onReset} {...over} />);
  return { onStart, onReset, ...view };
}

const press = (key: string) => fireEvent.keyDown(window, { key });
const item = (name: RegExp | string) => screen.getByRole("menuitem", { name });
/** The menu item the cursor is on. */
const current = () => document.getElementById(screen.getByRole("menu", { name: labels.title }).getAttribute("aria-activedescendant")!)!;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("TitleScreen without a save", () => {
  it("shows the title, says there is no save, and has the five choices", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "The Lost Pages" })).toBeInTheDocument();
    expect(screen.getByText("No saved game yet.")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").map((entry) => entry.textContent?.replace("▶", "").trim())).toEqual(["Continue", "New game", "Reset save", "Credits", "Back to the blog"]);
  });

  it("disables Continue and Reset save, and starts the cursor on New game", () => {
    setup();
    expect(item("Continue")).toHaveAttribute("aria-disabled", "true");
    expect(item("Reset save")).toHaveAttribute("aria-disabled", "true");
    expect(item("New game")).not.toHaveAttribute("aria-disabled");
    expect(current()).toBe(item("New game"));
  });

  it("starts a new game at once with Enter or a click, with no confirmation", () => {
    const { onStart } = setup();
    press("Enter");
    expect(onStart).toHaveBeenCalledWith("new");
    fireEvent.click(item("New game"));
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does nothing when a disabled Continue is clicked", () => {
    const { onStart, onReset } = setup();
    fireEvent.click(item("Continue"));
    fireEvent.click(item("Reset save"));
    expect(onStart).not.toHaveBeenCalled();
    expect(onReset).not.toHaveBeenCalled();
  });

  it("moves over what can be chosen only, wrapping around: the arrow skips the disabled items", () => {
    setup();
    press("ArrowDown");
    expect(current()).toBe(item("Credits"));
    press("ArrowDown");
    expect(current()).toBe(item("Back to the blog"));
    press("ArrowDown");
    expect(current()).toBe(item("New game"));
    press("ArrowUp");
    expect(current()).toBe(item("Back to the blog"));
    press("w");
    expect(current()).toBe(item("Credits"));
    press("s");
    expect(current()).toBe(item("Back to the blog"));
  });

  it("follows the link to the blog with Enter, and the link points at the blog", () => {
    setup();
    const link = within(item("Back to the blog")).getByRole("link");
    expect(link).toHaveAttribute("href", "https://pablo.gg/en/");
    const click = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", click);
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("warns when the browser blocks saving", () => {
    setup({ storageBlocked: true });
    expect(screen.getByRole("note")).toHaveTextContent("Your browser blocks saving");
  });

  it("does not warn when saving works", () => {
    setup();
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("TitleScreen with a save", () => {
  it("shows the time played and the date of the save, and starts the cursor on Continue", () => {
    setup({ summary: SAVE });
    expect(screen.getByText(/Played 1:05:09, saved May 1, 2026/)).toBeInTheDocument();
    expect(item("Continue")).not.toHaveAttribute("aria-disabled");
    expect(item("Reset save")).not.toHaveAttribute("aria-disabled");
    expect(current()).toBe(item("Continue"));
  });

  it("writes the date in Portuguese on the Portuguese page", () => {
    setup({ summary: SAVE, lang: "pt-br", labels: ptLabels });
    expect(screen.getByText(/Jogou por 1:05:09, salvo em 1 de mai\. de 2026/)).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Continuar/ })).toBeInTheDocument();
  });

  it("shows only the time played when the save has no date (a migrated one)", () => {
    setup({ summary: { playedMs: 65_000, savedAt: 0 } });
    expect(screen.getByText("Played 1:05")).toBeInTheDocument();
  });

  it("continues with Enter or a click", () => {
    const { onStart } = setup({ summary: SAVE });
    press("Enter");
    expect(onStart).toHaveBeenLastCalledWith("continue");
    fireEvent.click(item("Continue"));
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  describe("New game over a save", () => {
    it("asks first, naming the time that would be lost, and does not start yet", () => {
      const { onStart } = setup({ summary: SAVE });
      fireEvent.click(item("New game"));
      const confirm = screen.getByRole("alertdialog", { name: "Start a new game?" });
      expect(confirm).toHaveTextContent("This replaces your saved game (1:05:09 of play).");
      expect(onStart).not.toHaveBeenCalled();
    });

    it("starts over on 'Yes, start over'", () => {
      const { onStart } = setup({ summary: SAVE });
      fireEvent.click(item("New game"));
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("menuitem", { name: /Yes, start over/ }));
      expect(onStart).toHaveBeenCalledWith("new");
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("keeps the save when Cancel is chosen: the cursor starts on Cancel, so a stray Enter is safe", () => {
      const { onStart } = setup({ summary: SAVE });
      fireEvent.click(item("New game"));
      const confirm = screen.getByRole("alertdialog");
      expect(document.getElementById(within(confirm).getByRole("menu").getAttribute("aria-activedescendant")!)).toHaveTextContent("Cancel");
      press("Enter");
      expect(onStart).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.getByRole("dialog", { name: "The Lost Pages" })).toBeInTheDocument();
    });

    it("moves the keys to the confirmation: the title menu under it does not move", () => {
      setup({ summary: SAVE });
      const before = current();
      press("ArrowDown");
      fireEvent.click(item("New game"));
      const title = screen.getByRole("menu", { name: labels.title, hidden: true });
      press("ArrowDown");
      expect(title.getAttribute("aria-activedescendant")).not.toBe(before.id);
      const at = title.getAttribute("aria-activedescendant");
      press("ArrowDown");
      press("ArrowUp");
      expect(title.getAttribute("aria-activedescendant")).toBe(at);
    });

    it("Escape closes only the confirmation", () => {
      const { onStart, onReset } = setup({ summary: SAVE });
      fireEvent.click(item("New game"));
      press("Escape");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.getByRole("dialog", { name: "The Lost Pages" })).toBeInTheDocument();
      press("Escape");
      expect(onStart).not.toHaveBeenCalled();
      expect(onReset).not.toHaveBeenCalled();
    });
  });

  describe("Reset save", () => {
    it("asks for confirmation before deleting, and deletes on confirm", () => {
      const { onReset } = setup({ summary: SAVE });
      fireEvent.click(item("Reset save"));
      expect(screen.getByRole("alertdialog", { name: "Reset the save?" })).toHaveTextContent("deletes your saved game for good");
      expect(onReset).not.toHaveBeenCalled();
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("menuitem", { name: "Delete the save" }));
      expect(onReset).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("keeps the save on Cancel and on Escape", () => {
      const { onReset } = setup({ summary: SAVE });
      fireEvent.click(item("Reset save"));
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("menuitem", { name: "Cancel" }));
      fireEvent.click(item("Reset save"));
      press("Escape");
      expect(onReset).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("can be done with the keyboard: Down to the option, Enter, Down, Enter", () => {
      const { onReset } = setup({ summary: SAVE });
      press("ArrowDown");
      press("ArrowDown");
      press("Enter");
      press("ArrowDown");
      press("Enter");
      expect(onReset).toHaveBeenCalledTimes(1);
    });
  });
});

describe("TitleScreen and focus", () => {
  it("takes the focus when it opens and gives it back when it closes", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const { unmount } = setup();
    expect(screen.getByRole("dialog", { name: "The Lost Pages" })).toHaveFocus();
    unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("keeps Tab inside the screen: the menu has no tab stops (the cursor is the focus), so focus stays on the dialog", () => {
    setup();
    const dialog = screen.getByRole("dialog", { name: "The Lost Pages" });
    screen.getByRole("link", { hidden: true }).focus();
    const event = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(dialog).toHaveFocus();
  });
});

describe("TitleScreen with a gamepad", () => {
  it("moves with the d-pad and confirms with A", () => {
    const pad = mockGamepad();
    const { onStart } = setup({ summary: SAVE });
    pad.hold({ down: true });
    act(() => vi.advanceTimersByTime(50));
    pad.hold({});
    act(() => vi.advanceTimersByTime(50));
    expect(current()).toBe(item("New game"));
    pad.hold({ a: true });
    act(() => vi.advanceTimersByTime(50));
    // New game over a save asks first.
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
    pad.hold({});
    act(() => vi.advanceTimersByTime(50));
    // B cancels the confirmation.
    pad.hold({ b: true });
    act(() => vi.advanceTimersByTime(50));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    pad.restore();
  });
});

describe("TitleScreen rendered from menus.json", () => {
  const entry = (patch: MenuEntry): MenuEntry => patch;
  const names = () => screen.getAllByRole("menuitem").map((element) => element.textContent?.replace("▶", "").trim());

  it("shows the items the data lists, in that order, and only those", () => {
    setup({ menu: [entry({ id: "n", label: "title_new", action: { type: "new_game" } }), entry({ id: "b", label: "back", action: { type: "link", href: "/{lang}/" } })] });
    expect(names()).toEqual(["New game", "Back to the blog"]);
  });

  it("disables an item by its condition: Continue and Reset need a save, as menus.json says", () => {
    const { unmount } = setup();
    expect(screen.getByRole("menuitem", { name: "Continue" })).toHaveAttribute("aria-disabled", "true");
    unmount();
    setup({ summary: SAVE });
    expect(screen.getByRole("menuitem", { name: "Continue" })).not.toHaveAttribute("aria-disabled");
  });

  it("hides an item whose visible condition does not hold", () => {
    setup({ menu: [entry({ id: "n", label: "title_new", action: { type: "new_game" } }), entry({ id: "c", label: "continue", action: { type: "continue" }, visible: { hasSave: true } })] });
    expect(names()).toEqual(["New game"]);
  });

  it("dispatches the action of the item, whatever its label says", () => {
    const { onStart } = setup({ menu: [entry({ id: "x", label: "continue", action: { type: "new_game" } })] });
    fireEvent.click(screen.getByRole("menuitem", { name: "Continue" }));
    expect(onStart).toHaveBeenCalledWith("new");
  });

  it("shows the controls help from an item with the show_controls action, and comes back", () => {
    setup({ menu: [entry({ id: "k", label: "controls_title", action: { type: "show_controls" } }), entry({ id: "n", label: "title_new", action: { type: "new_game" } })] });
    fireEvent.click(screen.getByRole("menuitem", { name: "Controls" }));
    expect(screen.getByText("Attack: Z or X")).toBeInTheDocument();
    press("Enter");
    expect(screen.getByRole("menuitem", { name: "New game" })).toBeInTheDocument();
  });

  it("puts the cursor on Continue when there is a save, and on New game when there is not, wherever they are in the list", () => {
    const menu = [entry({ id: "z", label: "back", action: { type: "link", href: "/{lang}/" } }), entry({ id: "n", label: "title_new", action: { type: "new_game" } }), entry({ id: "c", label: "continue", action: { type: "continue" } })];
    const { unmount } = setup({ menu });
    expect(current()).toBe(item("New game"));
    unmount();
    setup({ menu, summary: SAVE });
    expect(current()).toBe(item("Continue"));
  });
});
