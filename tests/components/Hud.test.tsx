import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Hud from "@/components/Hud";
import type { InventorySlot } from "@/lib/items";
import { loadGameStrings } from "@/lib/strings";
import { realUiData } from "./helpers";

const labels = loadGameStrings("en");
const { controls } = realUiData();
const t = (en: string, ptBr = `${en} (pt)`) => ({ en, "pt-br": ptBr });
const slots: InventorySlot[] = [
  { id: "herb", name: t("Herb", "Erva"), description: t("x"), icon: "ui/plant.png", count: 3 },
  { id: "basket", name: t("Basket", "Cesta"), description: t("x"), icon: "ui/basket.png", count: 1 },
];

const hud = (over: Partial<Parameters<typeof Hud>[0]> = {}) =>
  render(<Hud health={{ hp: 4, maxHp: 6 }} slots={[]} toasts={[]} prompt={null} lang="en" labels={labels} controls={controls} {...over} />);

describe("Hud", () => {
  it("shows the hearts", () => {
    hud();
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();
  });

  it("shows no hearts before the game reports its health", () => {
    hud({ health: null });
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("lists the items carried with their icons and counts, and names them for screen readers", () => {
    hud({ slots });
    const list = screen.getByRole("list", { name: "Items" });
    const [herb, basket] = within(list).getAllByRole("listitem");
    expect(herb).toHaveTextContent("Herb");
    expect(herb).toHaveTextContent("×3");
    expect(herb.querySelector("img")).toHaveAttribute("src", "/game/ui/plant.png");
    expect(basket).toHaveTextContent("Basket");
    // One of a thing has no count.
    expect(basket).not.toHaveTextContent("×");
  });

  it("names the items in the language of the page", () => {
    hud({ slots, lang: "pt-br" });
    expect(screen.getByText("Erva")).toBeInTheDocument();
  });

  it("shows no item list for an empty bag", () => {
    hud();
    expect(screen.queryByRole("list", { name: "Items" })).toBeNull();
  });

  it("shows toasts in a polite live region, with an icon when there is one", () => {
    hud({ toasts: [{ id: 1, text: "Got Herb", icon: "ui/plant.png" }, { id: 2, text: "Saved" }] });
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    const [first, second] = within(region).getAllByRole("listitem");
    expect(first).toHaveTextContent("Got Herb");
    expect(first.querySelector("img")).toHaveAttribute("src", "/game/ui/plant.png");
    expect(second).toHaveTextContent("Saved");
    expect(second.querySelector("img")).toBeNull();
  });

  it("shows the talk hint, with the gamepad button when there is a gamepad", () => {
    const { rerender } = hud({ prompt: { label: "prompt_talk", gamepad: false } });
    expect(screen.getByText("Talk")).toBeInTheDocument();
    expect(screen.getByText("E")).toBeInTheDocument();
    expect(screen.queryByText("A")).toBeNull();
    rerender(<Hud health={null} slots={[]} toasts={[]} prompt={{ label: "prompt_talk", gamepad: true }} lang="en" labels={labels} controls={controls} />);
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("names what the interact key does here: Read for a sign, Open for a chest", () => {
    const { rerender } = hud({ prompt: { label: "prompt_read", gamepad: false } });
    expect(screen.getByText("Read")).toBeInTheDocument();
    rerender(<Hud health={null} slots={[]} toasts={[]} prompt={{ label: "prompt_open", gamepad: false }} lang="en" labels={labels} controls={controls} />);
    expect(screen.getByText("Open")).toBeInTheDocument();
  });

  it("shows the key and the button of the interact binding, so rebinding it in controls.json changes the hint", () => {
    const rebound = { ...controls, world: { ...controls.world, interact: { keys: ["F"], pad: ["x"] } } };
    hud({ controls: rebound, prompt: { label: "prompt_talk", gamepad: true } });
    expect(screen.getByText("F")).toBeInTheDocument();
    expect(screen.getByText("X")).toBeInTheDocument();
    expect(screen.queryByText("E")).toBeNull();
  });

  it("draws nothing at all while hidden", () => {
    const { container } = hud({ hidden: true, slots, toasts: [{ id: 1, text: "Saved" }], prompt: { label: "prompt_talk", gamepad: false } });
    expect(container).toBeEmptyDOMElement();
  });

  it("never takes a click, so it cannot block the game or the links under it", () => {
    const { container } = hud({ slots, toasts: [{ id: 1, text: "Saved" }], prompt: { label: "prompt_talk", gamepad: false } });
    expect(container.firstElementChild).toHaveClass("pointer-events-none");
    expect(container.querySelector(".pointer-events-auto")).toBeNull();
  });

  it("keeps clear of the back link (top left) and the controls hint (bottom edge)", () => {
    const { container } = hud({ slots, prompt: { label: "prompt_talk", gamepad: false } });
    const corner = container.querySelector(".top-3")!;
    expect(corner).toHaveClass("right-3");
    expect(corner).not.toHaveClass("left-3");
    // Capped in width so it cannot reach the back link on a narrow screen.
    expect(corner.className).toMatch(/max-w-\[calc\(100%-9rem\)\]/);
    expect(container.querySelector(".bottom-10")).not.toBeNull();
  });

  it("sits above the menus, so a toast is seen under the pause menu", () => {
    const { container } = hud();
    expect(container.firstElementChild).toHaveClass("z-20");
  });

  it("steps its sizes down on small screens", () => {
    const { container } = hud({ slots });
    expect(container.querySelector("img")).toHaveClass("pixel-icon");
    expect(screen.getByRole("list", { name: "Items" })).toHaveClass("text-xs", "sm:text-sm");
  });

  it("shows the scraps counter only when scraps are present, and uses the page language", () => {
    const { rerender } = hud();
    expect(screen.queryByRole("status", { name: /Scraps of the page/ })).toBeNull();

    rerender(<Hud health={{ hp: 4, maxHp: 6 }} slots={[]} toasts={[]} scraps={{ found: 2, all: 5 }} prompt={null} lang="en" labels={labels} controls={controls} />);
    const chip = screen.getByRole("status", { name: "Scraps of the page: 2/5" });
    expect(chip).toHaveTextContent("2/5");
    expect(chip).not.toHaveAttribute("data-complete");

    rerender(<Hud health={{ hp: 4, maxHp: 6 }} slots={[]} toasts={[]} scraps={{ found: 5, all: 5 }} prompt={null} lang="en" labels={labels} controls={controls} />);
    expect(screen.getByRole("status", { name: "Scraps of the page: 5/5" })).toHaveAttribute("data-complete", "true");

    const pt = loadGameStrings("pt-br");
    rerender(<Hud health={{ hp: 4, maxHp: 6 }} slots={[]} toasts={[]} scraps={{ found: 1, all: 3 }} prompt={null} lang="pt-br" labels={pt} controls={controls} />);
    expect(screen.getByRole("status", { name: `${pt.scraps}: 1/3` })).toHaveTextContent("1/3");
  });

  it("hides the keyboard prompt on touch devices while keeping the rest of the HUD", () => {
    const { rerender } = hud({
      slots,
      scraps: { found: 1, all: 4 },
      toasts: [{ id: 1, text: "Saved" }],
      prompt: { label: "prompt_talk", gamepad: false },
      touch: true,
    });
    expect(screen.queryByText("Talk")).toBeNull();
    expect(screen.queryByText("E")).toBeNull();
    expect(screen.getByRole("img", { name: "Health: 4/6" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Items" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Scraps of the page: 1/4" })).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeInTheDocument();

    rerender(
      <Hud
        health={{ hp: 4, maxHp: 6 }}
        slots={slots}
        scraps={{ found: 1, all: 4 }}
        toasts={[{ id: 1, text: "Saved" }]}
        prompt={{ label: "prompt_talk", gamepad: false }}
        lang="en"
        labels={labels}
        controls={controls}
        touch={false}
      />,
    );
    expect(screen.getByText("Talk")).toBeInTheDocument();
    expect(screen.getByText("E")).toBeInTheDocument();
  });
});
