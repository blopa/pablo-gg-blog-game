import { describe, expect, it } from "vitest";
import { validateDialog } from "@/lib/dialog/validate";
import { elder, items, t } from "./fixtures";

// The tests break one field of a deep copy at a time; a loose type keeps that readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

// A deep copy that tests can break one thing in.
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const check = (raw: unknown, id = "elder") => validateDialog(raw, id, items);
const broken = (edit: (d: Loose) => void) => {
  const raw = copy(elder) as Loose;
  edit(raw);
  return check(raw);
};

describe("validateDialog", () => {
  it("accepts a well formed dialogue and returns it typed", () => {
    const report = check(copy(elder));
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.dialog?.start).toBe("entry");
  });

  it("rejects something that is not an object", () => {
    for (const raw of [null, [], "x", 3]) expect(check(raw).errors).toEqual(["elder.json: dialog: must be an object"]);
  });

  it("requires the id to match the file name", () => {
    const report = check(copy(elder), "someone_else");
    expect(report.errors[0]).toMatch(/id: is "elder" but the file is someone_else.json/);
    expect(report.dialog).toBeNull();
  });

  describe("translations", () => {
    it("fails the build for a missing pt-br text, naming the node and the language", () => {
      const report = broken((d) => delete d.nodes.intro.text["pt-br"]);
      expect(report.errors).toEqual(['elder.json: node "intro": text is missing the pt-br text']);
    });

    it("fails for an empty text, a missing en text and a text that is a plain string", () => {
      expect(broken((d) => (d.nodes.intro.text.en = "  ")).errors[0]).toMatch(/missing the en text/);
      expect(broken((d) => delete d.nodes.intro.text.en).errors[0]).toMatch(/missing the en text/);
      expect(broken((d) => (d.nodes.intro.text = "Hello")).errors[0]).toMatch(/needs \{ "en", "pt-br" \} texts/);
    });

    it("checks the speaker, the options, and a node's own speaker", () => {
      expect(broken((d) => delete d.speaker["pt-br"]).errors[0]).toMatch(/dialog: speaker is missing the pt-br text/);
      expect(broken((d) => delete d.nodes.menu.options[0].text["pt-br"]).errors[0]).toMatch(/node "menu" option 1: text is missing the pt-br/);
      expect(broken((d) => delete d.nodes.thanks_again.speaker["pt-br"]).errors[0]).toMatch(/node "thanks_again": speaker is missing/);
    });

    it("reports every problem, not only the first", () => {
      const report = broken((d) => {
        delete d.nodes.intro.text["pt-br"];
        delete d.nodes.back.text["pt-br"];
        d.nodes.who.next = "ghost";
      });
      expect(report.errors).toHaveLength(3);
    });
  });

  describe("graph", () => {
    it("rejects a next that points nowhere, whatever the node type", () => {
      expect(broken((d) => (d.nodes.intro.next = "ghost")).errors).toEqual(['elder.json: node "intro": next points to "ghost", which does not exist']);
      expect(broken((d) => (d.nodes.menu.options[0].next = "ghost")).errors[0]).toMatch(/option 1 next points to "ghost"/);
      expect(broken((d) => (d.nodes.entry.else = "ghost")).errors[0]).toMatch(/else points to "ghost"/);
      expect(broken((d) => (d.nodes.entry.cases[0].next = "ghost")).errors[0]).toMatch(/case 1 next points to "ghost"/);
      expect(broken((d) => (d.nodes.met.next = "ghost")).errors[0]).toMatch(/next points to "ghost"/);
      for (const field of ["onRight", "onWrong", "onCancel"]) {
        expect(broken((d) => (d.nodes.ask[field] = "ghost")).errors[0], field).toMatch(new RegExp(`${field} points to "ghost"`));
      }
    });

    it("rejects a missing or non-string next", () => {
      expect(broken((d) => delete d.nodes.intro.next).errors[0]).toMatch(/next must name a node/);
      expect(broken((d) => (d.nodes.intro.next = 4)).errors[0]).toMatch(/next must name a node/);
    });

    it("rejects a start that is not a node, and a missing start", () => {
      expect(broken((d) => (d.start = "ghost")).errors[0]).toMatch(/start "ghost" is not a node/);
      expect(broken((d) => delete d.start).errors[0]).toMatch(/needs a start node id/);
    });

    it("rejects missing or empty nodes", () => {
      expect(broken((d) => delete d.nodes).errors[0]).toMatch(/needs nodes/);
      expect(broken((d) => (d.nodes = {})).errors[0]).toMatch(/needs nodes/);
    });

    it("warns about nodes nothing leads to, without failing", () => {
      const raw = copy(elder) as Loose;
      raw.nodes.orphan = { type: "say", text: t("Nobody sees me"), next: "done" };
      const report = check(raw);
      expect(report.errors).toEqual([]);
      expect(report.dialog).not.toBeNull();
      expect(report.warnings).toEqual(['elder.json: node "orphan" is unreachable: nothing leads to it']);
    });

    it("warns when no end node can be reached", () => {
      const raw = {
        id: "forever",
        speaker: t("A"),
        start: "a",
        nodes: { a: { type: "say", text: t("again"), next: "a" }, e: { type: "end" } },
      };
      const report = validateDialog(raw, "forever", items);
      expect(report.errors).toEqual([]);
      expect(report.warnings.some((w) => /no end node can be reached/.test(w))).toBe(true);
      expect(report.warnings.some((w) => /node "e" is unreachable/.test(w))).toBe(true);
    });

    it("rejects a loop of branches and effects that never shows anything", () => {
      const raw = {
        id: "spin",
        speaker: t("A"),
        start: "a",
        nodes: {
          a: { type: "branch", cases: [{ if: { flag: "x" }, next: "b" }], else: "b" },
          b: { type: "effect", effects: [{ type: "set_flag", flag: "y" }], next: "a" },
        },
      };
      const report = validateDialog(raw, "spin", items);
      expect(report.errors).toHaveLength(1);
      expect(report.errors[0]).toMatch(/loop that never shows anything: a -> b -> a|b -> a -> b/);
    });

    it("allows a loop that passes through a line", () => {
      const raw = {
        id: "ok",
        speaker: t("A"),
        start: "a",
        nodes: {
          a: { type: "branch", cases: [{ if: { flag: "x" }, next: "e" }], else: "s" },
          s: { type: "say", text: t("again"), next: "a" },
          e: { type: "end" },
        },
      };
      expect(validateDialog(raw, "ok", items).errors).toEqual([]);
    });
  });

  describe("nodes", () => {
    it("rejects an unknown or missing node type", () => {
      expect(broken((d) => (d.nodes.intro.type = "shout")).errors[0]).toMatch(/node "intro": needs a type: say, choice/);
      expect(broken((d) => delete d.nodes.intro.type).errors[0]).toMatch(/needs a type/);
      expect(broken((d) => (d.nodes.intro = "text")).errors[0]).toMatch(/needs a type/);
    });

    it("rejects an unknown expression", () => {
      expect(broken((d) => (d.nodes.intro.expression = "smug")).errors[0]).toMatch(/unknown expression "smug"/);
    });

    it("needs a choice to have two to five options and one that is always there", () => {
      expect(broken((d) => (d.nodes.menu.options = [d.nodes.menu.options[0]])).errors[0]).toMatch(/needs 2 to 5 options \(has 1\)/);
      expect(broken((d) => (d.nodes.menu.options = Array(6).fill(d.nodes.menu.options[0]))).errors[0]).toMatch(/has 6/);
      expect(broken((d) => delete d.nodes.menu.options).errors[0]).toMatch(/needs 2 to 5 options \(has none\)/);
      expect(
        broken((d) => d.nodes.menu.options.forEach((option: Loose) => (option.if = { flag: "x" }))).errors[0],
      ).toMatch(/at least one option without an if/);
    });

    it("checks ifFalse", () => {
      expect(broken((d) => (d.nodes.menu.options[1].ifFalse = "grey")).errors[0]).toMatch(/ifFalse must be "hide" or "disable"/);
    });

    it("needs a branch to have cases", () => {
      expect(broken((d) => (d.nodes.entry.cases = [])).errors[0]).toMatch(/needs a list of cases/);
    });

    it("needs an effect node to have effects", () => {
      expect(broken((d) => (d.nodes.met.effects = [])).errors[0]).toMatch(/needs a list of effects/);
    });
  });

  describe("conditions", () => {
    const withCondition = (condition: unknown) => broken((d) => (d.nodes.entry.cases[0].if = condition));

    it("needs exactly one key", () => {
      expect(withCondition({}).errors[0]).toMatch(/needs exactly one of flag, item, counter, and, or, not, pages, ref, hasSave \(got none\)/);
      expect(withCondition({ flag: "a", item: "herb" }).errors[0]).toMatch(/got flag and item/);
      expect(withCondition("flag").errors[0]).toMatch(/must be an object/);
    });

    it("checks each kind", () => {
      expect(withCondition({ flag: "" }).errors[0]).toMatch(/flag must be a name/);
      expect(withCondition({ item: "stone" }).errors[0]).toMatch(/unknown item "stone"/);
      expect(withCondition({ item: "herb", atLeast: 0 }).errors[0]).toMatch(/atLeast must be a whole number above zero/);
      expect(withCondition({ counter: "n" }).errors[0]).toMatch(/needs atLeast, atMost or equals/);
      expect(withCondition({ counter: "n", atMost: 1.5 }).errors[0]).toMatch(/atMost must be a whole number/);
      expect(withCondition({ counter: "", equals: 1 }).errors[0]).toMatch(/counter must be a name/);
      expect(withCondition({ and: [] }).errors[0]).toMatch(/and needs a list of conditions/);
      expect(withCondition({ or: "x" }).errors[0]).toMatch(/or needs a list of conditions/);
    });

    it("checks nested conditions and names where the mistake is", () => {
      const report = withCondition({ and: [{ flag: "a" }, { not: { item: "stone" } }] });
      expect(report.errors).toHaveLength(1);
      expect(report.errors[0]).toMatch(/and\[1\]\.not: unknown item "stone"/);
    });

    it("accepts every valid kind", () => {
      for (const condition of [
        { flag: "a" },
        { item: "herb", atLeast: 3 },
        { counter: "n", atLeast: 1, atMost: 5 },
        { counter: "n", equals: 0 },
        { and: [{ flag: "a" }, { or: [{ flag: "b" }, { not: { flag: "c" } }] }] },
      ]) {
        expect(withCondition(condition).errors, JSON.stringify(condition)).toEqual([]);
      }
    });
  });

  describe("effects", () => {
    const withEffect = (effect: unknown) => broken((d) => (d.nodes.met.effects = [effect]));

    it("needs a known type", () => {
      expect(withEffect({ type: "teleport" }).errors[0]).toMatch(/an effect needs a type: set_flag, add_counter/);
      expect(withEffect({}).errors[0]).toMatch(/needs a type/);
      expect(withEffect("heal").errors[0]).toMatch(/needs a type/);
    });

    it("checks the fields of each", () => {
      expect(withEffect({ type: "set_flag" }).errors[0]).toMatch(/set_flag needs a flag name/);
      expect(withEffect({ type: "set_flag", flag: "a", value: "yes" }).errors[0]).toMatch(/value must be true or false/);
      expect(withEffect({ type: "add_counter", counter: "n", amount: 0 }).errors[0]).toMatch(/whole amount that is not zero/);
      expect(withEffect({ type: "add_counter", amount: 1 }).errors[0]).toMatch(/needs a counter name/);
      expect(withEffect({ type: "give_item", item: "stone" }).errors[0]).toMatch(/unknown item "stone"/);
      expect(withEffect({ type: "take_item", item: "herb", count: -1 }).errors[0]).toMatch(/take_item count must be/);
      expect(withEffect({ type: "start_quest" }).errors[0]).toMatch(/start_quest needs a quest id/);
      expect(withEffect({ type: "complete_quest", quest: "" }).errors[0]).toMatch(/complete_quest needs a quest id/);
      expect(withEffect({ type: "heal", amount: 0 }).errors[0]).toMatch(/heal needs an amount/);
      expect(withEffect({ type: "heal" }).errors[0]).toMatch(/heal needs an amount/);
      expect(withEffect({ type: "pass_time" }).errors[0]).toMatch(/pass_time needs either "hours".*or "until"/);
      expect(withEffect({ type: "pass_time", hours: 2, until: 7 }).errors[0]).toMatch(/pass_time needs either/);
      expect(withEffect({ type: "pass_time", hours: 0 }).errors[0]).toMatch(/hours and until go up to 24/);
      expect(withEffect({ type: "pass_time", until: "morning" }).errors[0]).toMatch(/hours and until go up to 24/);
      expect(withEffect({ type: "pass_time", until: 25 }).errors[0]).toMatch(/hours and until go up to 24/);
    });

    it("accepts every valid effect", () => {
      for (const effect of [
        { type: "set_flag", flag: "a" },
        { type: "set_flag", flag: "a", value: false },
        { type: "add_counter", counter: "n", amount: -2 },
        { type: "give_item", item: "herb", count: 2 },
        { type: "take_item", item: "coin" },
        { type: "start_quest", quest: "q" },
        { type: "complete_quest", quest: "q" },
        { type: "heal", amount: 2 },
        { type: "heal", amount: "full" },
        { type: "unlock_post", post: "coding/my-post" },
        { type: "open_book", post: "games/a-1.5-post" },
        { type: "pass_time", hours: 2 },
        { type: "pass_time", until: 0 },
      ]) {
        expect(withEffect(effect).errors, JSON.stringify(effect)).toEqual([]);
      }
    });
  });

  describe("post effects", () => {
    const withEffect = (effect: unknown, posts?: ReadonlySet<string>) => {
      const raw = copy(elder) as Loose;
      raw.nodes.met.effects = [effect];
      return validateDialog(raw, "elder", items, "elder.json", posts);
    };
    const blog = new Set(["coding/my-post", "games/other"]);

    it("needs a post id, the category and slug of the English post", () => {
      for (const post of [undefined, "", "my-post", "coding/", "Coding/My-Post", "coding/a/b", 7]) {
        for (const type of ["unlock_post", "open_book"]) {
          expect(withEffect({ type, post }).errors[0], `${type} ${String(post)}`).toMatch(new RegExp(`${type} needs a post id like "coding/my-post"`));
        }
      }
    });

    it("fails the build for a post the blog does not have, when the blog is known", () => {
      const report = withEffect({ type: "unlock_post", post: "coding/not-there" }, blog);
      expect(report.errors).toEqual(['elder.json: node "met" effect 1: unlock_post points to the post "coding/not-there", which the blog does not have (use the category and slug of the English post)']);
      expect(report.dialog).toBeNull();
      expect(withEffect({ type: "open_book", post: "coding/not-there" }, blog).errors[0]).toMatch(/open_book points to the post/);
    });

    it("accepts a post the blog has", () => {
      const report = withEffect({ type: "unlock_post", post: "games/other" }, blog);
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([]);
    });

    it("only warns when the blog data is not available, and still checks the shape", () => {
      const report = withEffect({ type: "unlock_post", post: "coding/anything" });
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual(['elder.json: node "met" effect 1: could not check that the post "coding/anything" exists (the blog data is not available)']);
      expect(report.dialog).not.toBeNull();
      expect(withEffect({ type: "unlock_post", post: "nope" }).errors).toHaveLength(1);
    });
  });

  describe("request_item", () => {
    it("needs a known item", () => {
      expect(broken((d) => (d.nodes.ask.item = "stone")).errors[0]).toMatch(/node "ask": unknown item "stone"/);
      expect(broken((d) => delete d.nodes.ask.item).errors[0]).toMatch(/unknown item undefined/);
    });

    it("checks count, consume and the prompt text", () => {
      expect(broken((d) => (d.nodes.ask.count = 0)).errors[0]).toMatch(/count must be a whole number above zero/);
      expect(broken((d) => (d.nodes.ask.consume = "yes")).errors[0]).toMatch(/consume must be true or false/);
      expect(broken((d) => delete d.nodes.ask.text["pt-br"]).errors[0]).toMatch(/text is missing the pt-br/);
    });
  });
});
