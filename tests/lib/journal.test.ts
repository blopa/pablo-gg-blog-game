import { describe, expect, it } from "vitest";
import { type PostSummary, buildPostIndex } from "@/lib/api";
import { formatPostDate, journalPosts } from "@/lib/journal";
import { postFlag } from "@/lib/post-ids";
import { createState, setFlag } from "@/lib/state";

const post = (category: string, slug: string, date: string, title = slug): PostSummary => ({
  url: `/en/blog/${category}/${slug}/`,
  api: `/en/blog/${category}/${slug}.json`,
  title,
  subtitle: "",
  date,
  category,
  tags: [],
  readingTime: 2,
  excerpt: "",
  translation: null,
});

// Newest first, like blog.json.
const index = buildPostIndex(
  [post("coding", "c-new", "2024-03-01"), post("games", "g-1", "2024-02-01"), post("coding", "c-old", "2022-01-01"), post("tips", "t-1", "2021-01-01"), post("games", "g-old", "2020-01-01")],
  "en",
);

const unlock = (...ids: string[]) => ids.reduce((state, id) => setFlag(state, postFlag(id)), createState());

describe("journalPosts", () => {
  it("lists nothing, by name or by count, until something is unlocked, but knows the total", () => {
    expect(journalPosts(createState(), index)).toEqual({ groups: [], found: 0, total: 5 });
  });

  it("lists unlocked posts only, so locked ones are not named", () => {
    const { groups } = journalPosts(unlock("coding/c-new", "tips/t-1"), index);
    const titles = groups.flatMap((group) => group.posts.map((entry) => entry.summary.title));
    expect(titles).toEqual(["c-new", "t-1"]);
    expect(JSON.stringify(groups)).not.toContain("g-1");
  });

  it("groups by category, newest first inside a group, and puts the group with the newest post first", () => {
    const { groups, found } = journalPosts(unlock("coding/c-old", "coding/c-new", "games/g-old", "games/g-1", "tips/t-1"), index);
    expect(found).toBe(5);
    expect(groups.map((group) => group.category)).toEqual(["coding", "games", "tips"]);
    expect(groups[0].posts.map((entry) => entry.id)).toEqual(["coding/c-new", "coding/c-old"]);
    expect(groups[1].posts.map((entry) => entry.id)).toEqual(["games/g-1", "games/g-old"]);

    const reordered = journalPosts(unlock("coding/c-old", "games/g-1"), index);
    expect(reordered.groups.map((group) => group.category)).toEqual(["games", "coding"]);
  });

  it("ignores an unlocked id the blog no longer has: it is not found", () => {
    const result = journalPosts(unlock("coding/c-new", "coding/deleted"), index);
    expect(result.found).toBe(1);
    expect(result.groups[0].posts).toHaveLength(1);
  });

  it("grows its total by itself when the blog does", () => {
    const bigger = buildPostIndex([post("coding", "brand-new", "2025-01-01"), ...index.entries.map((entry) => entry.summary)], "en");
    expect(journalPosts(createState(), bigger).total).toBe(6);
  });

  it("works from the Portuguese list through the English ids", () => {
    const pt = buildPostIndex(
      [{ ...post("coding", "meu-post", "2024-01-01", "Meu post"), url: "/pt-br/blog/coding/meu-post/", translation: { locale: "en", url: "/en/blog/coding/my-post/", api: "" } }],
      "pt-br",
    );
    const { groups } = journalPosts(unlock("coding/my-post"), pt);
    expect(groups[0].posts[0].summary.title).toBe("Meu post");
  });
});

describe("formatPostDate", () => {
  it("formats a post date in the language of the page, and returns bad input as it is", () => {
    expect(formatPostDate("2024-05-01", "en")).toBe("May 1, 2024");
    expect(formatPostDate("2024-05-01", "pt-br")).toBe("1 de mai. de 2024");
    expect(formatPostDate("soon", "en")).toBe("soon");
  });
});
