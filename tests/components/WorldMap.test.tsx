import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import WorldMap from "@/components/WorldMap";
import { type Atlas, NO_ATLAS, beenFlag } from "@/lib/atlas";
import { createState, setFlag } from "@/lib/state";

const t = (en: string) => ({ en, "pt-br": `${en} (pt)` });
const atlas: Atlas = {
  ...NO_ATLAS,
  width: 50,
  height: 40,
  rooms: [
    { map: "square", name: t("The Square"), region: "general", x: 0, y: 20, width: 20, height: 20 },
    { map: "wood", name: t("The Wood"), region: "games", x: 0, y: 0, width: 20, height: 14 },
    { map: "beach", name: t("The Beach"), x: 26, y: 20, width: 20, height: 20 },
    { map: "far", name: t("Far Away"), x: 26, y: 0, width: 20, height: 14 },
  ],
  roads: [
    { between: ["wood", "square"], path: [[8, 13], [8, 17], [9, 17], [9, 20]] },
    { between: ["square", "beach"], path: [[19, 30], [26, 30]] },
    { between: ["far", "beach"], path: [[30, 13], [30, 20]] },
  ],
};
const labels = { title: "Map", close: "Close", here: "you are here", unknown: "???", pages: "{found}/{all}", empty: "There is no map of this." };

function setup(over: Partial<Parameters<typeof WorldMap>[0]> = {}) {
  const onClose = vi.fn();
  const view = render(
    <WorldMap
      atlas={atlas}
      state={setFlag(createState(), beenFlag("square"))}
      lang="en"
      here={{ room: "square", x: 5, y: 6 }}
      tracked={null}
      pagesOf={(region) => (region === "general" ? { found: 2, all: 15 } : null)}
      labels={labels}
      onClose={onClose}
      {...over}
    />,
  );
  const mark = (name: string) => view.container.querySelector(`[data-mark="${name}"]`);
  return { ...view, onClose, mark };
}
const rooms = () => within(screen.getByRole("list", { name: "Map" })).getAllByRole("listitem");

describe("WorldMap", () => {
  it("draws where he has been, and only the shape of what is next to it", () => {
    const { container } = setup();
    expect([...container.querySelectorAll("image")].map((image) => image.getAttribute("href"))).toEqual(["/game/atlas/square.png"]);
    expect(rooms().map((room) => room.textContent)).toEqual(["The Square (you are here)2/15", "???", "???"]);
    expect(screen.queryByText(/Far Away|The Wood/)).toBeNull();
    expect(container.querySelectorAll("polyline")).toHaveLength(2);
  });

  it("marks where he stands, on the right tile of the right room", () => {
    const { mark } = setup();
    expect(rooms()[0]).toHaveAttribute("aria-current", "location");
    // The mark is five wide and its middle is the tile: 0 + 5 - 2, 20 + 6 - 2.
    expect(mark("here")).toHaveAttribute("transform", "translate(3 24)");
    expect(mark("goal")).toBeNull();
  });

  it("marks the goal and says it, but not in a place he does not know of", () => {
    const tracked = { quest: "q", title: t("The gap"), goal: t("Talk to the baker"), count: null, at: { room: "square", x: 10, y: 10 } };
    const { mark, rerender } = setup({ tracked });
    expect(mark("goal")).toHaveAttribute("transform", "translate(8 22)");
    expect(screen.getByText("Talk to the baker")).toBeInTheDocument();
    rerender(<WorldMap atlas={atlas} state={createState()} lang="pt-br" here={{ room: "square", x: 5, y: 6 }} tracked={{ ...tracked, goal: null, at: { room: "far", x: 1, y: 1 } }} pagesOf={() => null} labels={labels} onClose={vi.fn()} />);
    expect(mark("goal")).toBeNull();
    expect(screen.getByText("The gap (pt)")).toBeInTheDocument();
  });

  it("closes with the map key, Escape and the button, and not with other keys", () => {
    const { onClose } = setup();
    fireEvent.keyDown(window, { key: "x", code: "KeyX" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
    fireEvent.keyDown(window, { key: "m", code: "KeyM" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("says so when there is nothing to draw", () => {
    setup({ atlas: NO_ATLAS, here: null });
    expect(screen.getByText("There is no map of this.")).toBeInTheDocument();
  });
});
