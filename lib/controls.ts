import { Report, isRecord, oneOf, show } from "./schema";

// Key bindings (content/controls.json): which keyboard keys and gamepad buttons do what. The game
// (WorldScene) and the overlays (React) both read the same bindings, and the controls help is written
// from them, so the help can never disagree with the keys.
//
//   {
//     "world": { "<action>": { "keys": ["Z", "X"], "pad": ["x", "rt"] }, ... },   while walking around
//     "menu":  { "<action>": { ... }, ... },                                       inside menus and overlays
//     "help":  [ { "label": "<string key>", "actions": ["<action>", ...] } | { "text": "<string key>" } ]
//   }
//
// Every action of both contexts must be bound. A key or a button may not do two things in the same
// context (the build refuses it). The left stick always moves, like the d-pad in menus.

export const WORLD_ACTIONS = ["move_up", "move_down", "move_left", "move_right", "attack", "roll", "interact", "tool", "throw", "inventory", "journal", "map", "pause"] as const;
export const MENU_ACTIONS = ["menu_up", "menu_down", "menu_left", "menu_right", "confirm", "cancel"] as const;

export type WorldAction = (typeof WORLD_ACTIONS)[number];
export type MenuAction = (typeof MENU_ACTIONS)[number];
export type Action = WorldAction | MenuAction;

export const CONTEXTS = { world: WORLD_ACTIONS, menu: MENU_ACTIONS } as const;
export type Context = keyof typeof CONTEXTS;

/** A key: its code for Phaser (keyCode), the values of KeyboardEvent.key it stands for, and how help shows it. */
type KeyDef = { code: number; dom: readonly string[]; label: string };

function buildKeys(): Record<string, KeyDef> {
  const keys: Record<string, KeyDef> = {};
  for (let code = 65; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    keys[letter] = { code, dom: [letter, letter.toLowerCase()], label: letter };
  }
  for (let digit = 0; digit <= 9; digit++) keys[String(digit)] = { code: 48 + digit, dom: [String(digit)], label: String(digit) };
  const named: [string, number, string[], string][] = [
    ["ArrowUp", 38, ["ArrowUp", "Up"], "↑"],
    ["ArrowDown", 40, ["ArrowDown", "Down"], "↓"],
    ["ArrowLeft", 37, ["ArrowLeft", "Left"], "←"],
    ["ArrowRight", 39, ["ArrowRight", "Right"], "→"],
    ["Space", 32, [" ", "Spacebar"], "Space"],
    ["Enter", 13, ["Enter"], "Enter"],
    ["Escape", 27, ["Escape", "Esc"], "Esc"],
    ["Tab", 9, ["Tab"], "Tab"],
    ["Shift", 16, ["Shift"], "Shift"],
    ["Backspace", 8, ["Backspace"], "Backspace"],
    ["PageUp", 33, ["PageUp"], "PageUp"],
    ["PageDown", 34, ["PageDown"], "PageDown"],
    ["Home", 36, ["Home"], "Home"],
    ["End", 35, ["End"], "End"],
  ];
  for (const [name, code, dom, label] of named) keys[name] = { code, dom, label };
  return keys;
}

/** Every key name controls.json may use. */
export const KEYS: Readonly<Record<string, KeyDef>> = buildKeys();

/** The buttons of the standard gamepad layout, by the index the browser's Gamepad API gives them. */
export const PAD_BUTTONS: Readonly<Record<string, { index: number; label: string }>> = {
  a: { index: 0, label: "A" },
  b: { index: 1, label: "B" },
  x: { index: 2, label: "X" },
  y: { index: 3, label: "Y" },
  lb: { index: 4, label: "LB" },
  rb: { index: 5, label: "RB" },
  lt: { index: 6, label: "LT" },
  rt: { index: 7, label: "RT" },
  back: { index: 8, label: "Back" },
  start: { index: 9, label: "Start" },
  ls: { index: 10, label: "LS" },
  rs: { index: 11, label: "RS" },
  dpad_up: { index: 12, label: "D-pad ↑" },
  dpad_down: { index: 13, label: "D-pad ↓" },
  dpad_left: { index: 14, label: "D-pad ←" },
  dpad_right: { index: 15, label: "D-pad →" },
};

export type Binding = { keys: string[]; pad: string[] };

export type HelpLine = { label: string; actions: Action[] } | { text: string };

export type Controls = {
  world: Record<WorldAction, Binding>;
  menu: Record<MenuAction, Binding>;
  help: HelpLine[];
};

/**
 * Reads controls.json. `labels` are the keys of the game strings (content/i18n), when the caller can tell
 * (the help lines name them). Problems are collected, not thrown.
 */
export function parseControls(raw: unknown, labels?: ReadonlySet<string>, file = "controls.json"): { controls: Controls | null; errors: string[] } {
  const report = new Report(file);
  if (!isRecord(raw)) return { controls: null, errors: [`${file}: must be an object with world, menu and help`] };
  for (const key of Object.keys(raw)) if (!["world", "menu", "help"].includes(key)) report.error(key, "is not a section the game knows (it knows world, menu, help)");

  for (const [context, actions] of Object.entries(CONTEXTS) as [Context, readonly Action[]][]) {
    const section = raw[context];
    if (!isRecord(section)) {
      report.error(context, `must be an object binding ${actions.join(", ")}`);
      continue;
    }
    for (const name of Object.keys(section)) {
      if (!(actions as readonly string[]).includes(name)) report.error(context, `"${name}" is not an action of this context (they are ${actions.join(", ")})`);
    }
    // Who already has each key and button in this context, to find two actions sharing one.
    const keyOwner = new Map<string, string>();
    const padOwner = new Map<string, string>();
    for (const action of actions) {
      const where = `${context}.${action}`;
      const binding = section[action];
      if (!isRecord(binding)) {
        report.error(where, `is not bound: give it { "keys": [...], "pad": [...] } (got ${show(binding)})`);
        continue;
      }
      const keys = binding.keys;
      const pad = binding.pad;
      if (!Array.isArray(keys) || keys.length === 0) report.error(where, "needs at least one key");
      else {
        for (const key of keys) {
          if (typeof key !== "string" || !Object.hasOwn(KEYS, key)) {
            report.error(where, `${show(key)} is not a key the game knows (letters A-Z, digits, ${Object.keys(KEYS).filter((name) => name.length > 1).join(", ")})`);
          } else if (keyOwner.has(key) && keyOwner.get(key) !== action) {
            report.error(where, `the key ${key} is also bound to ${keyOwner.get(key)} in the ${context} context`);
          } else keyOwner.set(key, action);
        }
      }
      if (!Array.isArray(pad)) report.error(where, 'needs "pad": a list of gamepad buttons (it may be empty)');
      else {
        for (const button of pad) {
          if (typeof button !== "string" || !Object.hasOwn(PAD_BUTTONS, button)) {
            report.error(where, `${show(button)} is not a gamepad button the game knows (${oneOf(Object.keys(PAD_BUTTONS))})`);
          } else if (padOwner.has(button) && padOwner.get(button) !== action) {
            report.error(where, `the button ${button} is also bound to ${padOwner.get(button)} in the ${context} context`);
          } else padOwner.set(button, action);
        }
      }
      for (const key of Object.keys(binding)) if (key !== "keys" && key !== "pad") report.error(where, `${key} is not a field the game knows (it knows keys, pad)`);
    }
  }

  const all = [...WORLD_ACTIONS, ...MENU_ACTIONS] as readonly string[];
  if (!Array.isArray(raw.help)) report.error("help", "must be a list of help lines");
  else {
    raw.help.forEach((line, index) => {
      const where = `help line ${index + 1}`;
      if (!isRecord(line)) return report.error(where, "is not an object");
      const key = typeof line.label === "string" ? line.label : line.text;
      if (typeof key !== "string" || key === "" || (line.label !== undefined) === (line.text !== undefined)) {
        return report.error(where, 'needs a "label" (with "actions") or a "text": a key of content/i18n/*.json');
      }
      if (labels && !labels.has(key)) report.error(where, `"${key}" is not a key of content/i18n/*.json`);
      if (line.label !== undefined) {
        if (!Array.isArray(line.actions) || line.actions.length === 0) report.error(where, "needs actions: the actions whose keys it shows");
        else for (const action of line.actions) if (!all.includes(action as string)) report.error(where, `"${action}" is not an action`);
      }
    });
  }
  return { controls: report.errors.length === 0 ? (raw as unknown as Controls) : null, errors: report.errors };
}

/** Whether a KeyboardEvent (its `key`) is one of the binding's keys. */
export function matchesKey(binding: Binding | undefined, event: { key: string }): boolean {
  return Boolean(binding?.keys.some((name) => KEYS[name]?.dom.includes(event.key)));
}

/** The keyCodes of a binding, for Phaser's keyboard.addKey. */
export const keyCodes = (binding: Binding) => binding.keys.map((name) => KEYS[name].code);

/** Tab moves the focus in the browser, which the overlays rely on: the game never captures it. */
export const isCapturable = (code: number) => code !== KEYS.Tab.code;

export type PadSnapshotButtons = readonly { pressed: boolean }[];

/** Whether any of the binding's buttons is held on a gamepad. */
export function padHeld(binding: Binding | undefined, buttons: PadSnapshotButtons | undefined): boolean {
  if (!binding || !buttons) return false;
  return binding.pad.some((name) => Boolean(buttons[PAD_BUTTONS[name]?.index ?? -1]?.pressed));
}

export const keyLabel = (name: string) => KEYS[name]?.label ?? name;
export const padLabel = (name: string) => PAD_BUTTONS[name]?.label ?? name;

/** The binding of any action, whichever context it is in. */
export function bindingOf(controls: Controls, action: Action): Binding {
  return (controls.world as Record<string, Binding>)[action] ?? (controls.menu as Record<string, Binding>)[action];
}

/**
 * The controls help, one line per help entry, in the page's language: "Move: ↑←↓→ or WASD". A line for
 * several actions (the four moves) shows them side by side, one group per alternative, as long as every
 * action has that many keys. `labels` is the game strings (content/i18n).
 */
export function helpLines(controls: Controls, labels: Readonly<Record<string, string>>): string[] {
  const or = ` ${labels.controls_or ?? "/"} `;
  return controls.help.map((line) => {
    if ("text" in line) return labels[line.text] ?? line.text;
    const bindings = line.actions.map((action) => bindingOf(controls, action));
    let keys: string;
    if (bindings.length === 1) keys = bindings[0].keys.map(keyLabel).join(or);
    else {
      const count = Math.min(...bindings.map((binding) => binding.keys.length));
      keys = Array.from({ length: count }, (_, index) => bindings.map((binding) => keyLabel(binding.keys[index])).join("")).join(or);
    }
    return `${labels[line.label] ?? line.label}: ${keys}`;
  });
}

/** The moving actions of each context, for readPad. */
export const WORLD_DIRECTIONS = { up: "move_up", down: "move_down", left: "move_left", right: "move_right" } as const;
export const MENU_DIRECTIONS = { up: "menu_up", down: "menu_down", left: "menu_left", right: "menu_right" } as const;
