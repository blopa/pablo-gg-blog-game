import type Phaser from "phaser";
import { type EnemyRules, type EnemyStep, type Telegraph, inArena, levelled } from "../ai";
import { type ArenaState, arenaFlag, fightOn, initialArena, stepArena, wavesOf } from "../arena";
import { type Rect, knockbackVelocity, rectsOverlap } from "../combat";
import { DEPTH } from "../depth";
import type { HeroHit } from "../hero";
import type { Facing, Vec } from "../input";
import { fightRules } from "../manifest";
import type { EnemySpawn } from "../map-contract";
import { type Ways, cellAt, isClear, wayFrom, waysTo } from "../ways";
import { type Projectile, SHOT_HEIGHT, enemyShot, flyShots, returnShot, shotRect } from "../projectiles";
import { hasFlag, isUsed, markUsed, objectKey, setFlag } from "../state";
import { isPresent, rollDrops } from "../world-objects";
import Enemy from "./Enemy";
import { INK, type World } from "./world";

// Everyone who wants to hurt the hero, and everything in the air. The rules are in ai.ts, arena.ts and
// projectiles.ts; this puts them on screen and passes the hits on.

type Flying = { shot: Projectile; sprite: Phaser.GameObjects.Sprite | null };

/** Someone about to appear: in a puff of dust, so nobody is hit out of nowhere. */
type Arrival = { spawn: Omit<EnemySpawn, "when" | "name">; left: number };

/** How much a slam's circle is squashed: the ground is seen from above and a bit from the front. */
const SQUASH = 0.7;

/** How long a map of the ways to the hero is good for while he stays in one cell. */
const WAYS_MS = 500;

const HEAVY_SHAKE = { ms: 180, intensity: 0.006 };

export default class Fight {
  enemies: Enemy[] = [];
  private flying: Flying[] = [];
  private arrivals: Arrival[] = [];
  private arenas = new Map<string, ArenaState>();
  private readonly ground: Phaser.GameObjects.Graphics;
  private readonly bars: Phaser.GameObjects.Graphics;
  private nextShot = 1;
  /** Called enemies have no Tiled object: they count down from -1. */
  private nextCalled = -1;
  private ways: Ways | null = null;
  private waysFrom = "";
  private waysLeft = 0;
  private bossKey: string | null = null;
  /** Nothing has hit the hero since the fight began. */
  private untouched = false;

  constructor(
    private readonly world: World,
    private readonly bodies: () => Phaser.Physics.Arcade.Group,
  ) {
    this.ground = world.stage.add.graphics().setDepth(DEPTH.below + 0.5);
    this.bars = world.stage.add.graphics().setDepth(DEPTH.above - 1);
  }

  /** The arena with a fight going on, for the barriers. */
  get fight(): string | null {
    return fightOn(this.arenas);
  }

  /** Puts everyone where the map says, as it is on arriving: no arena has begun. */
  reset() {
    this.clear();
    const { world } = this;
    const state = world.state();
    const ctx = { conditions: world.rt.conditions };
    for (const arena of world.contract.arenas) this.arenas.set(arena.name, initialArena(hasFlag(state, arenaFlag(world.mapId, arena.name))));
    for (const spawn of world.contract.enemies) {
      if (spawn.arena || !isPresent(spawn.when, state, ctx) || (!spawn.respawn && isUsed(state, objectKey(world.mapId, spawn.id)))) continue;
      this.add(spawn);
    }
  }

  clear() {
    for (const enemy of this.enemies.splice(0)) enemy.destroy();
    for (const { sprite } of this.flying.splice(0)) sprite?.destroy();
    this.arrivals = [];
    this.arenas.clear();
    this.ground.clear();
    this.bars.clear();
    this.showBoss(null);
  }

  destroy() {
    this.clear();
    this.ground.destroy();
    this.bars.destroy();
  }

  /** The ways to the hero, made again when he steps into another cell, and now and then for whatever opened or broke. */
  private lookRound(dtMs: number, target: Vec | null) {
    this.waysLeft -= dtMs;
    if (!target) return void (this.ways = null);
    const { x, y } = cellAt(target);
    const from = `${x},${y}`;
    if (this.ways && from === this.waysFrom && this.waysLeft > 0) return;
    this.waysFrom = from;
    this.waysLeft = WAYS_MS;
    this.ways = waysTo(target, this.world.solids());
  }

  /** The way round for an enemy that is after the hero and has something in between. Undefined: the way is clear. */
  private detour(enemy: Enemy, target: Vec | null): Vec | null | undefined {
    if (!target || !this.ways || enemy.state.mode !== "chase" || isClear(enemy.feet, target, this.ways.solid, enemy.sprite.body!)) return undefined;
    return wayFrom(this.ways, enemy.feet);
  }

  private rulesOf(spawn: Pick<EnemySpawn, "kind" | "level" | "arena">): EnemyRules {
    const rules = levelled(this.world.rt.enemies[spawn.kind], spawn.level ?? 1);
    return spawn.arena ? inArena(rules) : rules;
  }

  private add(spawn: Omit<EnemySpawn, "when" | "name">): Enemy {
    const { world } = this;
    const rules = this.rulesOf(spawn);
    const enemy = new Enemy(world.stage, rules, world.rt.sheets[rules.character], spawn, spawn.x, spawn.y, world.rt.game.feedback.flashMs);
    this.enemies.push(enemy);
    this.bodies().add(enemy.sprite);
    return enemy;
  }

  private appear(spawn: Arrival["spawn"]) {
    this.world.effect("poof", spawn.x, spawn.y + 4);
    this.arrivals.push({ spawn, left: fightRules(this.world.rt.game).appearMs });
  }

  /** Moves everything on. `target` is the hero's feet, or null when he cannot be fought. */
  update(dtMs: number, target: Vec | null) {
    this.stepArenas(dtMs, target);
    this.arrivals = this.arrivals.filter((arrival) => {
      arrival.left -= dtMs;
      if (arrival.left > 0) return true;
      // Whoever comes for a fight knows what for: no strolling about first.
      const enemy = this.add(arrival.spawn);
      if (arrival.spawn.arena) enemy.state = { ...enemy.state, mode: "cooldown", timer: 250 };
      return false;
    });

    this.lookRound(dtMs, target);
    // In the dark the warnings lie over it, as bright as by day: a circle nobody sees is no warning.
    this.ground.setDepth(this.world.dark ? DEPTH.above - 2.5 : DEPTH.below + 0.5);
    this.ground.clear();
    this.bars.clear();
    const { attackers } = fightRules(this.world.rt.game);
    let attacking = this.enemies.filter((enemy) => enemy.alive && enemy.attacking && !enemy.from.boss).length;
    // Whoever was called has a number below zero (nextCalled).
    const helped = this.enemies.some((enemy) => enemy.alive && enemy.from.id < 0) || this.arrivals.some(({ spawn }) => spawn.id < 0);
    for (const enemy of [...this.enemies]) {
      const before = enemy.attacking;
      const step = enemy.update(dtMs, target, { mayAttack: enemy.from.boss || enemy.attacking || attacking < attackers, detour: this.detour(enemy, target), helped });
      if (!before && enemy.attacking && !enemy.from.boss) attacking++;
      if (target) this.resolve(enemy, step, target);
      if (step.telegraph) this.drawTelegraph(enemy, step.telegraph);
      if (step.removed) enemy.destroy();
      else if (enemy.alive) this.drawHealth(enemy);
    }
    this.enemies = this.enemies.filter((enemy) => enemy.sprite.active);
    this.updateShots(dtMs, target);
    this.updateBoss();
  }

  private stepArenas(dtMs: number, feet: Vec | null) {
    const { world } = this;
    const state = world.state();
    for (const zone of world.contract.arenas) {
      const now = this.arenas.get(zone.name);
      if (!now || now.phase === "won" || !isPresent(zone.when, state, { conditions: world.rt.conditions })) continue;
      const own = (from: { arena?: string }) => from.arena === zone.name;
      const alive = this.enemies.filter((enemy) => enemy.alive && own(enemy.from)).length + this.arrivals.filter(({ spawn }) => own(spawn)).length;
      const waves = wavesOf(world.contract.enemies, zone.name);
      const step = stepArena(now, { dtMs, feet, zone, alive, waves: waves.length });
      this.arenas.set(zone.name, step.state);
      if (step.begun && zone.script) world.run(`arena_${zone.name}`, zone.script);
      if (step.enter !== undefined) for (const spawn of world.contract.enemies) if (own(spawn) && (spawn.wave ?? 1) === waves[step.enter]) this.appear(spawn);
      if (step.begun) this.untouched = true;
      if (step.won) {
        world.sfx("solved");
        if (this.untouched) world.count("untouched");
        world.apply((before) => setFlag(before, arenaFlag(world.mapId, zone.name)));
        if (zone.won) world.run(`arena_${zone.name}`, zone.won);
      }
    }
  }

  /** The hero was hit, by whatever. */
  heroHit() {
    this.untouched = false;
  }

  /** What an enemy did on this update: a blade, a body or a blast that reaches the hero, things thrown, others called. */
  private resolve(enemy: Enemy, step: EnemyStep, target: Vec) {
    const { world } = this;
    const { rules, feet } = enemy;
    const once = (damage: number) => {
      if (enemy.resolvedAttack === enemy.state.attackId) return;
      enemy.resolvedAttack = enemy.state.attackId;
      world.hurt(damage, feet, rules.knockback);
    };
    if (step.strike && rectsOverlap(enemy.attackRect, world.heroHurtRect)) once(rules.damage);
    if (step.contact && rectsOverlap(enemy.hurtRect, world.heroHurtRect)) once(step.contact);
    if (step.slam) {
      // Dust all round the blow: more puffs for a bigger one, never bigger puffs.
      const puffs = Math.max(4, Math.round(step.slam.radius / 5));
      for (let index = 0; index < puffs; index++) {
        const angle = (Math.PI * 2 * index) / puffs;
        world.effect("poof", feet.x + Math.cos(angle) * step.slam.radius * 0.8, feet.y + 6 + Math.sin(angle) * step.slam.radius * 0.8 * SQUASH);
      }
      world.shake(HEAVY_SHAKE);
      world.sfx("shut");
      if (Math.hypot(target.x - feet.x, (target.y - feet.y) / SQUASH) <= step.slam.radius + rules.targetHurtbox.width / 2) once(step.slam.damage);
    }
    if (step.shots) {
      world.sfx("shot");
      for (const shot of step.shots) this.launch(enemyShot(this.nextShot++, feet, shot, rules.knockback));
    }
    if (step.summon) {
      const { enemy: kind, count } = step.summon;
      for (let index = 0; index < count; index++) {
        const angle = (Math.PI * 2 * index) / count + Math.PI / 2;
        const spot = { x: feet.x + Math.cos(angle) * 34, y: feet.y + Math.sin(angle) * 24 };
        const at = world.walled(spot) ? feet : spot;
        this.appear({ id: this.nextCalled--, ...at, kind, respawn: true, ...(enemy.from.arena ? { arena: enemy.from.arena } : {}) });
      }
    }
  }

  /** Something flies: thrown by an enemy (above) or by the hero. */
  launch(shot: Projectile) {
    const sprite = this.world.sprite(shot.look, shot.at.x, shot.at.y - SHOT_HEIGHT);
    sprite?.setOrigin(0.5, 0.5);
    this.flying.push({ shot, sprite });
  }

  throwAt(from: Vec, dir: Vec, spec: { speed: number; lifeMs: number; damage: number; knockback: number }) {
    this.launch({ id: this.nextShot++, at: { ...from }, velocity: { x: dir.x * spec.speed, y: dir.y * spec.speed }, damage: spec.damage, knockback: spec.knockback, side: "hero", lifeMs: spec.lifeMs, look: "heroShot" });
  }

  private updateShots(dtMs: number, target: Vec | null) {
    const { world } = this;
    const { flying, gone } = flyShots(this.flying.map(({ shot }) => shot), dtMs, { blocked: (at) => world.walled(at) });
    const spent = new Set(gone.map((shot) => shot.id));
    for (const shot of flying) {
      const box = shotRect(shot);
      if (shot.side === "enemy") {
        if (target && rectsOverlap(box, world.heroHurtRect) && world.hurt(shot.damage, shot.at, shot.knockback)) spent.add(shot.id);
        continue;
      }
      const hit = this.enemies.find((enemy) => enemy.alive && rectsOverlap(box, enemy.hurtRect));
      if (!hit) continue;
      spent.add(shot.id);
      this.wound(hit, shot.damage, knockbackVelocity(shot.at, hit.feet, shot.knockback, "right"), shot.returned ? 90 : 40);
    }
    const moved = new Map([...flying, ...gone].map((shot) => [shot.id, shot]));
    this.flying = this.flying.filter((entry) => {
      const shot = moved.get(entry.shot.id)!;
      if (spent.has(shot.id)) {
        world.effect("hit", shot.at.x, shot.at.y, { origin: { x: 0.5, y: 0.5 }, over: 20 });
        entry.sprite?.destroy();
        return false;
      }
      entry.shot = shot;
      entry.sprite?.setPosition(shot.at.x, shot.at.y - SHOT_HEIGHT).setDepth(shot.at.y);
      if (shot.look === "heroShot") entry.sprite?.setRotation(Math.atan2(shot.velocity.y, shot.velocity.x));
      this.ground.fillStyle(INK.dark, 0.35).fillEllipse(shot.at.x, shot.at.y, 7, 3);
      return true;
    });
  }

  /** The hero's sword: everyone alive in the box (or the circle) is hit once per swing, and what flies there turns round. */
  strike(box: Rect, hit: HeroHit, from: Vec, facing: Facing, swing: number): boolean {
    const { world } = this;
    const reaches = (rect: Rect) => {
      if (!hit.radius) return rectsOverlap(box, rect);
      const x = Math.max(rect.x, Math.min(from.x, rect.x + rect.width));
      const y = Math.max(rect.y, Math.min(from.y, rect.y + rect.height));
      return Math.hypot(x - from.x, (y - from.y) / SQUASH) <= hit.radius;
    };
    let landed = false;
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.hitBySwing === swing || !reaches(enemy.hurtRect)) continue;
      enemy.hitBySwing = swing;
      landed = true;
      this.wound(enemy, hit.damage, knockbackVelocity(from, enemy.feet, hit.knockback, facing), hit.hitStopMs);
    }
    for (const entry of this.flying) {
      if (entry.shot.side === "hero" || !reaches(shotRect(entry.shot))) continue;
      const nearest = this.enemies.filter((enemy) => enemy.alive).sort((a, b) => Math.hypot(a.feet.x - from.x, a.feet.y - from.y) - Math.hypot(b.feet.x - from.x, b.feet.y - from.y))[0];
      entry.shot = returnShot(entry.shot, nearest?.feet ?? null);
      world.sfx("deflect");
      world.count("returned");
      world.freeze(50);
      landed = true;
    }
    return landed;
  }

  private wound(enemy: Enemy, damage: number, knock: Vec, hitStopMs: number) {
    const { world } = this;
    const result = enemy.hit(damage, knock);
    if (!result.applied) return;
    world.effect("hit", enemy.feet.x, enemy.feet.y - enemy.rules.hurtbox.height / 2, { origin: { x: 0.5, y: 0.5 }, over: 20 });
    if (!result.killed) {
      world.sfx("hit");
      world.freeze(hitStopMs);
      if (result.phaseUp) {
        world.sfx("boss");
        world.shake(HEAVY_SHAKE);
        world.freeze(220);
      }
      return;
    }
    const { feedback } = world.rt.game;
    world.sfx("kill");
    world.shake(feedback.enemyKillShake);
    world.freeze(enemy.from.boss ? 320 : hitStopMs * 1.4);
    this.defeated(enemy);
    if (!enemy.from.boss) return;
    // Whoever a boss had with it goes with it.
    this.arrivals = this.arrivals.filter(({ spawn }) => spawn.arena !== enemy.from.arena);
    for (const other of this.enemies) if (other.alive && other.from.arena === enemy.from.arena) other.fell();
    for (const { sprite } of this.flying.splice(0)) sprite?.destroy();
  }

  /** What an enemy leaves: its effects, its drops, and (when it does not come back) staying away. */
  private defeated(enemy: Enemy) {
    const { world } = this;
    const { rules, from, feet } = enemy;
    world.count("defeated");
    if (!from.respawn && from.id > 0) world.apply((state) => markUsed(state, objectKey(world.mapId, from.id)));
    if (rules.onDefeat) world.stage.events.emit("effects", rules.onDefeat);
    for (const drop of rollDrops(rules.drops, Math.random)) world.drop(feet, drop.item, drop.count);
  }

  // -- What is drawn ----------------------------------------------------------------------------------------

  private drawTelegraph(enemy: Enemy, { attack, progress, at }: Telegraph) {
    const g = this.ground;
    const { feet } = enemy;
    if (attack?.kind === "slam" || attack?.kind === "leap") {
      const spot = { x: feet.x + at.x, y: feet.y + at.y };
      const width = attack.radius! * 2;
      g.fillStyle(INK.danger, 0.18).fillEllipse(spot.x, spot.y, width, width * SQUASH);
      g.fillStyle(INK.danger, 0.3).fillEllipse(spot.x, spot.y, width * progress, width * SQUASH * progress);
      g.lineStyle(1, INK.dangerDark, 0.9).strokeEllipse(spot.x, spot.y, width, width * SQUASH);
    } else if (attack?.kind === "charge") {
      const { aim } = enemy.state;
      const size = Math.hypot(aim.x, aim.y) || 1;
      const reach = (attack.speed! * attack.activeMs!) / 1000;
      g.lineStyle(8, INK.danger, 0.16).lineBetween(feet.x, feet.y, feet.x + (aim.x / size) * reach, feet.y + (aim.y / size) * reach);
      g.lineStyle(8, INK.danger, 0.3).lineBetween(feet.x, feet.y, feet.x + (aim.x / size) * reach * progress, feet.y + (aim.y / size) * reach * progress);
    } else if (attack && attack.kind !== "swing") {
      // Something gathers over its head.
      this.bars.fillStyle(INK.danger, 0.9).fillCircle(feet.x, feet.y - enemy.rules.hurtbox.height - 7, 1 + progress * 3);
      this.bars.fillStyle(INK.light, 1).fillCircle(feet.x, feet.y - enemy.rules.hurtbox.height - 7, progress * 1.5);
    }
  }

  private drawHealth(enemy: Enemy) {
    const { rules, state, from, feet } = enemy;
    if (from.boss || state.hp >= rules.hp) return;
    const width = Math.max(12, Math.min(22, rules.hp * 3));
    const x = Math.round(feet.x - width / 2);
    const y = Math.round(feet.y - rules.hurtbox.height - 7);
    this.bars.fillStyle(INK.dark, 1).fillRect(x - 1, y - 1, width + 2, 4);
    this.bars.fillStyle(INK.danger, 1).fillRect(x, y, Math.max(1, Math.round((width * state.hp) / rules.hp)), 2);
  }

  /** The bar of the boss being fought: the first one awake. */
  private updateBoss() {
    const boss = this.enemies.find((enemy) => enemy.from.boss && enemy.alive);
    this.showBoss(boss ? { name: boss.from.title ?? null, hp: boss.state.hp, max: boss.rules.hp } : null);
  }

  private showBoss(boss: { name: EnemySpawn["title"] | null; hp: number; max: number } | null) {
    const key = boss ? `${boss.name?.en}:${boss.hp}/${boss.max}` : null;
    if (key === this.bossKey) return;
    this.bossKey = key;
    this.world.emit("boss", boss ? { ...boss, name: boss.name ?? null } : null);
  }
}
