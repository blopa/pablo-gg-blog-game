import type { Vec } from "./input";
import type { ArenaZone, EnemySpawn, Rect } from "./map-contract";

// A fight in a room, apart from Phaser: it waits, it shuts when the hero is well inside, the waves come one
// after another, and it opens for good when nobody is left.

export type ArenaState = {
  phase: "waiting" | "fighting" | "won";
  /** The wave going on, from 1. */
  wave: number;
  /** Time until the next wave comes in. */
  pause: number;
};

/** The breath between shutting the room (or clearing a wave) and the next enemies. */
export const WAVE_PAUSE_MS = 650;

/** How far inside the hero must be before it shuts, so nothing closes on top of him. */
export const ARENA_INSET = 26;

export const arenaFlag = (map: string, name: string) => `arena.${map}.${name}`;

export const initialArena = (won: boolean): ArenaState => ({ phase: won ? "won" : "waiting", wave: 0, pause: 0 });

/** The numbers of an arena's waves, first to last. Gaps do not matter: waves 1 and 3 are two waves. */
export const wavesOf = (spawns: readonly Pick<EnemySpawn, "arena" | "wave">[], arena: string): number[] =>
  [...new Set(spawns.filter((spawn) => spawn.arena === arena).map((spawn) => spawn.wave ?? 1))].sort((a, b) => a - b);

/** Whether `feet` are far enough inside for the fight to begin. */
export const wellInside = (feet: Vec, rect: Rect, inset = ARENA_INSET) => {
  // A small room still has a middle to stand in.
  const x = Math.min(inset, rect.width / 2 - 8);
  const y = Math.min(inset, rect.height / 2 - 8);
  return feet.x >= rect.x + x && feet.x <= rect.x + rect.width - x && feet.y >= rect.y + y && feet.y <= rect.y + rect.height - y;
};

export type ArenaStep = {
  state: ArenaState;
  /** It shut on this update. */
  begun?: true;
  /** The wave that comes in now: an index into the arena's waves. */
  enter?: number;
  /** The last one fell on this update. */
  won?: true;
};

export function stepArena(state: ArenaState, input: { dtMs: number; feet: Vec | null; zone: Pick<ArenaZone, "rect">; /** How many of its enemies are still standing. */ alive: number; waves: number }): ArenaStep {
  if (state.phase === "won" || input.waves === 0) return { state };
  if (state.phase === "waiting") {
    if (!input.feet || !wellInside(input.feet, input.zone.rect)) return { state };
    return { state: { phase: "fighting", wave: 0, pause: WAVE_PAUSE_MS }, begun: true };
  }
  if (state.pause > 0) {
    const pause = Math.max(0, state.pause - input.dtMs);
    if (pause > 0) return { state: { ...state, pause } };
    return { state: { ...state, pause: 0, wave: state.wave + 1 }, enter: state.wave };
  }
  if (input.alive > 0) return { state };
  if (state.wave < input.waves) return { state: { ...state, pause: WAVE_PAUSE_MS } };
  return { state: { ...state, phase: "won" }, won: true };
}

export type ArenaMarks = ReadonlyMap<string, ArenaState>;

/** The name of the fight going on, if there is one. */
export const fightOn = (arenas: ArenaMarks): string | null => [...arenas].find(([, state]) => state.phase === "fighting")?.[0] ?? null;
