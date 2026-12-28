import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CSS_IMAGES, cssImageVar } from "@/lib/asset-base";

// The site is served under /pablo-gg-blog-game on GitHub Pages, so a url that starts at the root of the domain is a 404
// there while it works on a local build. These look for them.
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const css = read("app/globals.css");
const sources = ["app", "components", "lib"].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file)).map((file) => path.join(dir, file)));

describe("urls and the base path", () => {
  it("the stylesheet never writes a root-absolute url()", () => {
    expect(css).not.toMatch(/url\(\s*["']?\//);
  });

  it("the stylesheet only uses pictures the layout sets, and every one set is used", () => {
    const used = new Set([...css.matchAll(/var\((--img-[a-z0-9_-]+)\)/g)].map((match) => match[1]));
    expect([...used].sort()).toEqual(CSS_IMAGES.map(cssImageVar).sort());
  });

  it("no code writes the path of a file of the game without the base path", () => {
    expect(sources.length).toBeGreaterThan(80);
    // Comments may say /game/; a string may only in base-path.ts, which adds the base.
    const guilty = sources.filter((file) => file !== path.join("lib", "base-path.ts") && /["'`(]\/(game|gnaf-logo\.svg)\b/.test(read(file).replace(/withBase\("[^"]+"\)/g, "").replace(/^\s*(\/\/|\/?\*).*$/gm, "")));
    expect(guilty).toEqual([]);
  });
});
