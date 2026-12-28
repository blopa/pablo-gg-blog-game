import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuestBoardPanel from "@/components/QuestBoardPanel";
import type { BoardEntry } from "@/lib/quests/board";
import { loadGameStrings } from "@/lib/strings";
import { mockGamepad } from "./helpers";

const en = loadGameStrings("en");
const pt = loadGameStrings("pt-br");
const t = (text: string, ptBr = `${text} (pt)`) => ({ en: text, "pt-br": ptBr });

const entry = (n: number, extra: Partial<BoardEntry> = {}): BoardEntry => ({
  quest: { id: `post.coding.q${n}`, title: t(`Quest ${n}`, `Missão ${n}`), description: t(`Do thing ${n}`, `Faça a coisa ${n}`) },
  status: "offered",
  ready: false,
  objectives: [{ text: t(`Goal ${n}`, `Meta ${n}`), done: false }],
  ...extra,
});
const list = (count: number) => Array.from({ length: count }, (_, n) => entry(n + 1));

function setup(entries: BoardEntry[], over: Partial<Parameters<typeof QuestBoardPanel>[0]> = {}) {
  const handlers = { onAccept: vi.fn(), onTurnIn: vi.fn(), onClose: vi.fn() };
  const view = render(<QuestBoardPanel labels={en} lang="en" entries={entries} pageSize={5} {...handlers} {...over} />);
  return { ...view, ...handlers };
}
const press = (key: string) => fireEvent.keyDown(window, { key });
const titles = () => screen.queryAllByRole("option").map((row) => within(row).getByText(/^(Quest|Missão) \d+$/).textContent);
const current = () => document.getElementById(screen.getByRole("listbox").getAttribute("aria-activedescendant")!)!;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("QuestBoardPanel", () => {
  it("shows the board's quests with their description and goals, a page at a time", () => {
    setup(list(12));
    expect(screen.getByRole("dialog", { name: "Notice board" })).toBeInTheDocument();
    expect(titles()).toEqual(["Quest 1", "Quest 2", "Quest 3", "Quest 4", "Quest 5"]);
    const first = screen.getAllByRole("option")[0];
    expect(first).toHaveTextContent("Do thing 1");
    expect(within(first).getByText("Goal 1")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  });

  it("pages through any number of quests with the buttons, and the last page is the short one", () => {
    setup(list(12));
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(titles()).toEqual(["Quest 6", "Quest 7", "Quest 8", "Quest 9", "Quest 10"]);
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(titles()).toEqual(["Quest 11", "Quest 12"]);
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });

  it("has no page controls when everything fits on one page", () => {
    setup(list(3));
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    expect(titles()).toHaveLength(3);
  });

  it("pages with the left and right keys, and the arrows walk over all of them, the page following the cursor", () => {
    setup(list(12));
    press("ArrowRight");
    expect(titles()[0]).toBe("Quest 6");
    expect(current()).toHaveTextContent("Quest 6");
    press("ArrowLeft");
    expect(titles()[0]).toBe("Quest 1");
    for (let i = 0; i < 5; i++) press("ArrowDown");
    expect(titles()[0]).toBe("Quest 6");
    expect(current()).toHaveTextContent("Quest 6");
    press("ArrowUp");
    expect(titles()[0]).toBe("Quest 1");
    expect(current()).toHaveTextContent("Quest 5");
    // The cursor stops at the ends.
    press("ArrowUp");
    for (let i = 0; i < 30; i++) press("ArrowDown");
    expect(current()).toHaveTextContent("Quest 12");
  });

  it("accepts the quest under the cursor with Enter, or with its button", () => {
    const { onAccept } = setup(list(3));
    press("ArrowDown");
    press("Enter");
    expect(onAccept).toHaveBeenCalledWith("post.coding.q2");
    fireEvent.click(within(screen.getAllByRole("option")[2]).getByRole("button", { name: "Accept" }));
    expect(onAccept).toHaveBeenLastCalledWith("post.coding.q3");
  });

  it("hands in a quest whose goals are done, and only that one", () => {
    const { onAccept, onTurnIn } = setup([entry(1, { status: "active", ready: true, objectives: [{ text: t("Goal 1"), done: true }] }), entry(2, { status: "active" })]);
    const rows = screen.getAllByRole("option");
    expect(within(rows[0]).getByRole("button", { name: "Hand in" })).toBeInTheDocument();
    expect(within(rows[0]).getByText("Goal 1")).toHaveClass("line-through");
    expect(within(rows[0]).getByText("☑")).toBeInTheDocument();
    expect(within(rows[1]).queryByRole("button")).toBeNull();
    expect(within(rows[1]).getByText("In progress")).toBeInTheDocument();
    press("Enter");
    expect(onTurnIn).toHaveBeenCalledWith("post.coding.q1");
    press("ArrowDown");
    press("Enter");
    expect(onTurnIn).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("keeps the cursor inside the list when a quest leaves it", () => {
    const { rerender } = setup(list(6));
    for (let i = 0; i < 5; i++) press("ArrowDown");
    expect(current()).toHaveTextContent("Quest 6");
    rerender(<QuestBoardPanel labels={en} lang="en" entries={list(3)} pageSize={5} onAccept={vi.fn()} onTurnIn={vi.fn()} onClose={vi.fn()} />);
    expect(current()).toHaveTextContent("Quest 3");
    expect(titles()).toHaveLength(3);
  });

  it("says so when the board is empty", () => {
    setup([]);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing on the board right now.");
    press("Enter");
  });

  it("closes with Escape and the button", () => {
    const { onClose } = setup(list(2));
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("speaks Portuguese", () => {
    render(<QuestBoardPanel labels={pt} lang="pt-br" entries={list(7)} pageSize={5} onAccept={vi.fn()} onTurnIn={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Quadro de avisos" })).toBeInTheDocument();
    expect(titles()[0]).toBe("Missão 1");
    expect(screen.getByText("Página 1 de 2")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Aceitar" })).toHaveLength(5);
  });

  it("is driven by the gamepad: d-pad moves and pages, A accepts, B closes", () => {
    const pad = mockGamepad();
    try {
      const { onAccept, onClose } = setup(list(8));
      const tap = (buttons: Parameters<typeof pad.hold>[0]) => {
        pad.hold(buttons);
        act(() => void vi.advanceTimersByTime(20));
        pad.hold({});
        act(() => void vi.advanceTimersByTime(20));
      };
      tap({ right: true });
      expect(titles()[0]).toBe("Quest 6");
      tap({ a: true });
      expect(onAccept).toHaveBeenCalledWith("post.coding.q6");
      tap({ down: true });
      expect(current()).toHaveTextContent("Quest 7");
      tap({ b: true });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      pad.restore();
    }
  });
});
