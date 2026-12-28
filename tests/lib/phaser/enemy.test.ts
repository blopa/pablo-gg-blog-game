import { beforeEach, describe, expect, it, vi } from "vitest";
import Enemy from "@/lib/phaser/Enemy";
import { rulesOf } from "../content";

// Phaser needs WebGL, so this runs the real Enemy against a stand-in for its sprite that keeps the one rule of
// Phaser's `play(key, ignoreIfPlaying)` the bug was about: "ignore" only ignores an animation that is still
// playing. A finished one is started again.
vi.mock("phaser", () => ({ default: { TintModes: { MULTIPLY: 0, FILL: 1 } } }));

type FakeSprite = ReturnType<typeof fakeSprite>;

function fakeSprite() {
  const played: string[] = [];
  const sprite = {
    x: 100,
    y: 100,
    alpha: 1,
    played,
    body: { enable: true, setSize: () => sprite.body, setOffset: () => sprite.body },
    anims: { currentAnim: null as { key: string } | null, isPlaying: false, timeScale: 1 },
    setOrigin: () => sprite,
    setCollideWorldBounds: () => sprite,
    setScale: () => sprite,
    setTint: () => sprite,
    setTintMode: () => sprite,
    setFlipX: () => sprite,
    setVelocity: () => sprite,
    setDepth: () => sprite,
    setAlpha(value: number) {
      sprite.alpha = value;
      return sprite;
    },
    play(key: string, ignoreIfPlaying = false) {
      if (ignoreIfPlaying && sprite.anims.currentAnim?.key === key && sprite.anims.isPlaying) return sprite;
      played.push(key);
      sprite.anims.currentAnim = { key };
      sprite.anims.isPlaying = true;
      return sprite;
    },
    /** The animation reaches its last frame: it stops, and the sprite stays on that frame. */
    finishAnimation() {
      sprite.anims.isPlaying = false;
    },
    destroy: () => {},
  };
  return sprite;
}

const sheet = { origin: { x: 0.5, y: 0.6 }, body: { width: 10, height: 6, offsetX: 43, offsetY: 33 } };

function enemyOf(id: string, sprite: FakeSprite) {
  const scene = { physics: { add: { sprite: () => sprite } } };
  return new Enemy(scene as never, rulesOf(id), sheet as never, { id: 1, respawn: true }, 100, 100, 100);
}

describe("Enemy animations", () => {
  let sprite: FakeSprite;
  beforeEach(() => {
    sprite = fakeSprite();
  });

  it.each(["slime", "mushroom", "spider", "bee", "goblin", "skeleton"])("plays the death of a %s once and holds its last frame, instead of collapsing again and again", (id) => {
    const enemy = enemyOf(id, sprite);
    enemy.hit(rulesOf(id).hp, { x: 0, y: 0 });
    expect(enemy.alive).toBe(false);

    enemy.update(16, null);
    expect(sprite.played.filter((key) => key.endsWith("-death"))).toEqual([`${id}-death`]);

    // The animation finishes and the corpse lies there for the rest of its time: every frame asks for "death" again.
    sprite.finishAnimation();
    for (let frame = 0; frame < 120; frame++) enemy.update(16, null);
    expect(sprite.played.filter((key) => key.endsWith("-death"))).toHaveLength(1);
    expect(sprite.anims.currentAnim?.key).toBe(`${id}-death`);
    expect(sprite.anims.isPlaying).toBe(false);
  });

  it("does not start the death while it is still playing either, and still fades the corpse out", () => {
    const enemy = enemyOf("slime", sprite);
    enemy.hit(rulesOf("slime").hp, { x: 0, y: 0 });
    for (let frame = 0; frame < 10; frame++) enemy.update(16, null);
    expect(sprite.played.filter((key) => key.endsWith("-death"))).toHaveLength(1);
    expect(sprite.body.enable).toBe(false);
    // Past corpseMs minus the last half second the sprite is on its way out.
    for (let frame = 0; frame < 400; frame++) enemy.update(16, null);
    expect(sprite.alpha).toBeLessThan(1);
  });

  it("still asks for the other animations every frame, as before: a finished one starts again", () => {
    const enemy = enemyOf("slime", sprite);
    enemy.update(16, null);
    expect(sprite.played).toEqual(["slime-idle"]);
    sprite.finishAnimation();
    enemy.update(16, null);
    expect(sprite.played).toEqual(["slime-idle", "slime-idle"]);
  });

  it.each(["spider", "slime", "goblin"])("plays the walk of a %s faster while it chases than while it wanders, and only the walk", (id) => {
    const rules = rulesOf(id);
    const enemy = enemyOf(id, sprite);
    // Wander until it walks.
    let steps = 0;
    while (sprite.anims.currentAnim?.key !== `${id}-walk` && steps++ < 2000) enemy.update(16, null);
    expect(sprite.anims.currentAnim?.key).toBe(`${id}-walk`);
    expect(sprite.anims.timeScale, "wandering plays the walk as drawn").toBeCloseTo(1, 5);

    // The hero shows up well inside the aggro radius but out of reach: it runs at him.
    const hero = { x: enemy.feet.x + rules.aggroRadius * 0.9, y: enemy.feet.y };
    enemy.update(16, hero); // notices him: the mode changes, the legs stand for that frame
    enemy.update(16, hero);
    expect(sprite.anims.currentAnim?.key).toBe(`${id}-walk`);
    expect(sprite.anims.timeScale, "chasing plays it faster").toBeCloseTo(Math.min(2.5, rules.chaseSpeed / rules.walkSpeed), 5);
    expect(sprite.anims.timeScale).toBeGreaterThan(1);

    // And it goes back to normal for anything else, so the swing and the idle are not sped up by the chase before.
    enemy.hit(1, { x: 0, y: 0 });
    enemy.update(16, null);
    expect(sprite.anims.currentAnim?.key).toBe(`${id}-hurt`);
    expect(sprite.anims.timeScale).toBe(1);
  });
});
