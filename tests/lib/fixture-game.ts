import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

// A small but complete game on disk (what content is, in miniature), for the tests of the build.
// Tests break one thing at a time by overwriting a file with `put`.

export const FRAME = { width: 16, height: 16 };

/** Frames per animation: 2, 3 or 4 by position, so the widest strip decides the columns. */
export const framesFor = (index: number) => 2 + (index % 3);
export const ANIMS = ["idle", "walk", "attack", "roll", "hurt", "death"];
export const ATTACK_INDEX = ANIMS.indexOf("attack");

export const t = (en: string) => ({ en, "pt-br": `${en} (pt)` });

export async function writeStrip(file: string, frames: number, color: { r: number; g: number; b: number }, mark = false) {
  mkdirSync(path.dirname(file), { recursive: true });
  const width = frames * FRAME.width;
  if (!mark) {
    await sharp({ create: { width, height: FRAME.height, channels: 4, background: { ...color, alpha: 1 } } }).png().toFile(file);
    return;
  }
  // A transparent layer with one opaque 4x4 square in the top left corner of the strip.
  const square = await sharp({ create: { width: 4, height: 4, channels: 4, background: { ...color, alpha: 1 } } }).png().toBuffer();
  await sharp({ create: { width, height: FRAME.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: square, left: 0, top: 0 }])
    .png()
    .toFile(file);
}

export const characterFiles = {
  hero: [
    { dir: "chars/base", prefix: "base_" },
    { dir: "chars/hair", prefix: "hair_" },
  ],
  goblin: [{ dir: "chars/goblin", prefix: "g_" }],
  villager: [{ dir: "chars/villager", prefix: "v_" }],
};

export async function writeArt(gameDir: string, skip?: { dir: string; anim: string }) {
  const colors = [
    { r: 255, g: 0, b: 0 },
    { r: 0, g: 0, b: 255 },
  ];
  for (const layers of Object.values(characterFiles)) {
    for (const [index, anim] of ANIMS.entries()) {
      for (const [layerIndex, layer] of layers.entries()) {
        if (skip && skip.dir === layer.dir && skip.anim === anim) continue;
        await writeStrip(path.join(gameDir, "assets", layer.dir, `${layer.prefix}${anim}_strip${framesFor(index)}.png`), framesFor(index), colors[layerIndex], layerIndex > 0);
      }
    }
  }
}

export const put = (gameDir: string, file: string, data: unknown) => {
  const target = path.join(gameDir, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, typeof data === "string" ? data : JSON.stringify(data));
};

const anims = [
  { key: "idle", frameRate: 6, repeat: -1 },
  { key: "walk", frameRate: 10, repeat: -1 },
  { key: "attack", frameRate: 20, repeat: 0 },
  { key: "roll", frameRate: 18, repeat: 0 },
  { key: "hurt", frameRate: 14, repeat: 0 },
  { key: "death", frameRate: 10, repeat: 0 },
];

export const characters = () => ({
  defaults: { frame: FRAME, feet: { x: 8, y: 10 }, body: { width: 4, height: 3, offsetX: 6, offsetY: 8 } },
  animSets: { basic: anims },
  characters: [
    { id: "hero", layers: characterFiles.hero, anims: "basic", attack: { frames: framesFor(ATTACK_INDEX), strikeFrom: 1, strikeTo: 2 } },
    { id: "goblin", layers: characterFiles.goblin, anims: "basic", attack: { frames: framesFor(ATTACK_INDEX), strikeFrom: 1, strikeTo: 2 } },
    { id: "villager", layers: characterFiles.villager, anims: "basic" },
  ],
});

export const game = () => ({
  title: "title",
  startMap: "main",
  hero: {
    character: "hero",
    walkSpeed: 60,
    rollSpeed: 130,
    rollMs: 500,
    rollCooldownMs: 200,
    maxHp: 6,
    hurtbox: { width: 10, height: 20 },
    attack: { damage: 1, reach: { forward: 40, back: 4, up: 20, down: 8 }, moveFactor: 0.25, cooldownMs: 90, knockback: 100 },
    hurtMs: 300,
    invulnMs: 1000,
    knockbackDecay: 9,
    deathMs: 1500,
  },
  interaction: { talkRange: 30, pickupRange: 12, resumeLockMs: 150 },
  feedback: { flashMs: 100, heroHitShake: { ms: 100, intensity: 0.005 }, enemyKillShake: { ms: 100, intensity: 0.003 }, respawnFadeMs: 500, warpFadeMs: 250 },
});

export const enemy = (id = "goblin") => ({
  id,
  character: "goblin",
  behaviour: "melee",
  hp: 3,
  walkSpeed: 20,
  chaseSpeed: 40,
  aggroRadius: 90,
  leash: 150,
  damage: 1,
  reach: { forward: 26, back: 2, up: 18, down: 8 },
  knockback: 90,
  hurtMs: 300,
  cooldownMs: 600,
  corpseMs: 2000,
  idleMs: [700, 1800],
  wanderMs: [500, 1300],
  hurtbox: { width: 10, height: 18 },
});

export const controls = () => ({
  world: {
    move_up: { keys: ["ArrowUp", "W"], pad: ["dpad_up"] },
    move_down: { keys: ["ArrowDown", "S"], pad: ["dpad_down"] },
    move_left: { keys: ["ArrowLeft", "A"], pad: ["dpad_left"] },
    move_right: { keys: ["ArrowRight", "D"], pad: ["dpad_right"] },
    attack: { keys: ["Z"], pad: ["x"] },
    roll: { keys: ["Space"], pad: ["b"] },
    interact: { keys: ["E"], pad: ["a"] },
    tool: { keys: ["C"], pad: ["lb"] },
    throw: { keys: ["V"], pad: ["lt"] },
    inventory: { keys: ["I"], pad: ["y"] },
    journal: { keys: ["J"], pad: ["back"] },
    map: { keys: ["M"], pad: ["ls"] },
    pause: { keys: ["Escape"], pad: ["start"] },
  },
  menu: {
    menu_up: { keys: ["ArrowUp"], pad: ["dpad_up"] },
    menu_down: { keys: ["ArrowDown"], pad: ["dpad_down"] },
    menu_left: { keys: ["ArrowLeft"], pad: ["dpad_left"] },
    menu_right: { keys: ["ArrowRight"], pad: ["dpad_right"] },
    confirm: { keys: ["Enter"], pad: ["a"] },
    cancel: { keys: ["Backspace"], pad: ["b"] },
  },
  help: [{ label: "control_attack", actions: ["attack"] }],
});

export const menus = () => ({
  title: [
    { label: "title_new", action: "new_game" },
    { label: "continue", action: "continue", enabled: { hasSave: true } },
  ],
  pause: [
    { label: "resume", action: "resume" },
    { label: "back", action: "link:/{lang}/" },
  ],
});

export const dialog = (id: string, extra: object = {}) => ({
  id,
  speaker: t("Someone"),
  start: "hi",
  nodes: { hi: { type: "say", text: t("Hello"), next: "bye" }, bye: { type: "end" } },
  ...extra,
});

export const item = (id: string, icon = "ui/a.png") => ({ id, name: t(id), description: t(id), icon, stackable: true });

export const quest = (id: string, extra: object = {}) => ({ id, title: t(id), description: t(id), ...extra });

type MapOptions = { objects?: object[]; properties?: object[]; tilesets?: object[] };

/** A 4x4 map with the tileset of tilesets/land.tsj, a spawn and whatever objects are given. */
export const map = ({ objects = [], properties, tilesets }: MapOptions = {}) => ({
  type: "map",
  width: 4,
  height: 4,
  tilewidth: 16,
  tileheight: 16,
  ...(properties ? { properties } : {}),
  tilesets: tilesets ?? [{ firstgid: 1, source: "tilesets/land.tsj" }],
  layers: [
    { id: 1, name: "land", type: "tilelayer", width: 4, height: 4, data: new Array(16).fill(1) },
    { id: 2, name: "objects", type: "objectgroup", objects: [{ id: 1, name: "start", type: "Spawn", x: 8, y: 8, point: true }, ...objects] },
  ],
});

export const point = (id: number, name: string, type: string, values: Record<string, unknown> = {}, x = 8, y = 8) => ({
  id,
  name,
  type,
  x,
  y,
  point: true,
  properties: Object.entries(values).map(([key, value]) => ({ name: key, type: typeof value === "boolean" ? "bool" : typeof value === "number" ? "int" : "string", value })),
});

export const rect = (id: number, name: string, type: string, values: Record<string, unknown>, x = 0, y = 0, width = 16, height = 16) => ({
  ...point(id, name, type, values, x, y),
  point: false,
  width,
  height,
});

export const credits = () => [{ name: "Art Pack", what: t("The art"), url: "https://example.com/art", license: t("See the page") }];

/** Writes a complete, valid game into `gameDir`. */
export async function writeGame(gameDir: string) {
  await writeArt(gameDir);
  put(gameDir, "assets/ui/a.png", "x");
  // A real picture: the world map reads the colours of its tiles.
  mkdirSync(path.join(gameDir, "assets/tilesets"), { recursive: true });
  await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 90, g: 160, b: 60, alpha: 1 } } }).png().toFile(path.join(gameDir, "assets/tilesets/land.png"));
  put(gameDir, "characters.json", characters());
  put(gameDir, "game.json", game());
  put(gameDir, "controls.json", controls());
  put(gameDir, "menus.json", menus());
  put(gameDir, "enemies.json", [enemy()]);
  put(gameDir, "items.json", [item("herb")]);
  put(gameDir, "credits.json", credits());
  put(gameDir, "maps/tilesets/land.tsj", { name: "land", tilewidth: 16, tileheight: 16, tilecount: 4, columns: 2, image: "../../assets/tilesets/land.png", imagewidth: 32, imageheight: 32 });
  put(gameDir, "maps/main.tmj", map());
}
