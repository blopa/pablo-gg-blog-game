import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ScrapCounter from "@/components/ScrapCounter";
import { mockReducedMotion } from "./helpers";

describe("ScrapCounter", () => {
  it("shows one frame of the scrap strip and the found/all count", () => {
    const { container } = render(<ScrapCounter found={2} all={5} label="Page scraps" />);
    const chip = screen.getByRole("status", { name: "Page scraps: 2/5" });
    expect(chip).toHaveTextContent("2/5");
    expect(chip).not.toHaveAttribute("data-complete");

    const icon = container.querySelector<HTMLElement>("[data-scrap-icon]")!;
    expect(icon).toHaveClass("pixel-art");
    expect(icon.style.backgroundImage).toContain("/game/pages/scrap_strip4.png");
    expect(icon.style.backgroundSize).toBe("400% 100%");
    expect(icon.style.backgroundPosition).toBe("0px 0px");
  });

  it("pops when found increases, not on mount or when found goes down", () => {
    const restore = mockReducedMotion(false);
    try {
      const { container, rerender } = render(<ScrapCounter found={1} all={5} label="Page scraps" />);
      expect(container.querySelector(".scrap-pop")).toBeNull();

      rerender(<ScrapCounter found={2} all={5} label="Page scraps" />);
      expect(container.querySelector(".scrap-pop")).not.toBeNull();

      rerender(<ScrapCounter found={0} all={5} label="Page scraps" />);
      expect(container.querySelector(".scrap-pop")).toBeNull();
    } finally {
      restore();
    }
  });

  it("skips the pop animation when reduced motion is enabled", () => {
    const restore = mockReducedMotion(true);
    try {
      const { container, rerender } = render(<ScrapCounter found={1} all={5} label="Page scraps" />);
      rerender(<ScrapCounter found={2} all={5} label="Page scraps" />);
      expect(container.querySelector(".scrap-pop")).toBeNull();
    } finally {
      restore();
    }
  });

  it("highlights as complete using --game-focus when found equals all", () => {
    const { rerender } = render(<ScrapCounter found={5} all={5} label="Page scraps" />);
    const chip = screen.getByRole("status", { name: "Page scraps: 5/5" });
    expect(chip).toHaveAttribute("data-complete", "true");
    expect(chip.className).toContain("--game-focus");

    rerender(<ScrapCounter found={0} all={0} label="Page scraps" />);
    expect(screen.getByRole("status", { name: "Page scraps: 0/0" })).not.toHaveAttribute("data-complete");
  });
});
