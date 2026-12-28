## This is NOT the Next.js you know

This version has breaking changes: APIs, conventions, and file structure may all differ from your training data.
Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

## Project: The Lost Pages

A top-down action RPG made of the pablo.gg blog: every post is a place with its own dungeon. Next.js 16 static export +
Phaser 4 + Tailwind 4 (daisyUI 5). It used to live inside the blog; it reads the blog's posts through the blog's JSON API.
Read `README.md` first (the posts, the build, the deploy), then `docs/GAME.md` (how the game works and the format of every
content file). The story is in `content/STORY.md`.

### Commands

```bash
npm run dev          # dev server (fetches the posts first; falls back to the saved copy offline)
npm run build        # static export to out/
npm run lint
npm run typecheck
npm test             # vitest (unit tests)
npm run test:e2e     # build + Playwright (starts a real game)
npm run fetch-blog   # refresh content/blog from https://pablo.gg
npm run build-assets # rebuild public/game from content/
```

### Rules

- **Tests are mandatory.** Every new or changed module in `lib/`, `components/`, `app/` or `scripts/` needs unit tests in
  the same change (in `tests/`, mirroring the path), and a bug fix needs a regression test. Run `npm test`, `npm run lint`,
  `npm run typecheck` and `npm run build` before considering work done. Do not skip, delete or weaken tests to make them pass.
- **The code is the engine; Tiled maps and JSON files are the game.** No id of anything in `content/` may appear in the
  engine's code (a test checks it). A new enemy, item, map or quest must not need a code change.
- **The posts are the blog's.** Never edit `content/blog` by hand: `npm run fetch-blog` writes it. Publishing a post must
  never need work here, and must not move any other post's place or quest.
- **Pure static export.** No server-only features (no proxy, redirects, rewrites, dynamic routes without
  `generateStaticParams`).
- **Never write a root-absolute URL.** The site is served under a base path on GitHub Pages
  (`NEXT_PUBLIC_BASE_PATH=/pablo-gg-blog-game`), and from `/` locally. Use `GAME_BASE` or `withBase()`
  (`lib/base-path.ts`), `var(--img-*)` in CSS, and `onBlog()` (`lib/site.ts`) for a page of the blog. A test looks for them.
- Phaser touches `window` when imported: only the dynamic import in `components/GameCanvas.tsx` may reach `lib/phaser/`.
- Both languages (`en`, `pt-br`) must stay in sync in `content/i18n/*.json` and in every `{ en, pt-br }` text (the build
  checks it).
- **One pixel density.** No scaled or stretched sprites. Read `content/assets/PALETTE.md` before drawing anything.
- No analytics, no tracking. Saves live in `localStorage`.
- Never put a raw `<script>` in `app/[lang]/layout.tsx` or a page under `[lang]`: changing the `[lang]` root param remounts
  the layout on the client and React errors on client-created scripts. The root redirect has its own root layout.
- When touching anything that has a URL, build once with `NEXT_PUBLIC_BASE_PATH=/pablo-gg-blog-game` and look at `out/`.
