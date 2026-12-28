import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readBlog } from "@/lib/blog";
import { blogPostIds } from "@/lib/blog-source";
import { validateDialog } from "@/lib/dialog/validate";
import { parseItems } from "@/lib/items";
import { realBlogDir } from "../helpers";

// The real content the user edits (not the fixtures): the same checks the build runs, so a mistake
// shows up in `npm test` and not only in `npm run build`.
const gameDir = path.join(process.cwd(), "content");
const json = (file: string) => JSON.parse(readFileSync(path.join(gameDir, file), "utf8"));

describe("content/items.json", () => {
  const { catalog, errors } = parseItems(json("items.json"), (icon) => existsSync(path.join(gameDir, "assets", icon)));

  it("passes the item checks, with every icon on disk", () => {
    expect(errors).toEqual([]);
    expect(Object.keys(catalog).length).toBeGreaterThan(1);
  });

  it("has a stackable and a non-stackable item, to try both", () => {
    const items = Object.values(catalog);
    expect(items.some((item) => item.stackable)).toBe(true);
    expect(items.some((item) => !item.stackable)).toBe(true);
  });
});

describe("content/dialogs", () => {
  const { catalog } = parseItems(json("items.json"));
  // The ids of the posts the real blog has (the tests read fixtures by default), like the build does.
  let blogPosts: Set<string>;
  beforeAll(async () => {
    blogPosts = blogPostIds(await readBlog(realBlogDir));
  });
  const files = readdirSync(path.join(gameDir, "dialogs")).filter((file) => file.endsWith(".json") && file !== "index.json");

  it("has dialogues", () => {
    expect(files.length).toBeGreaterThan(1);
  });

  it.each(files)("%s passes the validator with no errors and no warnings", (file) => {
    const report = validateDialog(json(`dialogs/${file}`), file.replace(/\.json$/, ""), catalog, file, blogPosts);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it("reads the real blog, so a dialogue cannot unlock a post that is not there", () => {
    expect(blogPosts.size).toBeGreaterThan(50);
    expect(blogPosts.has("general/first-post")).toBe(true);
  });

  it("covers every node type the engine knows between them", () => {
    const types = new Set<string>();
    for (const file of files) {
      for (const node of Object.values(json(`dialogs/${file}`).nodes as Record<string, { type: string }>)) types.add(node.type);
    }
    expect([...types].sort()).toEqual(["branch", "choice", "effect", "end", "request_item", "say"]);
  });
});
