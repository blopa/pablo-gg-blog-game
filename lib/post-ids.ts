import type { GameState } from "./state";

// How the game names a blog post: "<category>/<slug>" of the ENGLISH post, whatever language the page
// is in. The English and Portuguese versions of a post have different slugs, so a save that kept
// "coding/musclog-em-portugues" would be lost on the English page. api.ts maps a post of either
// language to this id, and the dialogues and saves only ever see the id.

/** "coding/my-post": a category and a slug, lowercase, no slashes inside either. */
export const POST_ID = /^[a-z0-9-]+\/[a-z0-9][a-z0-9._-]*$/;

export const isPostId = (value: unknown): value is string => typeof value === "string" && POST_ID.test(value);

const PREFIX = "post.";

/** The flag that says a post is unlocked. The journal reads it, and so does the save. */
export const postFlag = (post: string) => `${PREFIX}${post}`;

/** The flag that says a post was read to its end. The journal marks the ones that were not. */
export const readFlag = (post: string) => `read.${post}`;

/** Ids of the unlocked posts, in a stable order. */
export function unlockedPostIds(state: GameState): string[] {
  return Object.keys(state.flags)
    .filter((flag) => flag.startsWith(PREFIX) && isPostId(flag.slice(PREFIX.length)))
    .map((flag) => flag.slice(PREFIX.length))
    .sort();
}

/** How many posts are back: all of them, or the ones of a category. */
export const pagesIn = (state: GameState, category?: string) => unlockedPostIds(state).filter((post) => !category || post.startsWith(`${category}/`)).length;

export const isPostUnlocked = (state: GameState, post: string) => state.flags[postFlag(post)] === true;
