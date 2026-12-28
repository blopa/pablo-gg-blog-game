import { type PostDetail, type PostIndex, buildPostIndex, postIdOf } from "./api";
import type { Blog } from "./blog";
import { type Locale, locales } from "./i18n";
import type { PlacePost } from "./places/build";
import { outlinePost } from "./places/outline";

// The blog as the game's build sees it: a PostIndex per language (the same the running game makes of blog.json), and
// every post cut into the sections its place is built from. `blog` is the saved copy (blog.ts readBlog). Build only:
// scripts/build-assets.mjs uses it, and so do the tests.

export function blogIndexes(blog: Blog): Record<Locale, PostIndex> {
  return Object.fromEntries(locales.map((locale) => [locale, buildPostIndex(blog[locale].posts, locale)])) as Record<Locale, PostIndex>;
}

/** The ids of the posts written in English: what a dialogue or a quest may name. */
export const blogPostIds = (blog: Blog): Set<string> => new Set(blogIndexes(blog).en.entries.map((entry) => entry.id));

/** A post as its place needs it. Without a translation the English words stand in for the Portuguese ones. */
function placePost(id: string, post: PostDetail, translation: PostDetail | undefined): PlacePost {
  return {
    id,
    category: post.category,
    date: post.date,
    title: { en: post.title, "pt-br": translation?.title ?? post.title },
    subtitle: { en: post.subtitle, "pt-br": translation?.subtitle ?? post.subtitle },
    tags: { en: post.tags, "pt-br": translation?.tags ?? post.tags },
    sections: outlinePost(post.content, translation?.content ?? null),
  };
}

/** Every published post in English, which is the one that gives a place its id. */
export function placePosts(blog: Blog): PlacePost[] {
  const portuguese = new Map(blog["pt-br"].posts.map((post) => [post.api, post]));
  return blog.en.posts.flatMap((post) => {
    const id = postIdOf(post);
    return id ? [placePost(id, post, post.translation ? portuguese.get(post.translation.api) : undefined)] : [];
  });
}
