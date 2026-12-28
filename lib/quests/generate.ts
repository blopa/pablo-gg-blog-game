import type { Locale } from "../i18n";
import type { PostEntry, PostIndex } from "../api";
import type { Condition, Effect } from "../dialog/types";
import type { ItemCatalog } from "../items";
import { postFlag } from "../post-ids";
import type { Objective, Quest, QuestCatalog } from "../quests";
import { type QuestTemplate, type QuestTemplates, defeatCounterFor, fillText, pickTemplate } from "./templates";

// Turns the blog into quests. Pure: summaries (what /{lang}/blog.json lists), the templates and the
// hand-written ("featured") quests go in, a catalog of quests comes out. Nothing is stored: the same input
// gives the same quests, and every choice is a hash of the post's slug (templates.ts), so a post keeps its
// quest as the blog grows and saves stay valid.

/** The id of the generated quest of a post: "coding/my-post" is "post.coding.my-post". It has a dot, so no quest file can have it. */
export const questIdForPost = (post: string) => `post.${post.replace("/", ".")}`;

/** The flag that says the player has gone back to the giver (the "talk" goal). */
export const talkedFlag = (quest: string) => `quest.${quest}.talked`;

/** The effects that make a post playable: unlock it in the journal and open it in the book. */
export const postReward = (post: string): Effect[] => [
  { type: "unlock_post", post },
  { type: "open_book", post },
];

export type GenerateInput = {
  /** The posts of the page's language. Null when they could not be read: only featured quests exist then. */
  index: PostIndex | null;
  /** quests/*.json, by id. */
  featured: QuestCatalog;
  /** Null when the game has no templates: nothing is generated. */
  templates: QuestTemplates | null;
  items: ItemCatalog;
  /** The regions the maps have (a board or a giver in them). */
  regions: ReadonlySet<string>;
  /** Where quests of a category with no region of its own go: the region of the start map. */
  starterRegion: string;
  lang: Locale;
};

export type GeneratedQuests = {
  /** Featured quests first, then the generated ones, newest post first. */
  quests: Quest[];
  catalog: QuestCatalog;
  /** The quest of the newest post: the town crier talks about it. */
  newest: string | null;
  warnings: string[];
};

/** A featured quest with its post's reward in place: completing it unlocks and opens the post. */
function finishFeatured(quest: Quest, entry: PostEntry | undefined, resolve: (region: string) => string): Quest {
  const reward = [...(quest.reward ?? [])];
  if (quest.post) {
    const post = quest.post;
    const has = (type: Effect["type"]) => reward.some((effect) => effect.type === type && "post" in effect && effect.post === post);
    for (const effect of postReward(post)) if (!has(effect.type)) reward.push(effect);
  }
  const region = quest.region ?? entry?.summary.category;
  return { ...quest, ...(reward.length > 0 ? { reward } : {}), ...(region ? { region: resolve(region) } : {}) };
}

export function generateQuests(input: GenerateInput): GeneratedQuests {
  const { index, featured, templates, items, regions, starterRegion, lang } = input;
  const warnings: string[] = [];
  const unknown = new Map<string, number>();
  const resolve = (region: string) => {
    if (regions.has(region)) return region;
    unknown.set(region, (unknown.get(region) ?? 0) + 1);
    return starterRegion;
  };

  const featuredList = Object.values(featured);
  const byPost = new Map<string, Quest>();
  for (const quest of featuredList) if (quest.post && !byPost.has(quest.post)) byPost.set(quest.post, quest);

  const quests: Quest[] = featuredList.map((quest) => finishFeatured(quest, quest.post ? index?.get(quest.post) : undefined, resolve));

  for (const entry of index?.entries ?? []) {
    if (byPost.has(entry.id) || !templates) continue;
    quests.push(expand(entry, pickTemplate(templates, entry.summary.category, slugOf(entry.id)), { templates, items, lang, region: resolve(entry.summary.category) }));
  }

  if (unknown.size > 0) {
    const names = [...unknown.keys()].sort().map((name) => `"${name}"`).join(", ");
    const count = [...unknown.values()].reduce((sum, value) => sum + value, 0);
    warnings.push(`quests: no region in any map for ${names} (${count} ${count === 1 ? "quest" : "quests"}): they go to the "${starterRegion}" region`);
  }

  const newest = index?.entries.reduce<PostEntry | undefined>((best, entry) => (!best || entry.summary.date > best.summary.date ? entry : best), undefined);
  const newestQuest = newest ? (byPost.get(newest.id)?.id ?? (templates ? questIdForPost(newest.id) : null)) : null;
  return { quests, catalog: Object.fromEntries(quests.map((quest) => [quest.id, quest])), newest: newestQuest, warnings };
}

const slugOf = (post: string) => post.slice(post.indexOf("/") + 1);

/** One template filled in for one post. */
function expand(entry: PostEntry, template: QuestTemplate, context: { templates: QuestTemplates; items: ItemCatalog; lang: Locale; region: string }): Quest {
  const { summary } = entry;
  const id = questIdForPost(entry.id);
  // The title is in the page's language only (that is what blog.json holds); the other language's text is never shown on this page.
  const base = { title: summary.title, tag: summary.tags[0] ?? "", tags: summary.tags.join(", "), year: summary.date.slice(0, 4), minutes: Math.max(1, Math.round(summary.readingTime)) };
  const itemName = (item: string, lang: Locale) => context.items[item]?.name[lang] ?? item;

  const objectives: Objective[] = [];
  const reward: Effect[] = [];
  for (const goal of template.objectives) {
    let done: Condition;
    if (goal.type === "page") done = { flag: postFlag(entry.id) };
    else if (goal.type === "talk") done = { flag: talkedFlag(id) };
    else if (goal.type === "defeat") done = { counter: defeatCounterFor(context.templates.defeatCounter, goal.enemy), atLeast: goal.count };
    else {
      done = { item: goal.item, atLeast: goal.count };
      reward.push({ type: "take_item", item: goal.item, count: goal.count });
    }
    const count = "count" in goal ? goal.count : 0;
    objectives.push({
      text: fillText(goal.text, (lang) => ({ ...base, count, item: goal.type === "bring" ? itemName(goal.item, lang) : "" })),
      done,
    });
  }
  // Finding the page already unlocked the post and opened it: handing the quest in is only for the thanks.
  const found = template.objectives.some((goal) => goal.type === "page");
  reward.push(...(template.reward ?? []), ...(found ? [] : postReward(entry.id)));
  return {
    id,
    title: fillText(template.title, () => base),
    description: fillText(template.description, () => base),
    objectives,
    reward,
    post: entry.id,
    region: context.region,
  };
}

/** True for the id of a generated quest (one that does not come from a file). */
export const isGeneratedQuest = (id: string) => id.startsWith("post.");
