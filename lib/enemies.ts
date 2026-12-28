import type { Reach } from "./config";
import type { Effect } from "./dialog/types";
import { type LogicRefs, LogicChecker } from "./dialog/validate";
import { type Shape, Report, atLeastZero, checkFields, isId, isRecord, num, obj, oneOf, positive, range, show } from "./schema";

// The enemy catalog (content/enemies.json): a list of every kind of enemy, with its numbers, the
// character sheet it is drawn with, its behaviour (one of the AI state machines in ai.ts) and what it
// leaves behind. A Tiled EnemySpawn names one of these with its `kind`.

/**
 * How an enemy moves (ai.ts). `melee` wanders and chases; `guard` stands still until the hero comes close;
 * `ranged` keeps its distance; `orbit` circles the hero, waiting for its turn.
 */
export const ENEMY_BEHAVIOURS = ["melee", "guard", "ranged", "orbit"] as const;
export type EnemyBehaviour = (typeof ENEMY_BEHAVIOURS)[number];

/** Something an enemy drops where it falls, for the hero to pick up. `chance` is 0 to 1 (default 1). */
export type Drop = { item: string; count?: number; chance?: number };

/**
 * What an enemy can do besides its plain swing. All of them wind up first, in plain sight, and leave it open
 * for a moment after.
 *   swing   the blade of its own animation (reach), as an enemy with no `attacks` does
 *   charge  runs in a straight line at `speed` for `activeMs`, hurting what it touches
 *   leap    jumps to where the hero stood, and hits everything within `radius` when it lands
 *   slam    hits everything within `radius` of where it stands
 *   shoot   throws `count` things at the hero, fanned out over `spread` degrees
 *   ring    throws `count` things all around
 *   summon  calls `count` of `enemy`
 */
export const ATTACK_KINDS = ["swing", "charge", "leap", "slam", "shoot", "ring", "summon"] as const;
export type AttackKind = (typeof ATTACK_KINDS)[number];

export type EnemyAttack = {
  kind: AttackKind;
  /** Used when the hero is between these distances. */
  range: readonly [number, number];
  /** The warning before it. */
  windupMs: number;
  /** How long a charge or a leap lasts. */
  activeMs?: number;
  /** How long it stands open afterwards. */
  recoverMs: number;
  /** In half hearts. Left out: the enemy's own damage. */
  damage?: number;
  speed?: number;
  count?: number;
  spread?: number;
  radius?: number;
  enemy?: string;
  /** How often it is picked against the others that fit (default 1). */
  weight?: number;
  /** Only from this phase on: 0 is the start of the fight. */
  phase?: number;
};

export type EnemySpec = {
  id: string;
  /** The character sheet (characters.json) it is drawn with. */
  character: string;
  behaviour: EnemyBehaviour;
  hp: number;
  walkSpeed: number;
  chaseSpeed: number;
  /** The enemy notices the hero inside this distance (feet to feet), and gives up past `leash`. */
  aggroRadius: number;
  leash: number;
  /** Damage in half hearts. */
  damage: number;
  reach: Reach;
  knockback: number;
  hurtMs: number;
  /** Pause after a swing before the next move. */
  cooldownMs: number;
  /** How long the body stays before it is removed. */
  corpseMs: number;
  idleMs: readonly [number, number];
  wanderMs: readonly [number, number];
  hurtbox: { width: number; height: number };
  /** A multiply tint ("#rrggbb"), so one character sheet can be several enemies. */
  tint?: string;
  drops?: Drop[];
  /** Effects applied when it is defeated (a flag, a counter, a quest step). */
  onDefeat?: Effect[];
  /** Its attacks. Left out: the plain swing. */
  attacks?: EnemyAttack[];
  /** How much damage it takes before a hit stops it. Left out: every hit does. */
  poise?: number;
  /** `ranged` and `orbit`: how far from the hero it likes to be. */
  keep?: number;
  /** A boss: the shares of its health at which it steps up ([0.6, 0.3]). */
  phases?: number[];
};

export type EnemyCatalog = Readonly<Record<string, EnemySpec>>;

export const REACH: Shape = obj({ forward: atLeastZero(), back: atLeastZero(), up: atLeastZero(), down: atLeastZero() });
export const BOX: Shape = obj({ width: positive(), height: positive() });

const STATS: Record<string, Shape> = {
  hp: positive(true),
  walkSpeed: atLeastZero(),
  chaseSpeed: atLeastZero(),
  aggroRadius: positive(),
  leash: positive(),
  damage: positive(true),
  reach: REACH,
  knockback: atLeastZero(),
  hurtMs: atLeastZero(),
  cooldownMs: atLeastZero(),
  corpseMs: atLeastZero(),
  idleMs: range(),
  wanderMs: range(),
  hurtbox: BOX,
};

const OPTIONAL: Record<string, Shape> = { poise: positive(), keep: positive() };

/** The numbers an attack may have, and the ones each kind cannot do without. */
const ATTACK_STATS: Record<string, Shape> = {
  range: range(),
  windupMs: atLeastZero(),
  activeMs: positive(),
  recoverMs: atLeastZero(),
  damage: positive(true),
  speed: positive(),
  count: positive(true),
  spread: atLeastZero(),
  radius: positive(),
  weight: positive(),
  phase: atLeastZero(true),
};
const ATTACK_NEEDS: Record<AttackKind, readonly string[]> = {
  swing: [],
  charge: ["activeMs", "speed"],
  leap: ["activeMs", "radius"],
  slam: ["radius"],
  shoot: ["count", "speed"],
  ring: ["count", "speed"],
  summon: ["count", "enemy"],
};

function checkAttacks(attacks: unknown, where: string, report: Report) {
  if (!Array.isArray(attacks) || attacks.length === 0) return report.error(where, `attacks must be a list with at least one attack (got ${show(attacks)})`);
  attacks.forEach((attack, index) => {
    const at = `${where} attack ${index + 1}`;
    if (!isRecord(attack)) return report.error(at, "is not an object");
    if (!(ATTACK_KINDS as readonly string[]).includes(attack.kind as string)) return report.error(at, `kind must be ${oneOf(ATTACK_KINDS)} (got ${show(attack.kind)})`);
    for (const key of Object.keys(attack)) if (key !== "kind" && key !== "enemy" && !(key in ATTACK_STATS)) report.error(at, `${key} is not a field the game knows (it knows kind, enemy, ${Object.keys(ATTACK_STATS).join(", ")})`);
    const needs = ["range", "windupMs", "recoverMs", ...ATTACK_NEEDS[attack.kind as AttackKind]];
    for (const key of needs) if (attack[key] === undefined) report.error(at, `a ${attack.kind} needs ${key}`);
    const given = Object.fromEntries(Object.entries(attack).filter(([key]) => key in ATTACK_STATS));
    checkFields(given, Object.fromEntries(Object.keys(given).map((key) => [key, ATTACK_STATS[key]])), [], at, report);
  });
}

/**
 * Reads enemies.json. `characters` are the ids of characters.json; `refs` is what onDefeat effects and
 * drops may name. Problems are collected, not thrown.
 */
export function parseEnemies(raw: unknown, characters: ReadonlySet<string> | null, refs: LogicRefs, file = "enemies.json"): { catalog: EnemyCatalog; errors: string[] } {
  const report = new Report(file);
  const catalog: Record<string, EnemySpec> = {};
  if (!Array.isArray(raw)) return { catalog, errors: [`${file}: must be a list of enemies`] };
  const logic = new LogicChecker(file, refs);
  // Every id met so far, good entry or not, so a repeat is found even when the first one has other problems.
  const seen = new Set<string>();

  raw.forEach((entry, index) => {
    if (!isRecord(entry)) return report.error(`enemy #${index + 1}`, "is not an object");
    const where = isId(entry.id) ? `enemy "${entry.id}"` : `enemy #${index + 1}`;
    const mark = report.errors.length;
    const logicMark = logic.errors.length;
    if (!isId(entry.id)) report.error(where, `needs an id of lowercase letters, digits and underscores (got ${show(entry.id)})`);
    else if (seen.has(entry.id)) report.error(where, "appears twice");
    else seen.add(entry.id);
    if (typeof entry.character !== "string") report.error(where, "needs a character: the id of a sheet in characters.json");
    else if (characters && !characters.has(entry.character)) {
      report.error(where, `character "${entry.character}" is not in characters.json (it has ${oneOf([...characters])})`);
    }
    if (!(ENEMY_BEHAVIOURS as readonly string[]).includes(entry.behaviour as string)) {
      report.error(where, `behaviour must be ${oneOf(ENEMY_BEHAVIOURS)} (got ${show(entry.behaviour)})`);
    }
    checkFields(entry, STATS, ["id", "character", "behaviour", "drops", "onDefeat", "tint", "attacks", "phases", ...Object.keys(OPTIONAL)], where, report);
    for (const [key, shape] of Object.entries(OPTIONAL)) if (entry[key] !== undefined) checkFields({ [key]: entry[key] }, { [key]: shape }, [], where, report);
    if (entry.attacks !== undefined) checkAttacks(entry.attacks, where, report);
    if ((entry.behaviour === "ranged" || entry.behaviour === "orbit") && entry.keep === undefined) report.error(where, `a ${entry.behaviour} enemy needs keep: how far from the hero it stays`);
    if (entry.phases !== undefined) {
      const shares = entry.phases;
      const falling = Array.isArray(shares) && shares.length > 0 && shares.every((share, at) => typeof share === "number" && share > 0 && share < 1 && (at === 0 || share < shares[at - 1]));
      if (!falling) report.error(where, `phases must be shares of its health, falling, like [0.6, 0.3] (got ${show(shares)})`);
    }
    if (entry.tint !== undefined && !(typeof entry.tint === "string" && /^#[0-9a-fA-F]{6}$/.test(entry.tint))) {
      report.error(where, `tint must be a color like "#ff8080" (got ${show(entry.tint)})`);
    }
    if (isRecord(entry) && typeof entry.aggroRadius === "number" && typeof entry.leash === "number" && entry.leash < entry.aggroRadius) {
      report.error(where, `leash (${entry.leash}) must be at least the aggroRadius (${entry.aggroRadius}), or it would give up the moment it starts`);
    }

    if (entry.drops !== undefined) {
      if (!Array.isArray(entry.drops)) report.error(where, "drops must be a list of { item, count?, chance? }");
      else {
        entry.drops.forEach((drop, at) => {
          const dropWhere = `${where} drop ${at + 1}`;
          if (!isRecord(drop)) return report.error(dropWhere, "is not an object");
          logic.item(dropWhere, drop.item);
          if (drop.count !== undefined) checkFields({ count: drop.count }, { count: positive(true) }, [], dropWhere, report);
          if (drop.chance !== undefined) checkFields({ chance: drop.chance }, { chance: num({ above: 0, max: 1 }) }, [], dropWhere, report);
          for (const key of Object.keys(drop)) if (!["item", "count", "chance"].includes(key)) report.error(dropWhere, `${key} is not a field the game knows (it knows item, count, chance)`);
        });
      }
    }
    if (entry.onDefeat !== undefined) {
      if (!Array.isArray(entry.onDefeat)) report.error(where, "onDefeat must be a list of effects");
      else entry.onDefeat.forEach((effect, at) => logic.effect(`${where} onDefeat effect ${at + 1}`, effect));
    }

    if (report.cleanSince(mark) && logic.errors.length === logicMark && isId(entry.id)) catalog[entry.id] = entry as unknown as EnemySpec;
  });
  // Who an enemy calls must exist, wherever in the list it is.
  raw.forEach((entry) => {
    if (!isRecord(entry) || !Array.isArray(entry.attacks)) return;
    for (const attack of entry.attacks) if (isRecord(attack) && attack.kind === "summon" && attack.enemy !== undefined && !seen.has(attack.enemy as string)) report.error(`enemy "${entry.id}"`, `summons ${show(attack.enemy)}, which is not in enemies.json`);
  });
  return { catalog, errors: [...report.errors, ...logic.errors] };
}
