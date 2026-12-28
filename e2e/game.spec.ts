import { type Page, expect, test } from "@playwright/test";

// The built game, started for real: Phaser, the maps, the saves and the posts. Everything it asks its own site for has to
// be there (a url that forgets the base path is a 404), and nothing may crash.

const SAVE_KEY = "pablogg_game_v2";
const POST = "coding/making-of-my-body-is-a-tempo-the-game-version-of-my-resume";
const PLACE = `post_${POST.replace(/[^a-z0-9]+/g, "_")}`;

let problems: string[];
test.beforeEach(async ({ page, baseURL }) => {
  problems = [];
  const { origin } = new URL(baseURL!);
  // The pictures in the posts are the blog's: these tests do not need it.
  await page.route((url) => url.origin !== origin, (route) => route.abort());
  page.on("pageerror", (error) => problems.push(`crash: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
});
test.afterEach(() => expect(problems).toEqual([]));

/** Opens the game with a save in it, and continues it. */
async function resume(page: Page, save: object) {
  await page.addInitScript(([key, data]) => localStorage.setItem(key, data), [
    SAVE_KEY,
    JSON.stringify({ version: 3, state: { version: 2, flags: { [`post.${POST}`]: true }, counters: {}, inventory: {}, world: {} }, hp: 6, map: "front_page", position: null, playedMs: 60_000, posts: [POST], savedAt: 1, ...save }),
  ] as const);
  await page.goto("en/");
  await page.getByRole("menuitem", { name: /^▶?\s*Continue/ }).click();
}
const savedMap = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null")?.map as string | undefined, SAVE_KEY);

test("starts a new game, and saves it", async ({ page }, info) => {
  await page.goto("en/");
  await expect(page.getByRole("menuitem", { name: "Back to the blog" }).getByRole("link")).toHaveAttribute("href", "https://pablo.gg/en/");
  await page.getByRole("menuitem", { name: "New game" }).click();
  await expect(page.locator("canvas")).toBeVisible();
  // The opening scene: somebody talks.
  await expect(page.getByRole("dialog", { name: "Conversation" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("new-game.png") });
  await expect.poll(() => savedMap(page)).toBeTruthy();
});

test("walks into the place a post grew", async ({ page }, info) => {
  await resume(page, { map: PLACE });
  await expect(page.getByText("Making of: My body is a Tempo", { exact: false }).first()).toBeVisible();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath("place.png") });
  expect(await savedMap(page)).toBe(PLACE);
});

test("reads a post in the book, from the copy next to the game", async ({ page, isMobile }, info) => {
  test.skip(isMobile, "opened with the keyboard");
  // In a place, where no scene opens over the journal.
  await resume(page, { map: PLACE });
  await expect(page.locator(".gnaf-splash")).toBeHidden();
  await page.waitForTimeout(500);
  await page.keyboard.press("j");
  await page.getByRole("option", { name: /My body is a Tempo/ }).click();
  const book = page.getByRole("dialog", { name: /My body is a Tempo/ });
  await expect(book.locator(".post-content p").first()).toBeVisible();
  await expect(book.getByRole("link", { name: /Read on the blog/ })).toHaveAttribute("href", `https://pablo.gg/en/blog/${POST}/`);
  const pictures = await book.locator(".post-content img").evaluateAll((images) => images.map((image) => image.getAttribute("src")));
  expect(pictures.length).toBeGreaterThan(0);
  for (const src of pictures) expect(src).toMatch(/^https:\/\//);
  await page.screenshot({ path: info.outputPath("book.png") });
});

test("the root sends the player to a language, and Portuguese is Portuguese", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveURL(/\/en\/$/);
  await page.goto("pt-br/");
  await expect(page.getByRole("menuitem", { name: "Novo jogo" })).toBeVisible();
});
