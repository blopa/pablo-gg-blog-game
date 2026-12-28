import { type ConditionContext, evaluate } from "./dialog/logic";
import type { Drop } from "./enemies";
import type { Vec } from "./input";
import type { BarrierObject, GateObject, Rect, Visibility } from "./map-contract";
import { type GameState, hasFlag, isUsed, markUsed, objectKey, setFlag } from "./state";

// The rules of the map objects, apart from Phaser: when one is in the game, which zones the hero just
// walked into, and what an enemy leaves behind.

/** Whether an object with these visibility properties is in the game for `state`. */
export function isPresent(when: Visibility, state: GameState, ctx: ConditionContext = {}): boolean {
  if (when.ifFlag && !hasFlag(state, when.ifFlag)) return false;
  if (when.unlessFlag && hasFlag(state, when.unlessFlag)) return false;
  if (when.condition) return evaluate({ ref: when.condition }, state, ctx);
  return true;
}

export const inRect = (point: Vec, rect: Rect) =>
  point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;

/**
 * Tells when the hero walks into a zone (a Trigger, a Door): a zone fires once per entry, on the update
 * the feet cross into it. Zones the hero is already standing in when he arrives (he came through a door
 * into another door) do not fire until he has left them once: `arrive` marks them.
 */
export class ZoneTracker {
  private inside = new Set<number>();

  /** The hero was put at `feet` (a new map, a respawn): zones he stands in now count as already entered. */
  arrive(feet: Vec, zones: readonly { id: number; rect: Rect }[]) {
    this.inside = new Set(zones.filter((zone) => inRect(feet, zone.rect)).map((zone) => zone.id));
  }

  /** The zones entered on this update, in the order given. Zones that are gone are forgotten. */
  update(feet: Vec, zones: readonly { id: number; rect: Rect }[]): number[] {
    const now = new Set<number>();
    const entered: number[] = [];
    for (const zone of zones) {
      if (!inRect(feet, zone.rect)) continue;
      now.add(zone.id);
      if (!this.inside.has(zone.id)) entered.push(zone.id);
    }
    this.inside = now;
    return entered;
  }
}

/** What an enemy drops: each drop rolls its chance once (`rand` is in [0, 1)). */
export function rollDrops(drops: readonly Drop[] | undefined, rand: () => number): { item: string; count: number }[] {
  return (drops ?? []).filter((drop) => rand() < (drop.chance ?? 1)).map((drop) => ({ item: drop.item, count: drop.count ?? 1 }));
}

/** The flag a gate sets when it is opened: its own `flag`, or one made from the map and the gate. */
export const gateFlag = (map: string, gate: Pick<GateObject, "flag" | "name" | "id">) => gate.flag ?? `gate.${map}.${gate.name || gate.id}`;

/** A gate is open once it was opened (saved by its Tiled id, like a chest) or its flag is set (another gate with the flag opened). */
export const isGateOpen = (state: GameState, map: string, gate: Pick<GateObject, "flag" | "name" | "id">) =>
  isUsed(state, objectKey(map, gate.id)) || hasFlag(state, gateFlag(map, gate));

/** The state after opening a gate: it is used up, and its flag is set (so the gates that share the flag open too). */
export const openGate = (state: GameState, map: string, gate: Pick<GateObject, "flag" | "name" | "id">): GameState =>
  setFlag(markUsed(state, objectKey(map, gate.id)), gateFlag(map, gate));

/** What a Barrier needs to know: which fight is on, and how many scraps of the map are still lying around. */
export type BarrierContext = { fight: string | null; scrapsLeft: number; /** The hero is right next to it. */ near: boolean };

/**
 * Whether a Barrier is in the way now. A lock is only opened by walking up to it with the key, so it is
 * `was` (shut or not) until then: a door that vanished from afar would leave nobody the wiser.
 */
export function isBarrierShut(state: GameState, barrier: Pick<BarrierObject, "arena" | "scraps" | "flag" | "lock">, ctx: BarrierContext, was = true): boolean {
  if (barrier.arena) return ctx.fight === barrier.arena;
  if (barrier.scraps) return ctx.scrapsLeft > 0;
  if (!hasFlag(state, barrier.flag ?? "")) return true;
  return barrier.lock ? was && !ctx.near : false;
}

/** The scraps of a map that are still to be found. */
export const scrapsLeft = (state: GameState, map: string, scraps: readonly { id: number }[]) => scraps.filter((scrap) => !isUsed(state, objectKey(map, scrap.id))).length;

const area = (rect: Rect) => rect.width * rect.height;

/** The Region that holds `point`: where Regions overlap, the smallest one. */
export function regionAt<T extends { rect: Rect }>(point: Vec, regions: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const region of regions) if (inRect(point, region.rect) && (!best || area(region.rect) < area(best.rect))) best = region;
  return best;
}

/**
 * Tells when the hero walks into a Region (its name is shown once per entry). He is not told about the
 * one he arrives in (`arrive`: a new game, a door), only about the ones he walks into afterwards.
 */
export class RegionTracker<T extends { id: number; rect: Rect }> {
  private current: number | null = null;

  arrive(feet: Vec, regions: readonly T[]) {
    this.current = regionAt(feet, regions)?.id ?? null;
  }

  /** The region entered on this update, or null. Leaving to no region forgets it, so coming back counts as an entry. */
  update(feet: Vec, regions: readonly T[]): T | null {
    const now = regionAt(feet, regions);
    const id = now?.id ?? null;
    if (id === this.current) return null;
    this.current = id;
    return now ?? null;
  }
}
