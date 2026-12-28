import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import type { Tracked } from "@/lib/tracker";

const labels = { goal: "Next goal", ready: "Ready to hand in" };
const tracked: Tracked = { quest: "q", title: { en: "The gap", "pt-br": "O buraco" }, goal: { en: "Bring home eight pages", "pt-br": "Trazer oito páginas" }, count: null, at: null };

describe("GoalTracker", () => {
  it("says the quest and its next goal, in the page's language, and takes no click", () => {
    const { rerender } = render(<GoalTracker tracked={tracked} lang="en" labels={labels} />);
    const box = screen.getByRole("region", { name: "Next goal" });
    expect(box).toHaveTextContent("The gapBring home eight pages");
    expect(box).toHaveClass("pointer-events-none");
    rerender(<GoalTracker tracked={tracked} lang="pt-br" labels={labels} />);
    expect(box).toHaveTextContent("O buracoTrazer oito páginas");
  });

  it("gives a long title a second line, and grows with the game's pixels like the letters do", () => {
    render(<GoalTracker tracked={tracked} lang="en" labels={labels} />);
    expect(screen.getByText("The gap")).not.toHaveClass("truncate");
    expect(screen.getByRole("region", { name: "Next goal" }).className).toMatch(/max-w-\[[^\]]*var\(--px/);
  });

  it("counts a goal that can be counted", () => {
    render(<GoalTracker tracked={{ ...tracked, count: { have: 3, need: 8 } }} lang="en" labels={labels} />);
    expect(screen.getByText("(3/8)")).toBeInTheDocument();
  });

  it("says so when there is nothing left but handing it in", () => {
    render(<GoalTracker tracked={{ ...tracked, goal: null }} lang="en" labels={labels} />);
    expect(screen.getByText("Ready to hand in")).toBeInTheDocument();
  });
});
