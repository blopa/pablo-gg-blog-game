import { describe, expect, it } from "vitest";
import { MENU_ACTIONS, linkHref, menuView, parseMenuAction, parseMenus } from "@/lib/menus";
import { addItem, createState, setFlag } from "@/lib/state";
import { item, menus as fixture } from "./fixture-game";
import { menus as real, readContent } from "./content";
import { loadGameStrings } from "@/lib/strings";
import { parseItems } from "@/lib/items";

const items = parseItems([item("herb")]).catalog;
const parse = (raw: unknown, extra = {}) => parseMenus(raw, { items, ...extra });
const labels = loadGameStrings("en") as unknown as Record<string, string>;

describe("parseMenuAction", () => {
  it("reads the plain actions, and the ones that carry a value", () => {
    expect(parseMenuAction("resume")).toEqual({ type: "resume" });
    expect(parseMenuAction("save_now")).toEqual({ type: "save_now" });
    expect(parseMenuAction("link:/en/")).toEqual({ type: "link", href: "/en/" });
    expect(parseMenuAction("link:/{lang}/blog/")).toEqual({ type: "link", href: "/{lang}/blog/" });
    expect(parseMenuAction("run_script:cheer_up")).toEqual({ type: "run_script", script: "cheer_up" });
  });

  it("refuses everything else: unknown words, a link with nothing after it, a plain action with a value", () => {
    for (const bad of ["fly", "link:", "run_script:", "resume:now", "", 3, null, undefined]) expect(parseMenuAction(bad), String(bad)).toBeNull();
  });

  it("lists the actions each menu can do", () => {
    expect(MENU_ACTIONS.title).toEqual(["new_game", "continue", "reset_save", "show_controls", "show_credits", "link"]);
    expect(MENU_ACTIONS.pause).toEqual(["resume", "open_inventory", "open_journal", "open_map", "open_achievements", "toggle_sound", "show_controls", "show_credits", "save_now", "link", "run_script"]);
  });
});

describe("parseMenus", () => {
  it("reads both menus, giving each item an id from its action unless it has one", () => {
    const { menus, errors } = parse(fixture());
    expect(errors).toEqual([]);
    expect(menus!.title.map((entry) => entry.id)).toEqual(["new_game", "continue"]);
    expect(menus!.pause[1]).toMatchObject({ id: "link", action: { type: "link", href: "/{lang}/" } });
  });

  it("keeps the conditions of an item", () => {
    expect(parse(fixture()).menus!.title[1].enabled).toEqual({ hasSave: true });
  });

  it("refuses an action the menu cannot do, naming the ones it can", () => {
    const raw = fixture();
    raw.title.push({ label: "resume", action: "save_now" } as never);
    expect(parse(raw).errors).toEqual(["menus.json: title item 3: the title menu cannot do save_now (it can do new_game, continue, reset_save, show_controls, show_credits or link)"]);
  });

  it("refuses an action that does not exist, and a link that leaves the blog", () => {
    const raw = fixture();
    raw.pause.push(
      { id: "t", label: "resume", action: "teleport" } as never,
      { id: "u", label: "resume", action: "link:https://example.com" } as never,
      { id: "v", label: "resume", action: "link://example.com" } as never,
      { id: "w", label: "resume", action: "link:/a/../b" } as never,
    );
    const errors = parse(raw).errors;
    expect(errors[0]).toMatch(/pause item 3: "teleport" is not an action \(the pause menu can do resume, open_inventory/);
    expect(errors.slice(1)).toHaveLength(3);
    for (const error of errors.slice(1)) expect(error).toMatch(/a link must be a path on the blog/);
  });

  it("checks labels against the dictionary keys when it knows them", () => {
    const known = new Set(["title_new", "continue", "resume", "back"]);
    expect(parse(fixture(), { labels: known }).errors).toEqual([]);
    const raw = fixture();
    raw.title[0].label = "title_typo";
    expect(parse(raw, { labels: known }).errors).toEqual(['menus.json: title item 1: label "title_typo" is not a key of content/i18n/*.json (in every language)']);
  });

  it("checks that run_script names a dialogue", () => {
    const raw = fixture();
    raw.pause.push({ label: "resume", action: "run_script:ghost" } as never);
    expect(parse(raw, { dialogs: new Set(["cheer"]) }).errors).toEqual(['menus.json: pause item 3: run_script names "ghost", which content/dialogs does not have']);
    raw.pause[2].action = "run_script:cheer";
    expect(parse(raw, { dialogs: new Set(["cheer"]) }).errors).toEqual([]);
  });

  it("checks conditions, and allows hasSave only here", () => {
    const raw = fixture();
    raw.pause[0] = { label: "resume", action: "resume", enabled: { item: "gold" } } as never;
    expect(parse(raw).errors).toEqual(['menus.json: pause item 1 enabled: unknown item "gold" (items are in content/items.json)']);
    expect(parse({ ...fixture(), title: [{ label: "title_new", action: "new_game", visible: { hasSave: "yes" } }] }).errors[0]).toMatch(/hasSave must be true or false/);
  });

  it("refuses duplicate ids, unknown fields and missing menus", () => {
    const raw = fixture();
    raw.title.push({ label: "title_new", action: "new_game" } as never);
    expect(parse(raw).errors).toEqual(['menus.json: title item 3: two items are called "new_game": give one an id']);
    raw.title[2] = { id: "again", label: "title_new", action: "new_game", colour: 1 } as never;
    expect(parse(raw).errors).toEqual(["menus.json: title item 3: colour is not a field the game knows (it knows id, label, action, enabled, visible)"]);
    expect(parse({ title: fixture().title }).errors).toEqual(["menus.json: pause: must be a list of menu items"]);
    expect(parse({ ...fixture(), options: [] }).errors).toEqual(["menus.json: options: is not a menu the game has (it has title, pause)"]);
    expect(parse(null).errors).toEqual(["menus.json: must be an object with title and pause"]);
  });

  it("lists problems across items together", () => {
    const raw = fixture();
    raw.title[0] = { label: "", action: "fly" } as never;
    raw.pause[0] = "nope" as never;
    const errors = parse(raw).errors;
    expect(errors.filter((error) => error.includes("title item 1"))).toHaveLength(3);
    expect(errors).toContain("menus.json: pause item 1: is not an object");
  });
});

describe("menuView", () => {
  const entries = parse({
    title: [{ label: "title_new", action: "new_game" }, { label: "continue", action: "continue", enabled: { hasSave: true } }, { label: "back", action: "link:/{lang}/" }],
    pause: [{ label: "resume", action: "resume" }],
  }).menus!.title;
  const view = (state = createState(), hasSave = false, lang: "en" | "pt-br" = "en") => menuView(entries, { state, hasSave, lang }, labels);

  it("writes the labels from the dictionary, and the link with the language", () => {
    expect(view().map((entry) => entry.label)).toEqual(["New game", "Continue", "Back to the blog"]);
    expect(view().find((entry) => entry.action.type === "link")?.href).toBe("https://pablo.gg/en/");
    expect(menuView(entries, { state: createState(), lang: "pt-br" }, loadGameStrings("pt-br") as unknown as Record<string, string>).map((entry) => entry.label)).toEqual(["Novo jogo", "Continuar", "Voltar pro blog"]);
    expect(linkHref("/{lang}/blog/{lang}", "pt-br")).toBe("https://pablo.gg/pt-br/blog/pt-br");
  });

  it("disables an item by its enabled condition, with hasSave from the caller", () => {
    expect(view().map((entry) => entry.disabled)).toEqual([false, true, false]);
    expect(view(createState(), true).map((entry) => entry.disabled)).toEqual([false, false, false]);
  });

  it("hides an item by its visible condition, and reads the game state", () => {
    const withVisible = [{ id: "a", label: "resume", action: { type: "resume" as const }, visible: { flag: "met" } }, { id: "b", label: "journal", action: { type: "open_journal" as const }, enabled: { item: "herb" } }];
    expect(menuView(withVisible, { state: createState(), lang: "en" }, labels).map((entry) => entry.id)).toEqual(["b"]);
    expect(menuView(withVisible, { state: setFlag(createState(), "met"), lang: "en" }, labels).map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(menuView(withVisible, { state: addItem(createState(), "herb"), lang: "en" }, labels)[0].disabled).toBe(false);
  });

  it("shows the key of a label the dictionary does not have", () => {
    expect(menuView([{ id: "x", label: "no_such_label", action: { type: "resume" } }], { state: createState(), lang: "en" }, labels)[0].label).toBe("no_such_label");
  });
});

describe("content/menus.json", () => {
  it("passes the checks, with every label in both dictionaries and every action it can do", () => {
    const en = new Set(Object.keys(loadGameStrings("en")));
    const pt = new Set(Object.keys(loadGameStrings("pt-br")));
    const both = new Set([...en].filter((key) => pt.has(key)));
    expect(parseMenus(readContent("menus.json"), { items, labels: both }).errors).toEqual([]);
  });

  it("is the menus the game always had", () => {
    expect(real.title.map((entry) => entry.label)).toEqual(["continue", "title_new", "title_reset", "credits", "back"]);
    expect(real.pause.map((entry) => entry.label)).toEqual(["resume", "inventory", "journal", "map", "achievements", "sound", "controls_title", "credits", "save_now", "back"]);
    expect(real.title.map((entry) => entry.action.type)).toEqual(["continue", "new_game", "reset_save", "show_credits", "link"]);
    expect(real.pause.map((entry) => entry.action.type)).toEqual(["resume", "open_inventory", "open_journal", "open_map", "open_achievements", "toggle_sound", "show_controls", "show_credits", "save_now", "link"]);
  });

  it("disables Continue and Reset save without a save", () => {
    const view = menuView(real.title, { state: createState(), lang: "en", hasSave: false }, labels);
    expect(view.map((entry) => [entry.label, entry.disabled])).toEqual([["Continue", true], ["New game", false], ["Reset save", true], ["Credits", false], ["Back to the blog", false]]);
  });
});
