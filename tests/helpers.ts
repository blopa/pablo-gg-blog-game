import path from "node:path";

/** A small blog, in the format of content/blog. Tests read this one unless they say otherwise (setup.ts). */
export const blogFixtures = path.join(import.meta.dirname, "fixtures", "blog");

/** The saved copy of the real blog, for the tests that check the real game. */
export const realBlogDir = path.join(process.cwd(), "content", "blog");
