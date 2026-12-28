import type { Effect } from "../dialog/types";
import { LogicChecker } from "../dialog/validate";
import type { EnemyCatalog } from "../enemies";
import type { ItemCatalog } from "../items";
import { ID, Report, isId, isRecord, show } from "../schema";
import { LANGS, type Text, textProblem } from "../text";
import type { Locale } from "../i18n";
import { hashString } from "./hash";

// content/quest-templates.json: the shapes generated quests are cut from, one pool per blog category
// and a "default" pool for the rest. A template is a quest with holes in its words, and goals from a small
// vocabulary. The quest of a post is picked from its category's pool by a hash of the post's slug
// (pickTemplate), so a post always gets the same quest.
//
//   { "defeatCounter": "defeated.{enemy}",
//     "default": [ Template ],
//     "categories": { "coding": [ Template ] } }
//
//   Template  { "id", "title": Text, "description": Text, "objectives": [ Objective ], "reward"?: [ Effect ] }
//   Objective { "type": "page",   "text": Text }                         find the post's page, in the place that grew from it
//             { "type": "talk",   "text": Text }                         go back and talk to the giver
//             { "type": "defeat", "text": Text, "enemy", "count" }       defeat that many of an enemy
//             { "type": "bring",  "text": Text, "item", "count" }        carry that many of an item (handed in)
//
// Holes in any text: {title} (the post's title), {tag} (its first tag), {tags} (all, comma separated), {year}
// (the year it was written) and {minutes} (how long it takes to read). In an objective's text also {count}, and
// {item} (the item's name) for "bring". The reward is the template's own `reward` effects, then the two that make
// a post playable (unlock it, open it in the book), which generate.ts adds to every quest that has a post and
// does not already send the player to find its page.

export type TemplateObjective =
  | { type: "page"; text: Text }
  | { type: "talk"; text: Text }
  | { type: "defeat"; text: Text; enemy: string; count: number }
  | { type: "bring"; text: Text; item: string; count: number };

export type QuestTemplate = {
  id: string;
  title: Text;
  description: Text;
  objectives: TemplateObjective[];
  reward?: Effect[];
};

export type QuestTemplates = {
  /** The counter a defeated enemy raises (enemies.json onDefeat); {enemy} is the enemy's id. */
  defeatCounter: string;
  default: QuestTemplate[];
  categories: Record<string, QuestTemplate[]>;
};

export const OBJECTIVE_TYPES = ["page", "talk", "defeat", "bring"] as const;

/** What a template's text may name, by where the text is. */
const BASE_HOLES = ["title", "tag", "tags", "year", "minutes"];
/** The goals that are only words: nothing to count. */
const isPlain = (type: TemplateObjective["type"]) => type === "page" || type === "talk";
const holesFor = (type: TemplateObjective["type"]) => (type === "bring" ? [...BASE_HOLES, "count", "item"] : type === "defeat" ? [...BASE_HOLES, "count"] : BASE_HOLES);

const FIELDS = ["defeatCounter", "default", "categories"];
const TEMPLATE_FIELDS = ["id", "title", "description", "objectives", "reward"];
const CATEGORY = /^[a-z][a-z0-9-]*$/;

export type TemplateRefs = {
  items: ItemCatalog;
  /** The enemies: a "defeat" goal must name one that raises the counter when it dies. */
  enemies?: EnemyCatalog;
};

/** The counter a goal "defeat <enemy>" reads. */
export const defeatCounterFor = (pattern: string, enemy: string) => pattern.replaceAll("{enemy}", enemy);

/** Every hole ({name}) in a text, in both languages. */
const holesIn = (text: Text) => LANGS.flatMap((lang) => [...text[lang].matchAll(/\{(\w+)\}/g)].map((match) => match[1]));

export function parseTemplates(raw: unknown, refs: TemplateRefs, file = "quest-templates.json"): { templates: QuestTemplates | null; errors: string[] } {
  const report = new Report(file);
  const check = new LogicChecker(file, { items: refs.items });
  // The checker keeps its own list; moving it over after every use keeps the errors in the order of the file.
  const drain = () => report.errors.push(...check.errors.splice(0));
  if (!isRecord(raw)) return { templates: null, errors: [`${file}: must be an object with ${FIELDS.join(", ")}`] };
  for (const key of Object.keys(raw)) if (!FIELDS.includes(key)) report.error("file", `${key} is not a field the game knows (it knows ${FIELDS.join(", ")})`);

  if (typeof raw.defeatCounter !== "string" || !raw.defeatCounter.includes("{enemy}")) {
    report.error("defeatCounter", `must be the name of the counter an enemy raises when it dies, with {enemy} in it, like "defeated.{enemy}" (got ${show(raw.defeatCounter)})`);
  }
  const counter = typeof raw.defeatCounter === "string" ? raw.defeatCounter : "";
  const seen = new Set<string>();

  const parseTemplate = (entry: unknown, pool: string, index: number): QuestTemplate | null => {
    if (!isRecord(entry)) {
      report.error(`${pool} template #${index + 1}`, "is not an object");
      return null;
    }
    const id = typeof entry.id === "string" ? entry.id : "";
    const where = ID.test(id) ? `template "${id}"` : `${pool} template #${index + 1}`;
    const mark = report.errors.length;
    if (!ID.test(id)) report.error(where, `needs an id of lowercase letters, digits and underscores (got ${show(entry.id)})`);
    else if (seen.has(id)) report.error(where, "appears twice (template ids are unique across all pools)");
    else seen.add(id);
    for (const key of Object.keys(entry)) if (!TEMPLATE_FIELDS.includes(key)) report.error(where, `${key} is not a field the game knows (it knows ${TEMPLATE_FIELDS.join(", ")})`);

    const words = (field: string, value: unknown, allowed: string[], at = where) => {
      const problem = textProblem(value);
      if (problem) return report.error(at, `${field} ${problem}`);
      for (const hole of new Set(holesIn(value as Text))) {
        if (!allowed.includes(hole)) report.error(at, `${field} has {${hole}}, which is not a hole here (use ${allowed.map((name) => `{${name}}`).join(", ")})`);
      }
    };
    words("title", entry.title, BASE_HOLES);
    words("description", entry.description, BASE_HOLES);

    if (!Array.isArray(entry.objectives) || entry.objectives.length === 0) report.error(where, "needs objectives: a list with at least one goal (page, talk, defeat or bring)");
    else {
      entry.objectives.forEach((objective, position) => {
        const at = `${where} objective ${position + 1}`;
        if (!isRecord(objective)) return report.error(at, "is not an object");
        const type = objective.type as TemplateObjective["type"];
        if (!(OBJECTIVE_TYPES as readonly unknown[]).includes(type)) return report.error(at, `type must be ${OBJECTIVE_TYPES.join(", ")} (got ${show(objective.type)})`);
        const allowedKeys = isPlain(type) ? ["type", "text"] : type === "defeat" ? ["type", "text", "enemy", "count"] : ["type", "text", "item", "count"];
        for (const key of Object.keys(objective)) if (!allowedKeys.includes(key)) report.error(at, `${key} is not a field of a ${type} goal (it has ${allowedKeys.join(", ")})`);
        words("text", objective.text, holesFor(type), at);
        if (!isPlain(type) && !(typeof objective.count === "number" && Number.isInteger(objective.count) && objective.count > 0)) report.error(at, `count must be a whole number above zero (got ${show(objective.count)})`);
        if (type === "defeat") {
          if (typeof objective.enemy !== "string" || !isId(objective.enemy)) return report.error(at, `enemy must be an id of enemies.json (got ${show(objective.enemy)})`);
          if (refs.enemies) {
            const enemy = Object.hasOwn(refs.enemies, objective.enemy) ? refs.enemies[objective.enemy] : undefined;
            if (!enemy) report.error(at, `unknown enemy ${show(objective.enemy)} (enemies are in content/enemies.json)`);
            else if (counter) {
              const wanted = defeatCounterFor(counter, enemy.id);
              const raises = (enemy.onDefeat ?? []).some((effect) => effect.type === "add_counter" && effect.counter === wanted && effect.amount > 0);
              if (!raises) report.error(at, `defeats ${show(enemy.id)}, but enemies.json enemy "${enemy.id}" does not raise the counter "${wanted}" in onDefeat ({ "type": "add_counter", "counter": "${wanted}", "amount": 1 })`);
            }
          }
        } else if (type === "bring") {
          check.item(at, objective.item);
          drain();
        }
      });
    }

    if (entry.reward !== undefined) {
      if (!Array.isArray(entry.reward)) report.error(where, "reward must be a list of effects");
      else {
        entry.reward.forEach((effect, position) => {
          const at = `${where} reward effect ${position + 1}`;
          check.effect(at, effect);
          drain();
          if (isRecord(effect) && ["complete_quest", "start_quest", "unlock_post", "open_book"].includes(effect.type as string)) {
            report.error(at, `${effect.type} does not belong in a template's reward (the post is unlocked and opened by itself, and a reward cannot start or complete quests)`);
          }
        });
      }
    }
    return report.cleanSince(mark) ? (entry as unknown as QuestTemplate) : null;
  };

  const pool = (name: string, list: unknown): QuestTemplate[] => {
    if (!Array.isArray(list) || list.length === 0) {
      report.error(name, "must be a list with at least one template");
      return [];
    }
    return list.map((entry, index) => parseTemplate(entry, name, index)).filter((entry): entry is QuestTemplate => entry !== null);
  };

  const fallback = pool("default", raw.default);
  const categories: Record<string, QuestTemplate[]> = {};
  if (raw.categories !== undefined) {
    if (!isRecord(raw.categories)) report.error("categories", "must be an object of blog category to a list of templates");
    else {
      for (const [category, list] of Object.entries(raw.categories)) {
        if (!CATEGORY.test(category)) report.error(`category "${category}"`, "is not a blog category name (lowercase letters, digits and hyphens)");
        categories[category] = pool(`category "${category}"`, list);
      }
    }
  }
  return { templates: report.errors.length === 0 ? { defeatCounter: counter, default: fallback, categories } : null, errors: report.errors };
}

/** The template a post gets: from its category's pool (or the default one), chosen by a hash of its slug. */
export function pickTemplate(templates: QuestTemplates, category: string, slug: string): QuestTemplate {
  const pool = Object.hasOwn(templates.categories, category) && templates.categories[category].length > 0 ? templates.categories[category] : templates.default;
  return pool[hashString(slug) % pool.length];
}

/** Fills the {holes} of a template text, per language. A hole with no value stays as it is. */
export function fillText(text: Text, values: (lang: Locale) => Record<string, string | number>): Text {
  const out = {} as Text;
  for (const lang of LANGS) {
    const data = values(lang);
    out[lang] = text[lang].replace(/\{(\w+)\}/g, (hole, name: string) => (name in data ? String(data[name]) : hole));
  }
  return out;
}
