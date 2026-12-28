// Builds public/game from content: character sheets, static art, the inlined Tiled maps, a place grown from every post
// and the checked catalogs (lib/build-assets.ts), plus the posts themselves for the book to read. It keeps
// content/pablo-gg-game.tiled-project in step with them. Runs before dev and build, after fetch-blog.mjs.
import path from "node:path";
import { createJiti } from "jiti";

const root = process.cwd();
const jiti = createJiti(import.meta.url, { alias: { "@": root }, moduleCache: false });
const load = (file) => jiti.import(path.join(root, file));
const { buildGameAssets } = await load("lib/build-assets.ts");
const { categoryNames, readBlog, writeBlog } = await load("lib/blog.ts");
const { blogIndexes, blogPostIds, placePosts } = await load("lib/blog-source.ts");
const { gameDir: contentDir, gameLabelKeys, gameStringProblems } = await load("lib/strings.ts");

const gameDir = contentDir();
const outDir = process.env.GAME_OUT_DIR ?? path.join(root, "public", "game");

try {
  // The game's own strings (content/i18n): the labels of menus and controls and the prompts are keys of them, and both
  // languages must have every string.
  const problems = gameStringProblems(gameDir);
  if (problems.length > 0) throw new Error(`the game strings have ${problems.length} problem(s):\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);

  // The saved posts: a dialogue or a quest cannot name one that does not exist, each one is grown into a map of its own
  // (lib/places), and a map's region is one of the blog's categories.
  const blog = await readBlog();
  const names = categoryNames(blog);
  const result = await buildGameAssets(gameDir, outDir, blogPostIds(blog), {
    labels: gameLabelKeys(gameDir),
    categories: new Set(Object.keys(names)),
    categoryNames: names,
    tiledProject: true,
    blog: blogIndexes(blog),
    posts: placePosts(blog),
  });
  writeBlog(blog, path.join(outDir, "blog"), false);

  for (const warning of result.warnings) console.warn(`[build-assets] warning: ${warning}`);
  console.log(
    `[build-assets] ${result.characters} character sheets, ${result.maps} maps, ${result.dialogs} dialogues, ${result.items} items, ${result.enemies} enemies, ${result.quests} quests, ${result.places} places from the posts -> ${path.relative(root, outDir)}`,
  );
} catch (error) {
  console.error(`[build-assets] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
