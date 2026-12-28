import { Report, checkFields, checkShape, isRecord, num, oneOf, show } from "./schema";

// Synthesised sound effects (content/sounds.json): `{ "<name>": Voice[] }`. Each sound is a
// small recipe of 1 to 8 oscillator or filtered-noise voices played by Web Audio in the browser.

export const WAVES = ["square", "triangle", "sawtooth", "sine", "noise"] as const;
export type Wave = (typeof WAVES)[number];

export const CURVES = ["exp", "lin"] as const;
export type Curve = (typeof CURVES)[number];

export type Voice = {
  wave: Wave;
  /** Starting pitch in Hz (or low-pass cutoff in Hz for noise). */
  from: number;
  /** Ending pitch or cutoff in Hz; stays flat at `from` when omitted. */
  to?: number;
  /** Delay from the start of the sound, in ms (default 0). */
  at?: number;
  /** Duration of this voice, in ms. */
  ms: number;
  /** Peak loudness, 0 to 1 (default 0.3). */
  gain?: number;
  /** Shape of the pitch and loudness ramps (default "exp"). */
  curve?: Curve;
};

/** Every sound name the engine may ask the player for. */
export const SOUND_NAMES = [
  "swing",
  "hit",
  "hurt",
  "kill",
  "roll",
  "break",
  "coin",
  "item",
  "heart",
  "scrap",
  "page",
  "stone",
  "wrong",
  "solved",
  "push",
  "plate",
  "shut",
  "open",
  "unlock",
  "passage",
  "shot",
  "deflect",
  "charge",
  "spin",
  "boss",
  "step_talk",
  "select",
  "achievement",
  "rain",
] as const;

export type SoundName = (typeof SOUND_NAMES)[number];

/**
 * The sounds that go on until they are told to stop. Their voices play all together without an end: `ms` is
 * how long a voice takes to swell from `from` to `to` and back.
 */
export const LOOPING_SOUNDS: readonly SoundName[] = ["rain"];

export type Sounds = Partial<Record<SoundName, Voice[]>>;

export type SoundsResult = { sounds: Sounds; errors: string[] };

export const DEFAULT_GAIN = 0.3;
export const MAX_VOICES = 8;

const KNOWN_NAMES: ReadonlySet<string> = new Set(SOUND_NAMES);
const KNOWN_WAVES: ReadonlySet<string> = new Set(WAVES);
const KNOWN_CURVES: ReadonlySet<string> = new Set(CURVES);

const HZ = num({ min: 20, max: 12000 });
const MS = num({ min: 5, max: 3000 });
const AT = num({ min: 0, max: 3000 });
const GAIN = num({ min: 0, max: 1 });

const REQUIRED_NUMBERS = { from: HZ, ms: MS };
const OPTIONAL_NUMBERS = { to: HZ, at: AT, gain: GAIN };
const VOICE_SKIP = ["wave", "curve", ...Object.keys(OPTIONAL_NUMBERS)];

function parseVoice(entry: unknown, where: string, report: Report): Voice | null {
  if (!isRecord(entry)) {
    report.error(where, `is not an object (got ${show(entry)})`);
    return null;
  }
  const mark = report.errors.length;

  if (typeof entry.wave !== "string" || !KNOWN_WAVES.has(entry.wave)) {
    report.error(where, `wave must be ${oneOf(WAVES)} (got ${show(entry.wave)})`);
  }
  checkFields(entry, REQUIRED_NUMBERS, VOICE_SKIP, where, report);
  for (const [key, shape] of Object.entries(OPTIONAL_NUMBERS)) {
    if (entry[key] !== undefined) checkShape(entry[key], shape, key, where, report);
  }
  if (entry.curve !== undefined && (typeof entry.curve !== "string" || !KNOWN_CURVES.has(entry.curve))) {
    report.error(where, `curve must be ${oneOf(CURVES)} (got ${show(entry.curve)})`);
  }

  if (!report.cleanSince(mark)) return null;
  const voice: Voice = {
    wave: entry.wave as Wave,
    from: entry.from as number,
    ms: entry.ms as number,
  };
  if (entry.to !== undefined) voice.to = entry.to as number;
  if (entry.at !== undefined) voice.at = entry.at as number;
  if (entry.gain !== undefined) voice.gain = entry.gain as number;
  if (entry.curve !== undefined) voice.curve = entry.curve as Curve;
  return voice;
}

/**
 * Reads sounds.json: `{ "<name>": Voice[] }`. Problems are collected, never thrown,
 * so one run lists every mistake at once.
 */
export function parseSounds(raw: unknown, file = "sounds.json"): SoundsResult {
  const report = new Report(file);
  const sounds: Sounds = {};
  if (!isRecord(raw)) {
    return { sounds, errors: [`${file}: must be an object mapping sound names to voice lists (got ${show(raw)})`] };
  }

  for (const [name, value] of Object.entries(raw)) {
    const where = `sound "${name}"`;
    if (!KNOWN_NAMES.has(name)) {
      report.error(where, `is not a sound name the game knows (it knows ${SOUND_NAMES.join(", ")})`);
      continue;
    }
    if (!Array.isArray(value)) {
      report.error(where, `must be a list of 1 to ${MAX_VOICES} voices (got ${show(value)})`);
      continue;
    }
    const mark = report.errors.length;
    if (value.length < 1 || value.length > MAX_VOICES) {
      report.error(where, `must have between 1 and ${MAX_VOICES} voices (got ${value.length})`);
    }
    const voices: Voice[] = [];
    value.forEach((entry, index) => {
      const voice = parseVoice(entry, `${where} voice ${index + 1}`, report);
      if (voice) voices.push(voice);
    });
    if (report.cleanSince(mark)) sounds[name as SoundName] = voices;
  }

  return { sounds, errors: report.errors };
}

/** Total length of a sound in ms, from 0 to the end of its last voice. */
export function soundLength(voices: readonly Voice[] | undefined): number {
  if (!voices || voices.length === 0) return 0;
  let total = 0;
  for (const voice of voices) {
    const end = (voice.at ?? 0) + voice.ms;
    if (end > total) total = end;
  }
  return total;
}
