import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InlinedTileset } from "@/lib/collision";
import { type Rgb, brightness, parseColor } from "@/lib/color";
import { DEPTH } from "@/lib/depth";
import type { GameManifest } from "@/lib/manifest";
import Sky from "@/lib/phaser/Sky";
import { type SkyMode, type SkyRules, ambientLight, minutesUntil, skyMinutes, weatherAt } from "@/lib/sky";
import { createState, getCounter, hasFlag } from "@/lib/state";
import type { TiledMap } from "@/lib/tiled";
import { game } from "../content";
import { drawn, fakeWorld } from "./fake-world";

// The sky draws on plain canvases, so here it runs against small ones that keep their pixels: what the player
// would see can be read back, without a browser.

const MULTIPLY = 2;
const CANVAS = 1;
const WEBGL = 2;
vi.mock("phaser", () => ({ default: { Scene: class {}, BlendModes: { MULTIPLY: 2 }, CANVAS: 1, WEBGL: 2 } }));

class SoftCanvas {
  private size = { width: 1, height: 1 };
  data = new Uint8ClampedArray(4);
  readonly context = new SoftContext(this);

  get width() {
    return this.size.width;
  }
  set width(width: number) {
    this.resize(width, this.size.height);
  }
  get height() {
    return this.size.height;
  }
  set height(height: number) {
    this.resize(this.size.width, height);
  }
  getContext() {
    return this.context;
  }
  at(x: number, y: number): Rgb {
    const at = (y * this.width + x) * 4;
    return [this.data[at], this.data[at + 1], this.data[at + 2]];
  }
  private resize(width: number, height: number) {
    this.size = { width, height };
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

class SoftContext {
  fillStyle = "#000000";
  globalCompositeOperation = "source-over";

  constructor(private readonly canvas: SoftCanvas) {}

  private put(x: number, y: number, color: ArrayLike<number>, alpha: number) {
    const { width, height, data } = this.canvas;
    if (x < 0 || y < 0 || x >= width || y >= height || alpha === 0) return;
    const at = (y * width + x) * 4;
    for (let part = 0; part < 3; part++) data[at + part] = this.globalCompositeOperation === "lighten" ? Math.max(data[at + part], color[part]) : color[part];
    data[at + 3] = alpha;
  }
  fillRect(left: number, top: number, width: number, height: number) {
    const color = this.fillStyle.startsWith("#") ? parseColor(this.fillStyle) : this.fillStyle.match(/\d+/g)!.map(Number);
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) this.put(x, y, color, 255);
  }
  clearRect() {
    this.canvas.data.fill(0);
  }
  /** Either whole at a spot, or a piece of it at the same size. */
  drawImage(image: SoftCanvas, ...at: number[]) {
    const [cutX, cutY, width, height, left, top] = at.length === 2 ? [0, 0, image.width, image.height, at[0], at[1]] : at;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const from = ((cutY + y) * image.width + cutX + x) * 4;
        this.put(left + x, top + y, image.data.subarray(from, from + 3), image.data[from + 3]);
      }
  }
  getImageData() {
    return { data: this.canvas.data };
  }
}

const soft = (width: number, height: number) => Object.assign(new SoftCanvas(), { width, height });

beforeEach(() => {
  const real = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => (tag === "canvas" ? new SoftCanvas() : real(tag))) as never);
});
afterEach(() => vi.restoreAllMocks());

const HOUR = 60_000;
const NOON = 0;
const MIDNIGHT = 12 * HOUR;
const rules: SkyRules = {
  dayMinutes: 24,
  startHour: 12,
  seed: 1,
  night: { from: 20, to: 6 },
  light: [
    { hour: 5, color: "#6070b0" },
    { hour: 8, color: "#ffffff" },
    { hour: 17, color: "#ffffff" },
    { hour: 20, color: "#6070b0" },
  ],
  lamp: "#ffe9c0",
  lantern: 40,
  window: { glass: "#262b44", lit: "#fee761" },
  weatherHours: 3,
};
const rain = { chance: 1, shade: "#b0c0e0", drops: 60, speed: 300, slant: 0.2 };
const wet: SkyRules = { ...rules, weather: { rain } };

/** The effects of game.json as the game loads them: the build adds how many frames a strip has. */
const strips = Object.fromEntries(Object.entries(game.effects!).map(([slot, spec]) => [slot, { ...spec, frames: Number(/_strip(\d+)\./.exec(spec!.image)![1]) }])) as NonNullable<GameManifest["effects"]>;

/** A picture on the stage, with what it shows. */
type Shown = ReturnType<typeof drawn> & { key: string; frame: number; blend: number };

function start(sky: SkyRules | undefined = rules, { mode, effects = strips, renderer = WEBGL }: { mode?: Exclude<SkyMode, "open">; effects?: GameManifest["effects"]; renderer?: number } = {}) {
  const fake = fakeWorld([], { state: createState() });
  const images: Shown[] = [];
  const textures = new Map<string, { width: number; height: number; canvas: SoftCanvas; context: SoftContext; refresh: () => void }>();
  const camera = { scrollX: 100, scrollY: 200 };
  const scale = { width: 384, height: 216 };
  const draw = { type: renderer, blendModes: [] as string[] };
  const stage = {
    game: { renderer: draw },
    scale,
    cameras: { main: camera },
    textures: {
      exists: (key: string) => textures.has(key),
      createCanvas: (key: string, width: number, height: number) => {
        const canvas = soft(width, height);
        textures.set(key, { width, height, canvas, context: canvas.context, refresh: vi.fn() });
        return textures.get(key);
      },
      remove: (key: string) => void textures.delete(key),
    },
    add: {
      image: (x: number, y: number, key: string) => {
        const image = drawn(x, y) as Shown;
        Object.assign(image, { key, frame: 0, blend: 0 });
        Object.assign(image, {
          setTexture: (name: string, frame: number) => Object.assign(image, { key: name, frame }),
          setBlendMode: (blend: number) => Object.assign(image, { blend }),
        });
        images.push(image);
        return image;
      },
    },
  };
  const world = Object.assign(fake.world, { stage, rt: { ...fake.world.rt, game: { ...game, effects, sky } } });
  world.contract.info = mode ? { sky: mode } : {};
  fake.stand(300, 300);
  const made = new Sky(world);
  const picture = () => images.find((image) => image.key === "sky:light" && image.active && image.visible);
  return {
    ...fake,
    sky: made,
    images,
    textures,
    camera,
    scale,
    draw,
    picture,
    /** The colour the dark gives a spot of the world. */
    light: (x: number, y: number) => textures.get("sky:light")!.canvas.at(x - picture()!.x, y - picture()!.y),
    falling: () => images.filter((image) => image.visible && image.active && image.key.startsWith("effect:")),
    sounds: () => fake.seen.events.filter(([name]) => name === "ambience").map(([, payload]) => payload),
  };
}

const EMPTY = { width: 1, height: 1, layers: [] } as unknown as TiledMap;
const night = ambientLight(rules, skyMinutes(rules, MIDNIGHT));

describe("the light", () => {
  it("draws nothing by day, and at night one picture that multiplies, over the world and under what has to be read", () => {
    const { sky, picture, camera, scale } = start();
    sky.update(0, NOON, true);
    expect(picture()).toBeUndefined();
    expect(sky.dark).toBe(false);

    sky.update(0, MIDNIGHT, true);
    expect(sky.dark).toBe(true);
    const dark = picture()!;
    expect(dark.blend).toBe(MULTIPLY);
    expect(dark.depth).toBeLessThan(DEPTH.above - 1);
    expect(dark.depth).toBeGreaterThan(DEPTH.above - 100);
    // It covers the screen, with something to spare for a shake.
    expect(dark.x).toBeLessThan(camera.scrollX);
    expect(dark.y).toBeLessThan(camera.scrollY);
    expect(dark.x + scale.width).toBeGreaterThan(camera.scrollX);

    sky.update(0, MIDNIGHT * 2, true);
    expect(picture()).toBeUndefined();
  });

  it("is the colour of the hour, with the hero's lantern around his chest", () => {
    const { sky, light } = start();
    sky.update(0, MIDNIGHT, true);
    expect(light(110, 210)).toEqual(night);
    expect(brightness(light(300, 292))).toBeGreaterThan(brightness(night) + 0.2);
    // In rings with hard edges: no more colours than there are rings.
    const across = new Set(Array.from({ length: 100 }, (_, step) => light(250 + step, 292).join()));
    expect(across.size).toBe(5);
    expect(light(300 + 41, 292)).toEqual(night);
  });

  it("lights the lamps of the map, and where two meet it is as bright as the brighter one", () => {
    const world = start({ ...rules, lantern: 0 });
    const tilesets = [{ firstgid: 1, tiles: [{ id: 0, properties: [{ name: "light", value: 30 }] }] }] as unknown as InlinedTileset[];
    const data = Array.from({ length: 40 * 30 }, (_, index) => (index === 20 * 40 + 15 || index === 20 * 40 + 17 ? 1 : 0));
    world.sky.build({ width: 40, height: 30, layers: [{ id: 1, name: "props", type: "tilelayer", data }] } as unknown as TiledMap, tilesets);
    world.sky.update(0, MIDNIGHT, true);
    const middle = world.light(15 * 16 + 8, 20 * 16 + 8);
    expect(brightness(middle)).toBeGreaterThan(brightness(night) + 0.2);
    expect(world.light(17 * 16 + 8, 20 * 16 + 8)).toEqual(middle);
    expect(world.light(16 * 16 + 8, 20 * 16 + 8)).toEqual(middle);
    // The next map has none.
    world.sky.build(EMPTY, tilesets);
    world.sky.update(0, MIDNIGHT, true);
    expect(world.light(15 * 16 + 8, 20 * 16 + 8)).toEqual(night);
  });

  it("follows what glows for as long as it is there", () => {
    const { sky, light } = start({ ...rules, lantern: 0 });
    const shot = Object.assign(drawn(200, 300), { texture: { key: "effect:enemyShot" }, originY: 0.5, height: 8 });
    const plain = Object.assign(drawn(400, 300), { texture: { key: "effect:hit" }, originY: 0.5, height: 8 });
    sky.watch(shot as never);
    sky.watch(plain as never);
    sky.update(0, MIDNIGHT, true);
    expect(light(200, 300)).not.toEqual(night);
    expect(light(400, 300)).toEqual(night);
    shot.setPosition(240, 300);
    sky.update(0, MIDNIGHT, true);
    expect(light(200, 300)).toEqual(night);
    expect(light(240, 300)).not.toEqual(night);
    shot.setVisible(false);
    sky.update(0, MIDNIGHT, true);
    expect(light(240, 300)).toEqual(night);
    shot.setVisible(true);
    shot.destroy();
    sky.update(0, MIDNIGHT, true);
    expect(light(240, 300)).toEqual(night);
  });

  it("paints again only when something changed, and grows with the screen", () => {
    const { sky, textures, scale, camera, images } = start();
    const paints = () => vi.mocked(textures.get("sky:light")!.refresh).mock.calls.length;
    sky.update(0, MIDNIGHT, true);
    sky.update(16, MIDNIGHT, true);
    expect(paints()).toBe(1);
    camera.scrollX += 3;
    sky.update(32, MIDNIGHT, true);
    expect(paints()).toBe(2);
    scale.width = 500;
    sky.update(48, MIDNIGHT, true);
    expect(textures.get("sky:light")!.width).toBeGreaterThan(500);
    expect(images.filter((image) => image.key === "sky:light" && image.active)).toHaveLength(1);
  });

  it("teaches Phaser's plain canvas renderer to multiply, which it does not do by itself", () => {
    expect(start(rules, { renderer: CANVAS }).draw.blendModes[MULTIPLY]).toBe("multiply");
    expect(start(rules, { renderer: WEBGL }).draw.blendModes[MULTIPLY]).toBeUndefined();
  });
});

describe("the windows", () => {
  const tilesets = [{ firstgid: 1, tiles: [{ id: 4, properties: [{ name: "window", value: true }] }] }] as unknown as InlinedTileset[];
  /** A tile cut from a sheet, with two pixels of glass and one of another colour. */
  const pane = (x: number, y: number) => {
    const sheet = soft(32, 16);
    sheet.context.fillStyle = "#884422";
    sheet.context.fillRect(0, 0, 32, 16);
    sheet.context.fillStyle = "#262b44";
    sheet.context.fillRect(16 + 5, 6, 2, 1);
    return Object.assign(drawn(x, y), { texture: { key: "house" }, frame: { name: "4", cutX: 16, cutY: 0, source: { image: sheet } }, angle: 0, scaleX: 1, scaleY: 1, depth: 50 }) as never;
  };

  it("light up in the dark: the glass, and nothing else of the tile, just over it", () => {
    const { sky, images, textures } = start();
    expect([...sky.windows(tilesets)]).toEqual([5]);
    sky.window(pane(200, 300));
    const lit = images.at(-1)!;
    expect(lit).toMatchObject({ x: 200, y: 300, visible: false });
    expect(lit.depth).toBeGreaterThan(50);
    expect(lit.depth).toBeLessThan(50.0001);
    const { canvas } = textures.get(lit.key)!;
    expect([canvas.at(5, 6), canvas.at(6, 6)]).toEqual([parseColor("#fee761"), parseColor("#fee761")]);
    expect(Array.from({ length: 256 }, (_, index) => canvas.data[index * 4 + 3]).filter((alpha) => alpha > 0)).toHaveLength(2);

    sky.update(0, NOON, true);
    expect(lit.visible).toBe(false);
    sky.update(0, MIDNIGHT, true);
    expect(lit.visible).toBe(true);
    // The same tile again uses the picture there is.
    const before = textures.size;
    sky.window(pane(216, 300));
    expect(textures.size).toBe(before);
    sky.clear();
    expect(images.some((image) => image.key === lit.key && image.active)).toBe(false);
  });

  it("stay as they are in a game that says nothing about them", () => {
    const { sky, images } = start({ ...rules, window: undefined });
    expect(sky.windows(tilesets).size).toBe(0);
    sky.window(pane(200, 300));
    expect(images).toHaveLength(0);
  });
});

describe("the rain", () => {
  it("falls all over the screen and splashes on the ground, with the pictures of game.json", () => {
    const { sky, falling } = start(wet);
    sky.update(5_000, NOON, true);
    const now = falling();
    expect(now.length).toBeGreaterThan(rain.drops);
    const drops = now.filter((image) => image.key === "effect:drop");
    const splashes = now.filter((image) => image.key === "effect:splash");
    expect(drops.length).toBeGreaterThan(splashes.length);
    expect(splashes.length).toBeGreaterThan(0);
    for (const image of drops) expect(image.depth).toBeGreaterThan(DEPTH.above - 100);
    for (const image of splashes) {
      expect(image.depth).toBeLessThan(0);
      expect([0, 1, 2]).toContain(image.frame);
    }
    // The same pictures go on falling.
    sky.update(5_100, NOON, true);
    expect(falling()).toHaveLength(now.length);
  });

  it("takes the light down with it", () => {
    const dry = start();
    const { sky, picture, light } = start(wet);
    dry.sky.update(0, NOON, true);
    sky.update(0, NOON, true);
    expect(dry.picture()).toBeUndefined();
    expect(picture()).toBeDefined();
    expect(light(110, 210)).toEqual(ambientLight(wet, skyMinutes(wet, NOON)));
  });

  it("stops where there is a roof, and is only heard through it, and not at all in a cave", () => {
    const open = start(wet);
    const roof = start(wet, { mode: "roof" });
    const cave = start(wet, { mode: "none" });
    for (const world of [open, roof, cave]) world.sky.update(0, MIDNIGHT, true);
    expect(open.sounds()).toEqual([{ name: "rain", level: 1 }]);
    expect(roof.sounds()).toEqual([{ name: "rain", level: 0.35 }]);
    expect(cave.sounds()).toEqual([]);
    for (const { falling, picture, sky } of [roof, cave]) {
      expect(falling()).toEqual([]);
      expect(picture()).toBeUndefined();
      expect(sky.dark).toBe(false);
    }
  });

  it("is only a sound and a shade in a game without the pictures", () => {
    const { sky, falling, sounds } = start(wet, { effects: {} });
    sky.update(0, NOON, true);
    expect(falling()).toEqual([]);
    expect(sounds()).toHaveLength(1);
  });
});

describe("what the game knows of it", () => {
  it("sets the flags of the night and the rain, also under a roof, and takes them back", () => {
    const { sky, now } = start({ ...rules, weather: { rain: { ...rain, chance: 0.5 } } }, { mode: "roof" });
    const seen = new Set<string>();
    for (let hour = 0; hour < 72; hour++) {
      sky.update(0, hour * HOUR, true);
      const at = skyMinutes(rules, hour * HOUR);
      expect(hasFlag(now(), "sky.rain"), `hour ${hour}`).toBe(weatherAt({ ...rules, weather: { rain: { ...rain, chance: 0.5 } } }, at) !== null);
      expect(hasFlag(now(), "sky.night"), `hour ${hour}`).toBe((12 + hour) % 24 >= 20 || (12 + hour) % 24 < 6);
      seen.add(`${hasFlag(now(), "sky.night")} ${hasFlag(now(), "sky.rain")}`);
    }
    expect(seen.size).toBe(4);
  });

  it("gives the hint once, the first night outside", () => {
    const hints = (world: ReturnType<typeof start>) => world.seen.events.filter(([name]) => name === "toast").map(([, payload]) => payload);
    const inside = start(rules, { mode: "roof" });
    inside.sky.update(0, MIDNIGHT, true);
    expect(hints(inside)).toEqual([]);
    const outside = start();
    outside.sky.update(0, NOON, true);
    expect(hints(outside)).toEqual([]);
    for (let day = 0; day < 3; day++) outside.sky.update(0, MIDNIGHT + day * 24 * HOUR, true);
    expect(hints(outside)).toEqual([{ kind: "hint", label: "hint_night" }]);
  });

  it("changes nothing and says nothing before the game has begun: the title screen only looks", () => {
    const { sky, now, seen, picture } = start(wet);
    const before = now();
    sky.update(0, MIDNIGHT, false);
    expect(now()).toBe(before);
    expect(seen.events).toEqual([]);
    expect(picture()).toBeDefined();
  });

  it("counts the time slept away in the clock", () => {
    const { sky, world, now } = start();
    expect(sky.minutes(0)).toBe(12 * 60);
    world.apply((state) => ({ ...state, counters: { ...state.counters, "sky.skipped": minutesUntil(sky.minutes(0), 21) } }));
    expect(getCounter(now(), "sky.skipped")).toBe(9 * 60);
    expect(sky.minutes(0)).toBe(21 * 60);
    sky.update(0, 0, true);
    expect(sky.dark).toBe(true);
  });

  it("does nothing at all in a game without a sky", () => {
    // `undefined` would ask for the default.
    const { sky, now, seen, images } = start(null as never);
    const before = now();
    sky.build(EMPTY, []);
    sky.watch(drawn() as never);
    sky.update(0, MIDNIGHT, true);
    expect(now()).toBe(before);
    expect([seen.events, images]).toEqual([[], []]);
    expect(sky.minutes(MIDNIGHT)).toBe(0);
  });

  it("leaves nothing behind when the scene ends, not even the sound", () => {
    const { sky, images, textures, sounds } = start(wet);
    sky.update(0, MIDNIGHT, true);
    sky.destroy();
    expect(images.filter((image) => image.active)).toEqual([]);
    expect(textures.has("sky:light")).toBe(false);
    expect(sounds()).toEqual([{ name: "rain", level: 1 }, { name: "rain", level: 0 }]);
  });
});
