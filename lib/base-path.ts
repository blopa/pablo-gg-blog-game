/**
 * Where the site is served from. The GitHub Pages build lives under /pablo-gg-blog-game (the workflow sets
 * NEXT_PUBLIC_BASE_PATH, which next.config.ts also hands to Next as `basePath`); a local build is served from the
 * root, so it is empty. No trailing slash.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** A root-absolute path ("/gnaf-logo.svg") under the base path. Plain `<img>` and `fetch` need this; next/link does it alone. */
export const withBase = (path: string, base = BASE_PATH) => `${base}${path}`;

/** Where the built game is served from (public/game, written by scripts/build-assets.mjs). */
export const GAME_BASE = withBase("/game");
