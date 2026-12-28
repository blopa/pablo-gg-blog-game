import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The code is the engine; Tiled and JSON are the game. No id of anything in content may appear in the
// engine's code (comments excepted): adding an enemy, an NPC, an item or a map must never need a code change.
const forbidden = ["goblin", "skeleton", "villager", "elder", "herbalist", "herb", "hammer", "basket", "sandbox", "axe", "pickaxe", "shovel", "forest", "island", "cabin"];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });

/** The code of a file with its comments taken out (block, line and doc comments). Strings stay: an id in a string is an id in code. */
function codeOf(source: string): string {
  let out = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
    } else if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end;
    } else if (char === '"' || char === "'" || char === "`") {
      let end = index + 1;
      while (end < source.length && source[end] !== char) end += source[end] === "\\" ? 2 : 1;
      out += source.slice(index, end + 1);
      index = end + 1;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

describe("the engine holds no content ids", () => {
  const root = process.cwd();
  const engine = [...files(path.join(root, "lib")), ...files(path.join(root, "components"))];

  it("reads the engine's files", () => {
    expect(engine.length).toBeGreaterThan(40);
  });

  it.each(forbidden)("has no %s outside comments", (word) => {
    const found = engine.filter((file) => new RegExp(`\\b${word}\\b`, "i").test(codeOf(readFileSync(file, "utf8")))).map((file) => path.relative(root, file));
    expect(found).toEqual([]);
  });

  it("strips comments but not strings, so the check cannot be fooled by quotes", () => {
    expect(codeOf('const a = 1; // goblin\n/* skeleton */ const b = "elder";')).toBe('const a = 1; \n const b = "elder";');
    expect(codeOf("const c = `a // b`; // x")).toBe("const c = `a // b`; ");
    expect(codeOf('const d = "it\\"s"; // goblin')).toBe('const d = "it\\"s"; ');
  });
});
