// Sprite sheet layout for the characters. Every source strip is a single row of frames, so a
// character becomes one sheet with a row per animation. The build (build-assets.ts) writes the sheet and
// its manifest from content/characters.json (parsed by characters.ts), and the Phaser layer reads
// the manifest to create the animations: nothing about frame counts is written twice.

export type FrameSize = { width: number; height: number };

export type AnimSpec = {
  /** Animation key, e.g. "walk". It is also the middle of the source file name: `base_walk_strip8.png`. */
  key: string;
  frameRate: number;
  /** Phaser repeat: -1 loops, 0 plays once. */
  repeat: number;
};

export type AnimEntry = {
  /** Index of the first frame in the sheet. */
  start: number;
  frames: number;
  frameRate: number;
  repeat: number;
};

export type SheetManifest = {
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  anims: Record<string, AnimEntry>;
};

/** The number of frames a strip holds, from its file name: `base_idle_strip9.png` is 9. */
export function stripFrames(fileName: string): number {
  const match = /_strip(\d+)\.png$/i.exec(fileName);
  if (!match) throw new Error(`Not an animation strip: ${fileName}`);
  return Number(match[1]);
}

/** Lays the animations out one per row, in the order given, and returns where each one starts. */
export function buildManifest(entries: { spec: AnimSpec; frames: number }[], frame: FrameSize): SheetManifest {
  const columns = Math.max(1, ...entries.map((entry) => entry.frames));
  const anims: Record<string, AnimEntry> = {};
  entries.forEach(({ spec, frames }, row) => {
    anims[spec.key] = { start: row * columns, frames, frameRate: spec.frameRate, repeat: spec.repeat };
  });
  return { frameWidth: frame.width, frameHeight: frame.height, columns, rows: entries.length, anims };
}

/**
 * The sword swing of a character, read off its attack strip: the blade is up for the first frames,
 * the arc and the hit are frames `strikeFrom` to `strikeTo` (counting from 0), the rest is the
 * follow-through. `frames` is checked against the strip by the build.
 */
export type AttackTiming = { frames: number; frameRate: number; strikeFrom: number; strikeTo: number };

export type SwingTimes = { windupMs: number; activeMs: number; totalMs: number };

/** The swing as times: when the hit starts, how long it lasts, and when the whole animation is over. */
export function attackMs(timing: AttackTiming): SwingTimes {
  const frame = 1000 / timing.frameRate;
  return {
    windupMs: timing.strikeFrom * frame,
    activeMs: (timing.strikeTo - timing.strikeFrom + 1) * frame,
    totalMs: timing.frames * frame,
  };
}

/** The physics body every character has at its feet, in pixels of its frame. */
export type BodyBox = { width: number; height: number; offsetX: number; offsetY: number };

/**
 * A built character, as the build writes it to public/game/characters/index.json: its sheet layout,
 * where its feet are (as a Phaser origin), its body, and its swing when it has one.
 */
export type CharacterSheet = SheetManifest & {
  id: string;
  origin: { x: number; y: number };
  body: BodyBox;
  attack?: AttackTiming;
};
