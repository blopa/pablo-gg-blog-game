import { TILE } from "./config";
import { Report, checkShape, isId, isRecord, num, obj, positive, show } from "./schema";
import type { AnimSpec, AttackTiming, BodyBox, FrameSize } from "./sprites";

// The character catalog (content/characters.json): which sheets exist, which layers of art are
// drawn on top of each other to make them, their animations, where their feet are and their swing.
// Everything that uses a character (the hero, an enemy, an NPC's look) names it by id.
//
//   {
//     "defaults": { "frame": { "width", "height" }, "feet": { "x", "y" }, "body": { "width", "height", "offsetX", "offsetY" } },
//     "animSets": { "<set>": [ { "key", "frameRate", "repeat" }, ... ] },
//     "characters": [
//       { "id", "layers": [ { "dir", "prefix" } ], "anims": "<set>" | [ ... ], "frameRates"?: { "<key>": n },
//         "attack"?: { "frames", "strikeFrom", "strikeTo" }, "frame"?, "feet"?, "body"? }
//     ]
//   }

export type CharacterSource = {
  id: string;
  /** Folders under content/assets, drawn bottom to top, and the file name prefix in each. */
  layers: { dir: string; prefix: string }[];
  anims: AnimSpec[];
  frame: FrameSize;
  /** Where the feet are inside a frame, in pixels: the sprite's origin, so its position is where it stands. */
  feet: { x: number; y: number };
  body: BodyBox;
  /** The swing, for characters that fight. Its frame rate is the one of the `attack` animation. */
  attack?: AttackTiming;
};

export type CharactersResult = { sources: CharacterSource[]; errors: string[] };

const FRAME = obj({ width: positive(true), height: positive(true) });
const FEET = obj({ x: num({ min: 0 }), y: num({ min: 0 }) });
const BODY = obj({ width: positive(true), height: positive(true), offsetX: num({ min: 0, integer: true }), offsetY: num({ min: 0, integer: true }) });

const FIELDS = ["id", "layers", "anims", "frameRates", "attack", "frame", "feet", "body"];

function readAnims(value: unknown, where: string, report: Report): AnimSpec[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    report.error(where, `needs a list of animations (got ${show(value)})`);
    return null;
  }
  const mark = report.errors.length;
  const keys = new Set<string>();
  value.forEach((anim, index) => {
    const at = `${where} animation ${index + 1}`;
    if (!isRecord(anim)) return report.error(at, "is not an object");
    if (typeof anim.key !== "string" || !/^[a-z][a-z0-9_]*$/.test(anim.key)) report.error(at, `needs a key like "walk" (got ${show(anim.key)})`);
    else if (keys.has(anim.key)) report.error(at, `"${anim.key}" appears twice`);
    else keys.add(anim.key);
    checkShape(anim.frameRate, positive(), "frameRate", at, report);
    if (anim.repeat !== -1 && !(typeof anim.repeat === "number" && Number.isInteger(anim.repeat) && anim.repeat >= 0)) {
      report.error(at, `repeat must be -1 (loop) or how many extra times to play (0 plays once) (got ${show(anim.repeat)})`);
    }
  });
  return report.cleanSince(mark) ? (value as AnimSpec[]) : null;
}

/**
 * Reads characters.json. Problems are collected, not thrown, so one run lists them all. Whether the
 * art for every layer and animation exists is the build's job (it is the one that reads the strips).
 */
export function parseCharacters(raw: unknown, file = "characters.json"): CharactersResult {
  const report = new Report(file);
  const sources: CharacterSource[] = [];
  if (!isRecord(raw)) return { sources, errors: [`${file}: must be an object with defaults, animSets and characters`] };

  const defaults = isRecord(raw.defaults) ? raw.defaults : {};
  if (raw.defaults !== undefined && !isRecord(raw.defaults)) report.error("defaults", "must be an object");

  const sets = new Map<string, AnimSpec[]>();
  if (raw.animSets !== undefined) {
    if (!isRecord(raw.animSets)) report.error("animSets", "must be an object of named animation lists");
    else {
      for (const [name, list] of Object.entries(raw.animSets)) {
        const anims = readAnims(list, `animSets.${name}`, report);
        if (anims) sets.set(name, anims);
      }
    }
  }

  if (!Array.isArray(raw.characters) || raw.characters.length === 0) {
    report.error("characters", "must be a list of characters");
    return { sources, errors: report.errors };
  }

  // Every id met so far, good entry or not, so a repeat is found even when the first one has other problems.
  const seen = new Set<string>();
  raw.characters.forEach((entry, index) => {
    if (!isRecord(entry)) return report.error(`character #${index + 1}`, "is not an object");
    const id = entry.id;
    const where = isId(id) ? `character "${id}"` : `character #${index + 1}`;
    const mark = report.errors.length;
    if (!isId(id)) report.error(where, `needs an id of lowercase letters, digits and underscores (got ${show(id)})`);
    else if (seen.has(id)) report.error(where, "appears twice");
    else seen.add(id);

    for (const key of Object.keys(entry)) if (!FIELDS.includes(key)) report.error(where, `${key} is not a field the game knows (it knows ${FIELDS.join(", ")})`);

    const layers = entry.layers;
    if (!Array.isArray(layers) || layers.length === 0) report.error(where, "needs layers: a list of { dir, prefix }, bottom first");
    else {
      layers.forEach((layer, at) => {
        if (!isRecord(layer) || typeof layer.dir !== "string" || layer.dir === "" || typeof layer.prefix !== "string") {
          report.error(where, `layer ${at + 1} needs a dir (a folder under content/assets) and a prefix (got ${show(layer)})`);
        } else if (layer.dir.includes("..") || layer.dir.startsWith("/")) report.error(where, `layer ${at + 1} dir must stay inside content/assets`);
      });
    }

    let anims: AnimSpec[] | null = null;
    if (typeof entry.anims === "string") {
      anims = sets.get(entry.anims) ?? null;
      if (!anims) report.error(where, `anims names the set "${entry.anims}", which animSets does not have (it has ${[...sets.keys()].join(", ") || "none"})`);
    } else anims = readAnims(entry.anims, where, report);

    if (entry.frameRates !== undefined) {
      if (!isRecord(entry.frameRates)) report.error(where, "frameRates must be an object of animation key to frame rate");
      else if (anims) {
        for (const [key, rate] of Object.entries(entry.frameRates)) {
          if (!anims.some((anim) => anim.key === key)) report.error(where, `frameRates.${key}: there is no "${key}" animation`);
          checkShape(rate, positive(), `frameRates.${key}`, where, report);
        }
      }
    }

    const frame = entry.frame ?? defaults.frame;
    const feet = entry.feet ?? defaults.feet;
    const body = entry.body ?? defaults.body;
    checkShape(frame, FRAME, "frame", where, report);
    checkShape(feet, FEET, "feet", where, report);
    checkShape(body, BODY, "body", where, report);
    if (isRecord(body) && typeof body.width === "number" && body.width > TILE) report.error(where, `body.width (${body.width}) must be at most ${TILE}: anything wider than a tile catches on the walls of every gap (the hurtbox may be as big as the art)`);

    let attack: AttackTiming | undefined;
    if (entry.attack !== undefined) {
      const strike = entry.attack;
      if (!isRecord(strike)) report.error(where, "attack must be { frames, strikeFrom, strikeTo }");
      else {
        checkShape(strike, obj({ frames: positive(true), strikeFrom: num({ min: 0, integer: true }), strikeTo: num({ min: 0, integer: true }) }), "attack", where, report);
        if (report.cleanSince(mark)) {
          const { frames, strikeFrom, strikeTo } = strike as { frames: number; strikeFrom: number; strikeTo: number };
          if (strikeFrom < 1 || strikeTo < strikeFrom || strikeTo >= frames) {
            report.error(where, `attack must strike inside the swing: 1 <= strikeFrom <= strikeTo < frames (got ${strikeFrom}, ${strikeTo}, ${frames})`);
          }
          const attackAnim = anims?.find((anim) => anim.key === "attack");
          if (!attackAnim) report.error(where, 'has an attack but no "attack" animation');
          else {
            const rate = (isRecord(entry.frameRates) ? (entry.frameRates.attack as number | undefined) : undefined) ?? attackAnim.frameRate;
            attack = { frames, frameRate: rate, strikeFrom, strikeTo };
          }
        }
      }
    }

    if (report.cleanSince(mark) && isId(id) && anims) {
      const rates = isRecord(entry.frameRates) ? (entry.frameRates as Record<string, number>) : {};
      const frameSize = frame as FrameSize;
      const feetAt = feet as { x: number; y: number };
      if (feetAt.x > frameSize.width || feetAt.y > frameSize.height) {
        report.error(where, `feet (${feetAt.x}, ${feetAt.y}) must be inside the ${frameSize.width}x${frameSize.height} frame`);
        return;
      }
      sources.push({
        id,
        layers: (layers as { dir: string; prefix: string }[]).map(({ dir, prefix }) => ({ dir, prefix })),
        anims: anims.map((anim) => ({ key: anim.key, frameRate: rates[anim.key] ?? anim.frameRate, repeat: anim.repeat })),
        frame: frameSize,
        feet: feetAt,
        body: body as BodyBox,
        ...(attack ? { attack } : {}),
      });
    }
  });
  return { sources, errors: report.errors };
}

/** Checks that a character has the animations something needs, for the build's cross-file checks. */
export function missingAnims(source: Pick<CharacterSource, "anims">, needed: readonly string[]): string[] {
  return needed.filter((key) => !source.anims.some((anim) => anim.key === key));
}
