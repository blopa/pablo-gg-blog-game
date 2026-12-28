import { describe, expect, it } from "vitest";
import { abilitiesOf, extraHealth, inventorySlots, parseItems, stackLimit } from "@/lib/items";
import { addItem, createState, removeItem } from "@/lib/state";
import { items, t } from "./dialog/fixtures";

const good = { id: "herb", name: t("Herb"), description: t("A herb"), icon: "ui/plant.png", stackable: true };

describe("parseItems", () => {
  it("reads a list of items into a catalog", () => {
    const { catalog, errors } = parseItems([good, { ...good, id: "basket", stackable: false }]);
    expect(errors).toEqual([]);
    expect(Object.keys(catalog)).toEqual(["herb", "basket"]);
  });

  it("collects every problem", () => {
    const { catalog, errors } = parseItems([
      { ...good, id: "Bad Id" },
      { ...good, id: "a", name: { en: "A" } },
      { ...good, id: "b", description: undefined },
      { ...good, id: "c", icon: "" },
      { ...good, id: "d", stackable: "yes" },
      "nope",
      good,
      good,
    ]);
    expect(errors).toEqual([
      expect.stringMatching(/^items\.json: item #1: needs an id of lowercase letters/),
      expect.stringMatching(/^items\.json: item "a": name is missing the pt-br text/),
      expect.stringMatching(/^items\.json: item "b": description needs \{ "en", "pt-br" \} texts/),
      expect.stringMatching(/^items\.json: item "c": needs an icon/),
      expect.stringMatching(/^items\.json: item "d": needs stackable/),
      expect.stringMatching(/^items\.json: item #6: is not an object/),
      expect.stringMatching(/^items\.json: item "herb": appears twice/),
    ]);
    expect(Object.keys(catalog)).toEqual(["herb"]);
  });

  it("rejects something that is not a list", () => {
    expect(parseItems({}).errors).toEqual(["items.json: must be a list of items"]);
  });

  it("checks that the icon file exists when it can", () => {
    const { errors } = parseItems([good], (icon) => icon !== "ui/plant.png");
    expect(errors).toEqual(['items.json: item "herb": icon "ui/plant.png" does not exist in content/assets']);
    expect(parseItems([good], () => true).errors).toEqual([]);
  });
});

describe("extraHealth", () => {
  it("adds two half hearts for every heart of every item carried", () => {
    const { catalog, errors } = parseItems([{ ...good, id: "spare", hearts: 1 }, { ...good, id: "big", hearts: 2 }, good]);
    expect(errors).toEqual([]);
    expect(extraHealth(createState(), catalog)).toBe(0);
    const state = addItem(addItem(addItem(createState(), "spare", 3), "big"), "herb", 9);
    expect(extraHealth(state, catalog)).toBe(10);
    expect(extraHealth(removeItem(state, "spare", 3), catalog)).toBe(4);
    expect(extraHealth(addItem(createState(), "unknown"), catalog)).toBe(0);
  });

  it("takes whole hearts only", () => {
    for (const hearts of [0, -1, 1.5, "2"]) expect(parseItems([{ ...good, hearts }]).errors).toEqual([`items.json: item "herb": hearts must be a whole number above 0 (got ${JSON.stringify(hearts)})`]);
  });
});

describe("stackLimit", () => {
  it("is one for an item that does not stack and unlimited otherwise", () => {
    expect(stackLimit(items.basket)).toBe(1);
    expect(stackLimit(items.herb)).toBe(Infinity);
    expect(stackLimit(undefined)).toBe(Infinity);
  });
});

describe("inventorySlots", () => {
  it("lists what the hero carries, in catalog order, with counts", () => {
    let state = addItem(createState(), "coin", 4);
    state = addItem(state, "herb", 2);
    expect(inventorySlots(state, items).map((slot) => [slot.id, slot.count])).toEqual([["herb", 2], ["coin", 4]]);
  });

  it("is empty for an empty bag and skips ids the catalog does not know", () => {
    expect(inventorySlots(createState(), items)).toEqual([]);
    expect(inventorySlots(addItem(createState(), "mystery", 1), items)).toEqual([]);
  });
});

describe("tool items", () => {
  it("reads a tool: a kind and the hero animation it plays", () => {
    const { catalog, errors } = parseItems([{ ...good, id: "spade", stackable: false, tool: "digger", useAnim: "dig" }]);
    expect(errors).toEqual([]);
    expect(catalog.spade).toMatchObject({ tool: "digger", useAnim: "dig" });
  });

  it("wants useAnim with tool, and tool with useAnim, naming the item", () => {
    expect(parseItems([{ ...good, id: "spade", tool: "digger" }]).errors).toEqual([expect.stringMatching(/^items\.json: item "spade": is a tool \("digger"\) but has no useAnim/)]);
    expect(parseItems([{ ...good, id: "spade", useAnim: "dig" }]).errors).toEqual(['items.json: item "spade": has a useAnim but is not a tool: add tool, the kind of tool it is']);
  });

  it("refuses a kind or an animation that is not a plain word", () => {
    const { errors } = parseItems([{ ...good, id: "spade", tool: "Big Digger", useAnim: "dig it" }]);
    expect(errors).toEqual([expect.stringMatching(/tool must be a word of lowercase letters/), expect.stringMatching(/useAnim must be the key of an animation/)]);
  });
});

describe("ability, heal, instant and quiet fields", () => {
  it("accepts valid ability, heal, instant and quiet fields", () => {
    const { catalog, errors } = parseItems([
      { ...good, id: "boots", stackable: false, ability: "dash" },
      { ...good, id: "ring", stackable: false, ability: "spin" },
      { ...good, id: "gloves", stackable: false, ability: "throw" },
      { ...good, id: "potion", heal: 4 },
      { ...good, id: "heart", heal: 2, instant: true },
      { ...good, id: "coin", quiet: true, instant: false },
    ]);
    expect(errors).toEqual([]);
    expect(catalog.boots.ability).toBe("dash");
    expect(catalog.heart).toMatchObject({ heal: 2, instant: true });
    expect(catalog.coin).toMatchObject({ quiet: true, instant: false });
  });

  it("rejects bad ability, heal, instant and quiet values", () => {
    const { errors } = parseItems([
      { ...good, id: "a", ability: "fly" },
      { ...good, id: "b", heal: 0 },
      { ...good, id: "c", heal: 1.5 },
      { ...good, id: "d", instant: "yes" },
      { ...good, id: "e", quiet: 1 },
      { ...good, id: "f", instant: true },
    ]);
    expect(errors).toEqual([
      expect.stringMatching(/^items\.json: item "a": ability must be dash, spin or throw \(got "fly"\)/),
      expect.stringMatching(/^items\.json: item "b": heal must be a whole number of half hearts above 0 \(got 0\)/),
      expect.stringMatching(/^items\.json: item "c": heal must be a whole number of half hearts above 0 \(got 1\.5\)/),
      'items.json: item "d": instant must be true or false',
      'items.json: item "e": quiet must be true or false',
      'items.json: item "f": is instant but does nothing when picked up: add heal',
    ]);
  });

  it("collects earned abilities from items in the bag with abilitiesOf", () => {
    const { catalog } = parseItems([
      { ...good, id: "boots", stackable: false, ability: "dash" },
      { ...good, id: "charm", stackable: false, ability: "spin" },
      { ...good, id: "potion", heal: 2 },
    ]);
    expect(abilitiesOf(createState(), catalog)).toEqual(new Set());

    let state = addItem(createState(), "boots", 1);
    state = addItem(state, "potion", 2);
    state = addItem(state, "unknown", 1);
    expect(abilitiesOf(state, catalog)).toEqual(new Set(["dash"]));

    state = addItem(state, "charm", 1);
    expect(abilitiesOf(state, catalog)).toEqual(new Set(["dash", "spin"]));

    state = removeItem(state, "boots", 1);
    expect(abilitiesOf(state, catalog)).toEqual(new Set(["spin"]));
  });

  it("includes heal on inventorySlots only for healing items", () => {
    const { catalog } = parseItems([
      { ...good, id: "potion", heal: 4 },
      { ...good, id: "coin", quiet: true },
    ]);
    const state = addItem(addItem(createState(), "potion", 2), "coin", 5);
    const slots = inventorySlots(state, catalog);
    expect(slots).toHaveLength(2);
    expect(slots[0]).toMatchObject({ id: "potion", count: 2, heal: 4 });
    expect(slots[1]).toMatchObject({ id: "coin", count: 5 });
    expect(slots[1]).not.toHaveProperty("heal");
  });
});
