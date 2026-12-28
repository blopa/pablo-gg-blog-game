import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GameApiError,
  type PostSummary,
  buildPostIndex,
  createPostApi,
  fetchPost,
  fetchPostSummaries,
  idFromUrl,
  parseDetail, postApi,
  postIdOf,
  readPostIndex,
} from "@/lib/api";

const summary = (over: Partial<PostSummary> = {}): PostSummary => ({
  url: "/en/blog/coding/my-post/",
  api: "/en/blog/coding/my-post.json",
  title: "My post",
  subtitle: "Sub",
  date: "2024-05-01",
  category: "coding",
  tags: ["a"],
  readingTime: 3,
  excerpt: "Hello",
  translation: { locale: "pt-br", url: "/pt-br/blog/coding/meu-post/", api: "/pt-br/blog/coding/meu-post.json" },
  ...over,
});

const portuguese = (over: Partial<PostSummary> = {}) =>
  summary({
    url: "/pt-br/blog/coding/meu-post/",
    api: "/pt-br/blog/coding/meu-post.json",
    title: "Meu post",
    translation: { locale: "en", url: "/en/blog/coding/my-post/", api: "/en/blog/coding/my-post.json" },
    ...over,
  });

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const status = (code: number) => ({ ok: false, status: code, json: async () => ({}) });

describe("post ids", () => {
  it("reads category and slug from a post URL", () => {
    expect(idFromUrl("/en/blog/coding/my-post/")).toBe("coding/my-post");
    expect(idFromUrl("/pt-br/blog/games/meu-jogo")).toBe("games/meu-jogo");
    for (const url of ["/en/blog/", "/en/blog/coding/", "/en/about/", "nope", "/en/blog/coding/a/b/"]) expect(idFromUrl(url)).toBeNull();
  });

  it("names a post by its English slug, whatever the language it is read in", () => {
    expect(postIdOf(summary())).toBe("coding/my-post");
    expect(postIdOf(portuguese())).toBe("coding/my-post");
  });

  it("falls back to the own slug for a post that has no English version", () => {
    expect(postIdOf(portuguese({ translation: null }))).toBe("coding/meu-post");
    expect(postIdOf(summary({ translation: null }))).toBe("coding/my-post");
  });

  it("gives the same id to a post and its translation, so a save is good in both languages", () => {
    expect(postIdOf(summary())).toBe(postIdOf(portuguese()));
  });

  it("indexes posts by id, keeps their order, counts them, and skips ones with no usable id", () => {
    const index = buildPostIndex(
      [summary({ title: "B" }), summary({ url: "/en/blog/tips/a-tip/", title: "T", translation: null }), summary({ url: "/en/nope/", translation: null }), summary({ title: "dup" })],
      "en",
    );
    expect(index.entries.map((entry) => entry.id)).toEqual(["coding/my-post", "tips/a-tip"]);
    expect(index.total).toBe(2);
    expect(index.get("coding/my-post")?.summary.title).toBe("B");
    expect(index.get("games/none")).toBeUndefined();
    expect(index.lang).toBe("en");
  });
});

describe("createPostApi", () => {
  it("fetches the list of posts of a language from the copy the build serves next to the game", async () => {
    const fetch = vi.fn().mockResolvedValue(ok([summary()]));
    const api = createPostApi(fetch);
    const list = await api.fetchPostSummaries("en");
    expect(list).toEqual([summary()]);
    expect(fetch).toHaveBeenCalledWith("/game/blog/en/blog.json", expect.objectContaining({ credentials: "same-origin" }));
  });

  it("reads from the base it is given in front of every path (a build under a base path has it there)", async () => {
    const fetch = vi.fn().mockResolvedValue(ok([summary()]));
    const api = createPostApi(fetch, "/pablo-gg-blog-game/game/blog/");
    await api.fetchPostSummaries("en");
    expect(fetch).toHaveBeenCalledWith("/pablo-gg-blog-game/game/blog/en/blog.json", expect.anything());
    fetch.mockResolvedValue(ok({ ...summary(), content: "Body" }));
    await api.fetchPost("/en/blog/coding/my-post.json");
    expect(fetch).toHaveBeenLastCalledWith("/pablo-gg-blog-game/game/blog/en/blog/coding/my-post.json", expect.anything());
  });

  it("ignores a base that is not a path on this site", async () => {
    for (const base of ["https://evil.example", "//evil.example", "", "../x"]) {
      const fetch = vi.fn().mockResolvedValue(ok([summary()]));
      await createPostApi(fetch, base).fetchPostSummaries("en");
      expect(fetch).toHaveBeenCalledWith("/en/blog.json", expect.anything());
    }
  });

  it("caches the list, even for two calls at the same moment, and per language", async () => {
    const fetch = vi.fn().mockImplementation(async (path: string) => ok(path.startsWith("/en") ? [summary()] : [portuguese()]));
    const api = createPostApi(fetch);
    const [a, b] = await Promise.all([api.fetchPostSummaries("en"), api.fetchPostSummaries("en")]);
    expect(a).toBe(b);
    await api.fetchPostSummaries("en");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await api.fetchPostSummaries("pt-br"))[0].title).toBe("Meu post");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("builds the index from the list", async () => {
    const api = createPostApi(vi.fn().mockResolvedValue(ok([portuguese()])));
    const index = await api.fetchPostIndex("pt-br");
    expect(index.get("coding/my-post")?.summary.title).toBe("Meu post");
  });

  it("skips malformed entries without failing the whole list, and fills in what is optional", async () => {
    const api = createPostApi(vi.fn().mockResolvedValue(ok([summary(), null, 5, { url: "/x" }, { url: "/en/blog/a/b/", api: "/en/blog/a/b.json", title: "T", date: "2020-01-01", category: "a" }])));
    const list = await api.fetchPostSummaries("en");
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ subtitle: "", tags: [], readingTime: 0, excerpt: "", translation: null });
  });

  it("fetches a post with its markdown content, and caches it", async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ ...summary(), content: "# Hi\n\nBody", comments: [], related: [] }));
    const api = createPostApi(fetch);
    const post = await api.fetchPost("/en/blog/coding/my-post.json");
    expect(post.content).toBe("# Hi\n\nBody");
    expect(post.title).toBe("My post");
    await api.fetchPost("/en/blog/coding/my-post.json");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  describe("errors", () => {
    const failure = async (promise: Promise<unknown>) => {
      try {
        await promise;
      } catch (error) {
        return error as GameApiError;
      }
      throw new Error("did not fail");
    };

    it("says network when the request never gets an answer", async () => {
      const error = await failure(createPostApi(vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))).fetchPostSummaries("en"));
      expect(error).toBeInstanceOf(GameApiError);
      expect(error).toMatchObject({ kind: "network", name: "GameApiError" });
      expect(error.message).toContain("Failed to fetch");
    });

    it("says not_found for a 404 (the API does not exist in `next dev`)", async () => {
      const error = await failure(createPostApi(vi.fn().mockResolvedValue(status(404))).fetchPostSummaries("en"));
      expect(error).toMatchObject({ kind: "not_found", status: 404 });
    });

    it("says http for other errors", async () => {
      const error = await failure(createPostApi(vi.fn().mockResolvedValue(status(500))).fetchPost("/en/blog/a/b.json"));
      expect(error).toMatchObject({ kind: "http", status: 500 });
    });

    it("says invalid for something that is not what the API promises", async () => {
      const notJson = { ok: true, status: 200, json: async () => Promise.reject(new SyntaxError("x")) };
      expect(await failure(createPostApi(vi.fn().mockResolvedValue(notJson)).fetchPostSummaries("en"))).toMatchObject({ kind: "invalid" });
      expect(await failure(createPostApi(vi.fn().mockResolvedValue(ok({ posts: [] }))).fetchPostSummaries("en"))).toMatchObject({ kind: "invalid" });
      expect(await failure(createPostApi(vi.fn().mockResolvedValue(ok({ ...summary() }))).fetchPost("/en/blog/a/b.json"))).toMatchObject({ kind: "invalid" });
      expect(await failure(createPostApi(vi.fn().mockResolvedValue(ok("text"))).fetchPost("/en/blog/a/b.json"))).toMatchObject({ kind: "invalid" });
    });

    it("never leaves the site: another origin or a path with .. is refused before any request", async () => {
      const fetch = vi.fn();
      const api = createPostApi(fetch);
      for (const path of ["https://evil.example/x.json", "//evil.example/x.json", "en/blog/a.json", "/en/../secret.json", "/en\\x.json", ""]) {
        expect(await failure(api.fetchPost(path)), path).toMatchObject({ kind: "invalid" });
      }
      expect(fetch).not.toHaveBeenCalled();
    });

    it("does not cache a failure: asking again tries again", async () => {
      const fetch = vi.fn().mockResolvedValueOnce(status(500)).mockResolvedValueOnce(ok([summary()]));
      const api = createPostApi(fetch);
      await expect(api.fetchPostSummaries("en")).rejects.toBeInstanceOf(GameApiError);
      await expect(api.fetchPostSummaries("en")).resolves.toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("forgets everything on clear", async () => {
      const fetch = vi.fn().mockResolvedValue(ok([summary()]));
      const api = createPostApi(fetch);
      await api.fetchPostSummaries("en");
      api.clear();
      await api.fetchPostSummaries("en");
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });
});

describe("the default reader", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    postApi.clear();
  });

  it("uses the browser's fetch", async () => {
    const fetch = vi.fn().mockResolvedValue(ok([summary()]));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchPostSummaries("en")).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toBe("/game/blog/en/blog.json");

    fetch.mockResolvedValueOnce(ok({ ...summary(), content: "x" }));
    expect((await fetchPost("/en/blog/coding/my-post.json")).content).toBe("x");
  });
});

describe("readPostIndex", () => {
  const index = buildPostIndex([summary()], "en");

  it("gives the index when the posts can be read", async () => {
    expect(await readPostIndex("en", async () => index)).toBe(index);
  });

  it("gives null, and says why on the console, when they cannot: the game goes on without generated quests", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await readPostIndex("en", async () => Promise.reject(new GameApiError("not_found", "/en/blog.json answered 404", 404)))).toBeNull();
    expect(await readPostIndex("en", async () => Promise.reject(new Error("offline")))).toBeNull();
    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[0][0]).toContain("/en/blog.json answered 404");
    info.mockRestore();
  });

  it("gives null when they take too long, and stops waiting", async () => {
    vi.useFakeTimers();
    try {
      const slow = readPostIndex("en", () => new Promise<never>(() => {}), 4000);
      await vi.advanceTimersByTimeAsync(3999);
      let settled = false;
      void slow.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await slow).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not leave a timer running once it has the posts", async () => {
    vi.useFakeTimers();
    try {
      await readPostIndex("en", async () => index);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("parseDetail", () => {
  it("reads a whole post, and drops what the game does not use", () => {
    expect(parseDetail({ ...summary(), content: "Body", comments: [{ name: "Someone" }], related: [] })).toEqual({ ...summary(), content: "Body" });
  });

  it("is null without a text, or for something that is not a post", () => {
    for (const bad of [summary(), { ...summary(), content: 3 }, { content: "Body" }, null, "text"]) expect(parseDetail(bad)).toBeNull();
  });
});
