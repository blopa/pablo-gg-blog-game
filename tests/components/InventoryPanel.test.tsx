import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InventoryPanel, { COLUMNS } from "@/components/InventoryPanel";
import type { InventorySlot } from "@/lib/items";
import { mockGamepad } from "./helpers";

const t = (en: string, ptBr = `${en}-pt`) => ({ en, "pt-br": ptBr });
const slot = (id: string, count: number, extra: Partial<InventorySlot> = {}): InventorySlot => ({ id, name: t(id[0].toUpperCase() + id.slice(1)), description: t(`About ${id}`, `Sobre ${id}`), icon: `ui/${id}.png`, count, ...extra });
const slots = [slot("herb", 3), slot("basket", 1), slot("hammer", 1), slot("coin", 9), slot("stone", 2)];
const labels = { title: "Inventory", empty: "Empty", close: "Close", give: "Give", use: "Use", cancel: "Cancel", pick_hint: "Choose something" };
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...init });
const focused = () => screen.getAllByRole("option").findIndex((option) => option.getAttribute("aria-selected") === "true");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(extra: Partial<React.ComponentProps<typeof InventoryPanel>> = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(<InventoryPanel slots={slots} lang="en" mode="browse" labels={labels} onPick={onPick} onClose={onClose} {...extra} />);
  return { onPick, onClose };
}

describe("InventoryPanel: looking", () => {
  it("shows every item with its icon and a count over one", () => {
    setup();
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(5);
    expect(options[0].querySelector("img")).toHaveAttribute("src", "/game/ui/herb.png");
    expect(within(options[0]).getByText("×3")).toBeInTheDocument();
    expect(within(options[1]).queryByText(/×/)).toBeNull();
  });

  it("describes the focused item, in the game's language", () => {
    setup({ lang: "pt-br" });
    expect(screen.getByText("Sobre herb")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("option")[3]);
    expect(screen.getByText("Sobre coin")).toBeInTheDocument();
    expect(screen.getByText("Coin-pt ×9")).toBeInTheDocument();
  });

  it("says when the bag is empty, with nothing to focus", () => {
    setup({ slots: [] });
    expect(screen.getByText("Empty")).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).toBeNull();
    press("ArrowDown");
    press("Enter");
  });

  it("is read-only: Enter and the Give button do not exist or do nothing", () => {
    const { onPick } = setup();
    press("Enter");
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Give" })).toBeNull();
  });

  it("closes with Escape, I, the button and B or Y on a gamepad", () => {
    const pad = mockGamepad();
    const { onClose } = setup();
    press("Escape");
    press("i");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(3);
    pad.hold({ b: true });
    act(() => vi.advanceTimersByTime(50));
    pad.hold({});
    act(() => vi.advanceTimersByTime(50));
    pad.hold({ y: true });
    act(() => vi.advanceTimersByTime(50));
    expect(onClose).toHaveBeenCalledTimes(5);
    pad.restore();
  });

  it("moves through the grid with arrows and WASD, staying inside it", () => {
    setup();
    expect(COLUMNS).toBe(4);
    press("ArrowRight");
    expect(focused()).toBe(1);
    press("d");
    press("D");
    expect(focused()).toBe(3);
    press("ArrowRight");
    expect(focused()).toBe(3);
    press("ArrowDown");
    // Row two has one item; stepping down from the last column lands on it.
    expect(focused()).toBe(4);
    press("ArrowUp");
    expect(focused()).toBe(0);
    press("ArrowLeft");
    press("a");
    expect(focused()).toBe(0);
    press("w");
    expect(focused()).toBe(0);
    press("s");
    expect(focused()).toBe(4);
  });

  it("moves with the d-pad", () => {
    const pad = mockGamepad();
    setup();
    pad.hold({ right: true });
    act(() => vi.advanceTimersByTime(50));
    expect(focused()).toBe(1);
    pad.hold({});
    act(() => vi.advanceTimersByTime(50));
    pad.hold({ left: true });
    act(() => vi.advanceTimersByTime(50));
    expect(focused()).toBe(0);
    pad.restore();
  });

  it("is a dialog that takes the focus and gives it back", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const view = render(<InventoryPanel slots={slots} lang="en" mode="browse" labels={labels} onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Inventory" })).toHaveFocus();
    view.unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });
});

describe("InventoryPanel: picking", () => {
  const pick = (extra: Partial<React.ComponentProps<typeof InventoryPanel>> = {}) => setup({ mode: "pick", ...extra });

  it("shows what the NPC asked, or a hint when it did not say", () => {
    pick({ prompt: { speaker: "Elder", text: "Show me an herb." } });
    expect(screen.getByText("Elder:")).toBeInTheDocument();
    expect(screen.getByText(/Show me an herb/)).toBeInTheDocument();
  });

  it("falls back to the hint", () => {
    pick();
    expect(screen.getByText("Choose something")).toBeInTheDocument();
  });

  it("gives the focused item with Enter or Space", () => {
    const { onPick } = pick();
    press("ArrowRight");
    press("Enter");
    expect(onPick).toHaveBeenLastCalledWith("basket");
    press(" ");
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  it("gives with the button after a click, and with a double click", () => {
    const { onPick } = pick();
    fireEvent.click(screen.getAllByRole("option")[2]);
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Give" }));
    expect(onPick).toHaveBeenLastCalledWith("hammer");
    fireEvent.doubleClick(screen.getAllByRole("option")[3]);
    expect(onPick).toHaveBeenLastCalledWith("coin");
  });

  it("gives with A on a gamepad", () => {
    const pad = mockGamepad();
    const { onPick } = pick();
    pad.hold({ a: true });
    act(() => vi.advanceTimersByTime(50));
    expect(onPick).toHaveBeenCalledWith("herb");
    pad.restore();
  });

  it("cancels with Escape and with the Cancel button", () => {
    const { onClose, onPick } = pick();
    press("Escape");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("cannot give from an empty bag, only cancel", () => {
    const { onPick, onClose } = pick({ slots: [] });
    expect(screen.getByRole("button", { name: "Give" })).toBeDisabled();
    press("Enter");
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores a held key and a modified key", () => {
    const { onPick, onClose } = pick();
    press("Enter", { repeat: true });
    press("Escape", { repeat: true });
    press("Enter", { ctrlKey: true });
    expect(onPick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("still moves and gives on keys the game already prevented: Phaser captures the arrows and Space", () => {
    const { onPick } = pick();
    for (const key of ["ArrowRight", " "]) {
      const event = new KeyboardEvent("keydown", { key, cancelable: true });
      event.preventDefault();
      fireEvent(window, event);
    }
    expect(onPick).toHaveBeenCalledWith("basket");
  });
});

describe("InventoryPanel: using", () => {
  const bagWithFood = [slot("coffee", 2, { heal: 2 }), slot("coin", 5)];

  it("offers Use in browse mode only for items that can be used and when onUse is given", () => {
    const onUse = vi.fn();
    const { rerender } = render(
      <InventoryPanel slots={bagWithFood} lang="en" mode="browse" labels={labels} onUse={onUse} onClose={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Use" })).toBeInTheDocument();

    // Moving to a non-usable item hides the Use button.
    press("ArrowRight");
    expect(screen.queryByRole("button", { name: "Use" })).toBeNull();

    // Moving back brings it back.
    press("ArrowLeft");
    expect(screen.getByRole("button", { name: "Use" })).toBeInTheDocument();

    // Without onUse, Use is never offered.
    rerender(<InventoryPanel slots={bagWithFood} lang="en" mode="browse" labels={labels} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Use" })).toBeNull();
  });

  it("calls onUse with the focused usable item via button, keyboard, double click and gamepad, and ignores non-usable items", () => {
    const pad = mockGamepad();
    try {
      const onUse = vi.fn();
      setup({ slots: bagWithFood, mode: "browse", onUse });

      fireEvent.click(screen.getByRole("button", { name: "Use" }));
      expect(onUse).toHaveBeenLastCalledWith("coffee");

      press("Enter");
      press(" ");
      fireEvent.doubleClick(screen.getAllByRole("option")[0]);
      expect(onUse).toHaveBeenCalledTimes(4);

      pad.hold({ a: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onUse).toHaveBeenCalledTimes(5);
      expect(onUse).toHaveBeenLastCalledWith("coffee");

      // Non-usable item does nothing on Enter, double click or gamepad A.
      pad.hold({});
      act(() => vi.advanceTimersByTime(50));
      press("ArrowRight");
      press("Enter");
      fireEvent.doubleClick(screen.getAllByRole("option")[1]);
      pad.hold({ a: true });
      act(() => vi.advanceTimersByTime(50));
      expect(onUse).toHaveBeenCalledTimes(5);
    } finally {
      pad.restore();
    }
  });

  it("never offers Use in pick mode, and confirming hands the item over instead of using it", () => {
    const onUse = vi.fn();
    const { onPick } = setup({ slots: bagWithFood, mode: "pick", onUse });
    expect(screen.queryByRole("button", { name: "Use" })).toBeNull();
    expect(screen.getByRole("button", { name: "Give" })).toBeInTheDocument();

    press("Enter");
    expect(onPick).toHaveBeenCalledWith("coffee");
    expect(onUse).not.toHaveBeenCalled();
  });
});
