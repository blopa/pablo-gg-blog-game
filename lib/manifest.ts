import type { Reach } from "./config";
import { BOX, type Drop, REACH } from "./enemies";
import { ID } from "./schema";
import { type Shape, Report, atLeastZero, checkFields, checkShape, isRecord, num, obj, oneOf, positive, show } from "./schema";
import { type SkyRules, checkSky } from "./sky";

// The game manifest (content/game.json): the game as a whole. Which map it starts in, the name on
// the title screen, how the hero moves and fights, how close he has to be to talk or pick something up,
// and the screen feedback. Every number that decides how the game feels lives here or in enemies.json.

export type HeroSpec = {
  /** The character sheet (characters.json) the hero is drawn with. It must have an attack. */
  character: string;
  walkSpeed: number;
  rollSpeed: number;
  rollMs: number;
  rollCooldownMs: number;
  /** Health in half hearts: 6 is three hearts. */
  maxHp: number;
  /** Where the hero can be hit: a box standing on the feet. */
  hurtbox: { width: number; height: number };
  attack: {
    damage: number;
    reach: Reach;
    /** The hero can only shuffle while swinging, as a share of the walk speed. */
    moveFactor: number;
    cooldownMs: number;
    knockback: number;
  };
  hurtMs: number;
  /** After being hit nothing hurts the hero for this long, and he blinks. */
  invulnMs: number;
  /** How fast a push fades, for the hero and for the enemies he pushes. */
  knockbackDecay: number;
  /** Time on the floor before the respawn starts. */
  deathMs: number;
  /** The swings of a combo, first to last. Left out: every swing is `attack` as it is. */
  combo?: ComboHit[];
  /** After a swing, the next attack within this time goes on with the combo. */
  comboMs?: number;
  /** A button pressed while the hero is busy counts for this long. */
  bufferMs?: number;
  /** The moves an item with an `ability` of the same name gives. */
  dash?: DashSpec;
  spin?: SpinSpec;
  throw?: ThrowSpec;
};

export type ComboHit = {
  damage: number;
  /** How fast the swing plays: 1 is as drawn. */
  speed: number;
  /** The step forward while swinging, in pixels per second. */
  lunge: number;
  knockback: number;
  /** How long the world holds its breath when it lands. */
  hitStopMs: number;
};

/** An attack out of a roll: the hero goes through what is in front of him. */
export type DashSpec = { ms: number; speed: number; damage: number; knockback: number; hitStopMs: number };
/** Hold the attack button, let go: a swing all the way round. */
export type SpinSpec = { chargeMs: number; ms: number; damage: number; radius: number; knockback: number; hitStopMs: number };
/** Something thrown the way the hero is facing. */
export type ThrowSpec = { cooldownMs: number; speed: number; lifeMs: number; damage: number; knockback: number };

/** The moves that have to be earned: an item of items.json with this `ability`. */
export const ABILITIES = ["dash", "spin", "throw"] as const;
export type Ability = (typeof ABILITIES)[number];

/**
 * What the world draws that is no character, tile or item: an animation strip for each name (`effects` of
 * game.json). Every one may be left out; the world then goes without it.
 *   gateOpen, dig, digHint         a gate opening, something dug up, the glint over what is buried
 *   passage, page, scrap           the Passage, Page and Scrap objects
 *   stone, stoneLit                a Stone, dark and lit
 *   plate, plateDown               a Plate, empty and with a block on it
 *   enemyShot, heroShot            what flies through the air
 *   hit, poof, spin, charge        a blow that lands, something appearing or falling apart, the hero's spin and its charge
 *   fire                           a flame, wherever a Marker puts one
 *   drop, splash                   a drop of rain as it falls, and where it lands
 */
export const EFFECT_SLOTS = ["gateOpen", "dig", "digHint", "passage", "page", "scrap", "stone", "stoneLit", "plate", "plateDown", "enemyShot", "heroShot", "hit", "poof", "spin", "charge", "fire", "drop", "splash"] as const;
export type EffectSlot = (typeof EFFECT_SLOTS)[number];

/** The effects that go on and on; the others play once and go. */
export const LOOPING_EFFECTS: readonly EffectSlot[] = ["digHint", "passage", "page", "scrap", "stone", "stoneLit", "plate", "plateDown", "enemyShot", "heroShot", "charge", "fire"];

/**
 * A strip under content/assets (`vfx/glint_strip6.png`: the frames side by side, the count in the name,
 * as for the characters). The build adds the size of a frame, which the game needs to cut the strip.
 */
export type EffectSpec = { image: string; frameRate: number; /** How far it lights up the dark around it, in pixels. */ light?: number; frames?: number; frameWidth?: number; frameHeight?: number };

export type Shake = { ms: number; intensity: number };

/** How quests are shared out (quests/assign.ts) and listed on a board. Optional in game.json. */
export type QuestRules = {
  /** Of the quests a region shares out, this share goes to its givers and the rest to its board (0 to 1). */
  giverShare: number;
  /** How many quests a board shows on one page. */
  boardPageSize: number;
};

/**
 * How the use-tool key behaves (the optional `tools` of game.json).
 *  - `order`: the kinds of tool the hero swings, first to last, when nothing is in front of him (he carries
 *    several). Something in front of him (a gate, a dig spot) always picks the tool of its own kind. A kind
 *    that is not listed comes after the listed ones, in the order of items.json.
 *  - `reach`: the box in front of him (measured from the feet) a tool acts on.
 */
export type ToolRules = { order: string[]; reach: Reach };

export const DEFAULT_TOOL_RULES: ToolRules = { order: [], reach: { forward: 26, back: 4, up: 14, down: 14 } };

export const DEFAULT_QUEST_RULES: QuestRules = { giverShare: 0.4, boardPageSize: 5 };

export type GameManifest = {
  /** A key of content/i18n/*.json: the name on the title screen. */
  title: string;
  /** The map (content/maps/<id>.tmj) a new game starts in. */
  startMap: string;
  hero: HeroSpec;
  interaction: {
    /** The hero can use an NPC, a sign or a chest whose feet are within this many pixels of his. */
    talkRange: number;
    /** Walking this close to a pickup takes it. */
    pickupRange: number;
    /** After an overlay closes the hero's keys are ignored this long, so the key that closed it does not also roll. */
    resumeLockMs: number;
  };
  feedback: {
    flashMs: number;
    heroHitShake: Shake;
    enemyKillShake: Shake;
    /** The camera fades out this long before the respawn, and back in after it. */
    respawnFadeMs: number;
    /** The same around a door to another map. */
    warpFadeMs: number;
  };
  /** Left out, the defaults of DEFAULT_QUEST_RULES apply (use questRules()). */
  quests?: Partial<QuestRules>;
  /** Left out, DEFAULT_TOOL_RULES applies (use toolRules()). */
  tools?: Partial<ToolRules>;
  /** Left out, the world plays none of these. */
  effects?: Partial<Record<EffectSlot, EffectSpec>>;
  /** Left out, DEFAULT_FIGHT_RULES applies (use fightRules()). */
  fight?: Partial<FightRules>;
  /** The hero's health goes up with the pages he brings back. Left out: it never does. */
  growth?: GrowthRules;
  /** What falls out of a Breakable with nothing written in it. Left out: nothing. */
  breakables?: { drops: Drop[] };
  /** The time of day and the weather. Left out: it is always a dry day. */
  sky?: SkyRules;
};

export type FightRules = {
  /** How many enemies may attack at the same time; the others wait their turn. */
  attackers: number;
  /** How long an enemy takes to appear in an arena, in a puff of dust, before it can do anything. */
  appearMs: number;
};

export const DEFAULT_FIGHT_RULES: FightRules = { attackers: 2, appearMs: 350 };

/** One more heart (two half ones) for every `pages` pages, up to `maxHp` half hearts. */
export type GrowthRules = { pages: number; maxHp: number };

export const fightRules = (manifest: Pick<GameManifest, "fight">): FightRules => ({ ...DEFAULT_FIGHT_RULES, ...manifest.fight });

/** The most health the hero can have with this many pages, and `extra` half hearts from what he carries (items.ts, extraHealth). */
export function maxHpFor(manifest: Pick<GameManifest, "growth" | "hero">, pages: number, extra = 0): number {
  const { growth, hero } = manifest;
  if (!growth) return hero.maxHp + extra;
  return Math.max(hero.maxHp, Math.min(growth.maxHp, hero.maxHp + 2 * Math.floor(pages / growth.pages) + extra));
}

/** The tool rules of a manifest, with the defaults filled in. */
export const toolRules = (manifest: Pick<GameManifest, "tools">): ToolRules => ({ ...DEFAULT_TOOL_RULES, ...manifest.tools });

/** The quest rules of a manifest, with the defaults filled in. */
export const questRules = (manifest: Pick<GameManifest, "quests">): QuestRules => ({ ...DEFAULT_QUEST_RULES, ...manifest.quests });

const SHAKE: Shape = obj({ ms: atLeastZero(), intensity: num({ min: 0, max: 1 }) });

const HERO: Record<string, Shape> = {
  walkSpeed: positive(),
  rollSpeed: positive(),
  rollMs: positive(),
  rollCooldownMs: atLeastZero(),
  maxHp: positive(true),
  hurtbox: BOX,
  attack: obj({ damage: positive(true), reach: REACH, moveFactor: num({ min: 0, max: 1 }), cooldownMs: atLeastZero(), knockback: atLeastZero() }),
  hurtMs: atLeastZero(),
  invulnMs: atLeastZero(),
  knockbackDecay: positive(),
  deathMs: positive(),
};

/** The parts of the hero that can be left out. */
const HERO_OPTIONAL: Record<string, Shape> = {
  comboMs: atLeastZero(),
  bufferMs: atLeastZero(),
  dash: obj({ ms: positive(), speed: positive(), damage: positive(true), knockback: atLeastZero(), hitStopMs: atLeastZero() }),
  spin: obj({ chargeMs: positive(), ms: positive(), damage: positive(true), radius: positive(), knockback: atLeastZero(), hitStopMs: atLeastZero() }),
  throw: obj({ cooldownMs: atLeastZero(), speed: positive(), lifeMs: positive(), damage: positive(true), knockback: atLeastZero() }),
};
const COMBO_HIT: Shape = obj({ damage: positive(true), speed: positive(), lunge: atLeastZero(), knockback: atLeastZero(), hitStopMs: atLeastZero() });

const QUESTS: Record<string, Shape> = { giverShare: num({ min: 0, max: 1 }), boardPageSize: positive(true) };

const FIGHT: Record<string, Shape> = { attackers: positive(true), appearMs: atLeastZero() };
const GROWTH: Shape = obj({ pages: positive(true), maxHp: positive(true) });

const INTERACTION: Shape = obj({ talkRange: positive(), pickupRange: positive(), resumeLockMs: atLeastZero() });
const FEEDBACK: Shape = obj({ flashMs: atLeastZero(), heroHitShake: SHAKE, enemyKillShake: SHAKE, respawnFadeMs: atLeastZero(), warpFadeMs: atLeastZero() });

export type ManifestRefs = {
  maps?: ReadonlySet<string>;
  characters?: ReadonlySet<string>;
  /** Keys of the game strings (content/i18n) that exist in every language. */
  labels?: ReadonlySet<string>;
  /** The kinds of tool the items provide. */
  tools?: ReadonlySet<string>;
  items?: ReadonlySet<string>;
  /** Whether a file exists under content/assets. */
  assetExists?: (file: string) => boolean;
};

function checkEffects(effects: unknown, refs: ManifestRefs, report: Report) {
  if (!isRecord(effects)) return report.error("effects", `must be an object with ${EFFECT_SLOTS.join(", ")} (got ${show(effects)})`);
  for (const [slot, spec] of Object.entries(effects)) {
    const where = `effects.${slot}`;
    if (!(EFFECT_SLOTS as readonly string[]).includes(slot)) {
      report.error("effects", `${slot} is not an effect the game plays (it plays ${EFFECT_SLOTS.join(", ")})`);
      continue;
    }
    if (!isRecord(spec)) {
      report.error(where, `must be { "image": "vfx/name_strip6.png", "frameRate": 12 } (got ${show(spec)})`);
      continue;
    }
    for (const key of Object.keys(spec)) if (key !== "image" && key !== "frameRate" && key !== "light") report.error(where, `${key} is not a field the game knows (it knows image, frameRate, light)`);
    if (spec.light !== undefined) checkShape(spec.light, positive(true), "light", where, report);
    if (typeof spec.image !== "string" || !/_strip\d+\.png$/.test(spec.image)) report.error(where, `image must be an animation strip under content/assets whose name ends in _strip<frames>.png (got ${show(spec.image)})`);
    else if (refs.assetExists && !refs.assetExists(spec.image)) report.error(where, `image "${spec.image}" does not exist in content/assets`);
    if (typeof spec.frameRate !== "number" || !(spec.frameRate > 0)) report.error(where, `frameRate must be a number above 0 (got ${show(spec.frameRate)})`);
  }
}

export function parseGameManifest(raw: unknown, refs: ManifestRefs = {}, file = "game.json"): { manifest: GameManifest | null; errors: string[] } {
  const report = new Report(file);
  if (!isRecord(raw)) return { manifest: null, errors: [`${file}: must be an object`] };
  checkFields(raw, { interaction: INTERACTION, feedback: FEEDBACK }, ["title", "startMap", "hero", "quests", "tools", "effects", "fight", "growth", "breakables", "sky"], "game", report);
  if (raw.sky !== undefined) checkSky(raw.sky, report);
  if (raw.fight !== undefined) {
    if (!isRecord(raw.fight)) report.error("fight", `must be an object with ${Object.keys(FIGHT).join(" and ")} (got ${show(raw.fight)})`);
    else
      for (const key of Object.keys(raw.fight)) {
        if (!Object.hasOwn(FIGHT, key)) report.error("fight", `${key} is not a field the game knows (it knows ${Object.keys(FIGHT).join(", ")})`);
        else checkShape(raw.fight[key], FIGHT[key], key, "fight", report);
      }
  }
  if (raw.growth !== undefined) checkShape(raw.growth, GROWTH, "growth", "game", report);
  if (raw.breakables !== undefined) {
    const drops = isRecord(raw.breakables) ? raw.breakables.drops : null;
    if (!Array.isArray(drops)) report.error("breakables", `must be { "drops": [{ "item": ..., "count": ..., "chance": ... }] } (got ${show(raw.breakables)})`);
    else
      drops.forEach((drop, index) => {
        const where = `breakables.drops[${index}]`;
        if (!isRecord(drop) || typeof drop.item !== "string") report.error(where, "needs an item");
        else if (refs.items && !refs.items.has(drop.item)) report.error(where, `item "${drop.item}" is not in items.json`);
        else {
          if (drop.count !== undefined) checkShape(drop.count, positive(true), "count", where, report);
          if (drop.chance !== undefined) checkShape(drop.chance, num({ min: 0, max: 1 }), "chance", where, report);
        }
      });
  }
  if (raw.effects !== undefined) checkEffects(raw.effects, refs, report);
  if (raw.tools !== undefined) {
    if (!isRecord(raw.tools)) report.error("tools", `must be an object with order and reach (got ${show(raw.tools)})`);
    else {
      for (const key of Object.keys(raw.tools)) if (key !== "order" && key !== "reach") report.error("tools", `${key} is not a field the game knows (it knows order, reach)`);
      const order = raw.tools.order;
      if (order !== undefined) {
        if (!Array.isArray(order) || order.some((kind) => typeof kind !== "string" || !ID.test(kind))) report.error("tools", `order must be a list of tool kinds (got ${show(order)})`);
        else if (new Set(order).size !== order.length) report.error("tools", "order lists a kind of tool twice");
        else if (refs.tools) for (const kind of order as string[]) if (!refs.tools.has(kind)) report.error("tools", `order: "${kind}" is not a tool of any item in items.json (the tools are ${oneOf([...refs.tools])})`);
      }
      if (raw.tools.reach !== undefined) checkShape(raw.tools.reach, REACH, "reach", "tools", report);
    }
  }
  if (raw.quests !== undefined) {
    if (!isRecord(raw.quests)) report.error("quests", `must be an object with ${Object.keys(QUESTS).join(" and ")} (got ${show(raw.quests)})`);
    else {
      // Both are optional: only what is given is checked, and an unknown name is refused.
      for (const key of Object.keys(raw.quests)) {
        if (!(key in QUESTS)) report.error("quests", `${key} is not a field the game knows (it knows ${Object.keys(QUESTS).join(", ")})`);
        else checkShape(raw.quests[key], QUESTS[key], key, "quests", report);
      }
    }
  }

  if (typeof raw.title !== "string" || raw.title === "") report.error("title", "must be a key of content/i18n/*.json");
  else if (refs.labels && !refs.labels.has(raw.title)) report.error("title", `"${raw.title}" is not a key of content/i18n/*.json`);

  if (typeof raw.startMap !== "string" || raw.startMap === "") report.error("startMap", "must name a map of content/maps");
  else if (refs.maps && !refs.maps.has(raw.startMap)) report.error("startMap", `"${raw.startMap}" is not a map of content/maps (there are ${oneOf([...refs.maps])})`);

  if (!isRecord(raw.hero)) report.error("hero", `must be an object (got ${show(raw.hero)})`);
  else {
    checkFields(raw.hero, HERO, ["character", "combo", ...Object.keys(HERO_OPTIONAL)], "hero", report);
    for (const [key, shape] of Object.entries(HERO_OPTIONAL)) if (raw.hero[key] !== undefined) checkShape(raw.hero[key], shape, key, "hero", report);
    if (raw.hero.combo !== undefined) {
      if (!Array.isArray(raw.hero.combo) || raw.hero.combo.length === 0) report.error("hero", `combo must be a list of swings (got ${show(raw.hero.combo)})`);
      else raw.hero.combo.forEach((hit, index) => checkShape(hit, COMBO_HIT, `combo[${index}]`, "hero", report));
    }
    const character = raw.hero.character;
    if (typeof character !== "string") report.error("hero", "needs a character: the id of a sheet in characters.json");
    else if (refs.characters && !refs.characters.has(character)) report.error("hero", `character "${character}" is not in characters.json`);
  }
  return { manifest: report.errors.length === 0 ? (raw as unknown as GameManifest) : null, errors: report.errors };
}
