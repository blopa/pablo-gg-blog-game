import { describe, expect, it } from "vitest";
import { MAX_SECTIONS, codeSample, cut, outlinePost, rawSections, riddleOf, sentenceSample } from "@/lib/places/outline";

const words = (count: number, word = "hello") => Array.from({ length: count }, (_, i) => `${word}${i}`).join(" ");

describe("cut", () => {
  it("keeps text that already fits", () => {
    expect(cut("short text", 20)).toBe("short text");
    expect(cut("exact", 5)).toBe("exact");
  });

  it("cuts at a word boundary past halfway and strips trailing punctuation", () => {
    expect(cut("one two three, four five", 16)).toBe("one two three…");
    expect(cut("a supercalifragilisticexpialidocious word", 12)).toBe("a supercalif…");
  });
});

describe("codeSample", () => {
  it("skips comments and blank lines, dedents and picks unique words in order", () => {
    const snippet = [
      "",
      "  // a comment to ignore",
      "  # another comment",
      "  /* block comment",
      "  * middle",
      "  <!-- html comment -->",
      "    function buildMap(seed) {",
      "      const map = create(seed);",
      "      return map;",
      "    }",
      "    extraLineIgnored();",
    ].join("\n");

    const sample = codeSample(snippet);
    expect(sample).not.toBeNull();
    expect(sample!.lines).toEqual([
      "function buildMap(seed) {",
      "  const map = create(seed);",
      "  return map;",
      "}",
    ]);
    // Words are 3..11 chars, unique ignoring case, in order of appearance, capped at 4.
    expect(sample!.words).toEqual(["function", "buildMap", "seed", "const"]);
  });

  it("deduplicates words ignoring case and returns null when too few qualify", () => {
    expect(codeSample("const Map = map + MAP;\nreturn value;")).toEqual({
      lines: ["const Map = map + MAP;", "return value;"],
      words: ["const", "Map", "return", "value"],
    });
    expect(codeSample("// only comments\n")).toBeNull();
    expect(codeSample("a = b + c;")).toBeNull();
  });
});

describe("sentenceSample", () => {
  it("spreads unique words across a sentence and supports accented letters", () => {
    const sample = sentenceSample("Escrevi código rápido ontem quando ninguém olhava demais", 3);
    expect(sample).not.toBeNull();
    expect(sample!.words).toEqual(["Escrevi", "rápido", "ninguém"]);
  });

  it("skips duplicates ignoring case and returns null with fewer than three words", () => {
    expect(sentenceSample("Code code CODE ok")).toBeNull();
    expect(sentenceSample("Tiny is a no")).toBeNull();
  });
});

describe("riddleOf", () => {
  it("uses the code sample for both languages when present", () => {
    const code = codeSample("const size = tiles.length;\nreturn size;")!;
    const riddle = riddleOf({ code, quote: { en: "Ignored.", "pt-br": "Ignorado." } });
    expect(riddle).toEqual({ en: code, "pt-br": code });
  });

  it("falls back to quotes and trims both languages to the same number of stones", () => {
    const riddle = riddleOf({
      code: null,
      quote: {
        en: "First second third fourth fifth sixth.",
        "pt-br": "Primeiro segundo terceiro.",
      },
    });
    expect(riddle).not.toBeNull();
    expect(riddle!.en.words).toHaveLength(3);
    expect(riddle!["pt-br"].words).toHaveLength(3);
  });

  it("returns null when either language cannot yield a riddle", () => {
    expect(riddleOf({ code: null, quote: { en: "Enough words appear right here.", "pt-br": "Oi." } })).toBeNull();
  });
});

describe("rawSections", () => {
  it("returns an empty list for empty or non-content markdown", () => {
    expect(rawSections("")).toEqual([]);
    expect(rawSections("---\n\n<!-- hidden -->\n")).toEqual([]);
  });

  it("splits by top heading depth, keeps intro and subheadings, and keeps empty headings", () => {
    const md = [
      "Intro before any heading.",
      "",
      "## First",
      "Body of first section.",
      "",
      "### Subheading",
      "More text inside first.",
      "",
      "## Empty",
      "",
      "## Last",
      "Closing thoughts.",
    ].join("\n");

    const sections = rawSections(md);
    expect(sections.map((section) => section.title)).toEqual([
      "Intro before any heading.",
      "First",
      "Empty",
      "Last",
    ]);
    expect(sections[1].quote).toBe("Body of first section. Subheading More text inside first.");
    expect(sections[2]).toMatchObject({ quote: "", words: 0, images: 0, code: null });
  });

  it("counts images, strips alt text and bare links, unwraps marks and reads blockquotes and code", () => {
    const md = [
      "## Build",
      "Visit https://example.com/long for ==highlighted== and ~~crossed~~ notes.",
      "",
      "> A memorable quote here.",
      "",
      "![alt text should not appear](pic.png)",
      "![second pic](pic2.png)",
      "",
      "```ts",
      "const hero = spawnHero(grid);",
      "return hero;",
      "```",
    ].join("\n");

    const [section] = rawSections(md);
    expect(section.images).toBe(2);
    expect(section.quote).not.toContain("https://");
    expect(section.quote).not.toContain("alt text");
    expect(section.quote).toContain("highlighted");
    expect(section.quote).toContain("crossed");
    expect(section.quote).toContain("A memorable quote here.");
    expect(section.code?.words).toEqual(["const", "hero", "spawnHero", "grid"]);
    // Code words count at half weight.
    expect(section.words).toBeGreaterThan(10);
  });

  it("does not split a sentence at the dot inside Node.js", () => {
    const md = "I wrote a small tool in Node.js for this. Then I deployed it on Friday afternoon.";
    const [section] = rawSections(md);
    expect(section.title).toBe("I wrote a small tool in Node.js for this.");
    expect(section.quote).toBe(md);

    const longSentence = "I built a tiny script with Node.js to automate the whole deployment pipeline without paying anything.";
    const [longSection] = rawSections(longSentence);
    expect(longSection.title).toContain("Node.js");
    expect(longSection.title).not.toBe("I built a tiny script with Node.");
  });

  it("splits headingless posts into pieces, keeps code with its intro and merges a short tail", () => {
    const p1 = `${words(140, "alpha")}.`;
    const p2 = `${words(120, "beta")}.`;
    const code = "```js\nconst value = compute(input);\nreturn value;\n```";
    const p3 = `${words(120, "gamma")}.`;
    const tail = `${words(20, "delta")}.`;

    const sections = rawSections([p1, p2, code, p3, tail].join("\n\n"));
    expect(sections).toHaveLength(2);
    // The code block stayed with the first piece instead of starting a new one.
    expect(sections[0].code).not.toBeNull();
    // The short tail was folded into the second piece.
    expect(sections[1].words).toBeGreaterThanOrEqual(140);
  });
});

describe("outlinePost", () => {
  it("matches English and Portuguese headings one-to-one", () => {
    const en = "## Setup\nInstall the dependencies.\n\n## Result\nIt works on the first try.";
    const pt = "## Config\nInstale as dependencias.\n\n## Resultado\nFuncionou de primeira.";
    const sections = outlinePost(en, pt);
    expect(sections).toHaveLength(2);
    expect(sections[0].title).toEqual({ en: "Setup", "pt-br": "Config" });
    expect(sections[0].quote).toEqual({ en: "Install the dependencies.", "pt-br": "Instale as dependencias." });
    expect(sections[1].title).toEqual({ en: "Result", "pt-br": "Resultado" });
  });

  it("falls back to English when Portuguese is missing or empty", () => {
    const en = "## Only English\nSome explanation here.";
    expect(outlinePost(en, null)[0]).toMatchObject({
      title: { en: "Only English", "pt-br": "Only English" },
      quote: { en: "Some explanation here.", "pt-br": "Some explanation here." },
    });
    expect(outlinePost(en, "")[0].title).toEqual({ en: "Only English", "pt-br": "Only English" });
  });

  it("maps Portuguese proportionally when heading counts differ and falls back on empty quotes", () => {
    const en = [
      "## One\nFirst paragraph.",
      "## Two\nSecond paragraph.",
      "## Three\nThird paragraph.",
      "## Four\nFourth paragraph.",
    ].join("\n\n");
    const pt = ["## Inicio\nPrimeiro trecho.", "## Fim\n"].join("\n\n");

    const sections = outlinePost(en, pt);
    expect(sections).toHaveLength(4);
    expect(sections[0].title["pt-br"]).toBe("Inicio");
    expect(sections[1].title["pt-br"]).toBe("Inicio");
    expect(sections[2].title["pt-br"]).toBe("Fim");
    expect(sections[3].title["pt-br"]).toBe("Fim");
    // Empty Portuguese quote falls back to the English quote.
    expect(sections[3].quote["pt-br"]).toBe("Fourth paragraph.");
  });

  it("merges the shortest neighbouring sections down to max, keeping the longest title and first code", () => {
    const parts = [
      `## S1\n${words(80, "one")}.`,
      `## S2\n${words(10, "two")}.\n\n\`\`\`ts\nconst item = pickItem(bag);\nreturn item;\n\`\`\``,
      `## S3\n${words(15, "three")}.\n\n![img](a.png)`,
      `## S4\n${words(70, "four")}.`,
      `## S5\n${words(65, "five")}.`,
      `## S6\n${words(60, "six")}.`,
      `## S7\n${words(55, "seven")}.`,
    ];
    const sections = outlinePost(parts.join("\n\n"), null);
    expect(sections).toHaveLength(MAX_SECTIONS);
    // S2 (10 + 4.5 code words) and S3 (15 words) are the shortest pair; S3 leads by word count.
    expect(sections[1].title.en).toBe("S3");
    expect(sections[1].images).toBe(1);
    expect(sections[1].code).not.toBeNull();
    expect(sections[1].words).toBeGreaterThan(25);
  });
});
