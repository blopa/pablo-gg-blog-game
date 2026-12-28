import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_URL, blogHome, onBlog } from "@/lib/site";

describe("the addresses", () => {
  it("point at the blog", () => {
    expect(onBlog("/en/blog/coding/my-post/")).toBe("https://pablo.gg/en/blog/coding/my-post/");
    expect(blogHome("pt-br")).toBe("https://pablo.gg/pt-br/");
  });

  it("agree with the base path the workflows build with", () => {
    const base = new URL(SITE_URL).pathname.replace(/\/$/, "");
    for (const file of ["deploy.yml", "ci.yml"]) expect(readFileSync(path.join(process.cwd(), ".github", "workflows", file), "utf8"), file).toContain(`NEXT_PUBLIC_BASE_PATH: ${base}\n`);
  });
});
