import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreditsView from "@/components/CreditsView";
import PauseMenu from "@/components/PauseMenu";
import TitleScreen from "@/components/TitleScreen";
import { helpLines } from "@/lib/controls";
import { loadGameStrings } from "@/lib/strings";
import { mockGamepad, realUiData } from "./helpers";

const ui = realUiData();
const en = loadGameStrings("en");
const pt = loadGameStrings("pt-br");
const controlLines = helpLines(ui.controls, en as unknown as Record<string, string>);
const press = (key: string) => fireEvent.keyDown(window, { key });
const names = () => screen.getAllByRole("menuitem").map((entry) => entry.textContent?.replace("▶", "").trim());

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("CreditsView", () => {
  it("lists every credit of credits.json: its name, what it was used for, its license and that it opens in a new tab", () => {
    render(<CreditsView credits={ui.credits} lang="en" labels={en} onClose={() => {}} />);
    expect(names()).toHaveLength(ui.credits.length + 1);
    const pack = screen.getByRole("menuitem", { name: /Sunnyside World/ });
    expect(pack).toHaveTextContent("Pixel art by Daniel Diggle");
    expect(pack).toHaveTextContent("the hero, goblins and skeletons everybody else here was drawn to match");
    expect(pack).toHaveTextContent("License: Free to use and modify in projects. No reselling, no AI training.");
    expect(pack).toHaveTextContent("Opens in a new tab");
    // A credit with no license shows none.
    expect(screen.getByRole("menuitem", { name: /Tiled/ })).not.toHaveTextContent("License");
  });

  it("links to the pack's page, in a new tab, safely", () => {
    render(<CreditsView credits={ui.credits} lang="en" labels={en} onClose={() => {}} />);
    const link = within(screen.getByRole("menuitem", { name: /Sunnyside World/ })).getByRole("link");
    expect(link).toHaveAttribute("href", "https://danieldiggle.itch.io/sunnyside");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noreferrer"));
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("speaks Portuguese on the Portuguese page", () => {
    render(<CreditsView credits={ui.credits} lang="pt-br" labels={pt} onClose={() => {}} />);
    const pack = screen.getByRole("menuitem", { name: /Sunnyside World/ });
    expect(pack).toHaveTextContent("o herói, os goblins e os esqueletos");
    expect(pack).toHaveTextContent("Licença: Livre pra usar e modificar em projetos. Proibido revender ou treinar IA.");
    expect(pack).toHaveTextContent("Abre em uma nova aba");
  });

  it("opens a link with Enter from the keyboard and closes from the last item", () => {
    const onClose = vi.fn();
    render(<CreditsView credits={ui.credits} lang="en" labels={en} onClose={onClose} />);
    const link = within(screen.getByRole("menuitem", { name: /Sunnyside World/ })).getByRole("link");
    const click = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", click);
    press("Enter");
    expect(click).toHaveBeenCalledTimes(1);
    for (let i = 0; i < ui.credits.length; i++) press("ArrowDown");
    press("Enter");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("the Credits item of the title menu", () => {
  const setup = () => render(<TitleScreen labels={en} lang="en" summary={null} storageBlocked={false} menu={ui.menus.title} controlLines={controlLines} credits={ui.credits} onStart={vi.fn()} onReset={vi.fn()} />);

  it("opens the credits in the panel, with their own title, and Close goes back to the menu", () => {
    setup();
    fireEvent.click(screen.getByRole("menuitem", { name: "Credits" }));
    expect(screen.getByRole("heading", { name: "Credits" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Sunnyside World/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "New game" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close" }));
    expect(screen.getByRole("menuitem", { name: "New game" })).toBeInTheDocument();
  });

  it("closes on Escape (the cancel key), and Escape with the menu itself showing does nothing", () => {
    setup();
    press("Escape");
    expect(screen.getByRole("menuitem", { name: "New game" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Credits" }));
    expect(screen.queryByRole("menuitem", { name: "New game" })).toBeNull();
    press("Escape");
    expect(screen.getByRole("menuitem", { name: "New game" })).toBeInTheDocument();
  });

  it("closes on the gamepad's B button", () => {
    const pad = mockGamepad();
    try {
      setup();
      fireEvent.click(screen.getByRole("menuitem", { name: "Credits" }));
      expect(screen.getByRole("heading", { name: "Credits" })).toBeInTheDocument();
      pad.hold({ b: true });
      act(() => void vi.advanceTimersByTime(50));
      expect(screen.getByRole("menuitem", { name: "New game" })).toBeInTheDocument();
    } finally {
      pad.restore();
    }
  });
});

describe("the Credits item of the pause menu", () => {
  const setup = () => {
    const onResume = vi.fn();
    render(<PauseMenu labels={en} lang="en" menu={ui.menus.pause} controlLines={controlLines} credits={ui.credits} onResume={onResume} onInventory={vi.fn()} onJournal={vi.fn()} onMap={vi.fn()} onAchievements={vi.fn()} muted={false} onSound={vi.fn()} onSave={vi.fn()} onScript={vi.fn()} />);
    return { onResume };
  };

  it("opens the credits, and Escape goes back to the pause menu before it resumes", () => {
    const { onResume } = setup();
    fireEvent.click(screen.getByRole("menuitem", { name: "Credits" }));
    expect(screen.getByRole("heading", { name: "Credits" })).toBeInTheDocument();
    press("Escape");
    expect(screen.getByRole("menuitem", { name: "Resume" })).toBeInTheDocument();
    expect(onResume).not.toHaveBeenCalled();
    press("Escape");
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("shows the credits in Portuguese on the Portuguese page", () => {
    render(<PauseMenu labels={pt} lang="pt-br" menu={ui.menus.pause} controlLines={[]} credits={ui.credits} onResume={vi.fn()} onInventory={vi.fn()} onJournal={vi.fn()} onMap={vi.fn()} onAchievements={vi.fn()} muted={false} onSound={vi.fn()} onSave={vi.fn()} onScript={vi.fn()} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Créditos" }));
    expect(screen.getByRole("menuitem", { name: /Sunnyside World/ })).toHaveTextContent("o herói, os goblins e os esqueletos");
  });
});
