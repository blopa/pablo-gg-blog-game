import type { Rect } from "@/lib/combat";
import type { Vec } from "@/lib/input";
import { readMapContract } from "@/lib/map-contract";
import { NO_PLACES, type PlaceCatalog } from "@/lib/places/index";
import { type GameState, addCounter, createState } from "@/lib/state";
import type { TiledObject } from "@/lib/tiled";
import type { Solid, World } from "@/lib/phaser/world";
import { enemies, enemyIds, game, rulesOf } from "../content";

// Phaser needs WebGL, so the parts of the scene (Fight, PlaceObjects) run here against a stand-in for the world
// they live in: it keeps the game state, writes down what it was asked to do, and draws nothing.

/** Something of Phaser that is only drawn: every call is fine and gives it back. What is worth asking about is kept. */
export function drawn(x = 0, y = 0) {
  const thing = {
    x,
    y,
    visible: true,
    active: true,
    alpha: 1,
    depth: 0,
    velocity: { x: 0, y: 0 },
    played: [] as string[],
    body: { enable: true, width: 10, height: 6, setSize: () => thing.body, setOffset: () => thing.body },
    anims: { currentAnim: null as { key: string } | null, isPlaying: false, timeScale: 1 },
    play(key: string) {
      if (thing.anims.currentAnim?.key !== key) thing.played.push(key);
      thing.anims.currentAnim = { key };
      return self;
    },
    setVisible(on: boolean) {
      thing.visible = on;
      return self;
    },
    setAlpha(alpha: number) {
      thing.alpha = alpha;
      return self;
    },
    setDepth(depth: number) {
      thing.depth = depth;
      return self;
    },
    setPosition(nx: number, ny: number) {
      thing.x = nx;
      thing.y = ny;
      return self;
    },
    setVelocity(vx: number, vy: number) {
      thing.velocity = { x: vx, y: vy };
      return self;
    },
    destroy() {
      thing.active = false;
    },
  };
  const self: typeof thing & Record<string, (...args: unknown[]) => unknown> = new Proxy(thing, {
    get: (target, key) => (key in target ? target[key as keyof typeof target] : () => self),
    set: (target, key, value) => Reflect.set(target, key, value),
  }) as never;
  return self;
}

type Drawn = ReturnType<typeof drawn>;

const props = (values: Record<string, unknown>) => Object.entries(values).map(([name, value]) => ({ name, value }));

/** An object of a map, as Tiled writes it. `at` is a point, or a rectangle when it has a size. */
export const put = (id: number, type: string, name: string, at: { x: number; y: number; width?: number; height?: number }, values: Record<string, unknown> = {}): TiledObject =>
  ({ id, type, name, ...at, ...(at.width === undefined ? { point: true } : {}), properties: props(values) }) as TiledObject;

export function fakeWorld(objects: TiledObject[], options: { state?: GameState; places?: PlaceCatalog; region?: string; walls?: (at: Vec) => boolean } = {}) {
  let state = options.state ?? createState();
  const solids: { rect: Rect; on: boolean; gone: boolean }[] = [];
  const seen = {
    /** Every one-shot effect, sound, event, count, script and item left behind, in order. */
    effects: [] as string[],
    sounds: [] as string[],
    events: [] as [string, unknown][],
    counts: [] as string[],
    scripts: [] as string[],
    drops: [] as string[],
    hurts: [] as number[],
    pages: [] as string[],
    entered: [] as string[],
    left: 0,
    sprites: [] as { slot: string; sprite: Drawn }[],
    images: [] as Drawn[],
    graphics: [] as Drawn[],
  };
  const stage = {
    add: {
      graphics: () => {
        const graphics = drawn();
        seen.graphics.push(graphics);
        return graphics;
      },
      text: (x: number, y: number) => drawn(x, y),
    },
    physics: { add: { sprite: (x: number, y: number) => drawn(x, y) } },
    tweens: { killTweensOf: () => {}, add: ({ targets, x, y }: { targets: Drawn; x: number; y: number }) => targets.setPosition(x, y) },
    events: { emit: (name: string, payload: unknown) => seen.events.push([name, payload]) },
    game: { registry: { get: () => "en" } },
  };
  const sheet = { origin: { x: 0.5, y: 0.6 }, body: { width: 10, height: 6, offsetX: 43, offsetY: 33 } };
  const world = {
    stage,
    mapId: "hall",
    contract: readMapContract({
      properties: options.region ? props({ region: options.region }) : [],
      layers: [{ id: 1, name: "objects", type: "objectgroup", objects: [put(1, "Spawn", "start", { x: 8, y: 8 }), ...objects] }],
    } as never),
    rt: {
      game,
      conditions: {},
      places: options.places ?? NO_PLACES,
      enemyCatalog: enemies,
      enemies: Object.fromEntries(enemyIds.map((id) => [id, rulesOf(id)])),
      sheets: new Proxy({}, { get: () => sheet }),
    },
    feet: { x: 0, y: 0 },
    heroAlive: true,
    dark: false,
    heroHurtRect: { x: -5, y: -20, width: 10, height: 20 },
    state: () => state,
    apply: (change: (state: GameState) => GameState) => void (state = change(state)),
    walled: (at: Vec) => options.walls?.(at) ?? false,
    solids: () => () => false,
    solid(rect: Rect): Solid {
      const own = { rect, on: true, gone: false };
      solids.push(own);
      return { set: (on) => void (own.on = on), move: (to) => void (own.rect = to), destroy: () => void (own.gone = true) };
    },
    tileImage: ({ x, y }: Vec) => {
      const image = drawn(x, y);
      seen.images.push(image);
      return image;
    },
    effect: (slot: string) => void seen.effects.push(slot),
    sprite: (slot: string, x: number, y: number) => {
      const sprite = drawn(x, y);
      seen.sprites.push({ slot, sprite });
      return sprite;
    },
    sfx: (name: string) => void seen.sounds.push(name),
    emit: (name: string, payload: unknown) => void seen.events.push([name, payload]),
    count: (name: string, amount = 1) => {
      seen.counts.push(name);
      state = addCounter(state, `stat.${name}`, amount);
    },
    shake: () => {},
    freeze: () => {},
    run: (_source: string, script: string) => void seen.scripts.push(script),
    drop: (_feet: Vec, item: string, count: number) => void seen.drops.push(`${item} x${count}`),
    hurt: (damage: number) => {
      seen.hurts.push(damage);
      return true;
    },
    takePage: (post: string) => void seen.pages.push(post),
    enterPlace: (post: string) => void seen.entered.push(post),
    leavePlace: () => void seen.left++,
  };
  /** Moves the hero: his feet, and the box he can be hit in. */
  const stand = (x: number, y: number) => {
    world.feet = { x, y };
    world.heroHurtRect = { x: x - 5, y: y - 20, width: 10, height: 20 };
    return world.feet;
  };
  /** The last payload of an event. */
  const last = (name: string) => seen.events.filter(([event]) => event === name).at(-1)?.[1];
  return { world: world as unknown as World, seen, solids, stand, last, now: () => state };
}
