import { describe, expect, it } from "vitest";
import { isPostId, isPostUnlocked, pagesIn, postFlag, readFlag, unlockedPostIds } from "@/lib/post-ids";
import { createState, setFlag } from "@/lib/state";

describe("post ids", () => {
  it.each(["coding/my-post", "general/special-effects", "games/loading-user-created-tiled-stages-on-phaser-js-skate-platformer-game-devlog-11", "tips/v1.2-notes"])("accepts %s", (id) => {
    expect(isPostId(id)).toBe(true);
  });

  it.each(["", "coding", "coding/", "/my-post", "coding/a/b", "Coding/post", "coding/my post", "../x/y", 5, null, undefined])("rejects %j", (id) => {
    expect(isPostId(id)).toBe(false);
  });

  it("keeps unlocked posts as flags and reads them back sorted, ignoring other flags", () => {
    let state = createState();
    state = setFlag(state, postFlag("tips/b"));
    state = setFlag(state, postFlag("coding/a"));
    state = setFlag(state, "met_elder");
    state = setFlag(state, "post.not-an-id");
    expect(unlockedPostIds(state)).toEqual(["coding/a", "tips/b"]);
    expect(isPostUnlocked(state, "coding/a")).toBe(true);
    expect(isPostUnlocked(state, "coding/z")).toBe(false);
  });
});

describe("readFlag", () => {
  it("does not count as finding the post", () => {
    const state = setFlag(createState(), readFlag("coding/a"));
    expect(readFlag("coding/a")).toBe("read.coding/a");
    expect(isPostUnlocked(state, "coding/a")).toBe(false);
    expect(pagesIn(state)).toBe(0);
  });
});

describe("pagesIn", () => {
  it("counts all unlocked posts, or only those in one category", () => {
    expect(pagesIn(createState())).toBe(0);
    expect(pagesIn(createState(), "coding")).toBe(0);

    let state = createState();
    state = setFlag(state, postFlag("coding/a"));
    state = setFlag(state, postFlag("coding/b"));
    state = setFlag(state, postFlag("tips/c"));
    state = setFlag(state, "other_flag");
    state = setFlag(state, "post.bad");

    expect(pagesIn(state)).toBe(3);
    expect(pagesIn(state, "coding")).toBe(2);
    expect(pagesIn(state, "tips")).toBe(1);
    expect(pagesIn(state, "games")).toBe(0);
    // A prefix of a category name does not match it.
    expect(pagesIn(state, "code")).toBe(0);
  });
});
