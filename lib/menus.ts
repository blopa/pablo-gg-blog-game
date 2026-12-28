import type { Locale } from "./i18n";
import { onBlog } from "./site";
import { type ConditionContext, evaluate } from "./dialog/logic";
import type { Condition } from "./dialog/types";
import { type LogicRefs, LogicChecker } from "./dialog/validate";
import { isId, isRecord, oneOf, show } from "./schema";
import type { GameState } from "./state";

// The title screen and the pause menu (content/menus.json): an ordered list of items per menu, each
// with a label (a key of content/i18n/*.json, so the words stay with the game's other
// strings), an action from the fixed list below, and optional conditions for when it can be chosen
// (`enabled`) and when it is there at all (`visible`). The React menus render whatever this says.
//
//   { "title": [ { "label": "continue", "action": "continue", "enabled": { "hasSave": true } }, ... ],
//     "pause": [ ... ] }

export const MENUS = ["title", "pause"] as const;
export type MenuName = (typeof MENUS)[number];

/** The actions each menu can do. A link and run_script carry a value after a colon: "link:/{lang}/". */
export const MENU_ACTIONS: Record<MenuName, readonly string[]> = {
  title: ["new_game", "continue", "reset_save", "show_controls", "show_credits", "link"],
  pause: ["resume", "open_inventory", "open_journal", "open_map", "open_achievements", "toggle_sound", "show_controls", "show_credits", "save_now", "link", "run_script"],
};

export type MenuAction =
  | { type: "resume" | "new_game" | "continue" | "reset_save" | "open_inventory" | "open_journal" | "open_map" | "open_achievements" | "toggle_sound" | "show_controls" | "show_credits" | "save_now" }
  /** A page of the blog. `{lang}` in it is the page's language. */
  | { type: "link"; href: string }
  /** A script (a dialogue) by id: the menu closes and it runs in the world. */
  | { type: "run_script"; script: string };

export type MenuEntry = {
  /** Unique in its menu: what the cursor remembers. Defaults to the action. */
  id: string;
  label: string;
  action: MenuAction;
  enabled?: Condition;
  visible?: Condition;
};

export type Menus = Record<MenuName, MenuEntry[]>;

/** Reads an action as written in menus.json, or null when it is not one. */
export function parseMenuAction(text: unknown): MenuAction | null {
  if (typeof text !== "string") return null;
  const colon = text.indexOf(":");
  const type = colon === -1 ? text : text.slice(0, colon);
  const value = colon === -1 ? "" : text.slice(colon + 1);
  if (type === "link") return value ? { type, href: value } : null;
  if (type === "run_script") return value ? { type, script: value } : null;
  if (colon !== -1) return null;
  const plain = ["resume", "new_game", "continue", "reset_save", "open_inventory", "open_journal", "open_map", "open_achievements", "toggle_sound", "show_controls", "show_credits", "save_now"] as const;
  return (plain as readonly string[]).includes(type) ? { type: type as (typeof plain)[number] } : null;
}

export type MenuRefs = LogicRefs & {
  /** Keys of the game strings (content/i18n) that every language has. */
  labels?: ReadonlySet<string>;
  /** Dialogue ids, for run_script. */
  dialogs?: ReadonlySet<string>;
};

const FIELDS = ["id", "label", "action", "enabled", "visible"];

export function parseMenus(raw: unknown, refs: MenuRefs, file = "menus.json"): { menus: Menus | null; errors: string[] } {
  const check = new LogicChecker(file, { ...refs, allowHasSave: true });
  if (!isRecord(raw)) return { menus: null, errors: [`${file}: must be an object with ${MENUS.join(" and ")}`] };
  for (const key of Object.keys(raw)) if (!(MENUS as readonly string[]).includes(key)) check.error(key, `is not a menu the game has (it has ${MENUS.join(", ")})`);

  const menus = {} as Menus;
  for (const name of MENUS) {
    const list = raw[name];
    if (!Array.isArray(list) || list.length === 0) {
      check.error(name, "must be a list of menu items");
      continue;
    }
    const ids = new Set<string>();
    menus[name] = list.map((entry, index): MenuEntry => {
      const where = `${name} item ${index + 1}`;
      if (!isRecord(entry)) {
        check.error(where, "is not an object");
        return { id: String(index), label: "", action: { type: "resume" } };
      }
      for (const key of Object.keys(entry)) if (!FIELDS.includes(key)) check.error(where, `${key} is not a field the game knows (it knows ${FIELDS.join(", ")})`);
      if (typeof entry.label !== "string" || entry.label === "") check.error(where, "needs a label: a key of content/i18n/*.json");
      else if (refs.labels && !refs.labels.has(entry.label)) check.error(where, `label "${entry.label}" is not a key of content/i18n/*.json (in every language)`);

      const action = parseMenuAction(entry.action);
      if (!action) check.error(where, `${show(entry.action)} is not an action (the ${name} menu can do ${oneOf(MENU_ACTIONS[name])}; link:<href> and run_script:<id> take a value)`);
      else if (!MENU_ACTIONS[name].includes(action.type)) check.error(where, `the ${name} menu cannot do ${action.type} (it can do ${oneOf(MENU_ACTIONS[name])})`);
      else if (action.type === "link" && (!action.href.startsWith("/") || action.href.startsWith("//") || action.href.includes(".."))) {
        check.error(where, `a link must be a path on the blog, like "link:/{lang}/" (got "${action.href}")`);
      } else if (action.type === "run_script" && refs.dialogs && !refs.dialogs.has(action.script)) {
        check.error(where, `run_script names "${action.script}", which content/dialogs does not have`);
      }

      const id = entry.id ?? (action ? action.type : String(index));
      if (!isId(id)) check.error(where, `id must be lowercase letters, digits and underscores (got ${show(id)})`);
      else if (ids.has(id)) check.error(where, `two items are called "${id}": give one an id`);
      ids.add(id as string);

      for (const field of ["enabled", "visible"] as const) if (entry[field] !== undefined) check.condition(`${where} ${field}`, entry[field]);
      return {
        id: id as string,
        label: entry.label as string,
        action: action ?? { type: "resume" },
        ...(entry.enabled !== undefined ? { enabled: entry.enabled as Condition } : {}),
        ...(entry.visible !== undefined ? { visible: entry.visible as Condition } : {}),
      };
    });
  }
  return { menus: check.errors.length === 0 ? menus : null, errors: check.errors };
}

/** A menu item ready to show. */
export type MenuView = { id: string; label: string; disabled: boolean; action: MenuAction; href?: string };

export type MenuContext = ConditionContext & { state: GameState; lang: Locale };

/** A link is a path on the blog, and `{lang}` in it is the page's language. */
export const linkHref = (href: string, lang: Locale) => onBlog(href.replaceAll("{lang}", lang));

/**
 * The items of a menu as they are now: hidden ones left out, the others enabled or not, with the label in
 * the page's language. A label the game strings do not have shows its key (the build makes sure it has).
 */
export function menuView(entries: readonly MenuEntry[], ctx: MenuContext, labels: Readonly<Record<string, string>>): MenuView[] {
  return entries
    .filter((entry) => entry.visible === undefined || evaluate(entry.visible, ctx.state, ctx))
    .map((entry) => ({
      id: entry.id,
      label: labels[entry.label] ?? entry.label,
      disabled: entry.enabled !== undefined && !evaluate(entry.enabled, ctx.state, ctx),
      action: entry.action,
      ...(entry.action.type === "link" ? { href: linkHref(entry.action.href, ctx.lang) } : {}),
    }));
}
