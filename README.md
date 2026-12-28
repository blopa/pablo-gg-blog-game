# The Lost Pages (my blog as a game)

A top-down action RPG made of my blog, [pablo.gg](https://pablo.gg). It's moving day, and the cart with every post I
wrote since 2008 never arrived. Each post landed somewhere and grew a place of its own, with its own dungeon, enemies
and quest, and I have to go and get the pages back. Bring one home and you can read the post inside the game.

**Play it: <https://blopa.github.io/pablo-gg-blog-game/>** (English and Portuguese, desktop, gamepad or phone)

**Every post is a level, and nobody makes them.** The build reads the posts from the blog's JSON API and grows a map out
of each one: the headings are rooms, the category is the scenery, the length is the size and the tags shape the boss. When
I publish a post, the game gets a new place by itself.

Next.js 16 (static export), Phaser 4, Tailwind 4 with daisyUI, maps in [Tiled](https://www.mapeditor.org). No backend, no
analytics.

## Develop

Node 24 (`.nvmrc`).

```bash
npm install
npm run dev              # http://localhost:3000/en/
npm test                 # vitest
npm run lint
npm run typecheck
npm run build            # static export to out/
npm run test:e2e         # build + Playwright: starts a real game (first time: npx playwright install chromium)
```

`npm run dev` and `npm run build` first run two scripts (`predev` / `prebuild`):

1. `scripts/fetch-blog.mjs` saves the blog's posts (see below).
2. `scripts/build-assets.mjs` checks everything in `content/`, grows the places from the posts, and writes what the
   browser loads to `public/game/` (git-ignored). A problem fails the build and lists everything wrong at once.

**How the game works, the format of every file, and how to add a map, an enemy, a quest or a dialogue without code is in
[docs/GAME.md](docs/GAME.md).** The story is in [content/STORY.md](content/STORY.md) (spoilers).

## Where the posts come from

The posts are not written here. They are my blog's, and the blog serves them as plain JSON files. `npm run fetch-blog` reads:

- `https://pablo.gg/{lang}/blog.json`: every published post, without its text
- `https://pablo.gg/{lang}/blog/{category}/{slug}.json`: one post with its markdown
- `https://pablo.gg/{lang}/blog/categories.json`: what the categories are called

for `en` and `pt-br`, keeps the part the game uses (`lib/blog.ts` checks it) and saves it to `content/blog/`, at the same
paths. Those files are **committed**, so tests and offline builds have something to read, and a new or edited post shows up as a
diff. Never edit them by hand.

| Mode | When | If the blog can't be reached |
|------|------|------------------------------|
| default | `npm run dev`, `npm run build` | keeps the saved files and warns |
| `--strict` | CI (`CI=true` turns it on) | fails |
| `--offline` | `BLOG_OFFLINE=1` | doesn't ask, only checks the saved files |

A blog that answers with something that is **not** what `lib/blog.ts` expects always fails, in every mode: that means the
contract changed. `BLOG_API_BASE` points the script somewhere else than `https://pablo.gg` (a local copy of the blog's `out/`,
say).

The build also serves that copy next to the game (`public/game/blog/`), and the running game only reads that one. So the
quests, the places and the book always agree, and nothing depends on pablo.gg being up, except the pictures in the posts and
the "Read on the blog" links.

**The ids are a contract with the blog.** A post is known by the category and slug of its English version. Quests, saves and
dialogues point at posts by that id, so renaming a slug on the blog loses the player's progress on it, and fails this
build if a hand-written quest or a dialogue names it.

## Folders

| Folder | What |
|--------|------|
| `lib/*.ts` | The rules, pure and unit-tested: movement, combat, AI, dialogue, puzzles, saves, and a parser per content file. |
| `lib/places/`, `lib/mapgen/` | A post in, a Tiled map out. Runs in the build. |
| `lib/quests/` | The quests: written by hand, and one per post. |
| `lib/phaser/` | The scenes. |
| `lib/blog.ts`, `lib/blog-source.ts`, `lib/site.ts` | The contract with the blog's API, and where the blog is. |
| `components/` | The screens over the game (title, HUD, dialogue, journal, book...) and the touch controls. |
| `content/` | Everything you edit: maps, quests, dialogues, enemies, items, words, art. `blog/` is written by `npm run fetch-blog`. |
| `app/` | `[lang]/` is the game (`/en/`, `/pt-br/`), `(redirect)/` is `/`, which picks a language. |
| `e2e/` | The browser tests. |

## Build and deploy

`npm run build` writes a static site to `out/`.

The game is published on GitHub Pages at `https://blopa.github.io/pablo-gg-blog-game/`, so it is built with
`NEXT_PUBLIC_BASE_PATH=/pablo-gg-blog-game`. That one variable drives Next's `basePath` (`next.config.ts`) and
`lib/base-path.ts`, which covers what Next cannot prefix: plain `<img>` tags, the game's files, and the stylesheet, which
never writes `url("/...")` but `var(--img-*)`, set on `<html>` by the layout (`lib/asset-base.ts`). Without the variable
everything is served from `/`.

- `.github/workflows/ci.yml`: lint, typecheck, test and build on pull requests.
- `.github/workflows/deploy.yml`: on push to `main`, every morning (so a new post is in the game by the next day) and on a
  `repository_dispatch` called `blog-updated`, it tests, builds and publishes `out/` with the official Pages actions. No
  secrets. Once, in the repo's Settings > Pages, set the source to **GitHub Actions**.

The pages say `noindex` for now (`app/[lang]/page.tsx`), because the game is still being built.

## Saves

Progress lives in `localStorage` under `pablogg_game_v2`, per browser. Nothing is sent anywhere.

## Tests

Unit tests live in `tests/`, mirroring the source tree, and run with `npm test`. They read a small blog in
`tests/fixtures/blog`, except the ones that check the real game against the real saved posts. New code needs tests.
`npm run test:e2e` is not part of CI.

## Credits and license

The code is [MIT](LICENSE). **The license does not cover the art.** The base of it is the
[Sunnyside World](https://danieldiggle.itch.io/sunnyside) pack by Daniel Diggle, which has its own license: it can be
used and modified in free and commercial projects, but not repackaged and resold, nor used to train AI. If you want to use it,
get it from its page, not from here. The bosses, the champions, the villagers and the pages were drawn for this
game in the pack's palette. Sources are in [content/assets/CREDITS.md](content/assets/CREDITS.md) and in the in-game Credits
screen (`content/credits.json`). The posts in `content/blog` are mine, and are not under the MIT license either. Built with
[Phaser](https://phaser.io) (MIT).
