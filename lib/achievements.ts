import type { Locale } from "./i18n";
import { type ConditionContext, evaluate } from "./dialog/logic";
import type { Condition } from "./dialog/types";
import { type LogicRefs, LogicChecker } from "./dialog/validate";
import type { PlaceCatalog } from "./places/index";
import { isPostUnlocked, pagesIn, postFlag } from "./post-ids";
import { isId, isRecord, show } from "./schema";
import { type GameState, getCounter, hasFlag, itemCount } from "./state";
import { LANGS, type Text, fill, textProblem } from "./text";

// Achievements (content/achievements.json): milestones written by hand in `list`, plus two
// generated families (every post of a category, every post of a year) built at runtime from the blog's
// posts. Once earned, the flag `achievement.<id>` remembers it forever, even if a later blog post makes
// a generated set bigger.

export type AchievementSpec = {
  id: string;
  name: Text;
  description: Text;
  /** A file under content/assets, served from /game/. */
  icon: string;
  done: Condition;
  hidden?: boolean;
};

export type GeneratedSpec = {
  name: Text;
  description: Text;
  icon: string;
};

export type AchievementsFile = {
  list: AchievementSpec[];
  generated?: {
    category?: GeneratedSpec;
    year?: GeneratedSpec;
  };
};

export type Achievement = {
  id: string;
  name: Text;
  description: Text;
  icon: string;
  done: Condition;
  hidden?: boolean;
  /** Generated achievements: the post ids needed to earn it. */
  posts?: string[];
};

const TOP_FIELDS = ["list", "generated"];
const ENTRY_FIELDS = ["id", "name", "description", "icon", "done", "hidden"];
const GENERATED_KINDS = ["category", "year"] as const;
const GENERATED_FIELDS = ["name", "description", "icon"];
const GENERATED_HOLES: Record<(typeof GENERATED_KINDS)[number], readonly string[]> = {
  category: ["category", "count"],
  year: ["year", "count"],
};
const MIN_GENERATED_POSTS = 2;

const holesIn = (text: Text) => LANGS.flatMap((lang) => [...text[lang].matchAll(/\{(\w+)\}/g)].map((match) => match[1]));

function checkIcon(check: LogicChecker, where: string, value: unknown, iconExists?: (icon: string) => boolean) {
  if (typeof value !== "string" || value.trim() === "") {
    check.error(where, 'needs an icon (a file under content/assets, like "ui/letter.png")');
  } else if (iconExists && !iconExists(value)) {
    check.error(where, `icon "${value}" does not exist in content/assets`);
  }
}

function checkGeneratedText(check: LogicChecker, where: string, field: string, value: unknown, allowed: readonly string[]) {
  const problem = textProblem(value);
  if (problem) {
    check.error(where, `${field} ${problem}`);
    return;
  }
  for (const hole of new Set(holesIn(value as Text))) {
    if (!allowed.includes(hole)) {
      check.error(where, `${field} has {${hole}}, which is not a hole here (use ${allowed.map((name) => `{${name}}`).join(", ")})`);
    }
  }
}

/**
 * Checks content/achievements.json, collecting every problem in one pass. `refs` lists what
 * conditions may point at, and `iconExists` checks icon files when the caller can.
 */
export function parseAchievements(
  raw: unknown,
  refs: LogicRefs,
  iconExists?: (icon: string) => boolean,
  file = "achievements.json",
): { file: AchievementsFile | null; errors: string[] } {
  const check = new LogicChecker(file, refs);
  if (!isRecord(raw)) return { file: null, errors: [`${file}: must be an object with ${TOP_FIELDS.join(" and ")}`] };
  for (const key of Object.keys(raw)) {
    if (!TOP_FIELDS.includes(key)) check.error("file", `${key} is not a field the game knows (it knows ${TOP_FIELDS.join(", ")})`);
  }

  const list: AchievementSpec[] = [];
  if (!Array.isArray(raw.list)) {
    check.error("list", "must be a list of achievements");
  } else {
    const seen = new Set<string>();
    raw.list.forEach((entry, index) => {
      if (!isRecord(entry)) return check.error(`achievement #${index + 1}`, "is not an object");
      const id = typeof entry.id === "string" ? entry.id : "";
      const where = isId(id) ? `achievement "${id}"` : `achievement #${index + 1}`;
      const mark = check.errors.length;
      if (!isId(id)) check.error(where, `needs an id of lowercase letters, digits and underscores (got ${show(entry.id)})`);
      else if (seen.has(id)) check.error(where, "appears twice");
      else seen.add(id);

      for (const key of Object.keys(entry)) {
        if (!ENTRY_FIELDS.includes(key)) check.error(where, `${key} is not a field the game knows (it knows ${ENTRY_FIELDS.join(", ")})`);
      }
      check.text(where, "name", entry.name);
      check.text(where, "description", entry.description);
      checkIcon(check, where, entry.icon, iconExists);
      check.condition(`${where} done`, entry.done);
      if (entry.hidden !== undefined && typeof entry.hidden !== "boolean") check.error(where, "hidden must be true or false");

      if (check.errors.length === mark) {
        const spec: AchievementSpec = {
          id,
          name: entry.name as Text,
          description: entry.description as Text,
          icon: entry.icon as string,
          done: entry.done as Condition,
          ...(entry.hidden !== undefined ? { hidden: entry.hidden as boolean } : {}),
        };
        list.push(spec);
      }
    });
  }

  let generated: AchievementsFile["generated"];
  if (raw.generated !== undefined) {
    if (!isRecord(raw.generated)) {
      check.error("generated", `must be an object with ${GENERATED_KINDS.join(" and ")}`);
    } else {
      for (const key of Object.keys(raw.generated)) {
        if (!(GENERATED_KINDS as readonly string[]).includes(key)) {
          check.error("generated", `${key} is not a field the game knows (it knows ${GENERATED_KINDS.join(", ")})`);
        }
      }
      const parsedGenerated: NonNullable<AchievementsFile["generated"]> = {};
      for (const kind of GENERATED_KINDS) {
        const spec = raw.generated[kind];
        if (spec === undefined) continue;
        const where = `generated.${kind}`;
        if (!isRecord(spec)) {
          check.error(where, `must be an object with ${GENERATED_FIELDS.join(", ")}`);
          continue;
        }
        const mark = check.errors.length;
        for (const key of Object.keys(spec)) {
          if (!GENERATED_FIELDS.includes(key)) check.error(where, `${key} is not a field the game knows (it knows ${GENERATED_FIELDS.join(", ")})`);
        }
        checkGeneratedText(check, where, "name", spec.name, GENERATED_HOLES[kind]);
        checkGeneratedText(check, where, "description", spec.description, GENERATED_HOLES[kind]);
        checkIcon(check, where, spec.icon, iconExists);
        if (check.errors.length === mark) {
          parsedGenerated[kind] = {
            name: spec.name as Text,
            description: spec.description as Text,
            icon: spec.icon as string,
          };
        }
      }
      generated = parsedGenerated;
    }
  }

  if (check.errors.length > 0) return { file: null, errors: check.errors };
  return { file: { list, ...(generated ? { generated } : {}) }, errors: [] };
}

function fillText(text: Text, values: (lang: Locale) => Record<string, string | number>): Text {
  const out = {} as Text;
  for (const lang of LANGS) out[lang] = fill(text[lang], values(lang));
  return out;
}

const allPostsFound = (postIds: readonly string[]): Condition => ({
  and: postIds.map((id) => ({ flag: postFlag(id) })),
});

const yearOf = (date: string): string | null => /^(\d{4})/.exec(date)?.[1] ?? null;

/**
 * Turns the parsed file and the blog's posts into the full achievement list: hand-written ones first,
 * then categories (biggest first), then years (newest first). Only categories and years with at least
 * two posts get a generated achievement.
 */
export function buildAchievements(
  file: AchievementsFile,
  posts: readonly { id: string; category: string; date: string }[],
  categoryName: (category: string) => Text,
): Achievement[] {
  const result: Achievement[] = file.list.map((spec) => ({
    id: spec.id,
    name: spec.name,
    description: spec.description,
    icon: spec.icon,
    done: spec.done,
    ...(spec.hidden !== undefined ? { hidden: spec.hidden } : {}),
  }));

  const categorySpec = file.generated?.category;
  if (categorySpec) {
    const byCategory = new Map<string, string[]>();
    for (const post of posts) {
      const group = byCategory.get(post.category) ?? [];
      if (!group.includes(post.id)) group.push(post.id);
      byCategory.set(post.category, group);
    }
    const groups = [...byCategory.entries()]
      .filter(([, ids]) => ids.length >= MIN_GENERATED_POSTS)
      .sort(([a, idsA], [b, idsB]) => idsB.length - idsA.length || a.localeCompare(b));
    for (const [category, ids] of groups) {
      const label = categoryName(category);
      const values = (lang: Locale) => ({ category: label[lang], count: ids.length });
      result.push({
        id: `category.${category}`,
        name: fillText(categorySpec.name, values),
        description: fillText(categorySpec.description, values),
        icon: categorySpec.icon,
        done: allPostsFound(ids),
        posts: ids,
      });
    }
  }

  const yearSpec = file.generated?.year;
  if (yearSpec) {
    const byYear = new Map<string, string[]>();
    for (const post of posts) {
      const year = yearOf(post.date);
      if (!year) continue;
      const group = byYear.get(year) ?? [];
      if (!group.includes(post.id)) group.push(post.id);
      byYear.set(year, group);
    }
    const groups = [...byYear.entries()]
      .filter(([, ids]) => ids.length >= MIN_GENERATED_POSTS)
      .sort(([a], [b]) => b.localeCompare(a));
    for (const [year, ids] of groups) {
      const values = () => ({ year, count: ids.length });
      result.push({
        id: `year.${year}`,
        name: fillText(yearSpec.name, values),
        description: fillText(yearSpec.description, values),
        icon: yearSpec.icon,
        done: allPostsFound(ids),
        posts: ids,
      });
    }
  }

  return result;
}

/** The achievements of the game as it was built: the file, and the posts that have a place. */
export const achievementsOf = (file: AchievementsFile | null, catalog: PlaceCatalog): Achievement[] =>
  buildAchievements(
    file ?? { list: [] },
    catalog.places.map(({ post, category, date }) => ({ id: post, category, date })),
    (category) => catalog.categories[category] ?? { en: category, "pt-br": category },
  );

/** The flag that remembers an achievement was earned. */
export const achievementFlag = (id: string) => `achievement.${id}`;

/** True once the achievement's flag is set (stays true even if a generated set grows later). */
export const isEarned = (state: GameState, achievement: Pick<Achievement, "id">) => hasFlag(state, achievementFlag(achievement.id));

/** Achievements whose condition now holds and whose flag is not set yet. */
export const newlyEarned = (list: readonly Achievement[], state: GameState, ctx: ConditionContext = {}): Achievement[] =>
  list.filter((achievement) => !isEarned(state, achievement) && evaluate(achievement.done, state, ctx));

/** How far along a condition that counts something is: `{ counter, atLeast }`, `{ pages, in? }` or `{ item, atLeast }`. Null for the others. */
export function countOf(done: Condition, state: GameState): { have: number; need: number } | null {
  if ("counter" in done) {
    if (done.atLeast === undefined || done.atLeast <= 0 || done.atMost !== undefined || done.equals !== undefined) return null;
    return { have: Math.min(done.atLeast, Math.max(0, getCounter(state, done.counter))), need: done.atLeast };
  }
  if ("pages" in done) {
    if (done.pages <= 0) return null;
    return { have: Math.min(done.pages, pagesIn(state, done.in)), need: done.pages };
  }
  if ("item" in done) {
    if (done.atLeast === undefined || done.atLeast <= 0) return null;
    return { have: Math.min(done.atLeast, itemCount(state, done.item)), need: done.atLeast };
  }
  return null;
}

/**
 * Progress toward an achievement, or null when it is not a countable goal. Generated achievements count
 * their found posts; hand-written ones read `{ counter, atLeast }`, `{ pages, in? }` and `{ item, atLeast }`.
 */
export function progressOf(achievement: Achievement, state: GameState): { have: number; need: number } | null {
  if (achievement.posts && achievement.posts.length > 0) {
    let have = 0;
    for (const id of achievement.posts) {
      if (isPostUnlocked(state, id)) have += 1;
    }
    return { have, need: achievement.posts.length };
  }
  return countOf(achievement.done, state);
}
