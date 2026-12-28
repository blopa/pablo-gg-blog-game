import { describe, expect, it } from "vitest";
import { LOOPING_SOUNDS, SOUND_NAMES, parseSounds, soundLength, type Voice } from "@/lib/sounds";
import { readContent } from "./content";

const voice: Voice = { wave: "square", from: 440, ms: 100 };

describe("parseSounds", () => {
  it("reads valid sounds with all supported waves and optional fields", () => {
    const raw = {
      coin: [
        { wave: "square", from: 660, ms: 60, gain: 0.2, curve: "exp" },
        { wave: "sine", from: 880, to: 990, at: 50, ms: 120, gain: 0.15, curve: "lin" },
      ],
      shut: [
        { wave: "noise", from: 500, to: 120, ms: 160 },
        { wave: "triangle", from: 140, to: 60, ms: 180 },
      ],
      wrong: [{ wave: "sawtooth", from: 130, ms: 200, gain: 0 }],
    };
    const { sounds, errors } = parseSounds(raw);
    expect(errors).toEqual([]);
    expect(sounds).toEqual(raw);
  });

  it("allows an empty or partial sound table", () => {
    expect(parseSounds({})).toEqual({ sounds: {}, errors: [] });
    const { sounds, errors } = parseSounds({ select: [voice] });
    expect(errors).toEqual([]);
    expect(Object.keys(sounds)).toEqual(["select"]);
  });

  it("rejects something that is not an object", () => {
    expect(parseSounds([])).toEqual({ sounds: {}, errors: [expect.stringMatching(/^sounds\.json: must be an object/)] });
    expect(parseSounds(null).errors[0]).toMatch(/^sounds\.json: must be an object/);
    expect(parseSounds("loud").errors[0]).toMatch(/^sounds\.json: must be an object/);
  });

  it("collects every problem across entries and keeps the valid ones", () => {
    const nine = Array.from({ length: 9 }, () => voice);
    const { sounds, errors } = parseSounds(
      {
        coin: [voice],
        kaboom: [voice],
        hit: "bang",
        hurt: [],
        kill: nine,
        roll: ["not-a-voice"],
        break: [{ wave: "pulse", from: 10, to: 20000, at: -1, ms: 2, gain: 1.5, curve: "log", extra: 1 }],
        open: [{ ms: 5000, at: 4000, gain: -0.1 }],
      },
      "sfx.json",
    );

    expect(Object.keys(sounds)).toEqual(["coin"]);
    expect(errors).toEqual([
      expect.stringMatching(/^sfx\.json: sound "kaboom": is not a sound name the game knows/),
      expect.stringMatching(/^sfx\.json: sound "hit": must be a list of 1 to 8 voices/),
      expect.stringMatching(/^sfx\.json: sound "hurt": must have between 1 and 8 voices \(got 0\)/),
      expect.stringMatching(/^sfx\.json: sound "kill": must have between 1 and 8 voices \(got 9\)/),
      expect.stringMatching(/^sfx\.json: sound "roll" voice 1: is not an object/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: wave must be square, triangle, sawtooth, sine or noise/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: from must be at least 20/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: ms must be at least 5/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: extra is not a field the game knows/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: to must be at most 12000/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: at must be at least 0/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: gain must be at most 1/),
      expect.stringMatching(/^sfx\.json: sound "break" voice 1: curve must be exp or lin/),
      expect.stringMatching(/^sfx\.json: sound "open" voice 1: wave must be square, triangle, sawtooth, sine or noise/),
      expect.stringMatching(/^sfx\.json: sound "open" voice 1: from must be a number/),
      expect.stringMatching(/^sfx\.json: sound "open" voice 1: ms must be at most 3000/),
      expect.stringMatching(/^sfx\.json: sound "open" voice 1: at must be at most 3000/),
      expect.stringMatching(/^sfx\.json: sound "open" voice 1: gain must be at least 0/),
    ]);
  });

  it("checks boundary values for Hz, ms, at and gain", () => {
    const valid = parseSounds({
      swing: [{ wave: "sine", from: 20, to: 12000, at: 0, ms: 5, gain: 0 }],
      boss: [{ wave: "noise", from: 12000, to: 20, at: 3000, ms: 3000, gain: 1 }],
    });
    expect(valid.errors).toEqual([]);

    const bad = parseSounds({
      swing: [{ wave: "sine", from: 12001, to: 19, ms: Number.NaN }],
    });
    expect(bad.errors).toEqual([
      expect.stringMatching(/sound "swing" voice 1: from must be at most 12000/),
      expect.stringMatching(/sound "swing" voice 1: ms must be a number/),
      expect.stringMatching(/sound "swing" voice 1: to must be at least 20/),
    ]);
  });
});

describe("soundLength", () => {
  it("is 0 for empty or missing voices", () => {
    expect(soundLength(undefined)).toBe(0);
    expect(soundLength([])).toBe(0);
  });

  it("returns the end time of the voice that finishes last", () => {
    expect(soundLength([{ wave: "square", from: 440, ms: 120 }])).toBe(120);
    expect(
      soundLength([
        { wave: "triangle", from: 200, ms: 300 },
        { wave: "square", from: 400, at: 100, ms: 80 },
      ]),
    ).toBe(300);
    expect(
      soundLength([
        { wave: "triangle", from: 200, ms: 100 },
        { wave: "square", from: 400, at: 150, ms: 200 },
      ]),
    ).toBe(350);
  });
});

describe("LOOPING_SOUNDS", () => {
  it("are sounds like the others", () => {
    expect(LOOPING_SOUNDS).toContain("rain");
    for (const name of LOOPING_SOUNDS) expect(SOUND_NAMES).toContain(name);
  });
});

describe("content/sounds.json", () => {
  it("parses cleanly and defines every sound in SOUND_NAMES", () => {
    const { sounds, errors } = parseSounds(readContent("sounds.json"));
    expect(errors).toEqual([]);
    for (const name of SOUND_NAMES) {
      const voices = sounds[name];
      expect(voices, `missing sound "${name}"`).toBeDefined();
      expect(voices!.length, `sound "${name}" voice count`).toBeGreaterThanOrEqual(1);
      expect(soundLength(voices), `sound "${name}" length`).toBeGreaterThan(0);
      for (const entry of voices!) {
        expect(entry.gain ?? 0.3, `sound "${name}" gain`).toBeLessThanOrEqual(0.3);
      }
    }
    expect(Object.keys(sounds).sort()).toEqual([...SOUND_NAMES].sort());
  });
});
