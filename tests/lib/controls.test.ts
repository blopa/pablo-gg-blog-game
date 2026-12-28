import { describe, expect, it } from "vitest";
import {
  KEYS,
  MENU_ACTIONS,
  MENU_DIRECTIONS,
  PAD_BUTTONS,
  WORLD_ACTIONS,
  WORLD_DIRECTIONS,
  bindingOf,
  helpLines,
  isCapturable,
  keyCodes,
  keyLabel,
  matchesKey,
  padHeld,
  padLabel,
  parseControls,
} from "@/lib/controls";
import { loadGameStrings } from "@/lib/strings";
import { controls as fixture } from "./fixture-game";
import { controls as real, readContent } from "./content";

const parse = (patch: (file: ReturnType<typeof fixture>) => void = () => undefined, labels?: Set<string>) => {
  const file = fixture();
  patch(file);
  return parseControls(file, labels);
};

describe("parseControls", () => {
  it("reads bindings for every action of both contexts", () => {
    const { controls, errors } = parse();
    expect(errors).toEqual([]);
    expect(Object.keys(controls!.world)).toEqual([...WORLD_ACTIONS]);
    expect(Object.keys(controls!.menu)).toEqual([...MENU_ACTIONS]);
  });

  it("refuses the same key on two actions in one context, naming both", () => {
    const { errors, controls } = parse((file) => {
      file.world.roll.keys = ["Z"];
    });
    expect(errors).toEqual(["controls.json: world.roll: the key Z is also bound to attack in the world context"]);
    expect(controls).toBeNull();
  });

  it("refuses the same gamepad button on two actions in one context", () => {
    expect(parse((file) => (file.world.interact.pad = ["x"])).errors).toEqual(["controls.json: world.interact: the button x is also bound to attack in the world context"]);
  });

  it("binds the use-tool action like any other, and refuses a key or button it shares with another world action", () => {
    expect(parse().controls!.world.tool).toEqual({ keys: ["C"], pad: ["lb"] });
    expect(parse((file) => (file.world.tool.keys = ["E"])).errors).toEqual(["controls.json: world.tool: the key E is also bound to interact in the world context"]);
    expect(parse((file) => (file.world.tool.pad = ["a"])).errors).toEqual(["controls.json: world.tool: the button a is also bound to interact in the world context"]);
    expect(parse((file) => delete (file.world as Record<string, unknown>).tool).errors).toEqual([expect.stringMatching(/world.tool: is not bound/)]);
  });

  it("allows the same key in different contexts: Escape cancels in menus and pauses in the world", () => {
    const { errors } = parse((file) => {
      file.world.pause.keys = ["Escape"];
      file.menu.cancel.keys = ["Escape"];
    });
    expect(errors).toEqual([]);
  });

  it("allows an action to list a key twice without clashing with itself", () => {
    expect(parse((file) => (file.world.attack.keys = ["Z", "Z"])).errors).toEqual([]);
  });

  it("names an unknown key, an unknown button and an unbound action", () => {
    const errors = parse((file) => {
      file.world.attack.keys = ["Banana"];
      file.world.roll.pad = ["turbo"];
      delete (file.world as Record<string, unknown>).interact;
    }).errors.join("\n");
    expect(errors).toMatch(/world.attack: "Banana" is not a key the game knows \(letters A-Z, digits, ArrowUp/);
    expect(errors).toMatch(/world.roll: "turbo" is not a gamepad button the game knows \(a, b, x/);
    expect(errors).toMatch(/world.interact: is not bound/);
  });

  it("wants at least one key and a pad list (which may be empty)", () => {
    expect(parse((file) => (file.world.attack.keys = [])).errors).toEqual(["controls.json: world.attack: needs at least one key"]);
    expect(parse((file) => ((file.world.attack as Record<string, unknown>).pad = undefined)).errors[0]).toMatch(/needs "pad"/);
    expect(parse((file) => (file.world.attack.pad = [])).errors).toEqual([]);
  });

  it("refuses an action that is not in the context, and a section it does not know", () => {
    const file = fixture() as Record<string, unknown>;
    (file.world as Record<string, unknown>).fly = { keys: ["F"], pad: [] };
    file.extra = {};
    const errors = parseControls(file).errors.join("\n");
    expect(errors).toMatch(/world: "fly" is not an action of this context/);
    expect(errors).toMatch(/extra: is not a section the game knows/);
  });

  it("checks the help lines against the dictionary keys when it is given them", () => {
    const labels = new Set(["control_attack"]);
    expect(parse(() => undefined, labels).errors).toEqual([]);
    expect(parse((file) => (file.help = [{ label: "control_nope", actions: ["attack"] }]), labels).errors).toEqual(['controls.json: help line 1: "control_nope" is not a key of content/i18n/*.json']);
    expect(parse((file) => (file.help = [{ label: "control_attack", actions: ["fly"] } as never])).errors).toEqual(['controls.json: help line 1: "fly" is not an action']);
    expect(parse((file) => (file.help = [{ label: "control_attack" } as never])).errors[0]).toMatch(/needs actions/);
    expect(parse((file) => (file.help = [{ foo: 1 } as never])).errors[0]).toMatch(/needs a "label"/);
  });

  it("refuses something that is not an object", () => {
    expect(parseControls(7).errors).toEqual(["controls.json: must be an object with world, menu and help"]);
  });
});

describe("keys and buttons", () => {
  it("has a code for every key name, A to Z, digits, arrows and the usual suspects", () => {
    expect(KEYS.A.code).toBe(65);
    expect(KEYS.Z.code).toBe(90);
    expect(KEYS["0"].code).toBe(48);
    expect(KEYS.Space.code).toBe(32);
    expect(KEYS.Escape.code).toBe(27);
  });

  it("matches a KeyboardEvent.key in either case, and the old names of keys", () => {
    const binding = { keys: ["W", "ArrowUp", "Space", "Escape"], pad: [] };
    for (const key of ["w", "W", "ArrowUp", " ", "Escape", "Esc"]) expect(matchesKey(binding, { key }), key).toBe(true);
    for (const key of ["q", "ArrowDown", "Enter"]) expect(matchesKey(binding, { key }), key).toBe(false);
    expect(matchesKey(undefined, { key: "w" })).toBe(false);
  });

  it("gives the key codes of a binding", () => {
    expect(keyCodes({ keys: ["Z", "Space"], pad: [] })).toEqual([90, 32]);
  });

  it("never captures Tab, so keyboard focus can move", () => {
    expect(isCapturable(KEYS.Tab.code)).toBe(false);
    expect(isCapturable(KEYS.Space.code)).toBe(true);
  });

  it("reads a held button through the standard layout", () => {
    const buttons = Array.from({ length: 16 }, (_, index) => ({ pressed: index === PAD_BUTTONS.x.index }));
    expect(padHeld({ keys: [], pad: ["x"] }, buttons)).toBe(true);
    expect(padHeld({ keys: [], pad: ["a", "b"] }, buttons)).toBe(false);
    expect(padHeld({ keys: [], pad: ["x"] }, undefined)).toBe(false);
    expect(padHeld(undefined, buttons)).toBe(false);
    expect(padHeld({ keys: [], pad: ["x"] }, [])).toBe(false);
  });

  it("labels keys and buttons for people", () => {
    expect(keyLabel("ArrowUp")).toBe("↑");
    expect(keyLabel("Escape")).toBe("Esc");
    expect(keyLabel("Z")).toBe("Z");
    expect(padLabel("rt")).toBe("RT");
    expect(padLabel("dpad_up")).toBe("D-pad ↑");
    expect(keyLabel("Mystery")).toBe("Mystery");
  });

  it("names the directions of both contexts, which readPad uses", () => {
    expect(WORLD_DIRECTIONS).toEqual({ up: "move_up", down: "move_down", left: "move_left", right: "move_right" });
    expect(MENU_DIRECTIONS.up).toBe("menu_up");
  });
});

describe("helpLines", () => {
  const en = loadGameStrings("en") as unknown as Record<string, string>;
  const pt = loadGameStrings("pt-br") as unknown as Record<string, string>;

  it("writes one line per help entry from the bindings, in the page's language", () => {
    expect(helpLines(real, en)).toEqual([
      "Move: ↑←↓→ or WASD",
      "Attack: Z or X",
      "Roll: Space or Shift",
      "Talk or use: E",
      "Use tool: C or Q",
      "Paper plane: V or F",
      "Inventory: I or Tab",
      "Journal: J",
      "Map: M",
      "Pause: Esc",
      "Gamepad works too.",
    ]);
    expect(helpLines(real, pt)[0]).toBe("Mover: ↑←↓→ ou WASD");
    expect(helpLines(real, pt)[10]).toBe("Também funciona com controle.");
  });

  it("follows the bindings: rebinding a key changes the help, with no other edit", () => {
    const rebound = { ...real, world: { ...real.world, attack: { keys: ["K"], pad: ["x"] } } };
    expect(helpLines(rebound, en)).toContain("Attack: K");
  });

  it("falls back to the key itself for a label the dictionary lacks", () => {
    expect(helpLines({ ...real, help: [{ label: "control_nope", actions: ["attack"] }, { text: "text_nope" }] }, en)).toEqual(["control_nope: Z or X", "text_nope"]);
  });

  it("finds a binding in either context", () => {
    expect(bindingOf(real, "attack").keys).toEqual(["Z", "X"]);
    expect(bindingOf(real, "confirm").keys).toEqual(["Enter", "Space"]);
  });
});

describe("content/controls.json", () => {
  it("passes the checks, including no key on two actions in a context", () => {
    expect(parseControls(readContent("controls.json")).errors).toEqual([]);
  });

  it("has the keys the game always had", () => {
    expect(real.world.attack.keys).toEqual(["Z", "X"]);
    expect(real.world.roll.keys).toEqual(["Space", "Shift"]);
    expect(real.world.interact.keys).toEqual(["E"]);
    expect(real.world.tool.keys).toEqual(["C", "Q"]);
    expect(real.world.inventory.keys).toEqual(["I", "Tab"]);
    expect(real.world.journal.keys).toEqual(["J"]);
    expect(real.world.pause.keys).toEqual(["Escape"]);
    expect(real.world.move_up.keys).toEqual(["ArrowUp", "W"]);
    expect(real.menu.confirm.keys).toEqual(["Enter", "Space"]);
  });

  it("names every help key in both dictionaries", () => {
    const { controls } = parseControls(readContent("controls.json"), new Set(Object.keys(loadGameStrings("en"))));
    expect(controls).not.toBeNull();
    for (const line of real.help) {
      const key = "label" in line ? line.label : line.text;
      expect(loadGameStrings("pt-br")).toHaveProperty(key);
    }
  });
});
