import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AchievementsPanel, { type AchievementsLabels } from "@/components/AchievementsPanel";
import { type Achievement, achievementFlag } from "@/lib/achievements";
import { postFlag } from "@/lib/post-ids";
import { type GameState, addCounter, createState, setFlag } from "@/lib/state";
import type { Text } from "@/lib/text";
import { OnTop } from "./OnTop";
import { mockGamepad } from "./helpers";

const t = (en: string, ptBr = `${en} (pt)`): Text => ({ en, "pt-br": ptBr });

const enLabels: AchievementsLabels = {
  title: "Achievements",
  close: "Close",
  earned: "{done} of {all}",
  hidden_name: "???",
  hidden_description: "Keep exploring to discover this achievement.",
  progress: "{have} of {need}",
};

const ptLabels: AchievementsLabels = {
  title: "Conquistas",
  close: "Fechar",
  earned: "{done} de {all}",
  hidden_name: "???",
  hidden_description: "Continue explorando para descobrir esta conquista.",
  progress: "{have} de {need}",
};

const make = (id: string, overrides: Partial<Achievement> = {}): Achievement => ({
  id,
  name: t(`Title ${id}`, `Título ${id}`),
  description: t(`Desc ${id}`, `Desc pt ${id}`),
  icon: `ui/${id}.png`,
  done: { flag: `done_${id}` },
  ...overrides,
});

function setup(achievements: Achievement[], state: GameState = createState(), over: Partial<Parameters<typeof AchievementsPanel>[0]> = {}) {
  const onClose = vi.fn();
  const view = render(
    <AchievementsPanel labels={enLabels} lang="en" achievements={achievements} state={state} onClose={onClose} {...over} />,
  );
  return { ...view, onClose };
}

const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...init });
const current = () => document.getElementById(screen.getByRole("listbox").getAttribute("aria-activedescendant")!)!;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("AchievementsPanel", () => {
  it("lists earned achievements first, preserving order within each group, and shows the earned counter", () => {
    const list = [make("first"), make("second"), make("third"), make("fourth")];
    const state = setFlag(setFlag(createState(), achievementFlag("third")), achievementFlag("first"));
    setup(list, state);

    expect(screen.getByRole("dialog", { name: "Achievements" })).toBeInTheDocument();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();

    const rows = screen.getAllByRole("option");
    expect(rows.map((row) => row.getAttribute("data-earned"))).toEqual(["true", "true", "false", "false"]);
    expect(rows.map((row) => within(row).getByText(/^Title /).textContent)).toEqual([
      "Title first",
      "Title third",
      "Title second",
      "Title fourth",
    ]);
  });

  it("renders pixel-art icons from /game/<icon>, greyed out when not earned", () => {
    const list = [make("earned_one", { icon: "ui/letter.png" }), make("locked_one", { icon: "ui/star.png" })];
    const state = setFlag(createState(), achievementFlag("earned_one"));
    setup(list, state);

    const [earnedRow, lockedRow] = screen.getAllByRole("option");
    const earnedImg = earnedRow.querySelector("img")!;
    const lockedImg = lockedRow.querySelector("img")!;

    expect(earnedImg.getAttribute("src")).toBe("/game/ui/letter.png");
    expect(earnedImg).toHaveClass("pixel-art");
    expect(earnedImg).not.toHaveClass("grayscale");

    expect(lockedImg.getAttribute("src")).toBe("/game/ui/star.png");
    expect(lockedImg).toHaveClass("pixel-art", "grayscale");
  });

  it("shows a progress bar and label when unearned and countable, and hides it when earned or non-countable", () => {
    const list = [
      make("earned_counter", { done: { counter: "steps", atLeast: 5 } }),
      make("open_counter", { done: { counter: "steps", atLeast: 5 } }),
      make("open_category", {
        done: { and: [{ flag: postFlag("coding/a") }, { flag: postFlag("coding/b") }] },
        posts: ["coding/a", "coding/b"],
      }),
      make("open_flag", { done: { flag: "secret_switch" } }),
    ];
    let state = addCounter(createState(), "steps", 3);
    state = setFlag(state, postFlag("coding/a"));
    state = setFlag(state, achievementFlag("earned_counter"));

    setup(list, state);
    const [earnedRow, counterRow, categoryRow, flagRow] = screen.getAllByRole("option");

    expect(within(earnedRow).queryByRole("progressbar")).toBeNull();
    expect(within(flagRow).queryByRole("progressbar")).toBeNull();

    const counterBar = within(counterRow).getByRole("progressbar");
    expect(counterBar).toHaveAttribute("aria-valuenow", "3");
    expect(counterBar).toHaveAttribute("aria-valuemax", "5");
    expect(counterBar).toHaveAttribute("aria-valuetext", "3 of 5");
    expect(within(counterRow).getByText("3 of 5")).toBeInTheDocument();

    const categoryBar = within(categoryRow).getByRole("progressbar");
    expect(categoryBar).toHaveAttribute("aria-valuenow", "1");
    expect(categoryBar).toHaveAttribute("aria-valuemax", "2");
    expect(within(categoryRow).getByText("1 of 2")).toBeInTheDocument();
  });

  it("masks hidden achievements until earned and hides their progress", () => {
    const secret = make("vault", {
      name: t("Secret Vault"),
      description: t("Open the vault ten times."),
      done: { counter: "opens", atLeast: 10 },
      hidden: true,
    });
    const state = addCounter(createState(), "opens", 4);
    const { rerender } = setup([secret], state);

    expect(screen.getByText("???")).toBeInTheDocument();
    expect(screen.getByText("Keep exploring to discover this achievement.")).toBeInTheDocument();
    expect(screen.queryByText("Secret Vault")).toBeNull();
    expect(screen.queryByText(/Open the vault/)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("4 of 10")).toBeNull();

    rerender(
      <AchievementsPanel
        labels={enLabels}
        lang="en"
        achievements={[secret]}
        state={setFlag(state, achievementFlag("vault"))}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("Secret Vault")).toBeInTheDocument();
    expect(screen.getByText("Open the vault ten times.")).toBeInTheDocument();
    expect(screen.queryByText("???")).toBeNull();
  });

  it("renders Portuguese strings and labels", () => {
    const list = [make("steps", { done: { counter: "steps", atLeast: 4 } })];
    const state = addCounter(createState(), "steps", 2);
    setup(list, state, { labels: ptLabels, lang: "pt-br" });

    expect(screen.getByRole("dialog", { name: "Conquistas" })).toBeInTheDocument();
    expect(screen.getByText("0 de 1")).toBeInTheDocument();
    expect(screen.getByText("Título steps")).toBeInTheDocument();
    expect(screen.getByText("Desc pt steps")).toBeInTheDocument();
    expect(screen.getByText("2 de 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar" })).toBeInTheDocument();
  });

  it("moves cursor with up/down, PageUp/PageDown, Home/End and clamps at the ends", () => {
    const list = Array.from({ length: 12 }, (_, index) => make(`item_${index + 1}`));
    setup(list);

    expect(current()).toHaveTextContent("Title item_1");
    press("ArrowDown");
    expect(current()).toHaveTextContent("Title item_2");
    press("s");
    expect(current()).toHaveTextContent("Title item_3");
    press("PageDown");
    expect(current()).toHaveTextContent("Title item_8");
    press("PageDown");
    expect(current()).toHaveTextContent("Title item_12");
    press("ArrowDown");
    expect(current()).toHaveTextContent("Title item_12");
    press("PageUp");
    expect(current()).toHaveTextContent("Title item_7");
    press("ArrowUp");
    expect(current()).toHaveTextContent("Title item_6");
    press("w");
    expect(current()).toHaveTextContent("Title item_5");
    press("Home");
    expect(current()).toHaveTextContent("Title item_1");
    press("End");
    expect(current()).toHaveTextContent("Title item_12");
  });

  it("handles an empty achievements list without crashing", () => {
    const { onClose } = setup([]);
    expect(screen.getByText("0 of 0")).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).toBeNull();
    press("ArrowDown");
    press("PageDown");
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape (non-repeat) and the Close button", () => {
    const { onClose } = setup([make("a")]);
    press("Escape", { repeat: true });
    expect(onClose).not.toHaveBeenCalled();
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("focuses the dialog on open, traps Tab inside, and restores focus on close", () => {
    const outside = document.createElement("button");
    outside.textContent = "outside";
    document.body.append(outside);
    outside.focus();

    const { unmount } = setup([make("a")]);
    expect(screen.getByRole("dialog", { name: "Achievements" })).toHaveFocus();

    const closeBtn = screen.getByRole("button", { name: "Close" });
    closeBtn.focus();
    const tabEvent = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    act(() => void window.dispatchEvent(tabEvent));
    expect(tabEvent.defaultPrevented).toBe(true);
    expect(closeBtn).toHaveFocus();

    unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("ignores keyboard and gamepad while another overlay is on top", () => {
    const pad = mockGamepad();
    try {
      const onClose = vi.fn();
      render(
        <>
          <AchievementsPanel labels={enLabels} lang="en" achievements={[make("a"), make("b")]} state={createState()} onClose={onClose} />
          <OnTop />
        </>,
      );

      press("ArrowDown");
      press("Escape");
      expect(current()).toHaveTextContent("Title a");
      expect(onClose).not.toHaveBeenCalled();

      pad.hold({ down: true, b: true });
      act(() => void vi.advanceTimersByTime(40));
      expect(current()).toHaveTextContent("Title a");
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      pad.restore();
    }
  });

  it("supports gamepad d-pad movement, page jumps and B to close", () => {
    const pad = mockGamepad();
    try {
      const list = Array.from({ length: 8 }, (_, index) => make(`g_${index + 1}`));
      const { onClose } = setup(list);
      const tap = (buttons: Parameters<typeof pad.hold>[0]) => {
        pad.hold(buttons);
        act(() => void vi.advanceTimersByTime(20));
        pad.hold({});
        act(() => void vi.advanceTimersByTime(20));
      };

      tap({ down: true });
      expect(current()).toHaveTextContent("Title g_2");
      tap({ right: true });
      expect(current()).toHaveTextContent("Title g_7");
      tap({ left: true });
      expect(current()).toHaveTextContent("Title g_2");
      tap({ up: true });
      expect(current()).toHaveTextContent("Title g_1");
      tap({ b: true });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      pad.restore();
    }
  });
});
