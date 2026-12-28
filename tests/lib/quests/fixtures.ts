import { type PostIndex, type PostSummary, buildPostIndex } from "@/lib/api";
import type { ItemCatalog } from "@/lib/items";
import type { EnemyCatalog } from "@/lib/enemies";
import type { Quest } from "@/lib/quests";
import type { QuestSlots } from "@/lib/quests/assign";
import type { QuestDialogTemplate } from "@/lib/quests/dialog";
import type { QuestTemplates } from "@/lib/quests/templates";
import { t } from "../dialog/fixtures";
import { enemy } from "../fixture-game";

// A small blog, the templates and places to cut quests from, and a dialogue template, for the tests of the
// quest system. The words are English with " (pt)" for Portuguese (t), so a test can see which one was shown.

export const summary = (category: string, slug: string, extra: Partial<PostSummary> = {}): PostSummary => ({
  url: `/en/blog/${category}/${slug}/`,
  api: `/en/blog/${category}/${slug}.json`,
  title: `Title of ${slug}`,
  subtitle: "",
  date: "2024-01-01",
  category,
  tags: ["react", "next"],
  readingTime: 1,
  excerpt: "",
  translation: null,
  ...extra,
});

/** `count` posts in `category`, newest first, slugs "<category>-<n>". */
export const posts = (category: string, count: number, firstDay = 1): PostSummary[] =>
  Array.from({ length: count }, (_, n) => summary(category, `${category}-${n + 1}`, { date: `2024-02-${String(Math.max(1, firstDay + count - n)).padStart(2, "0")}` }));

export const indexOf = (summaries: PostSummary[]): PostIndex => buildPostIndex(summaries, "en");

export const items: ItemCatalog = {
  herb: { id: "herb", name: t("Herb", "Erva"), description: t("h"), icon: "ui/a.png", stackable: true },
};

export const enemies: EnemyCatalog = {
  goblin: { ...enemy("goblin"), onDefeat: [{ type: "add_counter", counter: "defeated.goblin", amount: 1 }] } as never,
  ghost: enemy("ghost") as never,
};

export const templates: QuestTemplates = {
  defeatCounter: "defeated.{enemy}",
  default: [
    { id: "news", title: t("News: {title}"), description: t("About {title} ({tags})"), objectives: [{ type: "talk", text: t("Talk again about {tag}") }] },
    { id: "toll", title: t("Toll: {title}"), description: t("Clear the road to {title}"), objectives: [{ type: "defeat", enemy: "goblin", count: 3, text: t("Defeat {count} goblins") }] },
  ],
  categories: {
    coding: [
      { id: "bugs", title: t("Bugs: {title}"), description: t("Fix {title}"), objectives: [{ type: "bring", item: "herb", count: 2, text: t("Bring {count} {item}") }], reward: [{ type: "heal", amount: 2 }] },
      { id: "deploy", title: t("Deploy: {title}"), description: t("Ship {title}"), objectives: [{ type: "defeat", enemy: "goblin", count: 1, text: t("Defeat a goblin") }, { type: "talk", text: t("Report") }] },
    ],
  },
};

export const slots: QuestSlots = {
  starterRegion: "general",
  givers: [
    { npc: "mira", map: "main", region: "coding", slots: 2, crier: false },
    { npc: "otto", map: "main", region: "coding", slots: 3, crier: false },
    { npc: "bell", map: "main", region: "general", slots: 1, crier: true },
  ],
  boards: [
    { board: "dev_board", map: "main", region: "coding" },
    { board: "home_board", map: "main", region: "general" },
  ],
};

export const dialogTemplate: QuestDialogTemplate = {
  speaker: t("Villager"),
  idle: { start: "hello", nodes: { hello: { type: "say", text: t("Nothing today"), next: "end" } } },
  menu: { text: t("What can I do for you?"), bye: t("Bye") },
  crier: { intro: t("Hear ye! {title}") },
  quest: {
    start: "state",
    nodes: {
      state: { type: "branch", cases: [{ if: { flag: "{done_flag}" }, next: "done" }, { if: { flag: "{started_flag}" }, next: "visit" }], else: "offer" },
      offer: { type: "say", text: "{intro}" as never, next: "ask" },
      ask: { type: "choice", text: t("Take {title}?"), options: [{ text: t("Accept"), next: "accept" }, { text: t("Not now"), next: "menu" }] },
      accept: { type: "effect", effects: [{ type: "start_quest", quest: "{quest}" }, { type: "set_flag", flag: "{pin_flag}" }], next: "accepted" },
      accepted: { type: "say", text: t("Good luck"), next: "menu" },
      visit: { type: "effect", effects: [{ type: "set_flag", flag: "{talked_flag}" }], next: "check" },
      check: { type: "branch", cases: [{ if: "{ready}" as never, next: "turn_in" }], else: "progress" },
      progress: { type: "say", text: t("Still at {title}?"), next: "menu" },
      turn_in: { type: "say", text: t("You did it"), next: "complete" },
      complete: { type: "effect", effects: [{ type: "complete_quest", quest: "{quest}" }], next: "thanks" },
      thanks: { type: "say", text: t("Thanks"), next: "menu" },
      done: { type: "say", text: t("Thanks again"), next: "menu" },
    },
  },
};

export const handQuest = (id: string, extra: Partial<Quest> = {}): Quest => ({ id, title: t(`Hand ${id}`), description: t(`Do ${id}`), ...extra });
