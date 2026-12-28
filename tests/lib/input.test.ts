import { describe, expect, it } from "vitest";
import {
  DEAD_ZONE,
  EdgeDetector,
  applyDeadZone,
  combineMove,
  integerZoom,
  keyboardVector,
  length,
  nextFacing,
  normalize,
  menuDirection,
  readPad,
} from "@/lib/input";
import { type MenuAction, type WorldAction, MENU_DIRECTIONS, WORLD_DIRECTIONS } from "@/lib/controls";
import { controls } from "./content";

const none = { left: false, right: false, up: false, down: false };
const button = (pressed: boolean) => ({ pressed });

/** A pad with every button released, then the given ones pressed. */
function pad(pressed: number[] = [], axes: number[] = [0, 0, 0, 0]) {
  return { axes, buttons: Array.from({ length: 17 }, (_, index) => button(pressed.includes(index))) };
}

describe("normalize and length", () => {
  it("scales a vector to length 1", () => {
    const v = normalize({ x: 3, y: 4 });
    expect(v.x).toBeCloseTo(0.6);
    expect(v.y).toBeCloseTo(0.8);
    expect(length(v)).toBeCloseTo(1);
  });

  it("keeps the zero vector at zero instead of dividing by it", () => {
    expect(normalize({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("keyboardVector", () => {
  it("points where the keys point", () => {
    expect(keyboardVector({ ...none, right: true })).toEqual({ x: 1, y: 0 });
    expect(keyboardVector({ ...none, up: true })).toEqual({ x: 0, y: -1 });
    expect(keyboardVector({ ...none, left: true })).toEqual({ x: -1, y: 0 });
    expect(keyboardVector({ ...none, down: true })).toEqual({ x: 0, y: 1 });
  });

  it("does not move faster on diagonals", () => {
    const v = keyboardVector({ ...none, right: true, down: true });
    expect(length(v)).toBeCloseTo(1);
    expect(v.x).toBeCloseTo(Math.SQRT1_2);
  });

  it("cancels opposite keys", () => {
    expect(keyboardVector({ ...none, left: true, right: true })).toEqual({ x: 0, y: 0 });
    expect(keyboardVector({ left: true, right: true, up: true, down: false })).toEqual({ x: 0, y: -1 });
  });

  it("stands still without keys", () => {
    expect(keyboardVector(none)).toEqual({ x: 0, y: 0 });
  });
});

describe("applyDeadZone", () => {
  it("ignores a stick that is nearly centered", () => {
    expect(applyDeadZone({ x: 0.2, y: 0.1 })).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone({ x: DEAD_ZONE - 0.01, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("starts from zero at the edge of the dead zone and reaches full speed at the rim", () => {
    expect(length(applyDeadZone({ x: DEAD_ZONE, y: 0 }))).toBeCloseTo(0);
    expect(length(applyDeadZone({ x: 1, y: 0 }))).toBeCloseTo(1);
  });

  it("keeps the direction", () => {
    const v = applyDeadZone({ x: -0.6, y: 0.6 });
    expect(v.x).toBeLessThan(0);
    expect(v.y).toBeGreaterThan(0);
    expect(Math.abs(v.x)).toBeCloseTo(v.y);
  });

  it("clamps a stick that reports more than a full push", () => {
    expect(length(applyDeadZone({ x: 1, y: 1 }))).toBeCloseTo(1);
  });
});

describe("combineMove", () => {
  it("prefers the keyboard when a key is held", () => {
    expect(combineMove({ x: 1, y: 0 }, { x: 0, y: 1 })).toEqual({ x: 1, y: 0 });
  });

  it("uses the stick when no key is held", () => {
    expect(combineMove({ x: 0, y: 0 }, { x: 0.5, y: 0 })).toEqual({ x: 0.5, y: 0 });
  });
});

// readPad reads a pad through bindings (controls.json): these are the real ones, and a small custom set
// below shows that the buttons come from the bindings and not from the code.
describe("readPad with the bindings of content/controls.json", () => {
  const read = (buttons: number[], axes?: number[]) => readPad<WorldAction>(pad(buttons, axes), controls.world, WORLD_DIRECTIONS);

  it("is idle without a gamepad", () => {
    const idle = readPad<WorldAction>(null, controls.world, WORLD_DIRECTIONS);
    expect(idle.move).toEqual({ x: 0, y: 0 });
    expect(Object.values(idle.held).every((held) => !held)).toBe(true);
    expect(readPad<WorldAction>(undefined, controls.world, WORLD_DIRECTIONS).held.roll).toBe(false);
  });

  it("moves with the left stick, through the dead zone", () => {
    expect(read([], [0.1, -0.1]).move).toEqual({ x: 0, y: 0 });
    expect(read([], [1, 0]).move.x).toBeCloseTo(1);
  });

  it("moves with the d-pad, and lets it win over the stick", () => {
    expect(read([14]).move).toEqual({ x: -1, y: 0 });
    expect(read([12, 15]).move.y).toBeLessThan(0);
    expect(read([15], [-1, 0]).move).toEqual({ x: 1, y: 0 });
  });

  it("holds the actions whose buttons are down: the world's Start is pause, Back is the journal, Y the inventory", () => {
    expect(read([9]).held).toMatchObject({ pause: true, journal: false, interact: false, roll: false });
    expect(read([8]).held).toMatchObject({ pause: false, journal: true, inventory: false });
    expect(read([3]).held).toMatchObject({ inventory: true, pause: false });
    expect(read([]).held).toMatchObject({ pause: false, journal: false });
  });

  it("holds interact on A, roll on B and the right bumper, attack on X and the right trigger", () => {
    expect(read([0]).held).toMatchObject({ interact: true, roll: false, attack: false });
    expect(read([1]).held).toMatchObject({ roll: true, interact: false });
    expect(read([5]).held.roll).toBe(true);
    expect(read([2]).held).toMatchObject({ attack: true, roll: false });
    expect(read([7]).held.attack).toBe(true);
  });

  it("copes with a pad that reports fewer axes and buttons", () => {
    const state = readPad<WorldAction>({ axes: [], buttons: [] }, controls.world, WORLD_DIRECTIONS);
    expect(state.move).toEqual({ x: 0, y: 0 });
    expect(Object.values(state.held).every((held) => !held)).toBe(true);
  });

  it("reads the menu context the same way", () => {
    const menu = readPad<MenuAction>(pad([0, 1]), controls.menu, MENU_DIRECTIONS);
    expect(menu.held).toMatchObject({ confirm: true, cancel: true });
  });
});

describe("readPad follows the bindings it is given", () => {
  it("answers to whatever button the bindings name", () => {
    const bindings = { go: { keys: ["Q"], pad: ["lb"] }, up: { keys: [], pad: ["a"] }, down: { keys: [], pad: [] }, left: { keys: [], pad: [] }, right: { keys: [], pad: [] } };
    const directions = { up: "up", down: "down", left: "left", right: "right" } as const;
    type Action = "go" | "up" | "down" | "left" | "right";
    expect(readPad<Action>(pad([4]), bindings, directions).held.go).toBe(true);
    expect(readPad<Action>(pad([0]), bindings, directions).held.go).toBe(false);
    expect(readPad<Action>(pad([0]), bindings, directions).move.y).toBeLessThan(0);
  });
});

describe("EdgeDetector", () => {
  it("fires once per press, not while the button is held", () => {
    const edge = new EdgeDetector();
    expect([false, true, true, true, false].map((down) => edge.pressed(down))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
  });

  it("fires again after a release", () => {
    const edge = new EdgeDetector();
    expect([true, false, true].map((down) => edge.pressed(down))).toEqual([true, false, true]);
  });

  it("keeps separate detectors independent", () => {
    const a = new EdgeDetector();
    const b = new EdgeDetector();
    a.pressed(true);
    expect(b.pressed(true)).toBe(true);
  });
});

describe("nextFacing", () => {
  it("follows horizontal movement", () => {
    expect(nextFacing("right", -1)).toBe("left");
    expect(nextFacing("left", 0.5)).toBe("right");
  });

  it("keeps the side when moving straight up or down", () => {
    expect(nextFacing("left", 0)).toBe("left");
    expect(nextFacing("right", 0)).toBe("right");
  });

  it("ignores a tiny horizontal drift", () => {
    expect(nextFacing("right", -0.05)).toBe("right");
  });
});

describe("integerZoom", () => {
  it("zooms by the biggest whole number that keeps the designed view on screen", () => {
    expect(integerZoom(1920, 1080)).toBe(5);
    expect(integerZoom(1366, 768)).toBe(3);
    expect(integerZoom(768, 432)).toBe(2);
  });

  it("is limited by the tighter side", () => {
    expect(integerZoom(3840, 400)).toBe(1);
    expect(integerZoom(400, 3840)).toBe(1);
  });

  it("never drops below 1, even on tiny screens", () => {
    expect(integerZoom(200, 100)).toBe(1);
    expect(integerZoom(0, 0)).toBe(1);
  });

  it("takes another target view", () => {
    expect(integerZoom(1000, 1000, { width: 100, height: 100 })).toBe(10);
  });
});

describe("menuDirection", () => {
  it("is null while centered, even a little off", () => {
    expect(menuDirection({ x: 0, y: 0 })).toBeNull();
    expect(menuDirection({ x: 0.3, y: -0.4 })).toBeNull();
  });

  it("is the four directions", () => {
    expect(menuDirection({ x: 0, y: -1 })).toBe("up");
    expect(menuDirection({ x: 0, y: 1 })).toBe("down");
    expect(menuDirection({ x: -1, y: 0 })).toBe("left");
    expect(menuDirection({ x: 1, y: 0 })).toBe("right");
  });

  it("picks the stronger axis on a diagonal", () => {
    expect(menuDirection({ x: 0.6, y: -0.9 })).toBe("up");
    expect(menuDirection({ x: -0.9, y: 0.6 })).toBe("left");
  });
});

describe("EdgeDetector started with a held button", () => {
  it("does not fire for a button that was already down, only for the next press", () => {
    const edge = new EdgeDetector(true);
    expect(edge.pressed(true)).toBe(false);
    expect(edge.pressed(false)).toBe(false);
    expect(edge.pressed(true)).toBe(true);
  });
});
