import Phaser from "phaser";
import { type EnemyInput, type EnemyRules, type EnemyState, type EnemyStep, hurtEnemy, initialEnemy, stepEnemy, walkTimeScale } from "../ai";
import { type Rect, attackRect, hurtRect } from "../combat";
import { feetDepth } from "../depth";
import type { Vec } from "../input";
import type { EnemySpawn } from "../map-contract";
import type { CharacterSheet } from "../sprites";

/** What an enemy needs to know about where it came from: its Tiled object, or whoever called it. */
export type EnemyOrigin = Pick<EnemySpawn, "id" | "respawn" | "arena" | "boss" | "title">;

/** An enemy of enemies.json: a sprite on top of the pure state machine in lib/ai.ts. */
export default class Enemy {
  readonly sprite: Phaser.Physics.Arcade.Sprite;
  state: EnemyState;
  /** The last swing of the hero that hit this enemy, so one swing hits once. */
  hitBySwing = 0;
  /** The last attack of this enemy that already hurt (or missed) the hero. */
  resolvedAttack = 0;
  private flashLeft = 0;
  /** The tint of the enemy kind (white when it has none), put back after the hit flash. */
  private readonly baseTint: number;

  constructor(
    scene: Phaser.Scene,
    readonly rules: EnemyRules,
    sheet: CharacterSheet,
    readonly from: EnemyOrigin,
    x: number,
    y: number,
    private readonly flashMs: number,
  ) {
    this.state = initialEnemy(rules);
    this.sprite = scene.physics.add.sprite(x, y, rules.character);
    this.baseTint = rules.tint ? Number.parseInt(rules.tint.slice(1), 16) : 0xffffff;
    this.sprite.setOrigin(sheet.origin.x, sheet.origin.y).setCollideWorldBounds(true);
    if (rules.tint) this.sprite.setTint(this.baseTint);
    // The same small body at the feet as the hero, so both fit through the same gaps.
    this.sprite.body!.setSize(sheet.body.width, sheet.body.height).setOffset(sheet.body.offsetX, sheet.body.offsetY);
    this.sprite.setFlipX(this.state.facing === "left");
    this.sprite.play(`${rules.character}-idle`);
  }

  get feet(): Vec {
    return { x: this.sprite.x, y: this.sprite.y };
  }

  get alive() {
    return this.state.mode !== "dead";
  }

  get hurtRect(): Rect {
    return hurtRect(this.feet, this.rules.hurtbox);
  }

  get attackRect(): Rect {
    return attackRect(this.feet, this.state.facing, this.rules.reach);
  }

  /** Advances the state machine and applies the result. `heroFeet` is null when the hero cannot be fought. */
  update(dtMs: number, heroFeet: Vec | null, { mayAttack = true, detour, helped = false }: Pick<EnemyInput, "mayAttack" | "detour" | "helped"> = {}): EnemyStep {
    const feet = this.feet;
    const step = stepEnemy(this.state, this.rules, {
      dtMs,
      target: heroFeet ? { x: heroFeet.x - feet.x, y: heroFeet.y - feet.y } : null,
      rand: Math.random,
      mayAttack,
      detour,
      helped,
    });
    this.state = step.state;

    this.sprite.setVelocity(step.velocity.x, step.velocity.y);
    this.sprite.setFlipX(step.state.facing === "left");
    const anim = `${this.rules.character}-${step.anim}`;
    // The death plays once and holds its last frame. Asking for it again once it is over (every frame the body
    // lies there) would start it from the top, and the corpse would collapse again and again until it fades:
    // Phaser's "ignore if playing" only ignores an animation that has not finished.
    if (step.anim !== "death" || this.sprite.anims.currentAnim?.key !== anim) this.sprite.play(anim, true);
    // Phaser keeps the time scale from one animation to the next, so it is set every frame, and only the walk speeds up.
    this.sprite.anims.timeScale = step.anim === "walk" ? walkTimeScale(Math.hypot(step.velocity.x, step.velocity.y), this.rules.walkSpeed) : (step.animSpeed ?? 1);
    this.sprite.setDepth(feetDepth(this.sprite.y));

    if (step.state.mode === "dead") {
      // The body stops being solid, and fades out over the last half second.
      this.sprite.body!.enable = false;
      this.sprite.setAlpha(Math.min(1, Math.max(0, step.state.timer / 500)));
    }

    if (this.flashLeft > 0) {
      this.flashLeft -= dtMs;
      if (this.flashLeft <= 0) this.sprite.setTint(this.baseTint).setTintMode(Phaser.TintModes.MULTIPLY);
    }
    return step;
  }

  /** Winding up or attacking: it has a turn. */
  get attacking() {
    return this.state.mode === "windup" || this.state.mode === "attack";
  }

  /** Falls at once, whoever or whatever did it. */
  fell() {
    this.hit(this.state.hp, { x: 0, y: 0 });
  }

  /** The hero's sword landed. */
  hit(damage: number, knock: Vec) {
    const result = hurtEnemy(this.state, this.rules, damage, knock);
    if (!result.applied) return result;
    this.state = result.state;
    this.flashLeft = this.flashMs;
    this.sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    return result;
  }

  destroy() {
    this.sprite.destroy();
  }
}
