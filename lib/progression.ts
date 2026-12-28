import type { Rect } from "./combat";
import { TILE } from "./config";
import type { Effect } from "./dialog/types";
import type { Dialog } from "./dialog/types";
import type { EnemyCatalog } from "./enemies";
import { type ItemCatalog, toolItems } from "./items";
import { type MapContract, findPlace } from "./map-contract";
import type { QuestCatalog } from "./quests";

// Can the player get everywhere? The build walks the maps from the start the way the player would, with
// the gates closed until he has the tool that opens them, and checks that every tool he needs is a tool he
// can get. What it looks at, and what it cannot know:
//
//  1. A cell of a map is walkable when nothing blocks it (the collision grid) and no closed gate stands on
//     it. Cells join up and down and sideways. Doors join a map to the place they lead to.
//  2. Things that give items sit at a position: a Chest, a Pickup, an Npc (what its dialogue gives, and the
//     rewards of the quests it offers), a Sign, a Trigger, a QuestBoard (the rewards of the quests of its
//     region), an EnemySpawn (its drops and what defeating it does), and a Gate or a DigSpot (their
//     script, but only once the tool that opens them is in hand). A source counts as reachable when a
//     walkable cell lies within two tiles of it.
//  3. Starting with no tool, the build collects every tool item the reachable sources give, opens the gates
//     those tools open, and repeats until nothing changes.
//
// A gate or a dig spot whose tool kind is never collected is a softlock. It cannot see what a script does
// beyond its effects (a condition that is never true), nor a way round a gate through a hole in the collision.

/** What the analysis needs to know about a map. */
export type WalkMap = { id: string; file: string; width: number; height: number; blocked: readonly boolean[]; contract: MapContract };

export type ProgressionInput = {
  maps: readonly WalkMap[];
  startMap: string;
  items: ItemCatalog;
  enemies: EnemyCatalog;
  dialogs: readonly Dialog[];
  quests: QuestCatalog;
};

export type ProgressionResult = {
  warnings: string[];
  /** The kinds of tool collected, in the rounds they were collected: the first round needs no tool. */
  rounds: string[][];
  /** Every kind that can be had by walking the game. */
  obtained: Set<string>;
};

const cellOf = (value: number) => Math.floor(value / TILE);

/** The cells (as indexes) reachable from `seeds` in a map, walking up, down and sideways around what blocks. */
export function reachableCells(map: Pick<WalkMap, "width" | "height" | "blocked">, seeds: readonly number[], closed: readonly Rect[] = []): Set<number> {
  const shut = new Set<number>();
  for (const rect of closed) {
    for (let row = cellOf(rect.y); row <= cellOf(rect.y + rect.height - 0.01); row++) {
      for (let col = cellOf(rect.x); col <= cellOf(rect.x + rect.width - 0.01); col++) shut.add(row * map.width + col);
    }
  }
  const open = (index: number) => !map.blocked[index] && !shut.has(index);
  const seen = new Set<number>();
  const queue: number[] = [];
  for (const seed of seeds) {
    if (!open(seed) || seen.has(seed)) continue;
    seen.add(seed);
    queue.push(seed);
  }
  while (queue.length > 0) {
    const index = queue.pop()!;
    const col = index % map.width;
    const row = Math.floor(index / map.width);
    const around: [number, number][] = [[col - 1, row], [col + 1, row], [col, row - 1], [col, row + 1]];
    for (const [c, r] of around) {
      if (c < 0 || r < 0 || c >= map.width || r >= map.height) continue;
      const next = r * map.width + c;
      if (seen.has(next) || !open(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

/** The cell index of a point, or -1 outside the map. */
export const cellIndex = (map: Pick<WalkMap, "width" | "height">, x: number, y: number) => {
  const col = cellOf(x);
  const row = cellOf(y);
  return col < 0 || row < 0 || col >= map.width || row >= map.height ? -1 : row * map.width + col;
};

/** Every effect in a dialogue's nodes. */
export const dialogEffects = (dialog: Dialog): Effect[] => Object.values(dialog.nodes).flatMap((node) => (node.type === "effect" ? node.effects : []));

type Source = { label: string; rect: Rect; items: Set<string>; needs?: string; map: string };

const around = (x: number, y: number, size = TILE): Rect => ({ x: x - size, y: y - size, width: size * 2, height: size * 2 });

/** Whether a rectangle has a reached cell in it. */
function touches(map: Pick<WalkMap, "width" | "height">, cells: ReadonlySet<number>, rect: Rect): boolean {
  for (let row = cellOf(rect.y); row <= cellOf(rect.y + rect.height); row++) {
    for (let col = cellOf(rect.x); col <= cellOf(rect.x + rect.width); col++) {
      if (col >= 0 && row >= 0 && col < map.width && row < map.height && cells.has(row * map.width + col)) return true;
    }
  }
  return false;
}

/** The cells the hero can stand on in every map he can get to, going through the doors, with the gates whose tool he `has` open. */
export function walkMaps(maps: readonly WalkMap[], startMap: string, has: (tool: string) => boolean): Map<string, Set<number>> {
  const byId = new Map(maps.map((map) => [map.id, map]));
  const reached = new Map<string, Set<number>>();
  const start = byId.get(startMap);
  if (!start) return reached;
  const seeds = new Map<string, Set<number>>([[start.id, new Set([cellIndex(start, start.contract.spawn.x, start.contract.spawn.y)])]]);
  const pending = [start.id];
  while (pending.length > 0) {
    const id = pending.pop()!;
    const map = byId.get(id)!;
    const closed = map.contract.gates.filter((gate) => !has(gate.tool)).map((gate) => gate.rect);
    const cells = reachableCells(map, [...(seeds.get(id) ?? [])], closed);
    if ((reached.get(id)?.size ?? -1) === cells.size) continue;
    reached.set(id, cells);
    for (const door of map.contract.doors) {
      const target = byId.get(door.map);
      const place = target && findPlace(target.contract, door.target);
      if (!target || !place || typeof place === "string" || !touches(map, cells, door.rect)) continue;
      const entry = cellIndex(target, place.x, place.y);
      const known = seeds.get(target.id) ?? new Set<number>();
      if (entry >= 0 && !known.has(entry)) {
        seeds.set(target.id, known.add(entry));
        pending.push(target.id);
      }
    }
  }
  return reached;
}

/**
 * What the player can see but never get to: everything in the maps that is worth walking to and that no
 * walkable cell comes near, with every gate and every barrier open. A map no door leads to is one line, and so
 * is a door that would leave him inside a wall.
 */
export function strandedObjects(maps: readonly WalkMap[], startMap: string): string[] {
  const reached = walkMaps(maps, startMap, () => true);
  const byId = new Map(maps.map((map) => [map.id, map]));
  const walls = maps.flatMap((map) =>
    map.contract.doors.flatMap((door) => {
      const target = byId.get(door.map);
      const place = target && findPlace(target.contract, door.target);
      if (!target || !place || typeof place === "string" || !target.blocked[cellIndex(target, place.x, place.y)]) return [];
      return [`${map.file}: object "${door.name}" (#${door.id}): the hero would arrive inside something solid, at "${door.target}" in ${target.file}`];
    }),
  );
  const far = maps.flatMap((map) => {
    const cells = reached.get(map.id);
    if (!cells) return [`${map.file}: no door leads here from "${startMap}"`];
    const { contract } = map;
    const kinds: [string, readonly { name: string; id: number; x: number; y: number }[]][] = [
      ["Npc", contract.npcs],
      ["Sign", contract.signs],
      ["QuestBoard", contract.boards],
      ["Pickup", contract.pickups],
      ["Chest", contract.chests],
      ["DigSpot", contract.digSpots],
      ["Passage", contract.passages],
      ["EnemySpawn", contract.enemies],
      ["Stone", contract.puzzles.flatMap((puzzle) => [...puzzle.stones, ...puzzle.blocks])],
    ];
    const things = kinds.flatMap(([kind, objects]) => objects.filter((object) => !touches(map, cells, around(object.x, object.y - 1, TILE))).map(({ name, id, x, y }) => ({ kind, name, id, x, y })));
    const shut = contract.doors.filter((door) => !touches(map, cells, door.rect)).map((door) => ({ ...door, kind: "Door" }));
    return [...things, ...shut].map((object) => `${map.file}: object "${object.name}" (#${object.id}): the player cannot get to this ${object.kind} at ${cellOf(object.x)},${cellOf(object.y)}, not even with every gate open`);
  });
  return [...walls, ...far];
}

export function analyzeTools(input: ProgressionInput): ProgressionResult {
  const warnings: string[] = [];
  const toolOf = new Map(toolItems(input.items).map((item) => [item.id, item.tool!]));
  const dialogs = new Map(input.dialogs.map((dialog) => [dialog.id, dialog]));

  /** The items effects hand out; starting or completing a quest hands out its reward too. */
  const itemsGiven = (effects: readonly Effect[], seen = new Set<string>()): Set<string> => {
    const given = new Set<string>();
    for (const effect of effects) {
      if (effect.type === "give_item") given.add(effect.item);
      if ((effect.type === "start_quest" || effect.type === "complete_quest") && !seen.has(effect.quest)) {
        seen.add(effect.quest);
        for (const item of itemsGiven(input.quests[effect.quest]?.reward ?? [], seen)) given.add(item);
      }
    }
    return given;
  };
  const dialogItems = (id: string | undefined) => (id && dialogs.has(id) ? itemsGiven(dialogEffects(dialogs.get(id)!)) : new Set<string>());
  const union = (...sets: Set<string>[]) => new Set(sets.flatMap((set) => [...set]));

  const sources: Source[] = [];
  for (const map of input.maps) {
    const { contract } = map;
    const add = (label: string, rect: Rect, items: Set<string>, needs?: string) => items.size > 0 && sources.push({ label, rect, items, needs, map: map.id });
    for (const chest of contract.chests) add(`Chest #${chest.id}`, around(chest.x, chest.y), union(new Set(chest.item ? [chest.item] : []), dialogItems(chest.script)));
    for (const pickup of contract.pickups) add(`Pickup #${pickup.id}`, around(pickup.x, pickup.y), union(new Set([pickup.item]), dialogItems(pickup.script)));
    for (const dig of contract.digSpots) add(`DigSpot #${dig.id}`, around(dig.x, dig.y), union(new Set(dig.item ? [dig.item] : []), dialogItems(dig.script)), dig.tool);
    for (const gate of contract.gates) add(`Gate #${gate.id}`, around(gate.x, gate.y - gate.rect.height / 2, TILE * 2), dialogItems(gate.script), gate.tool);
    for (const sign of contract.signs) add(`Sign #${sign.id}`, around(sign.x, sign.y), dialogItems(sign.dialog));
    for (const trigger of contract.triggers) add(`Trigger #${trigger.id}`, trigger.rect, dialogItems(trigger.script));
    for (const npc of contract.npcs) {
      const offered = Object.values(input.quests).filter((quest) => quest.giver === npc.npc);
      add(`Npc "${npc.npc}"`, around(npc.x, npc.y, TILE * 2), union(dialogItems(npc.dialog || npc.npc), ...offered.map((quest) => itemsGiven(quest.reward ?? []))));
    }
    for (const board of contract.boards) {
      const region = board.region ?? contract.info.region;
      const offered = Object.values(input.quests).filter((quest) => !quest.giver && (quest.region ?? quest.post?.split("/")[0]) === region);
      add(`QuestBoard "${board.board}"`, around(board.x, board.y, TILE * 2), union(...offered.map((quest) => itemsGiven(quest.reward ?? []))));
    }
    for (const spawn of contract.enemies) {
      const enemy = input.enemies[spawn.kind];
      if (!enemy) continue;
      const drops = new Set((enemy.drops ?? []).filter((drop) => (drop.chance ?? 1) > 0).map((drop) => drop.item));
      add(`EnemySpawn #${spawn.id}`, around(spawn.x, spawn.y, TILE * 3), union(drops, itemsGiven(enemy.onDefeat ?? [])));
    }
  }

  // Every kind of tool some item provides, and whether anything gives out one of its items.
  const kinds = [...new Set([...toolOf.values()])];
  const given = (kind: string) => sources.some((source) => [...source.items].some((item) => toolOf.get(item) === kind));
  for (const kind of kinds) {
    if (given(kind)) continue;
    const providers = [...toolOf].filter(([, tool]) => tool === kind).map(([id]) => id);
    warnings.push(`items.json: tool "${kind}" (item ${providers.map((id) => `"${id}"`).join(", ")}) is never given out: no dialogue, chest, pickup, dig spot, drop or quest reward gives it`);
  }

  // Walk the maps from the start, collecting tools until nothing new is found.
  const byId = new Map(input.maps.map((map) => [map.id, map]));
  const obtained = new Set<string>();
  const rounds: string[][] = [];
  for (;;) {
    const reached = walkMaps(input.maps, input.startMap, (tool) => obtained.has(tool));
    const found: string[] = [];
    for (const source of sources) {
      if (source.needs && !obtained.has(source.needs)) continue;
      const map = byId.get(source.map)!;
      const cells = reached.get(source.map);
      if (!cells || !touches(map, cells, source.rect)) continue;
      for (const item of source.items) {
        const kind = toolOf.get(item);
        if (kind && !obtained.has(kind) && !found.includes(kind)) found.push(kind);
      }
    }
    if (found.length === 0) break;
    for (const kind of found) obtained.add(kind);
    rounds.push(found);
  }

  // What a tool is needed for must be something the player can get.
  for (const map of input.maps) {
    const where = (object: { name: string; id: number }) => `${map.file}: object "${object.name}" (#${object.id})`;
    const check = (object: { name: string; id: number }, class_: string, tool: string) => {
      if (obtained.has(tool) || !given(tool)) return;
      warnings.push(
        `${where(object)}: ${class_} needs a "${tool}", but the only ways to get one are behind a gate or a dig spot that needs one too (or out of reach of the start): the player can get stuck. Checked by walking the maps from "${input.startMap}", opening gates only with tools already found`,
      );
    };
    for (const gate of map.contract.gates) {
      check(gate, "Gate", gate.tool);
      if (!gate.blocked) warnings.push(`${where(gate)}: Gate has no blocked script: pressing the use-tool key without a "${gate.tool}" does nothing`);
    }
    for (const dig of map.contract.digSpots) check(dig, "DigSpot", dig.tool);
  }
  return { warnings, rounds, obtained };
}
