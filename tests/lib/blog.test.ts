// @vitest-environment node
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Blog, categoryNames, fetchBlog, readBlog, writeBlog } from "@/lib/blog";
import { blogFixtures, realBlogDir } from "../helpers";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "blog-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const json = (file: string) => JSON.parse(readFileSync(path.join(blogFixtures, file), "utf8"));
type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
const ok = (body: unknown): Answer => ({ ok: true, status: 200, json: async () => body });
const status = (code: number): Answer => ({ ok: false, status: code, json: async () => null });

/** The fixtures served as the blog does, with some paths answering something else. */
const serve = (over: Record<string, unknown> = {}) =>
  vi.fn(async (url: string): Promise<Answer> => {
    const { origin, pathname } = new URL(url);
    expect(origin).toBe("https://blog.example");
    const apiPath = decodeURI(pathname);
    if (apiPath in over) {
      const answer = over[apiPath];
      if (answer instanceof Error) throw answer;
      return typeof answer === "number" ? status(answer) : ok(answer);
    }
    return ok(json(apiPath));
  });
const read = (over?: Record<string, unknown>, tries = 1) => fetchBlog("https://blog.example/", { fetchImpl: serve(over), tries, waitMs: 0 });

describe("fetchBlog", () => {
  it("reads every post of both languages, whole, and the names of the categories", async () => {
    const blog = await read();
    expect(blog.en.posts.map((post) => post.api)).toEqual(["/en/blog/games/second-post.json", "/en/blog/coding/hello-world.json", "/en/blog/coding/weird-date.json"]);
    expect(blog["pt-br"].posts.map((post) => post.title)).toEqual(["Olá Mundo"]);
    expect(blog.en.posts.every((post) => post.content.length > 0)).toBe(true);
    expect(blog["pt-br"].categories).toContainEqual({ category: "coding", label: "Programação" });
  });

  it("keeps only what the game uses: no comments, no related posts", async () => {
    const api = "/en/blog/coding/hello-world.json";
    const blog = await read({ [api]: { ...json(api), comments: [{ name: "Someone", text: "Hi" }], related: [{}], allowComments: true } });
    expect(blog.en.posts[1]).toEqual(json(api));
  });

  it("asks for a slug with accents the way a browser does", async () => {
    const api = "/en/blog/tips/gambiarrístico.json";
    const post = { ...json("en/blog/coding/hello-world.json"), url: "/en/blog/tips/gambiarrístico/", api };
    const fetchImpl = serve({ "/en/blog.json": [post], [api]: post });
    const blog = await fetchBlog("https://blog.example", { fetchImpl, tries: 1 });
    expect(blog.en.posts[0].api).toBe(api);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toContain("https://blog.example/en/blog/tips/gambiarr%C3%ADstico.json");
  });

  it("asks again when the blog stumbles, and says it is unreachable when it keeps failing", async () => {
    const good = serve();
    let failures = 0;
    const fetchImpl = async (url: string) => (url.endsWith("/en/blog.json") && failures++ < 2 ? status(503) : good(url));
    expect((await fetchBlog("https://blog.example", { fetchImpl, tries: 3, waitMs: 0 })).en.posts).toHaveLength(3);
    await expect(read({ "/en/blog.json": 503 }, 2)).rejects.toMatchObject({ kind: "unreachable", message: expect.stringContaining("answered 503") });
    await expect(read({ "/en/blog/coding/hello-world.json": new TypeError("fetch failed") })).rejects.toMatchObject({ kind: "unreachable" });
  });

  it("refuses an answer that is not the contract, naming the file", async () => {
    await expect(read({ "/en/blog.json": { posts: [] } })).rejects.toMatchObject({ kind: "invalid", message: expect.stringContaining("/en/blog.json is not a list") });
    // An empty blog would delete every place of the game.
    await expect(read({ "/en/blog.json": [] })).rejects.toMatchObject({ kind: "invalid" });
    await expect(read({ "/en/blog.json": [{ title: "x" }] })).rejects.toThrow("entry 1 is not a post");
    await expect(read({ "/en/blog/categories.json": [{ category: "coding" }] })).rejects.toThrow("needs a category and a label");
    const api = "/en/blog/coding/hello-world.json";
    await expect(read({ [api]: { ...json(api), content: undefined } })).rejects.toThrow(`${api} is not that post`);
    await expect(read({ [api]: json("/en/blog/games/second-post.json") })).rejects.toThrow(`${api} is not that post`);
  });

  it("never turns a path of the blog into a file outside the folder", async () => {
    const post = json("/en/blog/coding/hello-world.json");
    for (const api of ["/en/blog/../../../etc.json", "/en/blog/a/../b.json", "/pt-br/blog/coding/x.json", "/en/blog/coding/x", "https://evil.example/en/blog/a/b.json", "/en/blog/a/b/c.json", "/en/blog/a/..\\b.json"])
      await expect(read({ "/en/blog.json": [{ ...post, api }] }), api).rejects.toThrow("is not the path of a post");
    await expect(read({ "/en/blog.json": [post, post] })).rejects.toThrow("is there twice");
  });
});

describe("writeBlog and readBlog", () => {
  it("write what they read, at the paths of the API", async () => {
    const blog = await readBlog();
    expect(writeBlog(blog, dir).written).toHaveLength(8);
    for (const file of ["en/blog.json", "en/blog/categories.json", "pt-br/blog/coding/ola-mundo.json"]) expect(readFileSync(path.join(dir, file), "utf8"), file).toBe(readFileSync(path.join(blogFixtures, file), "utf8"));
    expect(await readBlog(dir)).toEqual(blog);
  });

  it("touch only what changed, and delete a post that is gone", async () => {
    cpSync(blogFixtures, dir, { recursive: true });
    writeFileSync(path.join(dir, "NOTES.md"), "mine");
    const blog: Blog = await readBlog(dir);
    expect(writeBlog(blog, dir)).toEqual({ written: [], deleted: [] });
    blog.en.posts = blog.en.posts.filter((post) => post.category !== "games");
    expect(writeBlog(blog, dir)).toEqual({ written: ["en/blog.json"], deleted: ["en/blog/games/second-post.json"] });
    expect(existsSync(path.join(dir, "NOTES.md"))).toBe(true);
  });

  it("minify the copy that is served, and leave the text of the posts out of the list", async () => {
    const blog = await readBlog();
    writeBlog(blog, dir, false);
    const list = readFileSync(path.join(dir, "en/blog.json"), "utf8");
    expect(list).not.toContain("\n");
    expect(JSON.parse(list)[0]).not.toHaveProperty("content");
    expect(blog.en.posts[0]).toHaveProperty("content");
  });

  it("say which file is missing or broken", async () => {
    await expect(readBlog(dir)).rejects.toThrow(/en.blog\.json is missing \(npm run fetch-blog\)/);
    cpSync(blogFixtures, dir, { recursive: true });
    writeFileSync(path.join(dir, "en/blog/coding/hello-world.json"), "{ nope");
    await expect(readBlog(dir)).rejects.toThrow(/hello-world\.json is not valid JSON/);
  });
});

describe("categoryNames", () => {
  it("names every category in both languages, with the other language's name where one is missing", () => {
    const blog = { en: { posts: [], categories: [{ category: "coding", label: "Coding" }, { category: "tips", label: "Tips" }] }, "pt-br": { posts: [], categories: [{ category: "coding", label: "Programação" }] } };
    expect(categoryNames(blog)).toEqual({ coding: { en: "Coding", "pt-br": "Programação" }, tips: { en: "Tips", "pt-br": "Tips" } });
  });
});

describe("the saved copy of the real blog", () => {
  it("passes the contract, in both languages", async () => {
    const blog = await readBlog(realBlogDir);
    expect(blog.en.posts.length).toBeGreaterThan(50);
    expect(blog["pt-br"].posts.length).toBeGreaterThan(50);
  });
});
