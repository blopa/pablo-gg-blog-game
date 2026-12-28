// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildPostIndex } from "@/lib/api";
import { buildGameAssets } from "@/lib/build-assets";
import { dialog, enemy, game, map, point, put, quest, t, writeGame } from "./fixture-game";
import { dialogTemplate, posts, summary, templates } from "./quests/fixtures";

// The checks of the quest system, run by the same build as everything else: every error names its file and
// its object, and they come together. Fixtures only (tests/fixtures/content is for the posts' own tests).

let gameDir: string;
let outDir: string;

const categories = new Set(["coding", "general", "games", "tips"]);
const index = (lang: "en" | "pt-br", list = [...posts("coding", 3), ...posts("general", 2)]) => buildPostIndex(list, lang);
/** English and Portuguese: the Portuguese blog has the translations of these posts, named by the English posts. */
const blogOf = (en = [...posts("coding", 3), ...posts("general", 2)], pt = en) => ({
  en: index("en", en),
  "pt-br": buildPostIndex(pt.map((entry) => ({ ...entry, url: entry.url.replace("/en/", "/pt-br/"), translation: { locale: "en" as const, url: entry.url, api: entry.api } })), "pt-br"),
});
const build = (extras: Parameters<typeof buildGameAssets>[3] = {}) => buildGameAssets(gameDir, outDir, null, { categories, blog: blogOf(), ...extras });
const failure = (extras?: Parameters<typeof build>[0]) => build(extras).then(() => "", (error: Error) => error.message);
const outJson = (file: string) => JSON.parse(readFileSync(path.join(outDir, file), "utf8"));

const region = (value: string) => [{ name: "region", type: "string", value }];
const mira = (extra: Record<string, unknown> = {}) => point(2, "mira", "Npc", { npc: "mira", look: "villager", giver: true, ...extra });
const board = (extra: Record<string, unknown> = {}) => point(3, "board", "QuestBoard", { board: "village_board", ...extra }, 40, 40);

beforeEach(async () => {
  const root = mkdtempSync(path.join(tmpdir(), "game-quests-"));
  gameDir = path.join(root, "game");
  outDir = path.join(root, "out");
  mkdirSync(path.join(gameDir, "assets"), { recursive: true });
  await writeGame(gameDir);
  put(gameDir, "enemies.json", [{ ...enemy(), onDefeat: [{ type: "add_counter", counter: "defeated.goblin", amount: 1 }] }]);
  put(gameDir, "quest-templates.json", templates);
  put(gameDir, "quest-dialog.json", dialogTemplate);
  put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [mira(), board()] }));
});

afterEach(() => rmSync(path.dirname(gameDir), { recursive: true, force: true }));

describe("what the build writes for quests", () => {
  it("writes the places quests are offered at, read from the maps, and the credits, templates and dialogue template", async () => {
    await build();
    expect(outJson("quest-slots.json")).toEqual({
      starterRegion: "general",
      givers: [{ npc: "mira", map: "main", region: "general", slots: 3, crier: false }],
      boards: [{ board: "village_board", map: "main", region: "general" }],
    });
    expect(outJson("credits.json")).toEqual([{ name: "Art Pack", what: t("The art"), url: "https://example.com/art", license: t("See the page") }]);
    expect(outJson("quest-templates.json").defeatCounter).toBe("defeated.{enemy}");
    expect(outJson("quest-dialog.json").speaker).toEqual(t("Villager"));
  });

  it("writes null for the two optional files a game without generated quests does not have", async () => {
    rmSync(path.join(gameDir, "quest-templates.json"));
    rmSync(path.join(gameDir, "quest-dialog.json"));
    put(gameDir, "maps/main.tmj", map({ properties: region("general") }));
    await build();
    expect(outJson("quest-templates.json")).toBeNull();
    expect(outJson("quest-dialog.json")).toBeNull();
    expect(outJson("quest-slots.json")).toEqual({ starterRegion: "", givers: [], boards: [] });
  });

  it("takes a giver's region from the Npc before the map, and the crier is a giver", async () => {
    put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [mira({ region: "coding", slots: 2 }), point(4, "bell", "Npc", { npc: "bell", look: "villager", crier: true }, 40, 8), board({ region: "coding" })] }));
    await build();
    expect(outJson("quest-slots.json")).toMatchObject({
      givers: [{ npc: "mira", region: "coding", slots: 2, crier: false }, { npc: "bell", region: "general", crier: true }],
      boards: [{ board: "village_board", region: "coding" }],
    });
  });
});

describe("hand-written quests", () => {
  it("must point at a post that exists in every language, and the error says which", async () => {
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/gone-for-good" }));
    const message = await failure();
    expect(message).toContain("The game data has 2 problems:");
    expect(message).toContain('quests/featured.json: post: the blog has no post "coding/gone-for-good" in en (use the category and slug of the English post, and write its en translation first)');
    expect(message).toContain('quests/featured.json: post: the blog has no post "coding/gone-for-good" in pt-br');
  });

  it("fails when a post exists in English but has not been translated yet", async () => {
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/coding-1" }));
    const message = await failure({ blog: blogOf(undefined, posts("coding", 3).slice(1)) });
    expect(message).toContain("The game data has 1 problem:");
    expect(message).toContain('quests/featured.json: post: the blog has no post "coding/coding-1" in pt-br');
  });

  it("fails the build when a featured quest's slug is renamed, naming the file and the field", async () => {
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/coding-1" }));
    await build();
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/coding-1-renamed" }));
    const message = await failure();
    expect(message).toMatch(/^The game data has 2 problems:\n - quests\/featured\.json: post: the blog has no post "coding\/coding-1-renamed" in en/);
  });

  it("is built with a post that exists, and a giver and region that exist", async () => {
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/coding-1", giver: "mira", region: "coding" }));
    const result = await build();
    expect(result.quests).toBe(1);
    expect(outJson("quests.json")[0]).toMatchObject({ id: "featured", post: "coding/coding-1", giver: "mira", region: "coding" });
  });

  it("must name a giver that exists, and one that is a giver", async () => {
    put(gameDir, "quests/a.json", quest("a", { giver: "nobody" }));
    put(gameDir, "quests/b.json", quest("b", { giver: "tom" }));
    put(gameDir, "dialogs/tom.json", dialog("tom"));
    put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [mira(), point(4, "tom", "Npc", { npc: "tom", look: "villager" }, 40, 8), board()] }));
    const message = await failure();
    expect(message).toContain('quests/a.json: giver: no map has an Npc "nobody" (the givers are mira)');
    expect(message).toContain('quests/b.json: giver: the Npc "tom" is not a giver: turn on its giver property in Tiled');
  });

  it("must name a region that is a blog category", async () => {
    put(gameDir, "quests/a.json", quest("a", { region: "pirates" }));
    expect(await failure()).toContain('quests/a.json: region: "pirates" is not a blog category (they are coding, general, games, tips)');
  });

  it("only warns when its region has no giver or board in any map", async () => {
    put(gameDir, "quests/a.json", quest("a", { region: "tips" }));
    const result = await build();
    expect(result.warnings).toContain('quests/a.json: region "tips" has no giver or board in any map: the quest goes to the "general" region');
  });

  it("skips the post check with a warning when the blog could not be read", async () => {
    put(gameDir, "quests/featured.json", quest("featured", { post: "coding/anything" }));
    const result = await build({ blog: undefined });
    expect(result.warnings).toContain('quests/featured.json: post: could not check that "coding/anything" exists (the blog data is not available)');
  });

  it("is checked for the shape of its new fields", async () => {
    put(gameDir, "quests/a.json", quest("a", { post: "nope", giver: "Big Boss", region: "Coding" }));
    const message = await failure();
    expect(message).toContain('quests/a.json: post: must be a post id like "coding/my-post"');
    expect(message).toContain("quests/a.json: giver: must be the id of an Npc");
    expect(message).toContain('quests/a.json: region: must be a blog category like "coding" (got "Coding")');
  });
});

describe("givers and boards", () => {
  it("need a region, from themselves or from the map", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [mira(), board()] }));
    const message = await failure();
    expect(message).toContain('maps/main.tmj: object "mira" (#2): Npc "mira" is a giver but has no region');
    expect(message).toContain('maps/main.tmj: object "board" (#3): QuestBoard "village_board" has no region');
  });

  it("need the start map to have a region, which is where quests with none go", async () => {
    put(gameDir, "maps/main.tmj", map({ objects: [mira({ region: "coding" }), board({ region: "coding" })] }));
    expect(await failure()).toContain('game.json: startMap "main" has no region property: quests of a category with no region of its own go to the start map\'s region');
  });

  it("must be unique across all maps, since quests are shared out between them", async () => {
    put(gameDir, "maps/other.tmj", map({ properties: region("coding"), objects: [mira(), board()] }));
    put(gameDir, "game.json", game());
    const message = await failure();
    expect(message).toContain('maps/other.tmj: object "mira" (#2): Npc "mira" is a giver in main.tmj too');
    expect(message).toContain('maps/other.tmj: object "board" (#3): QuestBoard "village_board" is also in main.tmj');
  });

  it("need quest-dialog.json, since a giver talks with it", async () => {
    rmSync(path.join(gameDir, "quest-dialog.json"));
    expect(await failure()).toContain("quest-dialog.json: this file is missing, but the maps have quest givers");
  });

  it("have a region that exists as a blog category", async () => {
    put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [mira({ region: "pirates" })] }));
    expect(await failure()).toContain('Npc property region must be a blog category: coding, general, games or tips (got "pirates")');
  });
});

describe("templates and the dialogue template", () => {
  it("need both languages in every text", async () => {
    put(gameDir, "quest-templates.json", { ...templates, default: [{ ...templates.default[0], title: { en: "Only English" } }, templates.default[1]] });
    expect(await failure()).toContain('quest-templates.json: template "news": title is missing the pt-br text');
  });

  it("need enemies and items that exist, and enemies that raise the counter", async () => {
    put(gameDir, "enemies.json", [enemy()]);
    put(gameDir, "quest-templates.json", { ...templates, categories: { coding: [{ ...templates.categories.coding[0], objectives: [{ type: "bring", item: "gold", count: 1, text: t("x") }] }] } });
    const message = await failure();
    expect(message).toContain('quest-templates.json: template "toll" objective 1: defeats "goblin", but enemies.json enemy "goblin" does not raise the counter "defeated.goblin" in onDefeat');
    expect(message).toContain('quest-templates.json: template "bugs" objective 1: unknown item "gold"');
  });

  it("are built into sample conversations that are checked, and a mistake is reported by the build", async () => {
    const broken = JSON.parse(JSON.stringify(dialogTemplate));
    broken.quest.nodes.accepted.text = { en: "No Portuguese" };
    expect(await failure()).toBe("");
    put(gameDir, "quest-dialog.json", broken);
    expect(await failure()).toMatch(/quest-dialog\.json: \(built for a giver with two quests\) node "q1\.accepted": text is missing the pt-br text/);
  });

  it("need a credits file", async () => {
    rmSync(path.join(gameDir, "credits.json"));
    expect(await failure()).toContain("credits.json: this file is missing");
  });

  it("list every problem at once, in several files", async () => {
    put(gameDir, "credits.json", [{ name: "x", what: t("y"), url: "javascript:1" }]);
    put(gameDir, "quest-templates.json", { ...templates, defeatCounter: "defeated" });
    put(gameDir, "quests/a.json", quest("a", { giver: "nobody" }));
    const message = await failure();
    expect(message).toContain("credits.json: credit \"x\": url must be a web link");
    expect(message).toContain("quest-templates.json: defeatCounter: must be the name of the counter");
    expect(message).toContain('quests/a.json: giver: no map has an Npc "nobody"');
  });
});

describe("what the blog would get", () => {
  it("warns about categories with no region, once", async () => {
    const result = await build({ blog: blogOf([...posts("coding", 2), ...posts("tips", 3)]) });
    expect(result.warnings).toEqual(['quests: no region in any map for "coding", "tips" (5 quests): they go to the "general" region']);
  });

  it("warns about quests no giver or board can offer, but does not fail the build", async () => {
    put(gameDir, "maps/main.tmj", map({ properties: region("general"), objects: [mira({ region: "coding" })] }));
    const result = await build({ blog: blogOf([summary("games", "g1"), summary("games", "g2")]) });
    expect(result.warnings).toContain('quests: 2 quests in en cannot be offered by any giver or board (not even in the "general" region), for example post.games.g1, post.games.g2: put a QuestBoard in a map');
  });

  it("does not look at the blog without a templates file or without the blog's posts", async () => {
    rmSync(path.join(gameDir, "quest-templates.json"));
    expect((await build()).warnings).toEqual([]);
    expect((await build({ blog: undefined })).warnings).toEqual([]);
  });
});
