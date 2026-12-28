import { describe, expect, it } from "vitest";
import { length } from "@/lib/input";
import { createTouchPad } from "@/lib/touch-pad";

describe("createTouchPad", () => {
  it("starts centered with no actions held", () => {
    const pad = createTouchPad();
    expect(pad.move).toEqual({ x: 0, y: 0 });
    expect(pad.isDown("attack")).toBe(false);
    expect(pad.isDown("roll")).toBe(false);
  });

  it("ignores stick movement inside the dead zone and keeps it outside", () => {
    const pad = createTouchPad();
    pad.setMove({ x: 0.1, y: 0.1 });
    expect(pad.move).toEqual({ x: 0, y: 0 });

    pad.setMove({ x: 0.179, y: 0 });
    expect(pad.move).toEqual({ x: 0, y: 0 });

    pad.setMove({ x: 0.18, y: 0 });
    expect(pad.move).toEqual({ x: 0.18, y: 0 });

    pad.setMove({ x: 0.3, y: -0.4 });
    expect(pad.move).toEqual({ x: 0.3, y: -0.4 });
  });

  it("caps the stick length at 1 while keeping its direction", () => {
    const pad = createTouchPad();
    pad.setMove({ x: 3, y: 4 });
    expect(length(pad.move)).toBeCloseTo(1);
    expect(pad.move.x).toBeCloseTo(0.6);
    expect(pad.move.y).toBeCloseTo(0.8);
  });

  it("tracks pressed and released actions independently", () => {
    const pad = createTouchPad();
    pad.press("attack");
    pad.press("roll");
    expect(pad.isDown("attack")).toBe(true);
    expect(pad.isDown("roll")).toBe(true);
    expect(pad.isDown("interact")).toBe(false);

    pad.release("attack");
    expect(pad.isDown("attack")).toBe(false);
    expect(pad.isDown("roll")).toBe(true);

    // Releasing an action that was not down does nothing.
    pad.release("interact");
    expect(pad.isDown("roll")).toBe(true);
  });

  it("clears both held actions and the stick", () => {
    const pad = createTouchPad();
    pad.setMove({ x: 0.8, y: 0.2 });
    pad.press("attack");
    pad.press("tool");

    pad.clear();
    expect(pad.move).toEqual({ x: 0, y: 0 });
    expect(pad.isDown("attack")).toBe(false);
    expect(pad.isDown("tool")).toBe(false);
  });
});
