import type { Locale } from "./i18n";

/** Where the game is published (GitHub Pages). Only used for metadata: the game itself works from any base path. */
export const SITE_URL = "https://blopa.github.io/pablo-gg-blog-game/";

/** The blog the game is made of. Its JSON API is where the posts come from (scripts/fetch-blog.mjs). */
export const BLOG_URL = "https://pablo.gg";

/** A path of the blog, as its API and its posts write them ("/en/blog/coding/my-post/"), as a full url. */
export const onBlog = (path: string) => `${BLOG_URL}${path}`;

/** The blog's home in a language: where "Back to the blog" goes. */
export const blogHome = (lang: Locale) => onBlog(`/${lang}/`);
