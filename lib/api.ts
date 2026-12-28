import type { Locale } from "./i18n";
import { GAME_BASE } from "./base-path";
import { isPostId } from "./post-ids";

// The running game reads the posts from the copy of the blog's JSON API that the build serves next to the game
// (public/game/blog, written by scripts/build-assets.mjs from content/blog). It has the same files at the same paths:
// /{lang}/blog.json lists the posts (no body) and each post's `api` path serves the post with its markdown `content`.
// So the quests, the places and the book always agree, and the game needs nothing from another site to run.

export type PostTranslation = { locale: Locale; url: string; api: string };

export type PostSummary = {
  /** The page for this post: /en/blog/coding/my-post/ */
  url: string;
  /** The JSON file for this post: /en/blog/coding/my-post.json */
  api: string;
  title: string;
  subtitle: string;
  /** YYYY-MM-DD */
  date: string;
  category: string;
  tags: string[];
  readingTime: number;
  excerpt: string;
  translation: PostTranslation | null;
};

export type PostDetail = PostSummary & {
  /** The markdown source, with the blog's custom syntax. */
  content: string;
};

export type GameApiErrorKind =
  /** The request never got an answer: offline, blocked, DNS. */
  | "network"
  /** The server answered 404: the file does not exist (the page is newer than the files, or the other way round). */
  | "not_found"
  /** Any other HTTP error. */
  | "http"
  /** The answer is not what the API promises. */
  | "invalid";

/** Everything that can go wrong reading the API, with a `kind` the interface can word for the player. */
export class GameApiError extends Error {
  constructor(
    readonly kind: GameApiErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GameApiError";
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

function parseTranslation(raw: unknown): PostTranslation | null {
  if (!isRecord(raw) || !isString(raw.locale) || !isString(raw.url) || !isString(raw.api)) return null;
  return { locale: raw.locale as Locale, url: raw.url, api: raw.api };
}

/** One summary, or null when it is not one (a bad entry is skipped, it does not break the list). */
export function parseSummary(raw: unknown): PostSummary | null {
  if (!isRecord(raw)) return null;
  const { url, api, title, date, category } = raw;
  if (!isString(url) || !isString(api) || !isString(title) || !isString(date) || !isString(category)) return null;
  return {
    url,
    api,
    title,
    subtitle: isString(raw.subtitle) ? raw.subtitle : "",
    date,
    category,
    tags: Array.isArray(raw.tags) ? raw.tags.filter(isString) : [],
    readingTime: typeof raw.readingTime === "number" && Number.isFinite(raw.readingTime) ? raw.readingTime : 0,
    excerpt: isString(raw.excerpt) ? raw.excerpt : "",
    translation: parseTranslation(raw.translation),
  };
}

/** A whole post, or null when it is not one. */
export function parseDetail(raw: unknown): PostDetail | null {
  const summary = parseSummary(raw);
  return summary && isRecord(raw) && isString(raw.content) ? { ...summary, content: raw.content } : null;
}

/** `category/slug` from a post page URL like /en/blog/coding/my-post/, or null. */
export function idFromUrl(url: string): string | null {
  const match = /^\/[^/]+\/blog\/([^/]+)\/([^/]+?)\/?$/.exec(url);
  const id = match ? `${match[1]}/${match[2]}` : null;
  return isPostId(id) ? id : null;
}

/**
 * The game's id for a post (post-ids.ts): the category and slug of its English version. A Portuguese
 * post is named by the English post it translates; one with no English version is named by its own slug.
 */
export function postIdOf(summary: PostSummary): string | null {
  const english = summary.translation?.locale === "en" ? summary.translation.url : summary.url.startsWith("/en/") ? summary.url : null;
  return idFromUrl(english ?? summary.url);
}

export type PostEntry = { id: string; summary: PostSummary };

export type PostIndex = {
  lang: Locale;
  /** Every post of the language, in the order of blog.json (newest first). */
  entries: PostEntry[];
  /** How many posts the blog has in this language. */
  total: number;
  get(id: string): PostEntry | undefined;
};

/** Names every summary by its game id. Posts whose id cannot be worked out are left out. */
export function buildPostIndex(summaries: readonly PostSummary[], lang: Locale): PostIndex {
  const entries: PostEntry[] = [];
  const byId = new Map<string, PostEntry>();
  for (const summary of summaries) {
    const id = postIdOf(summary);
    if (!id || byId.has(id)) continue;
    const entry = { id, summary };
    entries.push(entry);
    byId.set(id, entry);
  }
  return { lang, entries, total: entries.length, get: (id) => byId.get(id) };
}

export type PostApi = {
  fetchPostSummaries(lang: Locale): Promise<PostSummary[]>;
  fetchPostIndex(lang: Locale): Promise<PostIndex>;
  fetchPost(apiPath: string): Promise<PostDetail>;
  /** Forgets everything fetched (a retry after an error, and tests). */
  clear(): void;
};

/** A path on this site: starts with one slash. Anything else (another origin, `//host`) is refused. */
const isSameOriginPath = (path: string) => /^\/(?!\/)/.test(path) && !path.includes("\\") && !path.includes("..");

/** Where the copy of the API is served from, in front of /{lang}/blog.json. */
export const GAME_API_BASE = `${GAME_BASE}/blog`;

/**
 * The API reader. Same origin only, and cached in memory: the same list or post is fetched once, even
 * when asked for at the same moment. A failure is not cached, so asking again retries.
 * `fetchImpl` is for tests.
 */
export function createPostApi(fetchImpl?: FetchLike, base = GAME_API_BASE): PostApi {
  const prefix = isSameOriginPath(base) ? base.replace(/\/+$/, "") : "";
  const summaries = new Map<Locale, Promise<PostSummary[]>>();
  const posts = new Map<string, Promise<PostDetail>>();

  async function getJson(path: string): Promise<unknown> {
    if (!isSameOriginPath(path)) throw new GameApiError("invalid", `Not a path on this site: ${path}`);
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await (fetchImpl ?? ((input, init) => fetch(input, init)))(`${prefix}${path}`, { credentials: "same-origin", headers: { Accept: "application/json" } });
    } catch (error) {
      throw new GameApiError("network", `Could not reach ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      throw new GameApiError(response.status === 404 ? "not_found" : "http", `${path} answered ${response.status}`, response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new GameApiError("invalid", `${path} is not JSON`);
    }
  }

  /** Remembers the promise while it is pending, and forgets it if it fails. */
  function cached<K, V>(cache: Map<K, Promise<V>>, key: K, load: () => Promise<V>): Promise<V> {
    let promise = cache.get(key);
    if (!promise) {
      promise = load().catch((error) => {
        cache.delete(key);
        throw error;
      });
      cache.set(key, promise);
    }
    return promise;
  }

  const api: PostApi = {
    fetchPostSummaries: (lang) =>
      cached(summaries, lang, async () => {
        const raw = await getJson(`/${lang}/blog.json`);
        if (!Array.isArray(raw)) throw new GameApiError("invalid", `/${lang}/blog.json is not a list of posts`);
        return raw.map(parseSummary).filter((summary): summary is PostSummary => summary !== null);
      }),
    fetchPostIndex: async (lang) => buildPostIndex(await api.fetchPostSummaries(lang), lang),
    fetchPost: (apiPath) =>
      cached(posts, apiPath, async () => {
        const raw = await getJson(apiPath);
        const post = parseDetail(raw);
        if (!post) throw new GameApiError("invalid", `${apiPath} is not a post`);
        return post;
      }),
    clear() {
      summaries.clear();
      posts.clear();
    },
  };
  return api;
}

/** The reader the game uses: the browser's fetch, one cache for the page. */
export const postApi = createPostApi();
export const fetchPostSummaries = postApi.fetchPostSummaries;
export const fetchPostIndex = postApi.fetchPostIndex;
export const fetchPost = postApi.fetchPost;

/** How long boot waits for the blog's post list before it starts with the hand-written quests only. */
export const BLOG_WAIT_MS = 4000;

/**
 * The posts of the blog in a language, or null when they cannot be had: offline, a missing
 * file, an answer that is not the list, or too slow. The game then starts with its hand-written quests only
 * and shows nothing broken. `fetchIndex` and `waitMs` are for tests.
 */
export async function readPostIndex(lang: Locale, fetchIndex: (lang: Locale) => Promise<PostIndex> = fetchPostIndex, waitMs = BLOG_WAIT_MS): Promise<PostIndex | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    return await Promise.race([fetchIndex(lang), late]);
  } catch (error) {
    console.info(`The blog's posts could not be read, so the game has no generated quests: ${error instanceof Error ? error.message : error}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
