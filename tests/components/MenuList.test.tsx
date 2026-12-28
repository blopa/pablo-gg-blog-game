import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MenuList from "@/components/MenuList";

describe("MenuList", () => {
  it("draws the selection marker as a shape, not a font glyph that sits below the text baseline", () => {
    const { container } = render(
      <MenuList
        label="Menu"
        items={[
          { id: "a", label: "First" },
          { id: "b", label: "Second" },
        ]}
        onSelect={() => {}}
      />,
    );
    const markers = container.querySelectorAll("[data-menu-marker]");
    expect(markers).toHaveLength(2);
    for (const marker of markers) expect(marker.textContent).toBe("");
    expect(screen.getByRole("menuitem", { name: "First" })).toBeInTheDocument();
  });

  it("shows the marker only on the selected item", () => {
    const { container } = render(
      <MenuList
        label="Menu"
        items={[
          { id: "a", label: "First" },
          { id: "b", label: "Second" },
        ]}
        onSelect={() => {}}
      />,
    );
    const hidden = [...container.querySelectorAll("[data-menu-marker]")].map((m) => m.classList.contains("invisible"));
    expect(hidden).toEqual([false, true]);
  });
});
