import { describe, expect, it } from "vitest";
import type { ItemCatalog } from "@/lib/items";
import { toolItems, toolKinds } from "@/lib/items";
import { DIG_SIZE, animMs, defaultTool, digRect, planToolUse, toolFor } from "@/lib/tools";
import { addItem, createState } from "@/lib/state";
import { t } from "./dialog/fixtures";

const item = (id: string, extra: object = {}) => ({ id, name: t(id), description: t(id), icon: "ui/a.png", stackable: false, ...extra });
const catalog: ItemCatalog = {
  coin: item("coin", { stackable: true }),
  spade: item("spade", { tool: "digger", useAnim: "dig" }),
  big_spade: item("big_spade", { tool: "digger", useAnim: "dig" }),
  saw: item("saw", { tool: "cutter", useAnim: "chop" }),
  pick: item("pick", { tool: "breaker", useAnim: "mine" }),
};
const carrying = (...ids: string[]) => ids.reduce((state, id) => addItem(state, id), createState());
const reach = { forward: 26, back: 4, up: 14, down: 14 };
const hero = { x: 100, y: 100 };
const gate = { kind: "gate" as const, id: 1, tool: "cutter", rect: { x: 112, y: 92, width: 16, height: 16 } };
const dig = { kind: "dig" as const, id: 2, tool: "digger", rect: digRect({ x: 120, y: 100 }) };

describe("tool items", () => {
  it("lists the items that are tools, in catalog order, and the kinds they provide", () => {
    expect(toolItems(catalog).map((entry) => entry.id)).toEqual(["spade", "big_spade", "saw", "pick"]);
    expect(toolKinds(catalog)).toEqual(new Set(["digger", "cutter", "breaker"]));
    expect(toolKinds({ coin: catalog.coin })).toEqual(new Set());
  });
});

describe("toolFor", () => {
  it("finds the item of a kind the hero carries, the first in the catalog when he has several", () => {
    expect(toolFor("digger", carrying("big_spade", "spade"), catalog)?.id).toBe("spade");
    expect(toolFor("digger", carrying("big_spade"), catalog)?.id).toBe("big_spade");
  });

  it("is undefined for a kind he does not carry, and a tool he only had once", () => {
    expect(toolFor("cutter", carrying("spade"), catalog)).toBeUndefined();
    expect(toolFor("nothing", carrying("spade"), catalog)).toBeUndefined();
  });
});

describe("defaultTool: what he swings at the air", () => {
  it("follows the order of game.json, then the catalog for kinds that are not listed", () => {
    const all = carrying("spade", "saw", "pick");
    expect(defaultTool(all, catalog, ["breaker", "cutter", "digger"])?.id).toBe("pick");
    expect(defaultTool(all, catalog, ["cutter"])?.id).toBe("saw");
    expect(defaultTool(all, catalog, [])?.id).toBe("spade");
    expect(defaultTool(all, catalog, ["nothing"])?.id).toBe("spade");
  });

  it("only considers what he carries, and is undefined with no tool", () => {
    expect(defaultTool(carrying("saw"), catalog, ["breaker", "cutter"])?.id).toBe("saw");
    expect(defaultTool(carrying("coin"), catalog, [])).toBeUndefined();
    expect(defaultTool(createState(), catalog, [])).toBeUndefined();
  });
});

describe("planToolUse", () => {
  const plan = (state = carrying("spade", "saw"), targets = [gate, dig], facing: "left" | "right" = "right", order: string[] = []) => planToolUse(hero, facing, reach, targets, state, catalog, order);

  it("picks the tool of the target's own kind, whatever else he carries", () => {
    expect(plan(carrying("spade", "saw"), [gate])).toMatchObject({ item: { id: "saw" }, target: gate });
    expect(plan(carrying("spade", "saw"), [dig])).toMatchObject({ item: { id: "spade" }, target: dig });
  });

  it("goes for the nearest target in the box in front of him", () => {
    const near = { ...dig, id: 3, rect: digRect({ x: 108, y: 100 }) };
    expect(plan(carrying("spade", "saw"), [dig, near])?.target).toBe(near);
    expect(plan(carrying("spade", "saw"), [near, dig])?.target).toBe(near);
  });

  it("only reaches in front of him: a target behind is not touched, so he swings at the air", () => {
    expect(plan(carrying("spade", "saw"), [gate], "left")).toMatchObject({ item: { id: "spade" } });
    expect(plan(carrying("spade", "saw"), [gate], "left")?.target).toBeUndefined();
  });

  it("says which kind is missing when the target needs a tool he does not carry, and swings nothing", () => {
    expect(plan(carrying("spade"), [gate])).toEqual({ target: gate, missing: "cutter" });
  });

  it("swings the default tool at the air with nothing in reach, and does nothing with no tool and no target", () => {
    expect(plan(carrying("spade", "saw"), [], "right", ["cutter"])).toEqual({ item: catalog.saw });
    expect(plan(createState(), [])).toBeNull();
    expect(plan(createState(), [gate])).toEqual({ target: gate, missing: "cutter" });
  });

  it("reaches up and down a little, but not past the box", () => {
    const above = { ...dig, rect: digRect({ x: 110, y: 100 - 14 - DIG_SIZE }) };
    const justIn = { ...dig, rect: digRect({ x: 110, y: 100 - 14 }) };
    expect(plan(carrying("spade"), [above])?.target).toBeUndefined();
    expect(plan(carrying("spade"), [justIn])?.target).toBe(justIn);
  });
});

describe("digRect and animMs", () => {
  it("is a small box around the point of a dig spot", () => {
    expect(digRect({ x: 50, y: 60 })).toEqual({ x: 50 - DIG_SIZE / 2, y: 60 - DIG_SIZE / 2, width: DIG_SIZE, height: DIG_SIZE });
  });

  it("is how long an animation plays", () => {
    expect(animMs({ frames: 12, frameRate: 12 })).toBe(1000);
    expect(animMs({ frames: 10, frameRate: 20 })).toBe(500);
  });
});
