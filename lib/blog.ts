import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type PostDetail, type PostSummary, parseDetail, parseSummary } from "./api";
import { type Locale, locales } from "./i18n";

// The posts are not in this repo's hands: they are the blog's. pablo.gg serves them as plain JSON (its JSON API),
// scripts/fetch-blog.mjs saves the part the game uses to content/blog, and the build grows the quests and the places from
// that copy (blog-source.ts) and serves it next to the game for the book to read (public/game/blog). This file is that
// contract: what the game needs from the blog, checked, so a change on the blog's side fails the build with a message.
//
// content/blog mirrors the API's paths: {lang}/blog.json, {lang}/blog/categories.json, {lang}/blog/{category}/{slug}.json.
// Everything else the API says (comments, related posts, counts) is dropped on the way in. Node only.

export type BlogCategory = { category: string; label: string };
/** The blog in one language: every published post, newest first, and what its categories are called. */
export type BlogLanguage = { posts: PostDetail[]; categories: BlogCategory[] };
export type Blog = Record<Locale, BlogLanguage>;

/** The folder of the saved copy. `BLOG_DIR` lets tests point somewhere else. */
export const blogDir = () => process.env.BLOG_DIR ?? path.join(process.cwd(), "content", "blog");

export type BlogErrorKind =
  /** No answer, or an answer that says "not now": the blog is down. A saved copy will do. */
  | "unreachable"
  /** An answer that is not what the contract says. Never papered over. */
  | "invalid";

export class BlogError extends Error {
  constructor(
    readonly kind: BlogErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "BlogError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const invalid = (message: string) => new BlogError("invalid", message);

const listPath = (lang: Locale) => `/${lang}/blog.json`;
const categoriesPath = (lang: Locale) => `/${lang}/blog/categories.json`;

/** The `api` of a post becomes a file name here, so it must be exactly /{lang}/blog/{category}/{slug}.json. Slugs can have accents. */
const isPostPath = (api: string, lang: Locale) => {
  const [root, language, blog, category, file, ...rest] = api.split("/");
  const name = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}._-]*$/u;
  return root === "" && language === lang && blog === "blog" && rest.length === 0 && name.test(category ?? "") && name.test(file ?? "") && file.endsWith(".json") && !api.includes("..");
};

function parseList(raw: unknown, lang: Locale): PostSummary[] {
  if (!Array.isArray(raw) || raw.length === 0) throw invalid(`${listPath(lang)} is not a list of posts`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const summary = parseSummary(entry);
    if (!summary) throw invalid(`${listPath(lang)}: entry ${index + 1} is not a post`);
    if (!isPostPath(summary.api, lang)) throw invalid(`${listPath(lang)}: "${summary.api}" is not the path of a post`);
    if (seen.has(summary.api)) throw invalid(`${listPath(lang)}: "${summary.api}" is there twice`);
    seen.add(summary.api);
    return summary;
  });
}

function parseCategories(raw: unknown, lang: Locale): BlogCategory[] {
  if (!Array.isArray(raw)) throw invalid(`${categoriesPath(lang)} is not a list of categories`);
  return raw.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.category !== "string" || entry.category === "" || typeof entry.label !== "string" || entry.label === "")
      throw invalid(`${categoriesPath(lang)}: entry ${index + 1} needs a category and a label`);
    return { category: entry.category, label: entry.label };
  });
}

function parsePost(raw: unknown, api: string): PostDetail {
  const post = parseDetail(raw);
  if (!post || post.api !== api) throw invalid(`${api} is not that post`);
  return post;
}

/** Reads a blog through `get`, which answers a path of the API with its JSON: the network, or the saved files. */
async function readFrom(get: (apiPath: string) => Promise<unknown>, concurrency: number): Promise<Blog> {
  const blog = {} as Blog;
  for (const lang of locales) {
    const summaries = parseList(await get(listPath(lang)), lang);
    const categories = parseCategories(await get(categoriesPath(lang)), lang);
    const posts = new Array<PostDetail>(summaries.length);
    let next = 0;
    const worker = async () => {
      while (next < summaries.length) {
        const index = next++;
        const { api } = summaries[index];
        posts[index] = parsePost(await get(api), api);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    blog[lang] = { posts, categories };
  }
  return blog;
}

type FetchLike = (input: string) => Promise<Pick<Response, "ok" | "status" | "json">>;
export type FetchOptions = { fetchImpl?: FetchLike; /** How many times each file is asked for. */ tries?: number; /** The wait before asking again (ms), longer each time. */ waitMs?: number };

/** The whole blog, as `base` (https://pablo.gg) serves it now. All or nothing: a half-read blog is an error. */
export function fetchBlog(base: string, { fetchImpl = (input) => fetch(input), tries = 3, waitMs = 1000 }: FetchOptions = {}): Promise<Blog> {
  const get = async (apiPath: string) => {
    const url = `${base.replace(/\/+$/, "")}${encodeURI(apiPath)}`;
    for (let attempt = 1; ; attempt++) {
      let problem: string;
      try {
        const response = await fetchImpl(url);
        if (response.ok) {
          return await response.json().catch(() => {
            throw invalid(`${url} is not JSON`);
          });
        }
        problem = `${url} answered ${response.status}`;
      } catch (error) {
        if (error instanceof BlogError) throw error;
        problem = `could not reach ${url} (${error instanceof Error ? error.message : error})`;
      }
      if (attempt >= tries) throw new BlogError("unreachable", problem);
      await new Promise((resolve) => setTimeout(resolve, waitMs * attempt));
    }
  };
  return readFrom(get, 8);
}

/** The saved copy of the blog, checked the same way. */
export function readBlog(dir = blogDir()): Promise<Blog> {
  return readFrom(async (apiPath) => {
    const file = path.join(dir, apiPath);
    if (!existsSync(file)) throw invalid(`${path.relative(process.cwd(), file)} is missing (npm run fetch-blog)`);
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw invalid(`${path.relative(process.cwd(), file)} is not valid JSON`);
    }
  }, 1);
}

/** What the list says of a post: all of it but the text. */
function summaryOf(post: PostDetail): PostSummary {
  const summary: Partial<PostDetail> = { ...post };
  delete summary.content;
  return summary as PostSummary;
}

/** The files a blog is kept in: path inside the folder -> what is in it. */
function blogFiles(blog: Blog): Map<string, unknown> {
  const files = new Map<string, unknown>();
  for (const lang of locales) {
    const { posts, categories } = blog[lang];
    files.set(listPath(lang).slice(1), posts.map(summaryOf));
    files.set(categoriesPath(lang).slice(1), categories);
    for (const post of posts) files.set(post.api.slice(1), post);
  }
  return files;
}

const filesIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")) : []);

/**
 * Writes a blog into `dir`, only the files that changed, and deletes the .json files of posts that are gone. `pretty` is for
 * the committed copy, so an edited post is a small diff; the served one is minified.
 */
export function writeBlog(blog: Blog, dir: string, pretty = true): { written: string[]; deleted: string[] } {
  const files = blogFiles(blog);
  const written: string[] = [];
  for (const [file, data] of files) {
    const target = path.join(dir, file);
    const body = pretty ? `${JSON.stringify(data, null, 2)}\n` : JSON.stringify(data);
    if (existsSync(target) && readFileSync(target, "utf8") === body) continue;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
    written.push(file);
  }
  const deleted = filesIn(dir).filter((file) => file.endsWith(".json") && !files.has(file));
  for (const file of deleted) rmSync(path.join(dir, file));
  return { written, deleted };
}

/** What each category is called, in the shape the game's own texts have. A category one language lacks gets its other name. */
export function categoryNames(blog: Blog): Record<string, Record<Locale, string>> {
  const labels = (lang: Locale) => new Map(blog[lang].categories.map(({ category, label }) => [category, label]));
  const [en, pt] = [labels("en"), labels("pt-br")];
  return Object.fromEntries([...new Set([...en.keys(), ...pt.keys()])].map((id) => [id, { en: en.get(id) ?? pt.get(id) ?? id, "pt-br": pt.get(id) ?? en.get(id) ?? id }]));
}
