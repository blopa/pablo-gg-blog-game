import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TouchControls from "@/components/TouchControls";
import { createTouchPad } from "@/lib/touch-pad";

const labels = {
  stick: "Move stick",
  attack: "Attack",
  roll: "Roll",
  interact: "Interact",
  throw: "Throw",
  pause: "Pause",
  inventory: "Bag",
};

function mockCoarsePointer(initial: boolean) {
  const original = window.matchMedia;
  let matches = initial;
  const listeners = new Set<() => void>();

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return query.includes("pointer: coarse") ? matches : false;
    },
    media: query,
    addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia;

  return {
    set(next: boolean) {
      matches = next;
      act(() => {
        for (const listener of [...listeners]) listener();
      });
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
});

function setup(coarse: boolean, over: Partial<Parameters<typeof TouchControls>[0]> = {}) {
  const media = mockCoarsePointer(coarse);
  restoreMedia = media.restore;
  const pad = createTouchPad();
  const onPause = vi.fn();
  const view = render(
    <TouchControls pad={pad} labels={labels} prompt={null} canThrow={false} onPause={onPause} {...over} />,
  );
  return { ...view, pad, onPause, media };
}

describe("TouchControls", () => {
  it("renders nothing on fine-pointer devices and appears when pointer becomes coarse", () => {
    const { container, media } = setup(false);
    expect(container).toBeEmptyDOMElement();

    media.set(true);
    expect(screen.getByRole("button", { name: "Attack" })).toBeInTheDocument();
  });

  it("renders real buttons with aria-labels, tabIndex -1, >=48px targets, and conditional interact/throw", () => {
    const { rerender, pad, onPause } = setup(true, { prompt: null, canThrow: false });

    const attack = screen.getByRole("button", { name: "Attack" });
    const roll = screen.getByRole("button", { name: "Roll" });
    const pause = screen.getByRole("button", { name: "Pause" });
    const bag = screen.getByRole("button", { name: "Bag" });
    for (const btn of [attack, roll, pause, bag]) {
      expect(btn.tagName).toBe("BUTTON");
      expect(btn).toHaveAttribute("tabindex", "-1");
      expect(btn.className).toMatch(/min-h-(12|16)/);
      expect(btn.className).toMatch(/min-w-(12|16)/);
    }
    expect(screen.queryByRole("button", { name: "Interact" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Throw" })).toBeNull();

    rerender(<TouchControls pad={pad} labels={labels} prompt="Talk" canThrow={true} onPause={onPause} />);
    const interact = screen.getByRole("button", { name: "Interact" });
    expect(interact).toHaveTextContent("Talk");
    expect(interact).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("button", { name: "Throw" })).toBeInTheDocument();
  });

  it("drives the floating thumb stick and resets move on release", () => {
    const { container, pad } = setup(true);
    const zone = container.querySelector<HTMLElement>("[data-stick-zone]")!;
    const capture = vi.fn();
    const release = vi.fn();
    zone.setPointerCapture = capture;
    zone.releasePointerCapture = release;

    expect(container.querySelector("[data-stick-base]")).toBeNull();

    fireEvent.pointerDown(zone, { pointerId: 1, clientX: 80, clientY: 500 });
    expect(capture).toHaveBeenCalledWith(1);
    expect(container.querySelector("[data-stick-base]")).not.toBeNull();
    expect(pad.move).toEqual({ x: 0, y: 0 });

    // Drag right past the 44px radius: clamped to unit length.
    fireEvent.pointerMove(zone, { pointerId: 1, clientX: 160, clientY: 500 });
    expect(pad.move.x).toBeCloseTo(1, 5);
    expect(pad.move.y).toBeCloseTo(0, 5);

    // Drag halfway down.
    fireEvent.pointerMove(zone, { pointerId: 1, clientX: 80, clientY: 522 });
    expect(pad.move.x).toBeCloseTo(0, 5);
    expect(pad.move.y).toBeCloseTo(0.5, 5);

    // Release hides the stick and zeroes movement.
    fireEvent.pointerUp(zone, { pointerId: 1, clientX: 80, clientY: 522 });
    expect(release).toHaveBeenCalledWith(1);
    expect(container.querySelector("[data-stick-base]")).toBeNull();
    expect(pad.move).toEqual({ x: 0, y: 0 });
  });

  it("supports multi-touch across stick and action buttons, plus pause and inventory", () => {
    const { container, pad, onPause } = setup(true, { prompt: "Open", canThrow: true });
    const zone = container.querySelector<HTMLElement>("[data-stick-zone]")!;
    const attack = screen.getByRole("button", { name: "Attack" });
    const roll = screen.getByRole("button", { name: "Roll" });
    const interact = screen.getByRole("button", { name: "Interact" });
    const throwBtn = screen.getByRole("button", { name: "Throw" });
    const bag = screen.getByRole("button", { name: "Bag" });
    const pause = screen.getByRole("button", { name: "Pause" });

    // Finger 1 on stick, finger 2 holding attack (charge spin).
    fireEvent.pointerDown(zone, { pointerId: 1, clientX: 60, clientY: 500 });
    fireEvent.pointerMove(zone, { pointerId: 1, clientX: 104, clientY: 500 });
    fireEvent.pointerDown(attack, { pointerId: 2 });

    expect(pad.move.x).toBeCloseTo(1, 5);
    expect(pad.isDown("attack")).toBe(true);

    // Releasing stick keeps attack pressed, even if lostpointercapture fires after pointerup.
    fireEvent.pointerUp(zone, { pointerId: 1 });
    fireEvent.lostPointerCapture(zone, { pointerId: 1 });
    expect(pad.move).toEqual({ x: 0, y: 0 });
    expect(pad.isDown("attack")).toBe(true);

    fireEvent.pointerUp(attack, { pointerId: 2 });
    expect(pad.isDown("attack")).toBe(false);

    // Roll, interact, throw, inventory.
    fireEvent.pointerDown(roll, { pointerId: 3 });
    expect(pad.isDown("roll")).toBe(true);
    fireEvent.pointerUp(roll, { pointerId: 3 });
    expect(pad.isDown("roll")).toBe(false);

    fireEvent.pointerDown(interact, { pointerId: 4 });
    expect(pad.isDown("interact")).toBe(true);
    fireEvent.pointerUp(interact, { pointerId: 4 });
    expect(pad.isDown("interact")).toBe(false);

    fireEvent.pointerDown(throwBtn, { pointerId: 5 });
    expect(pad.isDown("throw")).toBe(true);
    fireEvent.pointerUp(throwBtn, { pointerId: 5 });
    expect(pad.isDown("throw")).toBe(false);

    fireEvent.pointerDown(bag, { pointerId: 6 });
    expect(pad.isDown("inventory")).toBe(true);
    fireEvent.pointerUp(bag, { pointerId: 6 });
    expect(pad.isDown("inventory")).toBe(false);

    // Pause calls onPause once on pointer release.
    fireEvent.pointerDown(pause, { pointerId: 7 });
    fireEvent.pointerUp(pause, { pointerId: 7 });
    expect(onPause).toHaveBeenCalledTimes(1);
  });

  it("clears the pad on pointercancel, unexpected lostpointercapture, hidden, and unmount", () => {
    const { container, pad, rerender, unmount, onPause } = setup(true, { prompt: "Read", canThrow: true });
    const zone = container.querySelector<HTMLElement>("[data-stick-zone]")!;
    const attack = screen.getByRole("button", { name: "Attack" });

    // pointercancel releases everything.
    fireEvent.pointerDown(zone, { pointerId: 1, clientX: 50, clientY: 500 });
    fireEvent.pointerMove(zone, { pointerId: 1, clientX: 94, clientY: 500 });
    fireEvent.pointerDown(attack, { pointerId: 2 });
    fireEvent.pointerCancel(attack, { pointerId: 2 });
    expect(pad.move).toEqual({ x: 0, y: 0 });
    expect(pad.isDown("attack")).toBe(false);

    // Unexpected lostpointercapture (without pointerup) releases everything.
    fireEvent.pointerDown(attack, { pointerId: 3 });
    fireEvent.pointerDown(zone, { pointerId: 4, clientX: 50, clientY: 500 });
    fireEvent.pointerMove(zone, { pointerId: 4, clientX: 94, clientY: 500 });
    fireEvent.lostPointerCapture(attack, { pointerId: 3 });
    expect(pad.isDown("attack")).toBe(false);
    expect(pad.move).toEqual({ x: 0, y: 0 });

    // Hiding releases everything and unmounts the controls.
    fireEvent.pointerDown(attack, { pointerId: 5 });
    expect(pad.isDown("attack")).toBe(true);
    rerender(<TouchControls pad={pad} labels={labels} prompt="Read" canThrow={true} hidden={true} onPause={onPause} />);
    expect(container).toBeEmptyDOMElement();
    expect(pad.isDown("attack")).toBe(false);

    // Unmounting releases everything.
    rerender(<TouchControls pad={pad} labels={labels} prompt="Read" canThrow={true} hidden={false} onPause={onPause} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Attack" }), { pointerId: 6 });
    expect(pad.isDown("attack")).toBe(true);
    unmount();
    expect(pad.isDown("attack")).toBe(false);
  });

  it("releases a conditional button if it disappears while held, and blocks context menu", () => {
    const { container, pad, rerender, onPause } = setup(true, { prompt: "Talk", canThrow: true });
    const throwBtn = screen.getByRole("button", { name: "Throw" });
    const interactBtn = screen.getByRole("button", { name: "Interact" });

    fireEvent.pointerDown(throwBtn, { pointerId: 1 });
    fireEvent.pointerDown(interactBtn, { pointerId: 2 });
    expect(pad.isDown("throw")).toBe(true);
    expect(pad.isDown("interact")).toBe(true);

    rerender(<TouchControls pad={pad} labels={labels} prompt={null} canThrow={false} onPause={onPause} />);
    expect(pad.isDown("throw")).toBe(false);
    expect(pad.isDown("interact")).toBe(false);

    const contextEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    container.firstElementChild!.dispatchEvent(contextEvent);
    expect(contextEvent.defaultPrevented).toBe(true);
  });
});
