import { describe, expect, it } from "vitest";
import { ID, Report, atLeastZero, checkFields, checkShape, failMessage, isId, num, obj, oneOf, positive, range } from "@/lib/schema";

describe("Report", () => {
  it("writes every problem as <file>: <where>: <what>", () => {
    const report = new Report("enemies.json");
    report.error('enemy "goblin"', "hp must be a number");
    report.warn('enemy "goblin"', "is odd");
    expect(report.errors).toEqual(['enemies.json: enemy "goblin": hp must be a number']);
    expect(report.warnings).toEqual(['enemies.json: enemy "goblin": is odd']);
  });

  it("tells whether anything went wrong since a mark", () => {
    const report = new Report("f");
    const mark = report.errors.length;
    expect(report.cleanSince(mark)).toBe(true);
    report.error("x", "y");
    expect(report.cleanSince(mark)).toBe(false);
  });
});

describe("ids", () => {
  it("are lowercase letters, digits and underscores, starting with a letter", () => {
    for (const good of ["a", "goblin", "sign_notice", "a1"]) expect(isId(good), good).toBe(true);
    for (const bad of ["", "1a", "A", "a-b", "a b", "a.b", 3, null]) expect(isId(bad), String(bad)).toBe(false);
    expect(ID.test("ok_id")).toBe(true);
  });
});

describe("checkShape", () => {
  const shape = obj({ hp: positive(true), speed: atLeastZero(), reach: obj({ forward: atLeastZero() }), idle: range() });
  const run = (value: unknown, s = shape) => {
    const report = new Report("f.json");
    checkShape(value, s, "", "thing", report);
    return report.errors;
  };
  const good = { hp: 3, speed: 0, reach: { forward: 2 }, idle: [1, 2] };

  it("accepts a value that fits", () => {
    expect(run(good)).toEqual([]);
  });

  it("names each wrong field by its path, and lists them all", () => {
    expect(run({ hp: 0, speed: -1, reach: { forward: "far" }, idle: [5, 1] })).toEqual([
      "f.json: thing: hp must be a number above 0 (got 0)",
      "f.json: thing: speed must be at least 0 (got -1)",
      'f.json: thing: reach.forward must be a number (got "far")',
      "f.json: thing: idle must be [min, max]: two numbers of at least 0, min first (got [5,1])",
    ]);
  });

  it("wants whole numbers where it says so, and finite ones", () => {
    expect(run({ ...good, hp: 1.5 })[0]).toMatch(/hp must be a whole number/);
    expect(run({ ...good, speed: Number.NaN })[0]).toMatch(/speed must be a number/);
  });

  it("reports a missing field and an object that is not one", () => {
    expect(run({ ...good, reach: undefined })[0]).toMatch(/reach must be an object with forward \(got nothing\)/);
    expect(run([])[0]).toMatch(/it must be an object with hp, speed, reach, idle/);
  });

  it("reports a field it does not know, which is nearly always a typo", () => {
    expect(run({ ...good, hpp: 3 })).toEqual(["f.json: thing: hpp is not a field the game knows (it knows hp, speed, reach, idle)"]);
  });

  it("checks bounds with num()", () => {
    const bounded = obj({ chance: num({ above: 0, max: 1 }) });
    expect(run({ chance: 0.5 }, bounded)).toEqual([]);
    expect(run({ chance: 1.5 }, bounded)[0]).toMatch(/at most 1/);
    expect(run({ chance: 0 }, bounded)[0]).toMatch(/above 0/);
  });
});

describe("checkFields", () => {
  it("skips the fields a parser reads itself, and still catches strangers", () => {
    const report = new Report("f");
    checkFields({ id: "a", hp: 1, extra: 2 }, { hp: positive() }, ["id"], "x", report);
    expect(report.errors).toEqual(["f: x: extra is not a field the game knows (it knows hp, id)"]);
  });
});

describe("oneOf and failMessage", () => {
  it("lists values in words", () => {
    expect(oneOf([])).toBe("(none defined)");
    expect(oneOf(["a"])).toBe("a");
    expect(oneOf(["a", "b", "c"])).toBe("a, b or c");
  });

  it("counts the problems", () => {
    expect(failMessage(["x"])).toBe("The game data has 1 problem:\n - x");
    expect(failMessage(["x", "y"])).toBe("The game data has 2 problems:\n - x\n - y");
  });
});
