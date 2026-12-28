import Phaser from "phaser";
import type { InlinedTileset } from "../collision";
import { type Rgb, WHITE, cssColor, parseColor, sameColor } from "../color";
import { TILE, VIEW } from "../config";
import { DEPTH } from "../depth";
import { type Light, glassPixels, lightRings, tileLights, windowFrom, windowGids } from "../lights";
import type { EffectSlot } from "../manifest";
import { dropAt, dropCount } from "../rain";
import { NIGHT_FLAG, SKIPPED_COUNTER, type SkyRules, WEATHERS, ambientLight, glowIn, isNight, skyMinutes, weatherAt, weatherFlag } from "../sky";
import { getCounter, hasFlag, setFlag } from "../state";
import type { TiledMap } from "../tiled";
import { effectKey } from "./BootScene";
import type { World } from "./world";

// The sky over the map (lib/sky.ts decides, this draws): the light of the hour with the lamps in it, the
// rain, and the sound of it. The dark is one picture over everything, as big as the screen and with pixels as big
// as the game's: painted in the colour of the hour, with a pool of lamplight around whatever gives light, and laid
// over the world by multiplying. What has to be read in the dark (health bars, a page held up) lies above it.

const LIGHT_KEY = "sky:light";
const LIGHT_DEPTH = DEPTH.above - 3;
const RAIN_DEPTH = DEPTH.above - 4;
const SPLASH_DEPTH = DEPTH.below + 0.4;

/** The picture is this much bigger than the screen on every side, for when the camera shakes or catches up. */
const MARGIN = TILE;

/** The hero's light is around his chest, not his feet. */
const LANTERN_UP = 8;

/** How loud the rain is with no roof over it, and through one. */
const LOUDNESS = { open: 1, roof: 0.35, none: 0 } as const;

/** Set once the hint about the night was shown. */
const NIGHT_HINT = "hint.night";

type Pane = { image: Phaser.GameObjects.Image; from: number };
type Pool = { x: number; y: number; radius: number };

export default class Sky {
  private readonly rules: SkyRules | undefined;
  private readonly lamp: Rgb;
  /** The lights and the windows of the map. */
  private lights: Light[] = [];
  private panes: Pane[] = [];
  /** What moves and glows: a passage, a page, a shot. Its picture says how far (`light` in game.json). */
  private readonly glowing = new Set<Phaser.GameObjects.Sprite>();
  private readonly glow = new Map<string, number>();
  private picture: Phaser.GameObjects.Image | null = null;
  private canvas: Phaser.Textures.CanvasTexture | null = null;
  /** The pools as painted, by radius, for the colours in `painted`. */
  private readonly pools = new Map<number, HTMLCanvasElement>();
  private painted = "";
  /** What the picture shows now, to paint it again only when that changes. */
  private shown = "";
  private drops: Phaser.GameObjects.Image[] = [];
  private loudness = 0;
  /** Dark enough that what is on the ground is hard to see. */
  dark = false;

  constructor(private readonly world: World) {
    const { game } = world.rt;
    this.rules = game.sky;
    this.lamp = this.rules ? parseColor(this.rules.lamp) : WHITE;
    // Without WebGL Phaser draws on a plain canvas, and looks into what that can do too late to know it can multiply.
    const { renderer } = world.stage.game;
    if (renderer.type === Phaser.CANVAS) (renderer as Phaser.Renderer.Canvas.CanvasRenderer).blendModes[Phaser.BlendModes.MULTIPLY] = "multiply";
    for (const [slot, spec] of Object.entries(game.effects ?? {})) if (spec.light) this.glow.set(effectKey(slot), spec.light);
  }

  /** The map changed: finds what gives light in it. The scene adds the windows (window) as it draws the houses. */
  build(map: TiledMap, tilesets: readonly InlinedTileset[]) {
    this.clear();
    if (this.rules) this.lights = tileLights(map, tilesets);
  }

  /** The gids of the tiles with glass in them, for the scene to pass to `window`. */
  windows(tilesets: readonly InlinedTileset[]): ReadonlySet<number> {
    return this.rules?.window ? windowGids(tilesets) : new Set();
  }

  /** Lays the lit glass of a window over the tile the scene has just drawn. */
  window(tile: Phaser.GameObjects.Image) {
    const colors = this.rules?.window;
    if (!colors) return;
    const { textures, add } = this.world.stage;
    const { frame } = tile;
    const key = `sky:window:${tile.texture.key}:${frame.name}`;
    if (!textures.exists(key)) {
      const canvas = textures.createCanvas(key, TILE, TILE)!;
      const { context } = canvas;
      context.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, TILE, TILE, 0, 0, TILE, TILE);
      const glass = glassPixels(context.getImageData(0, 0, TILE, TILE).data, TILE, parseColor(colors.glass));
      context.clearRect(0, 0, TILE, TILE);
      context.fillStyle = colors.lit;
      for (const { x, y } of glass) context.fillRect(x, y, 1, 1);
      canvas.refresh();
    }
    // Just over its own tile, and under whatever stands in front of the house.
    const image = add.image(tile.x, tile.y, key).setAngle(tile.angle).setScale(tile.scaleX, tile.scaleY).setDepth(tile.depth + 0.00005).setVisible(false);
    this.panes.push({ image, from: windowFrom(Math.floor(tile.x / TILE), Math.floor(tile.y / TILE)) });
  }

  /** A sprite that may give light, for as long as it is there. */
  watch(sprite: Phaser.GameObjects.Sprite) {
    if (this.rules && this.glow.size > 0) this.glowing.add(sprite);
  }

  /** The clock, in minutes of the game. */
  minutes(playedMs: number) {
    return this.rules ? Math.floor(skyMinutes(this.rules, playedMs, getCounter(this.world.state(), SKIPPED_COUNTER))) : 0;
  }

  /** `live` once the game has begun: before it (the title screen) the sky is only a picture, and says nothing to anyone. */
  update(time: number, playedMs: number, live: boolean) {
    const { rules, world } = this;
    if (!rules) return;
    const minutes = this.minutes(playedMs);
    const weather = weatherAt(rules, minutes);
    const mode = world.contract.info.sky ?? "open";
    if (live) {
      this.hint(isNight(rules, minutes) && mode === "open");
      world.apply((state) => WEATHERS.reduce((now, name) => setFlag(now, weatherFlag(name), weather?.name === name), setFlag(state, NIGHT_FLAG, isNight(rules, minutes))));
      this.sound((weather?.level ?? 0) * LOUDNESS[mode]);
    }
    const open = mode === "open";
    this.paint(open ? ambientLight(rules, minutes) : WHITE);
    this.rain(time, open && weather ? weather.level : 0);
  }

  /** The first night under the open sky: says once what can be done about it. */
  private hint(now: boolean) {
    const { world } = this;
    if (!now || hasFlag(world.state(), NIGHT_HINT)) return;
    world.apply((state) => setFlag(state, NIGHT_HINT));
    world.emit("toast", { kind: "hint", label: "hint_night" });
  }

  private sound(level: number) {
    const loudness = Math.round(level * 20) / 20;
    if (loudness === this.loudness) return;
    this.loudness = loudness;
    this.world.emit("ambience", { name: "rain", level: loudness });
  }

  /** The part of the world the picture covers, in whole pixels. */
  private view() {
    const { stage } = this.world;
    const camera = stage.cameras.main;
    return {
      x: Math.floor(camera.scrollX) - MARGIN,
      y: Math.floor(camera.scrollY) - MARGIN,
      width: Math.ceil(stage.scale.width) + MARGIN * 2,
      height: Math.ceil(stage.scale.height) + MARGIN * 2,
    };
  }

  private paint(ambient: Rgb) {
    const glow = glowIn(ambient);
    this.dark = glow >= 0.5;
    for (const { image, from } of this.panes) image.setVisible(glow >= from);
    if (sameColor(ambient, WHITE)) {
      this.picture?.setVisible(false);
      this.shown = "";
      return;
    }
    const view = this.view();
    const pools = this.shining(glow, view);
    const colors = `${cssColor(ambient)}@${glow.toFixed(3)}`;
    const shown = `${colors} ${view.x},${view.y} ${view.width}x${view.height} ${pools.map(({ x, y, radius }) => `${x},${y},${radius}`).join(" ")}`;
    if (shown === this.shown) return;
    this.shown = shown;

    const canvas = this.sheet(view);
    const { context } = canvas;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = cssColor(ambient);
    context.fillRect(0, 0, view.width, view.height);
    // Where two lights meet it is as bright as the brighter one, so their rings run into each other.
    context.globalCompositeOperation = "lighten";
    if (this.painted !== colors) {
      this.pools.clear();
      this.painted = colors;
    }
    for (const { x, y, radius } of pools) context.drawImage(this.pool(radius, ambient, glow), x - radius - view.x, y - radius - view.y);
    canvas.refresh();
    this.picture!.setPosition(view.x, view.y).setVisible(true);
  }

  /** Every light that shows on the screen now. */
  private shining(glow: number, view: { x: number; y: number; width: number; height: number }): Pool[] {
    if (glow <= 0) return [];
    const { feet } = this.world;
    const pools: Pool[] = [];
    const add = (x: number, y: number, radius: number) => {
      const pool = { x: Math.round(x), y: Math.round(y), radius };
      if (pool.x + radius > view.x && pool.x - radius < view.x + view.width && pool.y + radius > view.y && pool.y - radius < view.y + view.height) pools.push(pool);
    };
    for (const light of this.lights) if (glow >= light.from) add(light.x, light.y, light.radius);
    for (const sprite of this.glowing) {
      if (!sprite.active) this.glowing.delete(sprite);
      else if (sprite.visible) {
        const radius = this.glow.get(sprite.texture.key);
        if (radius) add(sprite.x, sprite.y + (0.5 - sprite.originY) * sprite.height, radius);
      }
    }
    if (this.rules!.lantern > 0) add(feet.x, feet.y - LANTERN_UP, this.rules!.lantern);
    return pools;
  }

  /** The picture of the dark, as big as the view. */
  private sheet({ width, height }: { width: number; height: number }): Phaser.Textures.CanvasTexture {
    const { textures, add } = this.world.stage;
    if (this.canvas && this.canvas.width === width && this.canvas.height === height) return this.canvas;
    this.picture?.destroy();
    if (textures.exists(LIGHT_KEY)) textures.remove(LIGHT_KEY);
    this.canvas = textures.createCanvas(LIGHT_KEY, width, height)!;
    this.picture = add.image(0, 0, LIGHT_KEY).setOrigin(0, 0).setDepth(LIGHT_DEPTH).setBlendMode(Phaser.BlendModes.MULTIPLY);
    return this.canvas;
  }

  /** A pool of light of this size, painted once for every colour of the hour. */
  private pool(radius: number, ambient: Rgb, glow: number): HTMLCanvasElement {
    const known = this.pools.get(radius);
    if (known) return known;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = radius * 2;
    const context = canvas.getContext("2d")!;
    for (const { color, rows } of lightRings(radius, ambient, this.lamp, glow)) {
      context.fillStyle = cssColor(color);
      for (const { x, y, width } of rows) context.fillRect(radius + x, radius + y, width, 1);
    }
    this.pools.set(radius, canvas);
    return canvas;
  }

  private rain(time: number, level: number) {
    const { stage, rt } = this.world;
    const rules = this.rules!.weather?.rain;
    const strips = rt.game.effects;
    if (!rules || !strips?.drop || !strips.splash) return;
    const view = this.view();
    const count = dropCount(rules, level, view, VIEW);
    while (this.drops.length < count) this.drops.push(stage.add.image(0, 0, effectKey("drop")).setOrigin(0.5, 1));
    this.drops.forEach((image, index) => {
      if (index >= count) return void image.setVisible(false);
      const drop = dropAt(index, time, view, rules);
      const slot: EffectSlot = drop.splash === undefined ? "drop" : "splash";
      const frame = drop.splash === undefined ? 0 : Math.min(strips.splash!.frames! - 1, Math.floor(drop.splash * strips.splash!.frames!));
      image.setTexture(effectKey(slot), frame).setPosition(drop.x, drop.y).setDepth(slot === "drop" ? RAIN_DEPTH : SPLASH_DEPTH).setVisible(true);
    });
  }

  /** What belonged to the map goes with it. */
  clear() {
    for (const { image } of this.panes) image.destroy();
    this.panes = [];
    this.lights = [];
    this.glowing.clear();
    this.shown = "";
  }

  destroy() {
    this.clear();
    if (this.loudness > 0) this.world.emit("ambience", { name: "rain", level: 0 });
    this.loudness = 0;
    for (const drop of this.drops) drop.destroy();
    this.drops = [];
    this.picture?.destroy();
    this.picture = null;
    this.canvas = null;
    if (this.world.stage.textures.exists(LIGHT_KEY)) this.world.stage.textures.remove(LIGHT_KEY);
  }
}
