import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Hearts from "@/components/Hearts";

/** Counts the filled hearts by their fill color class: red pixels exist only in a full or half heart. */
function hearts(container: HTMLElement) {
  return [...container.querySelectorAll("svg")].map((svg) => ({
    red: svg.querySelectorAll("rect.fill-error").length,
    clipped: svg.querySelectorAll("rect[clip-path]").length,
    base: svg.querySelectorAll("rect.fill-base-300").length,
  }));
}

describe("Hearts", () => {
  it("shows one heart per two health points", () => {
    const { container } = render(<Hearts hp={6} max={6} label="Health" />);
    expect(container.querySelectorAll("svg")).toHaveLength(3);
  });

  it("rounds an odd maximum up", () => {
    const { container } = render(<Hearts hp={5} max={5} label="Health" />);
    expect(container.querySelectorAll("svg")).toHaveLength(3);
  });

  it("fills full hearts, a half heart for an odd point, and empties the rest", () => {
    const { container } = render(<Hearts hp={3} max={6} label="Health" />);
    const [first, second, third] = hearts(container);
    expect(first.red).toBeGreaterThan(0);
    expect(first.clipped).toBe(0);
    expect(second.clipped).toBeGreaterThan(0);
    expect(second.base).toBeGreaterThan(0);
    expect(third.red).toBe(0);
    expect(third.base).toBeGreaterThan(0);
  });

  it("shows all hearts empty at zero health", () => {
    const { container } = render(<Hearts hp={0} max={6} label="Health" />);
    expect(hearts(container).every((heart) => heart.red === 0)).toBe(true);
  });

  it("names the bar for screen readers with the numbers", () => {
    render(<Hearts hp={4} max={6} label="Vida" />);
    expect(screen.getByRole("img", { name: "Vida: 4/6" })).toBeInTheDocument();
  });

  it("gives every half-heart clip path its own id", () => {
    const { container } = render(<Hearts hp={1} max={6} label="Health" />);
    const ids = [...container.querySelectorAll("clipPath")].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
