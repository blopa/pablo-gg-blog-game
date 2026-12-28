// Saves the blog's posts, what the quests and the places are made of, to content/blog. Runs before dev and build.
//
// The blog (pablo.gg) serves its posts as JSON (its JSON API). This reads every post in both languages, keeps the part
// the game uses (lib/blog.ts checks it: a change on the blog's side that breaks the contract fails here, with a message)
// and writes only what changed. The files are committed, so tests and offline builds have something to read, and a new
// or edited post shows up as a diff.
//
//   node scripts/fetch-blog.mjs             fetch; if the blog cannot be reached, keep the saved files (warns)
//   node scripts/fetch-blog.mjs --strict    never fall back (CI does this: it sets CI=true)
//   node scripts/fetch-blog.mjs --offline   do not fetch, only check the saved files (BLOG_OFFLINE=1)
//
// BLOG_API_BASE points it somewhere else than https://pablo.gg, BLOG_DIR saves somewhere else.
import path from "node:path";
import { createJiti } from "jiti";

const root = process.cwd();
const jiti = createJiti(import.meta.url, { alias: { "@": root }, moduleCache: false });
const { BlogError, blogDir, fetchBlog, readBlog, writeBlog } = await jiti.import(path.join(root, "lib/blog.ts"));
const { BLOG_URL } = await jiti.import(path.join(root, "lib/site.ts"));

const args = process.argv.slice(2);
const strict = args.includes("--strict") || ["true", "1"].includes(process.env.CI ?? "");
const offline = args.includes("--offline") || process.env.BLOG_OFFLINE === "1";
const base = process.env.BLOG_API_BASE ?? BLOG_URL;
const dir = blogDir();
const rel = path.relative(root, dir);

const counts = (blog) => Object.entries(blog).map(([lang, { posts }]) => `${posts.length} posts in ${lang}`).join(", ");

try {
  if (offline) console.log(`[fetch-blog] offline, using ${rel}: ${counts(await readBlog(dir))}`);
  else {
    const blog = await fetchBlog(base);
    const { written, deleted } = writeBlog(blog, dir);
    console.log(`[fetch-blog] ${counts(blog)}: ${written.length === 0 && deleted.length === 0 ? "nothing changed" : `${written.length} files written, ${deleted.length} deleted in ${rel}`}`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  // A blog that is down is not the game's fault: the saved copy will do, except in CI.
  if (error instanceof BlogError && error.kind === "unreachable" && !strict) {
    try {
      console.warn(`[fetch-blog] ${message}. Keeping the saved ${rel}: ${counts(await readBlog(dir))}.`);
      process.exit(0);
    } catch (broken) {
      console.error(`[fetch-blog] ${message}, and the saved copy cannot be used: ${broken instanceof Error ? broken.message : broken}`);
    }
  } else console.error(`[fetch-blog] ${message}`);
  process.exit(1);
}
