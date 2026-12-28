import type { Rng } from "../mapgen/random";
import type { CellRect } from "../mapgen/mask";
import type { Text } from "../text";
import { PUZZLE_KINDS, type PuzzleKind } from "../puzzles";
import { type Riddle, type Section, riddleOf } from "./outline";

// How a post's place is laid out, before anything is painted: which rooms there are, what is in each, how
// they join and where they sit in the map. The road to the champion comes first and the other rooms hang
// off it, so every place can be finished, whatever the post looks like. Pure and repeatable: the same post
// always gives the same plan.

export type RoomKind =
  /** Where the hero arrives. Nobody is there. */
  | "entry"
  /** A section of the post. It holds a scrap of the page. */
  | "section"
  /** A quiet corner off the road with something to pick up: the key of the locked door, or loot. */
  | "nook"
  /** The last room: the champion, and the page. */
  | "champion"
  /** The last room of a shrine: a puzzle, and the page. */
  | "shrine";

/** What stands between the hero and the scrap of a section. */
export type Challenge =
  /** Enemies walk around it. */
  | "guarded"
  /** The room shuts and they come in waves. */
  | "arena"
  /** A puzzle (puzzles.ts). */
  | PuzzleKind
  /** Nothing: a rest between two fights. */
  | "quiet";

export type Room = {
  id: number;
  kind: RoomKind;
  /** The room without its surroundings, in tiles. */
  area: CellRect;
  title: Text | null;
  quote: Text | null;
  challenge: Challenge;
  /** How many enemies, or how many each wave has for an arena. */
  foes: number;
  waves: number;
  /** What an `order` puzzle is solved by. */
  riddle: Riddle | null;
  /** The key of the locked door is here. */
  key: boolean;
  images: number;
};

export const isPuzzle = (challenge: Challenge): challenge is PuzzleKind => (PUZZLE_KINDS as readonly string[]).includes(challenge);

export type Link = { from: number; to: number };

export type Plan = {
  width: number;
  height: number;
  rooms: Room[];
  /** The first links are the road from the entry to the champion, in order; the rest are the ways off it. */
  links: Link[];
  /** The index of the link that is locked until the key is found, or null. */
  locked: number | null;
  /** 1 to 5: how hard it is, from how long the post is. */
  stars: number;
};

export type PlanRules = {
  /** The space each room has, walls or trees included. */
  pitch: { x: number; y: number };
  /** The smallest and biggest room. */
  room: { min: { width: number; height: number }; max: { width: number; height: number } };
  /** The strip around the whole map that is never walked on. */
  border: { x: number; y: number };
};

export const PLAN_RULES: PlanRules = {
  pitch: { x: 27, y: 20 },
  room: { min: { width: 13, height: 9 }, max: { width: 21, height: 14 } },
  border: { x: 9, y: 7 },
};

type Slot = { col: number; row: number };

/** Words to stars: a joke is 1, a 27-minute post is 5. */
export function starsFor(words: number, sections: number): number {
  const steps = [130, 700, 1500, 2600];
  const stars = 1 + steps.filter((step) => words >= step).length;
  return Math.max(1, Math.min(5, sections <= 1 ? Math.min(stars, 2) : stars));
}

const free = (taken: readonly Slot[], slot: Slot) => !taken.some((other) => other.col === slot.col && other.row === slot.row);
const around = ({ col, row }: Slot): Slot[] => [
  { col: col + 1, row },
  { col: col - 1, row },
  { col, row: row - 1 },
  { col, row: row + 1 },
];

/** A walk of `length` slots that never crosses itself, wandering mostly right and up. */
function walk(length: number, rng: Rng): Slot[] {
  const path: Slot[] = [{ col: 0, row: 0 }];
  while (path.length < length) {
    const last = path[path.length - 1];
    const options = around(last)
      .filter((slot) => free(path, slot) && Math.abs(slot.row) <= 1)
      // A slot with no way on would end the walk early.
      .filter((slot) => path.length + 1 === length || around(slot).some((next) => free([...path, slot], next) && Math.abs(next.row) <= 1));
    if (options.length === 0) break;
    path.push(rng.weighted(options, (slot) => (slot.col > last.col ? 3 : slot.col < last.col ? 0.4 : 2)));
  }
  return path;
}

/** Between the smallest and the biggest room, `size` from 0 to 1. */
function roomSize(rules: PlanRules, size: number) {
  const { min, max } = rules.room;
  const at = (from: number, to: number) => Math.round(from + (to - from) * Math.max(0, Math.min(1, size)));
  return { width: at(min.width, max.width), height: at(min.height, max.height) };
}

/**
 * What each section room asks of the hero. Fights and puzzles take turns, every place has at least one puzzle,
 * and the same puzzle does not come back until the others have been.
 */
function challenges(sections: readonly Section[], stars: number, rng: Rng): Challenge[] {
  const out: Challenge[] = [];
  let bag: PuzzleKind[] = [];
  const puzzle = (section: Section): PuzzleKind => {
    // Code is made for the stones: the first section with some gets them.
    if (section.code && !out.includes("order")) return "order";
    const fits = (kind: PuzzleKind) => (kind !== "order" || riddleOf(section) !== null) && kind !== out.findLast(isPuzzle);
    if (!bag.some(fits)) bag = rng.shuffle(PUZZLE_KINDS);
    return bag.splice(Math.max(0, bag.findIndex(fits)), 1)[0];
  };
  // A short place starts with its puzzle, so it is never only a fight.
  const first = sections.length <= 2 || rng.chance(0.4) ? 0 : 1;
  sections.forEach((section, index) => {
    if (index % 2 === first) out.push(puzzle(section));
    // Pictures make a room worth looking at in peace, once.
    else if (section.images > 1 && sections.length >= 5 && !out.includes("quiet") && rng.chance(0.5)) out.push("quiet");
    else out.push(index > 0 && !out.includes("arena") && rng.chance(0.5 + stars / 10) ? "arena" : "guarded");
  });
  return out;
}

/** What a post with no text at all counts as. */
const EMPTY: Section = { title: { en: "", "pt-br": "" }, quote: { en: "", "pt-br": "" }, words: 0, images: 0, code: null };

export function planPlace(sections: readonly Section[], rng: Rng, rules: PlanRules = PLAN_RULES): Plan {
  const words = sections.reduce((sum, section) => sum + section.words, 0);
  const stars = starsFor(words, sections.length);
  // Half of the posts that are one short piece are shrines: a puzzle and the page, and nobody to fight.
  const shrine = sections.length <= 1 && words < 130 && rng.fork("shrine").chance(0.5);
  const inRooms = shrine ? [] : sections;
  const asked = challenges(inRooms, stars, rng.fork("challenges"));

  // The road holds the entry, the champion and a good part of the sections; the rest hang off it.
  const onRoad = inRooms.length <= 2 ? inRooms.length : Math.ceil(inRooms.length * 0.6);
  const slots = walk(onRoad + 2, rng.fork("road"));
  const roadRooms = slots.length;
  const spare = rng.fork("branches");
  const links: Link[] = [];
  for (let index = 1; index < roadRooms; index++) links.push({ from: index - 1, to: index });

  // Rooms off the road: the sections that did not fit on it, then a nook or two.
  const offRoad = inRooms.length - (roadRooms - 2);
  const nooks = shrine ? 0 : stars >= 4 ? 2 : stars >= 2 ? 1 : 0;
  // One link of the longer roads is locked, never the champion's. The key is in the first nook, off a room before it.
  let locked: number | null = nooks > 0 && roadRooms >= 4 ? rng.fork("lock").int(1, roadRooms - 3) : null;
  const branches: { slot: Slot; from: number; nook: boolean }[] = [];
  for (let index = 0; index < offRoad + nooks; index++) {
    const nook = index >= offRoad;
    // Never off the champion's room (its way in is shut), nor off the entry unless nothing else is left.
    const hosts = [...slots.slice(1, roadRooms - 1).map((_, at) => at + 1), ...branches.map((_, at) => roadRooms + at).filter((id) => !branches[id - roadRooms].nook), 0];
    const roadOf = (id: number): number => (id < roadRooms ? id : roadOf(branches[id - roadRooms].from));
    const holdsKey = locked !== null && index === offRoad;
    const options = hosts.filter((host) => !holdsKey || roadOf(host) <= locked!).flatMap((host) => around(slots[host]).filter((slot) => free(slots, slot)).map((slot) => ({ slot, from: host })));
    if (options.length === 0) {
      if (holdsKey) locked = null;
      break;
    }
    const near = options.filter((option) => option.from !== 0 && Math.abs(option.slot.row) <= 2);
    const chosen = spare.pick(near.length > 0 ? near : options);
    slots.push(chosen.slot);
    branches.push({ ...chosen, nook });
    links.push({ from: chosen.from, to: slots.length - 1 });
  }

  // Sections are read in order along the road, and the ones off it come where their turn is.
  const order = [...slots.keys()].filter((id) => id !== 0 && id !== roadRooms - 1 && !branches[id - roadRooms]?.nook);
  const depth = (id: number): number => (id < roadRooms ? id : depth(branches[id - roadRooms].from) + 0.5);
  order.sort((a, b) => depth(a) - depth(b) || a - b);

  const minCol = Math.min(...slots.map((slot) => slot.col));
  const minRow = Math.min(...slots.map((slot) => slot.row));
  const cols = Math.max(...slots.map((slot) => slot.col)) - minCol + 1;
  const rows = Math.max(...slots.map((slot) => slot.row)) - minRow + 1;
  const jitter = rng.fork("jitter");
  const most = Math.max(1, ...inRooms.map((section) => section.words));

  const rooms = slots.map((slot, id): Room => {
    const nook = branches[id - roadRooms]?.nook === true;
    const kind: RoomKind = id === 0 ? "entry" : id === roadRooms - 1 ? (shrine ? "shrine" : "champion") : nook ? "nook" : "section";
    const at = order.indexOf(id);
    const section = kind === "section" ? inRooms[at] : kind === "shrine" ? sections[0] : undefined;
    const challenge = kind === "section" ? asked[at] : kind === "shrine" ? challenges(sections.length > 0 ? sections : [EMPTY], 1, rng.fork("shrine puzzle"))[0] : "quiet";
    const size = roomSize(rules, kind === "champion" ? 0.8 : kind === "shrine" ? 0.4 : kind === "section" ? 0.25 + 0.6 * Math.sqrt((section?.words ?? 0) / most) : 0);
    const { pitch, border } = rules;
    const slack = { x: pitch.x - size.width - 5, y: pitch.y - size.height - 5 };
    const area = {
      x: border.x + (slot.col - minCol) * pitch.x + Math.floor((pitch.x - size.width) / 2) + (slack.x > 1 ? jitter.int(-Math.floor(slack.x / 2), Math.floor(slack.x / 2)) : 0),
      y: border.y + (slot.row - minRow) * pitch.y + Math.floor((pitch.y - size.height) / 2) + (slack.y > 1 ? jitter.int(-Math.floor(slack.y / 2), Math.floor(slack.y / 2)) : 0),
      ...size,
    };
    const later = at / Math.max(1, order.length - 1);
    const foes = challenge === "guarded" ? Math.min(5, 1 + Math.round(stars * 0.5 + later)) : challenge === "arena" ? Math.min(4, 1 + Math.ceil(stars / 2)) : 0;
    return {
      id,
      kind,
      area,
      title: section?.title ?? null,
      quote: section?.quote ?? null,
      challenge,
      foes,
      waves: challenge === "arena" ? (stars >= 4 ? 3 : 2) : 0,
      riddle: challenge === "order" && section ? riddleOf(section) : null,
      key: nook && locked !== null && id === roadRooms + offRoad,
      images: section?.images ?? 0,
    };
  });

  return { width: cols * rules.pitch.x + rules.border.x * 2, height: rows * rules.pitch.y + rules.border.y * 2, rooms, links, locked, stars };
}
