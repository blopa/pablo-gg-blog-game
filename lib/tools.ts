import { type Rect, attackRect, rectsOverlap } from "./combat";
import type { Reach } from "./config";
import type { Facing, Vec } from "./input";
import type { Item, ItemCatalog } from "./items";
import { toolItems } from "./items";
import { type GameState, itemCount } from "./state";

// Using a tool, apart from Phaser. The tools are items with a `tool` kind (items.json); the engine knows no
// kind by name. A Gate or a DigSpot of that kind is what a tool acts on: the use-tool key swings the tool,
// and what the swing's box (in front of the hero) touches is opened or dug up.

/** Something a tool can act on: a gate (its rectangle) or a dig spot (a small box around its point). */
export type ToolTarget = { kind: "gate" | "dig"; id: number; tool: string; rect: Rect };

/** The size of the box a dig spot is hit in, around its point. */
export const DIG_SIZE = 12;

export const digRect = (at: Vec): Rect => ({ x: at.x - DIG_SIZE / 2, y: at.y - DIG_SIZE / 2, width: DIG_SIZE, height: DIG_SIZE });

/** The item the hero carries that is a tool of this kind, if any (the first in the catalog). */
export function toolFor(kind: string, state: GameState, catalog: ItemCatalog): Item | undefined {
  return toolItems(catalog).find((item) => item.tool === kind && itemCount(state, item.id) > 0);
}

/**
 * The tool he swings when nothing is in front of him: the first kind of `order` he carries, then the
 * other kinds in catalog order. Undefined when he carries none.
 */
export function defaultTool(state: GameState, catalog: ItemCatalog, order: readonly string[]): Item | undefined {
  const carried = toolItems(catalog).filter((item) => itemCount(state, item.id) > 0);
  const rank = (item: Item) => {
    const index = order.indexOf(item.tool!);
    return index === -1 ? order.length : index;
  };
  // A stable sort: kinds that are not listed stay in catalog order.
  return [...carried].sort((a, b) => rank(a) - rank(b))[0];
}

export type ToolUse = {
  /** The tool he swings. Absent when he has none that fits. */
  item?: Item;
  /** What the swing reaches. */
  target?: ToolTarget;
  /** The kind of tool the target needs, when he does not carry it. */
  missing?: string;
};

/**
 * What pressing the use-tool key does: the nearest target in the box in front of the hero decides the tool
 * (the one of its kind; none of its kind is `missing`). With no target he swings the default tool at the air.
 * Null when there is nothing to do at all: no target and no tool.
 */
export function planToolUse(
  feet: Vec,
  facing: Facing,
  reach: Reach,
  targets: readonly ToolTarget[],
  state: GameState,
  catalog: ItemCatalog,
  order: readonly string[],
): ToolUse | null {
  const box = attackRect(feet, facing, reach);
  let best: ToolTarget | undefined;
  let bestDistance = Infinity;
  for (const target of targets) {
    if (!rectsOverlap(box, target.rect)) continue;
    const distance = Math.hypot(target.rect.x + target.rect.width / 2 - feet.x, target.rect.y + target.rect.height / 2 - feet.y);
    if (distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  if (best) {
    const item = toolFor(best.tool, state, catalog);
    return item ? { item, target: best } : { target: best, missing: best.tool };
  }
  const item = defaultTool(state, catalog, order);
  return item ? { item } : null;
}

/** How long a hero animation plays, in ms, from its frames and frame rate. */
export const animMs = (anim: { frames: number; frameRate: number }) => (anim.frames / anim.frameRate) * 1000;
