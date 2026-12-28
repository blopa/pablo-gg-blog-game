// @vitest-environment node
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blogFixtures } from "../helpers";

// The script as `npm run dev` and CI run it, against a small blog served on this machine.
let dir: string;
let server: Server | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "fetch-blog-"));
});
afterEach(async () => {
  rmSync(dir, { recursive: true, force: true });
  if (server) await new Promise((resolve) => server!.close(resolve));
  server = undefined;
});

const serve = async (answer: (file: string) => string | null) => {
  server = createServer((request, response) => {
    const body = answer(decodeURI(request.url!).slice(1));
    response.writeHead(body === null ? 404 : 200, { connection: "close" }).end(body ?? "");
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const fixture = (file: string) => (existsSync(path.join(blogFixtures, file)) ? readFileSync(path.join(blogFixtures, file), "utf8") : null);

const run = (base: string, args: string[] = [], env: Record<string, string> = {}) =>
  new Promise<{ code: number; output: string }>((resolve) => {
    execFile(process.execPath, ["scripts/fetch-blog.mjs", ...args], { env: { ...process.env, CI: "", BLOG_OFFLINE: "", BLOG_DIR: dir, BLOG_API_BASE: base, ...env } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr }),
    );
  });

describe("scripts/fetch-blog.mjs", () => {
  it("saves the blog, and says so when nothing changed", async () => {
    const base = await serve(fixture);
    expect(await run(base, ["--strict"])).toMatchObject({ code: 0, output: expect.stringContaining("3 posts in en, 1 posts in pt-br: 8 files written") });
    expect(readFileSync(path.join(dir, "en/blog.json"), "utf8")).toBe(fixture("en/blog.json"));
    expect((await run(base)).output).toContain("nothing changed");
  });

  it("keeps the saved copy when the blog is down, except in CI", async () => {
    cpSync(blogFixtures, dir, { recursive: true });
    const down = await serve(() => null);
    expect(await run(down)).toMatchObject({ code: 0, output: expect.stringContaining("Keeping the saved") });
    expect((await run(down, [], { CI: "true" })).code).toBe(1);
  });

  it("fails when the blog is down and there is no copy, and when it answers something else", async () => {
    expect((await run(await serve(() => null))).code).toBe(1);
    await new Promise((resolve) => server!.close(resolve));
    cpSync(blogFixtures, dir, { recursive: true });
    const changed = await serve((file) => (file === "en/blog.json" ? "{}" : fixture(file)));
    expect(await run(changed)).toMatchObject({ code: 1, output: expect.stringContaining("is not a list of posts") });
    expect(readFileSync(path.join(dir, "en/blog.json"), "utf8")).toBe(fixture("en/blog.json"));
  });

  it("does not ask the blog with --offline, only checks the copy", async () => {
    cpSync(blogFixtures, dir, { recursive: true });
    expect(await run("http://127.0.0.1:1", ["--offline"])).toMatchObject({ code: 0, output: expect.stringContaining("offline") });
  });
});
