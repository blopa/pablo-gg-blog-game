import { TILE } from "./config";
import type { Vec } from "./input";
import { type Member, type ObjectClassDef, type RefKind, MAP_MEMBERS, OBJECT_CLASS_NAMES, VISIBILITY_MEMBERS, classDef } from "./map-objects";
import { type EffectSlot, LOOPING_EFFECTS } from "./manifest";
import { PUZZLE_KINDS, type PuzzleKind } from "./puzzles";
import { ID, Report, oneOf } from "./schema";
import { SKY_MODES, type SkyMode } from "./sky";
import type { Text } from "./text";
import { type TiledMap, type TiledObject } from "./tiled";

// What the game reads from the objects of a Tiled map. Objects live in object layers (any number, any
// name) and have a class (map-objects.ts lists them all, with their properties). Anything the game does
// not know is refused with the object's name and id, every problem of the map at once, so a typo in Tiled
// fails the build instead of silently doing nothing.

/** When an object is in the game: all that are given must hold. */
export type Visibility = { ifFlag?: string; unlessFlag?: string; condition?: string };

/** A tile object (Insert Tile in Tiled): drawn as that tile, standing on its bottom edge. */
export type TileVisual = { gid: number; width: number; height: number };

type Base = {
  /** The Tiled object id: unique in the map and never reused, so the save keys what was used by it. */
  id: number;
  name: string;
  /** Where it stands: a point's position, the bottom middle of a rectangle or a tile object. */
  x: number;
  y: number;
  when: Visibility;
  tile?: TileVisual;
};

export type Rect = { x: number; y: number; width: number; height: number };

export type EnemySpawn = Base & {
  kind: string;
  respawn: boolean;
  /** The arena it belongs to, and the wave it comes in. */
  arena?: string;
  wave?: number;
  boss?: boolean;
  level?: number;
  title?: Text;
};

export type NpcSpawn = Base & {
  /** The NPC's own name for the game: what quests call it. Unique in the map. */
  npc: string;
  look: string;
  /** The file in content/dialogs, without .json. */
  dialog: string;
  /** A multiply tint as 0xrrggbb, to tell two NPCs of the same look apart. */
  tint?: number;
  prompt: string;
  /** Set only on a giver (or a crier, which is a giver). */
  giver?: boolean;
  crier?: boolean;
  /** How many quests a giver offers at once. */
  slots?: number;
  /** The giver's own region, when it is not the map's. */
  region?: string;
};

/** A place that is drawn: as its tile, with an effect that goes on and on, or both. */
export type MarkerObject = Base & { effect?: EffectSlot };
/** A sign runs `dialog`, or shows `text`. */
export type SignObject = Base & { dialog: string; text?: Text; code?: boolean; prompt: string };
export type QuestBoardObject = Base & { board: string; prompt: string; region?: string };
export type TriggerZone = Base & { rect: Rect; script: string; once: boolean };
export type PickupObject = Base & { item: string; count: number; script?: string };
export type ChestObject = Base & { item?: string; count: number; script?: string; flag?: string; prompt: string };
export type DoorObject = Base & { rect: Rect; map: string; target: string };
/** `rect` is the area it blocks: the rectangle itself, or the tile of a tile object. */
export type GateObject = Base & { rect: Rect; tool: string; flag?: string; script?: string; blocked?: string };
export type DigSpotObject = Base & { tool: string; item?: string; count: number; script?: string; hint: boolean };
/** `title` is the place name the hero is shown on entering (`name` stays the Tiled object's own name). */
export type RegionZone = Base & { rect: Rect; region: string; title: Text };

/** `back`: the way out of a post's place. Otherwise a way in: the nth place of the region, or (0) all of them. */
export type PassageObject = Base & { back: boolean; slot: number; region?: string; prompt: string };
export type ArenaZone = Base & { rect: Rect; script?: string; won?: string };
/** What keeps it shut: a fight, scraps still lying around, or a flag (a key, when `lock`). */
export type BarrierObject = Base & { rect: Rect; arena?: string; scraps?: boolean; flag?: string; lock?: boolean };
export type BreakableObject = Base & { rect: Rect; item?: string; count: number };
export type ScrapObject = Base & { text: Text };
export type StoneObject = Base & { order: number; label?: Text; lit: boolean };
export type BlockObject = Base & { rect: Rect };
export type PlateZone = Base & { rect: Rect };
export type PuzzleZone = Base & { rect: Rect; kind: PuzzleKind; stones: StoneObject[]; blocks: BlockObject[]; plates: PlateZone[] };
export type PageObject = Base & { post: string };

export type MapInfo = { name?: Text; region?: string; post?: string; /** Left out: open. */ sky?: Exclude<SkyMode, "open"> };

export type MapContract = {
  spawn: Vec;
  enemies: EnemySpawn[];
  npcs: NpcSpawn[];
  signs: SignObject[];
  boards: QuestBoardObject[];
  triggers: TriggerZone[];
  pickups: PickupObject[];
  chests: ChestObject[];
  doors: DoorObject[];
  gates: GateObject[];
  digSpots: DigSpotObject[];
  regions: RegionZone[];
  /** The Markers that are drawn: things that are only there to be seen, while their condition holds. */
  markers: MarkerObject[];
  passages: PassageObject[];
  arenas: ArenaZone[];
  barriers: BarrierObject[];
  breakables: BreakableObject[];
  scraps: ScrapObject[];
  /** Each with its own stones, blocks and plates. */
  puzzles: PuzzleZone[];
  pages: PageObject[];
  /** Every named object's position by name, for doors to arrive at. A name used twice is listed once per object. */
  places: { name: string; id: number; x: number; y: number }[];
  info: MapInfo;
};

/** The ids each kind of reference may take. A list that is not given is not checked. */
export type MapRefs = Partial<Record<RefKind, ReadonlySet<string>>>;

/** A giver holds at most this many quests at once: a choice has 5 options at most and one is the way out. */
export const MAX_GIVER_SLOTS = 4;

const objectClass = (object: TiledObject) => object.class || object.type || "";

const describe = (object: TiledObject) => `object "${object.name}" (#${object.id})`;

const COLOR = /^#(?:[0-9a-fA-F]{2})?[0-9a-fA-F]{6}$/;

const REF_NAMES: Record<RefKind, string> = {
  enemy: "an enemy of enemies.json",
  character: "a character of characters.json",
  dialog: "a dialogue of content/dialogs",
  item: "an item of items.json",
  map: "a map of content/maps",
  condition: "a condition of conditions.json",
  prompt: "a prompt_* key of the game strings",
  region: "a blog category",
  sort: "a sort mode",
  tool: "a tool of items.json (an item with a tool property)",
  puzzle: "a kind of puzzle",
  sky: "a kind of sky",
  effect: "an effect that goes on and on",
};

/** The value of every member of `members`, with the defaults filled in, checked; problems go to `fail`. */
function readMembers(
  owner: { properties?: TiledObject["properties"] },
  members: readonly Member[],
  refs: MapRefs,
  fail: (member: Member, message: string) => void,
): Record<string, string | number | boolean> {
  const values: Record<string, string | number | boolean> = {};
  for (const member of members) {
    const found = owner.properties?.find((property) => property.name === member.name);
    const raw = found === undefined ? member.default : found.value;
    let value: string | number | boolean = member.default;
    if (member.type === "bool") {
      if (typeof raw !== "boolean") fail(member, `must be true or false (got ${JSON.stringify(raw)})`);
      else value = raw;
    } else if (member.type === "int" || member.type === "float") {
      if (typeof raw !== "number" || !Number.isFinite(raw) || (member.type === "int" && !Number.isInteger(raw))) fail(member, `must be a ${member.type === "int" ? "whole number" : "number"} (got ${JSON.stringify(raw)})`);
      else value = raw;
    } else if (typeof raw !== "string") {
      fail(member, `must be text (got ${JSON.stringify(raw)})`);
    } else {
      value = raw;
      if (member.type === "color" && raw !== "" && !COLOR.test(raw)) fail(member, `is ${JSON.stringify(raw)}; use #rrggbb`);
      if (member.required && raw === "") fail(member, `is needed${member.ref ? `: ${REF_NAMES[member.ref]}` : ""} (got nothing)`);
      const allowed = member.ref ? refs[member.ref] : undefined;
      if (allowed && raw !== "" && !allowed.has(raw)) fail(member, `must be ${REF_NAMES[member.ref!]}: ${oneOf([...allowed])} (got "${raw}")`);
    }
    values[member.name] = value;
  }
  return values;
}

/** #rrggbb, or Tiled's #aarrggbb for a color property, as 0xrrggbb. */
const tintOf = (color: string) => Number.parseInt(color.slice(-6), 16);

function anchor(object: TiledObject): Vec {
  const width = object.width ?? 0;
  const height = object.height ?? 0;
  if (object.gid !== undefined) return { x: object.x + width / 2, y: object.y };
  if (object.point || (width === 0 && height === 0)) return { x: object.x, y: object.y };
  return { x: object.x + width / 2, y: object.y + height };
}

/** What a map may name that the engine itself decides. */
const OWN_REFS: MapRefs = { puzzle: new Set(PUZZLE_KINDS), sky: new Set(SKY_MODES), effect: new Set(LOOPING_EFFECTS) };

/** Reads the map's own properties (its name, its region, its sky). */
export function readMapInfo(map: Pick<TiledMap, "properties">, refs: MapRefs = {}, report?: Report): MapInfo {
  const values = readMembers(map, MAP_MEMBERS, { ...OWN_REFS, ...refs }, (member, message) => report?.error("map properties", `${member.name} ${message}`));
  const en = values.name_en as string;
  const pt = values["name_pt-br"] as string;
  if ((en === "") !== (pt === "")) report?.error("map properties", "name_en and name_pt-br go together: give both or neither");
  return {
    ...(en && pt ? { name: { en, "pt-br": pt } } : {}),
    ...(values.region ? { region: values.region as string } : {}),
    ...(values.post ? { post: values.post as string } : {}),
    ...(values.sky !== "open" ? { sky: values.sky as "roof" | "none" } : {}),
  };
}

/**
 * Reads every object of `map`. `refs` are the ids the properties may name; `file` decorates the
 * messages. Never throws: problems are in `errors`, and the contract holds whatever could be read.
 */
export function checkMapContract(map: Pick<TiledMap, "layers" | "properties">, refs: MapRefs = {}, file = "map"): { contract: MapContract; errors: string[] } {
  const report = new Report(file);
  let spawn: Vec | null = null;
  const contract: MapContract = {
    spawn: { x: 0, y: 0 },
    enemies: [],
    npcs: [],
    signs: [],
    boards: [],
    triggers: [],
    pickups: [],
    chests: [],
    doors: [],
    gates: [],
    digSpots: [],
    regions: [],
    passages: [],
    arenas: [],
    barriers: [],
    breakables: [],
    scraps: [],
    puzzles: [],
    pages: [],
    places: [],
    markers: [],
    info: {},
  };
  contract.info = readMapInfo(map, refs, report);
  /** The pieces of puzzles, until their puzzles are known. */
  const pieces: { where: string; group: string; add: (puzzle: PuzzleZone) => string | null }[] = [];
  /** What names an arena, checked when all of them are known. */
  const fights: { where: string; arena: string }[] = [];
  refs = { ...OWN_REFS, ...refs };

  for (const layer of map.layers) {
    if (layer.type !== "objectgroup") continue;
    for (const object of layer.objects ?? []) {
      const kind = objectClass(object);
      const def: ObjectClassDef | undefined = classDef(kind);
      const where = describe(object);
      if (!def) {
        report.error(where, `Unknown object class "${kind}"; the game knows ${oneOf(OBJECT_CLASS_NAMES)}`);
        continue;
      }
      const mark = report.errors.length;
      const fail = (member: Member, message: string) => report.error(where, `${kind} property ${member.name} ${message}`);
      const values = readMembers(object, [...def.members, ...VISIBILITY_MEMBERS], refs, fail);
      const known = new Set([...def.members, ...VISIBILITY_MEMBERS].map((member) => member.name));
      for (const property of object.properties ?? []) {
        if (!known.has(property.name)) report.error(where, `${kind} has no property "${property.name}" (it takes ${[...known].join(", ")})`);
      }
      const width = object.width ?? 0;
      const height = object.height ?? 0;
      const isRect = !object.point && object.gid === undefined && !object.ellipse && !object.polygon && !object.polyline && width > 0 && height > 0;
      const isTile = object.gid !== undefined && width > 0 && height > 0;
      if (def.shape === "area" && !isRect) report.error(where, `${kind} must be a rectangle (draw it with the rectangle tool)`);
      if (def.shape === "block" && !isRect && !isTile) report.error(where, `${kind} must be a rectangle or a tile object (draw it with the rectangle tool, or Insert Tile)`);

      const at = anchor(object);
      const when: Visibility = {
        ...(values.if_flag ? { ifFlag: values.if_flag as string } : {}),
        ...(values.unless_flag ? { unlessFlag: values.unless_flag as string } : {}),
        ...(values.condition ? { condition: values.condition as string } : {}),
      };
      const base: Base = {
        id: object.id,
        name: object.name,
        x: at.x,
        y: at.y,
        when,
        ...(object.gid !== undefined ? { tile: { gid: object.gid, width, height } } : {}),
      };
      // A tile object stands on its bottom edge: Tiled's y is that edge, so the box starts a height above it.
      const rect: Rect = { x: object.x, y: object.gid !== undefined ? object.y - height : object.y, width, height };
      if (object.name) contract.places.push({ name: object.name, id: object.id, x: at.x, y: at.y });
      if (!report.cleanSince(mark)) continue;

      const text = (name: string) => values[name] as string;
      const textIn = (name: string): Text | undefined => (text(`${name}_en`) || text(`${name}_pt-br`) ? { en: text(`${name}_en`), "pt-br": text(`${name}_pt-br`) } : undefined);
      /** Both languages of a text, or neither. */
      const paired = (name: string) => {
        if ((text(`${name}_en`) === "") === (text(`${name}_pt-br`) === "")) return true;
        report.error(where, `${kind}: ${name}_en and ${name}_pt-br go together: give both or neither`);
        return false;
      };
      const onGrid = (at: Rect) => {
        if (at.x % TILE === 0 && at.y % TILE === 0 && at.width === TILE && at.height === TILE) return true;
        report.error(where, `${kind} must be one tile, on the tile grid (hold Ctrl in Tiled to snap)`);
        return false;
      };
      const named = () => {
        if (ID.test(object.name)) return true;
        report.error(where, `${kind} needs a name: lowercase letters, digits and underscores, unique in the map`);
        return false;
      };
      switch (kind) {
        case "Spawn":
          if (spawn) report.error(where, `The map has more than one Spawn: ${where} is the second`);
          spawn = { x: at.x, y: at.y };
          break;
        case "Marker":
          if (!object.name) report.error(where, "A Marker needs a name: it is how a Door finds it");
          else if (base.tile || values.effect) contract.markers.push({ ...base, ...(values.effect ? { effect: values.effect as EffectSlot } : {}) });
          break;
        case "EnemySpawn":
          if (!paired("name")) break;
          if ((values.wave as number) < 1 || (values.level as number) < 1 || (values.level as number) > 5) {
            report.error(where, "EnemySpawn property wave must be at least 1, and level 1 to 5");
            break;
          }
          if (text("arena")) fights.push({ where, arena: text("arena") });
          contract.enemies.push({
            ...base,
            kind: text("kind"),
            respawn: values.respawn as boolean,
            ...(text("arena") ? { arena: text("arena"), wave: values.wave as number } : {}),
            ...(values.boss ? { boss: true } : {}),
            ...((values.level as number) > 1 ? { level: values.level as number } : {}),
            ...(textIn("name") ? { title: textIn("name") } : {}),
          });
          break;
        case "Npc": {
          const npc = text("npc");
          if (!ID.test(npc)) {
            report.error(where, `Npc needs an npc property: its id, lowercase letters, digits and underscores (got ${JSON.stringify(npc)})`);
            break;
          }
          if (contract.npcs.some((other) => other.npc === npc)) {
            report.error(where, `Two NPCs are called "${npc}": ${where} is the second`);
            break;
          }
          const giver = (values.giver as boolean) || (values.crier as boolean);
          const slots = values.slots as number;
          if (giver && (slots < 1 || slots > MAX_GIVER_SLOTS)) {
            report.error(where, `Npc property slots must be 1 to ${MAX_GIVER_SLOTS} (got ${slots})`);
            break;
          }
          // A giver's own dialogue is only its idle lines, so it may have none: the template's are used.
          const dialog = text("dialog") || (giver ? "" : npc);
          if (dialog && refs.dialog && !refs.dialog.has(dialog)) {
            report.error(where, `NPC "${npc}" talks with dialogue "${dialog}", but there is no dialogs/${dialog}.json`);
            break;
          }
          const tint = text("tint");
          const region = text("region");
          contract.npcs.push({
            ...base,
            npc,
            look: text("look"),
            dialog,
            prompt: text("prompt"),
            ...(tint ? { tint: tintOf(tint) } : {}),
            ...(giver ? { giver: true, crier: values.crier as boolean, slots, ...(region ? { region } : {}) } : {}),
          });
          break;
        }
        case "QuestBoard": {
          const board = text("board");
          if (!ID.test(board)) {
            report.error(where, `QuestBoard needs a board property: its id, lowercase letters, digits and underscores (got ${JSON.stringify(board)})`);
            break;
          }
          if (contract.boards.some((other) => other.board === board)) {
            report.error(where, `Two boards are called "${board}": ${where} is the second`);
            break;
          }
          contract.boards.push({ ...base, board, prompt: text("prompt"), ...(text("region") ? { region: text("region") } : {}) });
          break;
        }
        case "Sign":
          if (!paired("text")) break;
          if (!text("dialog") && !text("text_en")) report.error(where, "Sign property dialog is needed: a dialogue of content/dialogs, or a text_en and text_pt-br to show instead (got nothing)");
          else if (text("dialog") && text("text_en")) report.error(where, "A Sign has a dialog or a text, not both");
          else contract.signs.push({ ...base, dialog: text("dialog"), prompt: text("prompt"), ...(textIn("text") ? { text: textIn("text"), code: values.code as boolean } : {}) });
          break;
        case "Trigger":
          contract.triggers.push({ ...base, rect, script: text("script"), once: values.once as boolean });
          break;
        case "Pickup":
          if ((values.count as number) < 1) report.error(where, "Pickup property count must be at least 1");
          else contract.pickups.push({ ...base, item: text("item"), count: values.count as number, ...(text("script") ? { script: text("script") } : {}) });
          break;
        case "Chest":
          if ((values.count as number) < 1) report.error(where, "Chest property count must be at least 1");
          else if (!text("item") && !text("script") && !text("flag")) report.error(where, "A Chest needs an item, a script, a flag, or more than one of them");
          else {
            contract.chests.push({
              ...base,
              count: values.count as number,
              prompt: text("prompt"),
              ...(text("item") ? { item: text("item") } : {}),
              ...(text("script") ? { script: text("script") } : {}),
              ...(text("flag") ? { flag: text("flag") } : {}),
            });
          }
          break;
        case "Passage": {
          const to = text("to");
          if (to !== "" && to !== "@back") report.error(where, `Passage property to must be "@back" or empty (got ${JSON.stringify(to)})`);
          else if ((values.slot as number) < 0) report.error(where, "Passage property slot must be 0 or more");
          else if (!to && !text("region") && !contract.info.region) report.error(where, "A Passage needs a region, or a map that has one");
          else contract.passages.push({ ...base, back: to === "@back", slot: values.slot as number, prompt: text("prompt"), ...(text("region") ? { region: text("region") } : {}) });
          break;
        }
        case "Arena":
          if (!named()) break;
          if (contract.arenas.some((other) => other.name === object.name)) report.error(where, `Two arenas are called "${object.name}": ${where} is the second`);
          else contract.arenas.push({ ...base, rect, ...(text("script") ? { script: text("script") } : {}), ...(text("won") ? { won: text("won") } : {}) });
          break;
        case "Barrier": {
          const given = [text("arena") !== "", values.scraps as boolean, text("flag") !== ""].filter(Boolean).length;
          if (given !== 1) {
            report.error(where, `A Barrier needs exactly one of arena, scraps and flag (it has ${given})`);
            break;
          }
          if (values.lock && !text("flag")) {
            report.error(where, "Barrier property lock goes with flag: the key that opens it");
            break;
          }
          if (text("arena")) fights.push({ where, arena: text("arena") });
          contract.barriers.push({ ...base, rect, ...(text("arena") ? { arena: text("arena") } : {}), ...(values.scraps ? { scraps: true } : {}), ...(text("flag") ? { flag: text("flag"), lock: values.lock as boolean } : {}) });
          break;
        }
        case "Breakable":
          if ((values.count as number) < 1) report.error(where, "Breakable property count must be at least 1");
          else contract.breakables.push({ ...base, rect, count: values.count as number, ...(text("item") ? { item: text("item") } : {}) });
          break;
        case "Scrap":
          contract.scraps.push({ ...base, text: textIn("text")! });
          break;
        case "Puzzle":
          if (!named()) break;
          if (contract.puzzles.some((other) => other.name === object.name)) report.error(where, `Two puzzles are called "${object.name}": ${where} is the second`);
          else contract.puzzles.push({ ...base, rect, kind: text("kind") as PuzzleKind, stones: [], blocks: [], plates: [] });
          break;
        case "Stone": {
          if (!paired("label")) break;
          const stone: StoneObject = { ...base, order: values.order as number, lit: values.lit as boolean, ...(textIn("label") ? { label: textIn("label") } : {}) };
          pieces.push({ where, group: text("group"), add: (puzzle) => (puzzle.kind === "blocks" ? "a blocks puzzle has no stones" : (puzzle.stones.push(stone), null)) });
          break;
        }
        case "Block":
          if (onGrid(rect)) pieces.push({ where, group: text("group"), add: (puzzle) => (puzzle.kind !== "blocks" ? `a ${puzzle.kind} puzzle has no blocks` : (puzzle.blocks.push({ ...base, rect }), null)) });
          break;
        case "Plate":
          if (onGrid(rect)) pieces.push({ where, group: text("group"), add: (puzzle) => (puzzle.kind !== "blocks" ? `a ${puzzle.kind} puzzle has no plates` : (puzzle.plates.push({ ...base, rect }), null)) });
          break;
        case "Page": {
          const post = text("post") || contract.info.post;
          if (!post) report.error(where, "Page property post is needed: <category>/<slug> of a post (this map has no post of its own)");
          else contract.pages.push({ ...base, post });
          break;
        }
        case "Door":
          contract.doors.push({ ...base, rect, map: text("map"), target: text("target") });
          break;
        case "Gate":
          contract.gates.push({
            ...base,
            rect,
            tool: text("tool"),
            ...(text("flag") ? { flag: text("flag") } : {}),
            ...(text("script") ? { script: text("script") } : {}),
            ...(text("blocked") ? { blocked: text("blocked") } : {}),
          });
          break;
        case "DigSpot":
          if ((values.count as number) < 1) report.error(where, "DigSpot property count must be at least 1");
          else if (!text("item") && !text("script")) report.error(where, "A DigSpot needs an item, a script, or both");
          else {
            contract.digSpots.push({
              ...base,
              tool: text("tool"),
              count: values.count as number,
              hint: values.hint as boolean,
              ...(text("item") ? { item: text("item") } : {}),
              ...(text("script") ? { script: text("script") } : {}),
            });
          }
          break;
        case "Region":
          contract.regions.push({ ...base, rect, region: text("region"), title: { en: text("name_en"), "pt-br": text("name_pt-br") } });
          break;
      }
    }
  }

  for (const { where, arena } of fights) if (!contract.arenas.some((other) => other.name === arena)) report.error(where, `there is no Arena called "${arena}" in this map`);
  for (const arena of contract.arenas) if (!contract.enemies.some((enemy) => enemy.arena === arena.name)) report.error(`object "${arena.name}" (#${arena.id})`, "An Arena needs at least one EnemySpawn with its name as their arena");
  for (const { where, group, add } of pieces) {
    const puzzle = contract.puzzles.find((other) => other.name === group);
    const problem = puzzle ? add(puzzle) : `there is no Puzzle called "${group}" in this map`;
    if (problem) report.error(where, problem);
  }
  for (const puzzle of contract.puzzles) {
    const problem = puzzle.kind === "blocks" ? (puzzle.plates.length === 0 || puzzle.blocks.length < puzzle.plates.length ? "needs plates, and a block for each" : null) : puzzle.stones.length < 2 ? "needs at least two Stones" : null;
    if (problem) report.error(`object "${puzzle.name}" (#${puzzle.id})`, `This ${puzzle.kind} puzzle ${problem}`);
    puzzle.stones.sort((a, b) => a.order - b.order);
  }
  if (contract.barriers.some((barrier) => barrier.scraps) && contract.scraps.length === 0) report.error("map", "A Barrier waits for the scraps, but the map has no Scrap");

  if (!spawn) report.error("map", "The map has no Spawn object: place a point of class Spawn where the hero starts");
  else contract.spawn = spawn;
  return { contract, errors: report.errors };
}

/** Reads the objects of a map the build already checked; throws every problem at once if it was not. */
export function readMapContract(map: Pick<TiledMap, "layers" | "properties">, refs: MapRefs = {}, file = "map"): MapContract {
  const { contract, errors } = checkMapContract(map, refs, file);
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return contract;
}

/** Where a door's `target` is in `contract`, or why it cannot be found. */
export function findPlace(contract: Pick<MapContract, "places">, name: string): { x: number; y: number } | string {
  const found = contract.places.filter((place) => place.name === name);
  if (found.length === 0) return `has no object named "${name}"`;
  if (found.length > 1) return `has ${found.length} objects named "${name}" (#${found.map((place) => place.id).join(", #")}): a door target must be unique`;
  return { x: found[0].x, y: found[0].y };
}
