import type { Nodes, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";
import type { Locale } from "../i18n";
import type { Text } from "../text";

// What a post looks like from above: its sections, what each one is called and says first, and how long it
// is. A post's place in the game is laid out from this (plan.ts), one room per section. Build only: the
// browser never parses a post to make a map.

/** A piece of code (or a sentence) as a stone tablet shows it, and words of it in the order it uses them. */
export type CodeSample = { lines: string[]; words: string[] };
export type Riddle = Record<Locale, CodeSample>;

export type RawSection = {
  title: string;
  /** The first thing it says, cut short. Empty when the section has no text. */
  quote: string;
  words: number;
  images: number;
  code: CodeSample | null;
};

export type Section = Omit<RawSection, "title" | "quote"> & { title: Text; quote: Text };

/** A place has at most this many rooms made from sections; longer posts have neighbours merged. */
export const MAX_SECTIONS = 6;
const TITLE_LENGTH = 44;
const QUOTE_LENGTH = 170;
/** A post without headings is cut in pieces of about this many words. */
const PIECE_WORDS = 230;

const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

/** The words of a node, without the pictures' descriptions, bare links, or the blog's ==marks==. */
function plain(node: Nodes): string {
  if (node.type === "code" || node.type === "html") return "";
  return toString(node, { includeImageAlt: false, includeHtml: false })
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function countImages(node: Nodes): number {
  if (node.type === "image") return 1;
  return "children" in node ? (node.children as Nodes[]).reduce((sum, child) => sum + countImages(child), 0) : 0;
}

/** `text` cut to `length` at the end of a word, with an ellipsis when something was left out. */
export function cut(text: string, length: number): string {
  if (text.length <= length) return text;
  const short = text.slice(0, length);
  const space = short.lastIndexOf(" ");
  return `${(space > length / 2 ? short.slice(0, space) : short).replace(/[\s.,;:!?(-]+$/, "")}…`;
}

/** The first sentence, or as much of the text as fits. More sentences are added while there is room. */
function firstWords(text: string, length: number): string {
  let taken = "";
  for (const sentence of text.match(/\S.*?(?:[.!?]+["')\]]*(?=\s|$)|$)\s*/g) ?? []) {
    if ((taken + sentence).trimEnd().length > length) break;
    taken += sentence;
  }
  return taken.trim() || cut(text, length);
}

const CODE_LINES = 4;
const CODE_WIDTH = 44;

/** The first lines of a code block, and three or four words of them, in the order they first appear. */
export function codeSample(source: string): CodeSample | null {
  const all = source.split("\n").filter((line) => line.trim() !== "" && !/^\s*(\/\/|#|\/\*|\*|<!--)/.test(line));
  const indent = Math.min(...all.slice(0, CODE_LINES).map((line) => line.length - line.trimStart().length));
  const lines = all.slice(0, CODE_LINES).map((line) => cut(line.slice(indent).trimEnd(), CODE_WIDTH));
  const words: string[] = [];
  for (const word of lines.join("\n").match(/[A-Za-z_$][\w$]*/g) ?? []) {
    if (word.length < 3 || word.length > 11 || words.includes(word)) continue;
    // Two stones must not read alike.
    if (words.some((other) => other.toLowerCase() === word.toLowerCase())) continue;
    words.push(word);
    if (words.length === 4) break;
  }
  return words.length >= 3 ? { lines, words } : null;
}

/** Up to `count` long enough words of a sentence, spread over it, in the order it says them. */
export function sentenceSample(text: string, count = 4): CodeSample | null {
  const line = cut(text, 110);
  const found: string[] = [];
  for (const word of line.match(/\p{L}[\p{L}\p{N}'-]*/gu) ?? []) {
    // The last word may be a cut one.
    if (word.length < 4 || word.length > 11 || found.some((other) => other.toLowerCase() === word.toLowerCase())) continue;
    found.push(word);
  }
  if (found.length < 3) return null;
  const size = Math.min(count, found.length);
  return { lines: [line], words: Array.from({ length: size }, (_, index) => found[Math.floor((index * found.length) / size)]) };
}

/** What the stones of a section are pressed by: its code, or its first sentence in both languages. */
export function riddleOf(section: Pick<Section, "code" | "quote">): Riddle | null {
  if (section.code) return { en: section.code, "pt-br": section.code };
  const en = sentenceSample(section.quote.en);
  const pt = sentenceSample(section.quote["pt-br"]);
  if (!en || !pt) return null;
  const size = Math.min(en.words.length, pt.words.length);
  return { en: { ...en, words: en.words.slice(0, size) }, "pt-br": { ...pt, words: pt.words.slice(0, size) } };
}

function sectionOf(nodes: readonly RootContent[], heading: string | null): RawSection {
  const text = nodes.map((node) => plain(node)).filter(Boolean).join(" ");
  const code = nodes.find((node) => node.type === "code");
  const title = heading ?? cut(firstWords(text, TITLE_LENGTH), TITLE_LENGTH);
  return {
    title: cut(title, TITLE_LENGTH),
    quote: firstWords(text, QUOTE_LENGTH),
    words: nodes.reduce((sum, node) => sum + (node.type === "code" ? countWords(node.value) / 2 : countWords(plain(node))), 0),
    images: nodes.reduce((sum, node) => sum + countImages(node), 0),
    code: code?.type === "code" ? codeSample(code.value) : null,
  };
}

/**
 * The sections of a post as it is written: by its headings (the biggest kind it uses), with what comes
 * before the first one as a section of its own, or in pieces of a few paragraphs when it has none.
 */
export function rawSections(markdown: string): RawSection[] {
  const nodes = fromMarkdown(markdown).children.filter((node) => node.type !== "html" && node.type !== "definition" && node.type !== "thematicBreak");
  const depths = nodes.flatMap((node) => (node.type === "heading" && plain(node) ? [node.depth] : []));
  const parts: { heading: string | null; nodes: RootContent[] }[] = [{ heading: null, nodes: [] }];
  if (depths.length >= 1) {
    const depth = Math.min(...depths);
    for (const node of nodes) {
      if (node.type === "heading" && node.depth === depth && plain(node)) parts.push({ heading: plain(node), nodes: [] });
      else parts[parts.length - 1].nodes.push(node);
    }
  } else {
    let words = 0;
    for (const node of nodes) {
      // A piece of code stays with the text that introduces it.
      if (words >= PIECE_WORDS && node.type !== "code") {
        parts.push({ heading: null, nodes: [] });
        words = 0;
      }
      parts[parts.length - 1].nodes.push(node);
      words += countWords(plain(node));
    }
  }
  const sections = parts.filter((part) => part.heading !== null || part.nodes.some((node) => plain(node) || countImages(node) > 0 || node.type === "code")).map((part) => sectionOf(part.nodes, part.heading));
  // A last piece of a few words belongs to the one before it.
  const last = sections[sections.length - 1];
  if (depths.length === 0 && sections.length > 1 && last.words < PIECE_WORDS / 3) {
    const before = sections[sections.length - 2];
    sections.splice(-2, 2, { ...before, words: before.words + last.words, images: before.images + last.images, code: before.code ?? last.code });
  }
  return sections;
}

/** Joins neighbours, the shortest pair first, until there are at most `max`: the first and last raw section of each. */
function group(sections: readonly RawSection[], max: number): { from: number; to: number }[] {
  const groups = sections.map((_, index) => ({ from: index, to: index }));
  const words = (entry: { from: number; to: number }) => sections.slice(entry.from, entry.to + 1).reduce((sum, section) => sum + section.words, 0);
  while (groups.length > max) {
    let best = 0;
    for (let index = 1; index < groups.length - 1; index++) if (words(groups[index]) + words(groups[index + 1]) < words(groups[best]) + words(groups[best + 1])) best = index;
    groups.splice(best, 2, { from: groups[best].from, to: groups[best + 1].to });
  }
  return groups;
}

const longest = (sections: readonly RawSection[]) => sections.reduce((best, section) => (section.words > best.words ? section : best));

/**
 * The sections of a post in both languages, at most `max`. The English version decides how many there are.
 * The translation is matched by position: the same headings in the same order, or, when it was cut in a
 * different number of sections, the one that sits at the same point of the text. Without one, the English
 * words stand in.
 */
export function outlinePost(english: string, portuguese: string | null, max = MAX_SECTIONS): Section[] {
  const raw = rawSections(english);
  const other = portuguese === null ? [] : rawSections(portuguese);
  return group(raw, max).map(({ from, to }) => {
    const mine = raw.slice(from, to + 1);
    const lead = longest(mine);
    const at = raw.indexOf(lead);
    const match = other.length === 0 ? lead : other.length === raw.length ? other[at] : other[Math.min(other.length - 1, Math.floor((at / raw.length) * other.length))];
    return {
      title: { en: lead.title, "pt-br": match.title || lead.title },
      quote: { en: lead.quote, "pt-br": match.quote || lead.quote },
      words: Math.round(mine.reduce((sum, section) => sum + section.words, 0)),
      images: mine.reduce((sum, section) => sum + section.images, 0),
      code: mine.find((section) => section.code)?.code ?? null,
    };
  });
}
