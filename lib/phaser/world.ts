import type Phaser from "phaser";
import type { Rect } from "../combat";
import type { GameEvents } from "../events";
import type { Vec } from "../input";
import type { MapContract, TileVisual } from "../map-contract";
import type { EffectSlot, Shake } from "../manifest";
import type { SoundName } from "../sounds";
import type { GameState } from "../state";
import type { GameRuntime } from "./runtime";

// What the parts of the world (Fight, PlaceObjects) see of the scene they live in. The scene has the hero,
// the map and the keys; each part has its own objects and asks the scene for the rest through this.

/** Something solid that can move and open: a barrier, a block, a barrel. */
export type Solid = { set(on: boolean): void; move(rect: Rect): void; destroy(): void };

export type EffectOptions = { /** Added to the depth of its feet. */ over?: number; angle?: number; origin?: Vec };

export interface World {
  readonly stage: Phaser.Scene;
  readonly rt: GameRuntime;
  readonly mapId: string;
  readonly contract: MapContract;
  readonly feet: Vec;
  readonly heroAlive: boolean;
  /** It is dark enough for the lamps. */
  readonly dark: boolean;
  readonly heroHurtRect: Rect;
  state(): GameState;
  apply(change: (state: GameState) => GameState): void;
  /** A wall of the map (not what this part put there itself). */
  walled(at: Vec): boolean;
  /** Everything that stops a walk now, as a test for cells. */
  solids(): (cell: { x: number; y: number }) => boolean;
  solid(rect: Rect): Solid;
  /** The picture of a tile object, standing on its bottom edge. */
  tileImage(object: { tile?: TileVisual; x: number; y: number }): Phaser.GameObjects.Image | null;
  /** A one-shot effect of game.json, gone when it is over. */
  effect(slot: EffectSlot, x: number, y: number, options?: EffectOptions): void;
  /** A sprite of an effect of game.json that stays, or null when the game has none. */
  sprite(slot: EffectSlot, x: number, y: number): Phaser.GameObjects.Sprite | null;
  sfx(name: SoundName, pitch?: number): void;
  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void;
  /** Counts something the hero did, for the achievements (counter stat.<name>). */
  count(name: string, amount?: number): void;
  shake(shake: Shake): void;
  /** The world holds its breath. */
  freeze(ms: number): void;
  /** Runs a dialogue or a script. */
  run(source: string, script: string): void;
  /** Leaves something on the ground. */
  drop(feet: Vec, item: string, count: number): void;
  /** Hits the hero; false when he dodged it. */
  hurt(damage: number, from: Vec, knockback: number): boolean;
  /** The hero found a lost page. */
  takePage(post: string): void;
  enterPlace(post: string): void;
  leavePlace(): void;
}

/** The colours the world draws its own lines in (of the art's palette). */
export const INK = { danger: 0xe43b44, dangerDark: 0xa22633, light: 0xffffff, dark: 0x181425, good: 0xfee761, health: 0x63c74d } as const;
