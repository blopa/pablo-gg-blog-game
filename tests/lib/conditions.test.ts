import { describe, expect, it } from "vitest";
import { parseConditions, refsOf } from "@/lib/conditions";
import { evaluate } from "@/lib/dialog/logic";
import { addCounter, addItem, createState, setFlag } from "@/lib/state";
import { items } from "./dialog/fixtures";
import { readContent, items as realItems } from "./content";

const parse = (raw: unknown, extra = {}) => parseConditions(raw, { items, ...extra });

describe("parseConditions", () => {
  it("reads named conditions, which may refer to each other", () => {
    const { conditions, errors } = parse({ met: { flag: "met" }, ready: { and: [{ ref: "met" }, { item: "herb" }] } });
    expect(errors).toEqual([]);
    expect(Object.keys(conditions)).toEqual(["met", "ready"]);
  });

  it("names the condition that is wrong, in the shared format", () => {
    expect(parse({ met: { flag: "" }, other: {} }).errors).toEqual([
      "conditions.json: condition \"met\": flag must be a name",
      expect.stringMatching(/^conditions.json: condition "other": a condition needs exactly one of flag, item, counter, and, or, not, pages, ref, hasSave \(got none\)/),
    ]);
  });

  it("refuses a name that is not an id, and a condition on an item that does not exist", () => {
    expect(parse({ "Not An Id": { flag: "x" } }).errors[0]).toMatch(/a name is lowercase letters, digits and underscores/);
    expect(parse({ a: { item: "gold" } }).errors[0]).toMatch(/unknown item "gold"/);
  });

  it("refuses a ref to a name that does not exist", () => {
    expect(parse({ a: { ref: "ghost" } }).errors).toEqual(['conditions.json: condition "a": ref points to the condition "ghost", which conditions.json does not have']);
  });

  it("refuses a loop of names, showing the way round, and a name that refers to itself", () => {
    expect(parse({ a: { ref: "b" }, b: { not: { ref: "c" } }, c: { ref: "a" } }).errors).toEqual(["conditions.json: condition \"a\": refers to itself in a loop: a -> b -> c -> a"]);
    expect(parse({ a: { or: [{ flag: "x" }, { ref: "a" }] } }).errors[0]).toMatch(/a -> a/);
  });

  it("does not allow hasSave, which only means something in a menu", () => {
    expect(parse({ a: { hasSave: true } }).errors).toEqual(["conditions.json: condition \"a\": hasSave only works in menus.json"]);
  });

  it("is not an object", () => {
    expect(parse([]).errors).toEqual(["conditions.json: must be an object of name to condition"]);
  });

  it("finds every ref inside a condition", () => {
    expect(refsOf({ and: [{ ref: "a" }, { or: [{ not: { ref: "b" } }, { flag: "x" }] }] })).toEqual(["a", "b"]);
    expect(refsOf("nope")).toEqual([]);
  });
});

describe("evaluate with named conditions and hasSave", () => {
  const conditions = { met: { flag: "met" }, ready: { and: [{ ref: "met" }, { item: "herb" }] } };
  const ctx = { conditions };

  it("follows a ref into the named condition, through other refs", () => {
    expect(evaluate({ ref: "ready" }, createState(), ctx)).toBe(false);
    expect(evaluate({ ref: "ready" }, setFlag(createState(), "met"), ctx)).toBe(false);
    expect(evaluate({ ref: "ready" }, addItem(setFlag(createState(), "met"), "herb"), ctx)).toBe(true);
    expect(evaluate({ not: { ref: "met" } }, createState(), ctx)).toBe(true);
  });

  it("treats a name nobody defined as not holding (the build refuses such names)", () => {
    expect(evaluate({ ref: "ghost" }, createState(), ctx)).toBe(false);
    expect(evaluate({ ref: "met" }, createState())).toBe(false);
  });

  it("stops a loop that got past the build instead of overflowing the stack", () => {
    expect(() => evaluate({ ref: "a" }, createState(), { conditions: { a: { ref: "a" } } })).toThrow("loop");
  });

  it("does not look up the prototype", () => {
    expect(evaluate({ ref: "constructor" }, createState(), ctx)).toBe(false);
  });

  it("asks the caller about hasSave: true means a save exists", () => {
    expect(evaluate({ hasSave: true }, createState(), { hasSave: true })).toBe(true);
    expect(evaluate({ hasSave: true }, createState())).toBe(false);
    expect(evaluate({ hasSave: false }, createState())).toBe(true);
  });

  it("still reads counters in a named condition", () => {
    const state = addCounter(createState(), "kills", 2);
    expect(evaluate({ ref: "slayer" }, state, { conditions: { slayer: { counter: "kills", atLeast: 2 } } })).toBe(true);
  });
});

describe("content/conditions.json", () => {
  it("passes the checks", () => {
    expect(parseConditions(readContent("conditions.json"), { items: realItems }).errors).toEqual([]);
  });
});
