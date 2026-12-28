import Phaser from "phaser";
import { feetDepth } from "../depth";
import type { Vec } from "../input";
import type { NpcSpawn } from "../map-contract";
import type { CharacterSheet } from "../sprites";

/** Someone to talk to: a character sheet standing still on the map, solid like a wall. */
export default class Npc {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  readonly id: string;
  readonly dialog: string;
  readonly prompt: string;

  constructor(scene: Phaser.Scene, readonly spawn: NpcSpawn, sheet: CharacterSheet) {
    this.id = spawn.npc;
    this.dialog = spawn.dialog;
    this.prompt = spawn.prompt;
    this.sprite = scene.physics.add.sprite(spawn.x, spawn.y, spawn.look);
    this.sprite.setOrigin(sheet.origin.x, sheet.origin.y);
    // The same small body at the feet as everyone else, and one nothing can push.
    this.sprite.body!.setSize(sheet.body.width, sheet.body.height).setOffset(sheet.body.offsetX, sheet.body.offsetY);
    this.sprite.setImmovable(true);
    this.sprite.setDepth(feetDepth(spawn.y));
    if (spawn.tint !== undefined) this.sprite.setTint(spawn.tint);
    this.sprite.play(`${spawn.look}-idle`);
  }

  get feet(): Vec {
    return { x: this.sprite.x, y: this.sprite.y };
  }

  /** In the game, or hidden by its visibility conditions. */
  setPresent(present: boolean) {
    this.sprite.setActive(present).setVisible(present);
    this.sprite.body!.enable = present;
  }

  /** The art faces right; mirrored it faces left. Turns to look at something at `x`. */
  faceToward(x: number) {
    if (Math.abs(x - this.sprite.x) < 0.5) return;
    this.sprite.setFlipX(x < this.sprite.x);
  }

  destroy() {
    this.sprite.destroy();
  }
}
