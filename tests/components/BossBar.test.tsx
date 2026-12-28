import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BossBar from "@/components/BossBar";
import { mockReducedMotion } from "./helpers";

describe("BossBar", () => {
  it("renders the boss name and an accessible meter with hp values", () => {
    render(<BossBar name="Iron Beetle" hp={60} max={100} label="Boss health" />);
    expect(screen.getByText("Iron Beetle")).toBeInTheDocument();
    const meter = screen.getByRole("meter", { name: "Boss health" });
    expect(meter).toHaveAttribute("aria-valuemin", "0");
    expect(meter).toHaveAttribute("aria-valuemax", "100");
    expect(meter).toHaveAttribute("aria-valuenow", "60");
  });

  it("updates fill and ghost widths when hp changes and clamps out-of-range values", () => {
    const { container, rerender } = render(<BossBar name="Iron Beetle" hp={75} max={100} label="Boss health" />);
    const fill = () => container.querySelector<HTMLElement>("[data-boss-fill]")!;
    const ghost = () => container.querySelector<HTMLElement>("[data-boss-ghost]")!;

    expect(fill().style.width).toBe("75%");
    expect(ghost().style.width).toBe("75%");

    rerender(<BossBar name="Iron Beetle" hp={25} max={100} label="Boss health" />);
    expect(fill().style.width).toBe("25%");
    expect(ghost().style.width).toBe("25%");

    rerender(<BossBar name="Iron Beetle" hp={-10} max={100} label="Boss health" />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "0");
    expect(fill().style.width).toBe("0%");

    rerender(<BossBar name="Iron Beetle" hp={150} max={100} label="Boss health" />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
    expect(fill().style.width).toBe("100%");

    rerender(<BossBar name="Iron Beetle" hp={10} max={0} label="Boss health" />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuemax", "0");
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "0");
    expect(fill().style.width).toBe("0%");
  });

  it("uses CSS transitions for the lagging ghost bar and disables them under reduced motion", () => {
    const restoreNormal = mockReducedMotion(false);
    try {
      const { container } = render(<BossBar name="Iron Beetle" hp={50} max={100} label="Boss health" />);
      const ghost = container.querySelector("[data-boss-ghost]")!;
      const fill = container.querySelector("[data-boss-fill]")!;
      expect(ghost.className).toContain("transition-[width]");
      expect(ghost.className).toContain("duration-700");
      expect(ghost.className).toContain("delay-150");
      expect(fill.className).toContain("transition-[width]");
      expect(fill.className).toContain("duration-150");
    } finally {
      restoreNormal();
    }

    const restoreReduced = mockReducedMotion(true);
    try {
      const { container } = render(<BossBar name="Iron Beetle" hp={50} max={100} label="Boss health" />);
      const ghost = container.querySelector("[data-boss-ghost]")!;
      const fill = container.querySelector("[data-boss-fill]")!;
      expect(ghost).toHaveClass("transition-none");
      expect(fill).toHaveClass("transition-none");
    } finally {
      restoreReduced();
    }
  });

  it("sits at the bottom centre without blocking pointer events, and moves to the top when requested", () => {
    const { container, rerender } = render(<BossBar name="Iron Beetle" hp={50} max={100} label="Boss health" />);
    const root = container.firstElementChild!;
    expect(root).toHaveClass("pointer-events-none");
    expect(root).toHaveClass("bottom-10");
    expect(root).toHaveClass("justify-center");

    rerender(<BossBar name="Iron Beetle" hp={50} max={100} label="Boss health" top />);
    expect(container.firstElementChild).toHaveClass("top-32");
    expect(container.firstElementChild).not.toHaveClass("bottom-10");
  });
});
