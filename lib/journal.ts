import type { Locale } from "./i18n";
import type { PostEntry, PostIndex } from "./api";
import { isPostUnlocked } from "./post-ids";
import type { GameState } from "./state";

// What the journal shows, worked out from the game state and the blog's post list. Pure.

export type JournalGroup = {
  category: string;
  /** Newest first. */
  posts: PostEntry[];
};

export type JournalPosts = {
  /** The categories that have a post found, the one with the newest post first. */
  groups: JournalGroup[];
  found: number;
  /** Every post of the blog in this language: it grows by itself with new posts. */
  total: number;
};

/**
 * The unlocked posts, grouped by category, newest first. Posts still locked are not listed, not even
 * by name: they only count in `total`. An unlocked id the blog does not know (a post since removed) is
 * ignored, and does not count as found.
 */
export function journalPosts(state: GameState, index: PostIndex): JournalPosts {
  const unlocked = index.entries.filter((entry) => isPostUnlocked(state, entry.id));
  const byCategory = new Map<string, PostEntry[]>();
  for (const entry of unlocked) {
    const list = byCategory.get(entry.summary.category) ?? [];
    list.push(entry);
    byCategory.set(entry.summary.category, list);
  }
  const newest = (posts: PostEntry[]) => posts.reduce((max, entry) => (entry.summary.date > max ? entry.summary.date : max), "");
  const groups = [...byCategory.entries()]
    .map(([category, posts]) => ({ category, posts: [...posts].sort((a, b) => b.summary.date.localeCompare(a.summary.date)) }))
    .sort((a, b) => newest(b.posts).localeCompare(newest(a.posts)) || a.category.localeCompare(b.category));
  return { groups, found: unlocked.length, total: index.total };
}

// The quest list lives in quests.ts (questEntries): quests have titles, objectives and rewards there.

/** The date of a post as a short readable date in the page's language. */
export function formatPostDate(date: string, lang: Locale): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(lang === "pt-br" ? "pt-BR" : "en", { dateStyle: "medium", timeZone: "UTC" }).format(parsed);
}
