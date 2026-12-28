import { describe, expect, it } from "vitest";
import { attackMs, buildManifest, stripFrames } from "@/lib/sprites";
import { sources } from "./content";

const frame = { width: 96, height: 64 };

describe("stripFrames", () => {
  it("reads the frame count from the file name", () => {
    expect(stripFrames("base_idle_strip9.png")).toBe(9);
    expect(stripFrames("spr_hammering_strip23.png")).toBe(23);
    expect(stripFrames("SKELETON_IDLE_STRIP6.PNG")).toBe(6);
  });

  it("rejects files that are not strips", () => {
    expect(() => stripFrames("base_idle.png")).toThrow("Not an animation strip: base_idle.png");
    expect(() => stripFrames("base_idle_strip9.gif")).toThrow();
  });
});

describe("buildManifest", () => {
  const spec = (key: string) => ({ key, frameRate: 10, repeat: -1 });

  it("puts one animation per row and starts each one at the beginning of its row", () => {
    const manifest = buildManifest(
      [
        { spec: spec("idle"), frames: 9 },
        { spec: spec("walk"), frames: 8 },
        { spec: spec("death"), frames: 13 },
      ],
      frame,
    );
    expect(manifest.columns).toBe(13);
    expect(manifest.rows).toBe(3);
    expect(manifest.anims.idle).toEqual({ start: 0, frames: 9, frameRate: 10, repeat: -1 });
    expect(manifest.anims.walk.start).toBe(13);
    expect(manifest.anims.death.start).toBe(26);
    expect(manifest.frameWidth).toBe(96);
    expect(manifest.frameHeight).toBe(64);
  });

  it("takes the frame size it is given, not a fixed one", () => {
    const manifest = buildManifest([{ spec: spec("idle"), frames: 2 }], { width: 32, height: 48 });
    expect([manifest.frameWidth, manifest.frameHeight]).toEqual([32, 48]);
  });

  it("keeps the frame rate and repeat of each spec", () => {
    const manifest = buildManifest([{ spec: { key: "attack", frameRate: 20, repeat: 0 }, frames: 10 }], frame);
    expect(manifest.anims.attack).toMatchObject({ frameRate: 20, repeat: 0 });
  });

  it("has at least one column, even with no animations", () => {
    expect(buildManifest([], frame).columns).toBe(1);
  });
});

describe("attack timing", () => {
  it("turns frames into milliseconds: wind-up, hit window and the whole swing", () => {
    expect(attackMs({ frames: 10, frameRate: 20, strikeFrom: 4, strikeTo: 6 })).toEqual({ windupMs: 200, activeMs: 150, totalMs: 500 });
  });
});

describe("the characters of content/characters.json", () => {
  const attackers = sources.filter((source) => source.attack);

  it("have no duplicate animation keys", () => {
    for (const source of sources) {
      const keys = source.anims.map((anim) => anim.key);
      expect(new Set(keys).size, source.id).toBe(keys.length);
    }
  });

  it("only loop idle and movement animations", () => {
    for (const source of sources) {
      for (const anim of source.anims) {
        const loops = ["idle", "walk", "run"].includes(anim.key);
        expect(anim.repeat, `${source.id}/${anim.key}`).toBe(loops ? -1 : 0);
      }
    }
  });

  it("play their attack animation at the frame rate their swing is timed with", () => {
    for (const source of attackers) expect(source.attack!.frameRate, source.id).toBe(source.anims.find((anim) => anim.key === "attack")!.frameRate);
  });

  it("have a hit window inside the swing", () => {
    for (const { attack, id } of attackers.map((source) => ({ attack: source.attack!, id: source.id }))) {
      expect(attack.strikeFrom, id).toBeGreaterThan(0);
      expect(attack.strikeTo, id).toBeGreaterThanOrEqual(attack.strikeFrom);
      expect(attack.strikeTo, id).toBeLessThan(attack.frames);
    }
  });

  it("keep the goblin's wind-up slower than the hero's, so it can be read", () => {
    const windup = (id: string) => attackMs(sources.find((source) => source.id === id)!.attack!).windupMs;
    expect(windup("goblin")).toBeGreaterThan(windup("hero"));
  });
});
