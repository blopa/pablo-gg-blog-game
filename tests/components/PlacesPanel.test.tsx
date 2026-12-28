import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PlacesPanel, { type PlaceEntry } from "@/components/PlacesPanel";
import { OnTop } from "./OnTop";
import { mockGamepad } from "./helpers";

const labels = {
  close: "Close",
  empty: "No places yet.",
  enter: "Enter",
  found: "Found",
  new: "New",
  found_count: "{found} of {all} pages found",
  stars: "Difficulty: {stars} of 5",
  page_of: "Page {page} of {pages}",
};

const ptLabels = {
  close: "Fechar",
  empty: "Nenhum lugar ainda.",
  enter: "Entrar",
  found: "Encontrada",
  new: "Novo",
  found_count: "{found} de {all} páginas encontradas",
  stars: "Dificuldade: {stars} de 5",
  page_of: "Página {page} de {pages}",
};

const makeEntry = (n: number, extra: Partial<PlaceEntry> = {}): PlaceEntry => ({
  post: `coding/post-${n}`,
  title: `Post ${n}`,
  date: `2026-01-${String(((n - 1) % 28) + 1).padStart(2, "0")}`,
  stars: ((n - 1) % 5) + 1,
  found: false,
  ...extra,
});

const makeList = (count: number) => Array.from({ length: count }, (_, index) => makeEntry(index + 1));

function setup(entries: PlaceEntry[], over: Partial<Parameters<typeof PlacesPanel>[0]> = {}) {
  const handlers = { onEnter: vi.fn(), onClose: vi.fn() };
  const view = render(
    <PlacesPanel title="Coding Wing" lang="en" pageSize={5} entries={entries} labels={labels} {...handlers} {...over} />,
  );
  return { ...view, ...handlers };
}

const press = (key: string) => fireEvent.keyDown(window, { key });
const rowTitles = () => screen.queryAllByRole("option").map((row) => within(row).getByText(/^Post \d+$/).textContent);
const currentRow = () => document.getElementById(screen.getByRole("listbox").getAttribute("aria-activedescendant")!)!;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PlacesPanel", () => {
  it("renders title, found count, dates, 5-star difficulty, new badge, and found state in given order", () => {
    const entries: PlaceEntry[] = [
      makeEntry(1, { newest: true, stars: 4, found: false, date: "2026-03-15" }),
      makeEntry(2, { stars: 2, found: true, date: "2025-11-02" }),
    ];
    setup(entries);

    expect(screen.getByRole("dialog", { name: "Coding Wing" })).toBeInTheDocument();
    expect(screen.getByText("1 of 2 pages found")).toBeInTheDocument();
    expect(rowTitles()).toEqual(["Post 1", "Post 2"]);

    const [first, second] = screen.getAllByRole("option");
    expect(within(first).getByText("New")).toBeInTheDocument();
    expect(within(first).queryByText("Found")).toBeNull();
    expect(within(first).getByText(/Mar 15, 2026/)).toBeInTheDocument();

    const firstStars = within(first).getByRole("img", { name: "Difficulty: 4 of 5" });
    expect(firstStars.querySelectorAll('svg[data-filled="true"]')).toHaveLength(4);
    expect(firstStars.querySelectorAll('svg[data-filled="false"]')).toHaveLength(1);

    expect(within(second).queryByText("New")).toBeNull();
    expect(within(second).getByText("Found")).toBeInTheDocument();
    expect(second).toHaveAttribute("data-found", "true");
    const secondStars = within(second).getByRole("img", { name: "Difficulty: 2 of 5" });
    expect(secondStars.querySelectorAll('svg[data-filled="true"]')).toHaveLength(2);
    expect(secondStars.querySelectorAll('svg[data-filled="false"]')).toHaveLength(3);
  });

  it("supports up to 40 entries with pagination controls and hides controls when one page fits", () => {
    const { rerender } = setup(makeList(40), { pageSize: 8 });
    expect(screen.getByText("Page 1 of 5")).toBeInTheDocument();
    expect(rowTitles()).toHaveLength(8);
    expect(screen.getByRole("button", { name: "←" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "→" }));
    expect(screen.getByText("Page 2 of 5")).toBeInTheDocument();
    expect(rowTitles()[0]).toBe("Post 9");

    rerender(<PlacesPanel title="Coding Wing" lang="en" pageSize={8} entries={makeList(3)} labels={labels} onEnter={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(rowTitles()).toHaveLength(3);
  });

  it("tapping an unselected row selects it; tapping the selected row or the enter button enters", () => {
    const entries = [makeEntry(1, { found: true }), makeEntry(2), makeEntry(3)];
    const { onEnter } = setup(entries);

    const rows = screen.getAllByRole("option");
    expect(rows[0]).toHaveAttribute("aria-selected", "true");

    // Tap unselected row 2: selects it without entering.
    fireEvent.click(rows[1]);
    expect(onEnter).not.toHaveBeenCalled();
    expect(rows[1]).toHaveAttribute("aria-selected", "true");

    // Tap row 2 again now that it is selected: enters.
    fireEvent.click(rows[1]);
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onEnter).toHaveBeenLastCalledWith("coding/post-2");

    // Found entries are still enterable via their Enter button without double-firing.
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Enter" }));
    expect(onEnter).toHaveBeenCalledTimes(2);
    expect(onEnter).toHaveBeenLastCalledWith("coding/post-1");
  });

  it("navigates across pages with arrows, enters with Enter, and closes with Escape or Close", () => {
    const { onEnter, onClose } = setup(makeList(12), { pageSize: 5 });

    press("ArrowRight");
    expect(rowTitles()[0]).toBe("Post 6");
    expect(currentRow()).toHaveTextContent("Post 6");

    press("ArrowLeft");
    expect(rowTitles()[0]).toBe("Post 1");

    for (let i = 0; i < 5; i++) press("ArrowDown");
    expect(rowTitles()[0]).toBe("Post 6");
    expect(currentRow()).toHaveTextContent("Post 6");

    press("Enter");
    expect(onEnter).toHaveBeenCalledWith("coding/post-6");

    press("ArrowUp");
    expect(rowTitles()[0]).toBe("Post 1");
    expect(currentRow()).toHaveTextContent("Post 5");

    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps the cursor inside the list when entries shrink and handles an empty list", () => {
    const { rerender, onEnter } = setup(makeList(6), { pageSize: 5 });
    for (let i = 0; i < 5; i++) press("ArrowDown");
    expect(currentRow()).toHaveTextContent("Post 6");

    rerender(<PlacesPanel title="Coding Wing" lang="en" pageSize={5} entries={makeList(2)} labels={labels} onEnter={onEnter} onClose={vi.fn()} />);
    expect(currentRow()).toHaveTextContent("Post 2");

    rerender(<PlacesPanel title="Coding Wing" lang="en" pageSize={5} entries={[]} labels={labels} onEnter={onEnter} onClose={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("No places yet.");
    press("Enter");
    expect(onEnter).not.toHaveBeenCalled();
  });

  it("formats dates and labels in Portuguese", () => {
    setup([makeEntry(1, { date: "2026-03-15", found: true })], { title: "Ala de Código", lang: "pt-br", labels: ptLabels });
    expect(screen.getByRole("dialog", { name: "Ala de Código" })).toBeInTheDocument();
    expect(screen.getByText("1 de 1 páginas encontradas")).toBeInTheDocument();
    expect(screen.getByText(/mar\./i)).toBeInTheDocument();
  });

  it("is driven by the gamepad and ignores input while another overlay is on top", () => {
    const pad = mockGamepad();
    try {
      const onEnter = vi.fn();
      const onClose = vi.fn();
      const { rerender } = render(
        <PlacesPanel title="Coding Wing" lang="en" pageSize={5} entries={makeList(8)} labels={labels} onEnter={onEnter} onClose={onClose} />,
      );
      const tap = (buttons: Parameters<typeof pad.hold>[0]) => {
        pad.hold(buttons);
        act(() => void vi.advanceTimersByTime(20));
        pad.hold({});
        act(() => void vi.advanceTimersByTime(20));
      };
      tap({ right: true });
      expect(rowTitles()[0]).toBe("Post 6");
      tap({ a: true });
      expect(onEnter).toHaveBeenCalledWith("coding/post-6");

      rerender(
        <>
          <PlacesPanel title="Coding Wing" lang="en" pageSize={5} entries={makeList(8)} labels={labels} onEnter={onEnter} onClose={onClose} />
          <OnTop />
        </>,
      );
      press("Escape");
      tap({ b: true });
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      pad.restore();
    }
  });
});
