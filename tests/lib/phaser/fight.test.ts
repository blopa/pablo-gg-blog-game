import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEPTH } from "@/lib/depth";
import Fight from "@/lib/phaser/Fight";
import { createState, getCounter, hasFlag, markUsed, setFlag } from "@/lib/state";
import { enemyShot } from "@/lib/projectiles";
import { fakeWorld, put } from "./fake-world";

vi.mock("phaser", () => ({ default: { TintModes: { MULTIPLY: 0, FILL: 1 } } }));
beforeEach(() => void vi.spyOn(Math, "random").mockReturnValue(0.99));
afterEach(() => vi.restoreAllMocks());

const PIT = { x: 0, y: 0, width: 320, height: 320 };
const MIDDLE = { x: 160, y: 160 };
const FAR = { x: 900, y: 900 };
const SWING = { damage: 1, knockback: 0, hitStopMs: 0 };

function start(objects: Parameters<typeof fakeWorld>[0], options?: Parameters<typeof fakeWorld>[1]) {
  const fake = fakeWorld(objects, options);
  const fight = new Fight(fake.world, () => ({ add: () => {} }) as never);
  fight.reset();
  /** Time passes with the hero at `at`. */
  const wait = (ms: number, at: { x: number; y: number } | null = MIDDLE) => {
    if (at) fake.stand(at.x, at.y);
    for (let gone = 0; gone < ms; gone += 16) fight.update(16, at);
  };
  /** One swing of the sword that reaches everybody, `damage` strong. */
  let swing = 1;
  const slash = (damage: number) => fight.strike({ x: -999, y: -999, width: 3000, height: 3000 }, { ...SWING, damage } as never, MIDDLE, "right", swing++);
  const kinds = () => fight.enemies.filter((enemy) => enemy.alive).map((enemy) => enemy.rules.id);
  return { ...fake, fight, wait, slash, kinds };
}

const pit = (values: Record<string, unknown> = {}) => put(2, "Arena", "pit", PIT, values);
const foe = (id: number, kind: string, values: Record<string, unknown> = {}, at = { x: 60, y: 60 }) => put(id, "EnemySpawn", `foe${id}`, at, { kind, ...values });

describe("who is there", () => {
  it("puts everybody on the map but the ones of an arena, and the ones that stay beaten", () => {
    const { kinds } = start([foe(3, "goblin"), foe(4, "slime", { respawn: false }), pit(), foe(5, "bee", { arena: "pit" })], { state: markUsed(createState(), "hall:4") });
    expect(kinds()).toEqual(["goblin"]);
  });

  it("makes a higher level tougher", () => {
    const { fight } = start([foe(3, "goblin"), foe(4, "goblin", { level: 5 })]);
    expect(fight.enemies[1].rules.hp).toBeGreaterThan(fight.enemies[0].rules.hp);
  });

  it("counts a win, marks it when it does not come back, and leaves what it drops", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { slash, seen, now } = start([foe(3, "goblin", { respawn: false })]);
    slash(99);
    expect(getCounter(now(), "stat.defeated")).toBe(1);
    expect(now().world).toEqual({ "hall:3": true });
    expect(seen.drops).toContain("coin x1");
    expect(seen.events.find(([name]) => name === "effects")?.[1]).toEqual([{ type: "add_counter", counter: "defeated.goblin", amount: 1 }]);
  });
});

describe("the warnings on the ground", () => {
  it("lie under everybody by day, and over the dark at night: a circle nobody sees is no warning", () => {
    const { world, seen, wait } = start([foe(3, "goblin")]);
    wait(16);
    const ground = seen.graphics[0];
    expect(ground.depth).toBeLessThan(0);
    Object.assign(world, { dark: true });
    wait(16);
    // The picture of the dark is at DEPTH.above - 3, the health bars at - 1.
    expect(ground.depth).toBeGreaterThan(DEPTH.above - 3);
    expect(ground.depth).toBeLessThan(DEPTH.above - 1);
    Object.assign(world, { dark: false });
    wait(16);
    expect(ground.depth).toBeLessThan(0);
  });
});

describe("an arena", () => {
  const waves = () => [pit({ script: "hello", won: "bye" }), foe(3, "goblin", { arena: "pit", wave: 1 }), foe(4, "slime", { arena: "pit", wave: 2 }), foe(5, "slime", { arena: "pit", wave: 2 })];

  it("waits until the hero is well inside, then sends the waves one after another, and remembers that it was won", () => {
    const { fight, wait, slash, kinds, seen, now } = start(waves());
    wait(500, FAR);
    expect([fight.fight, kinds()]).toEqual([null, []]);
    wait(100);
    expect(fight.fight).toBe("pit");
    expect(seen.scripts).toEqual(["hello"]);
    wait(1500);
    expect(kinds()).toEqual(["goblin"]);
    slash(99);
    wait(1500);
    expect(kinds()).toEqual(["slime", "slime"]);
    expect(hasFlag(now(), "arena.hall.pit")).toBe(false);
    slash(99);
    wait(100);
    expect(hasFlag(now(), "arena.hall.pit")).toBe(true);
    expect(fight.fight).toBeNull();
    expect(seen.scripts).toEqual(["hello", "bye"]);
  });

  it("does not begin again once it is won, nor on another visit", () => {
    const { wait, kinds, fight } = start(waves(), { state: setFlag(createState(), "arena.hall.pit") });
    wait(3000);
    expect([fight.fight, kinds()]).toEqual([null, []]);
  });

  it("is as it was after the hero falls: nobody there, and the gates open", () => {
    const { fight, wait, kinds } = start(waves());
    wait(1500);
    fight.reset();
    expect([fight.fight, kinds()]).toEqual([null, []]);
  });

  it("counts a fight without a scratch, and not one with", () => {
    const clean = start([pit(), foe(3, "goblin", { arena: "pit" })]);
    clean.wait(1200);
    clean.slash(99);
    clean.wait(100);
    expect(getCounter(clean.now(), "stat.untouched")).toBe(1);

    const hurt = start([pit(), foe(3, "goblin", { arena: "pit" })]);
    hurt.wait(1200);
    hurt.fight.heroHit();
    hurt.slash(99);
    hurt.wait(100);
    expect(getCounter(hurt.now(), "stat.untouched")).toBe(0);
  });
});

describe("taking turns", () => {
  it("lets only so many attack at once (fight.attackers of game.json), however many there are", () => {
    vi.mocked(Math.random).mockReturnValue(0.5);
    const { fight, wait } = start([0, 1, 2, 3, 4, 5].map((index) => foe(3 + index, "goblin", {}, { x: 140 + index * 8, y: 160 })));
    let most = 0;
    for (let index = 0; index < 400; index++) {
      wait(16);
      most = Math.max(most, fight.enemies.filter((enemy) => enemy.attacking).length);
    }
    expect(most).toBe(2);
  });
});

describe("a boss", () => {
  const lair = () => [pit(), foe(3, "crawler", { arena: "pit", boss: true, name_en: "The Crawler", "name_pt-br": "O Crawler" }, { x: 160, y: 120 })];

  it("shows its name and health while it is there", () => {
    const { wait, slash, last } = start(lair());
    wait(1500);
    const shown = last("boss") as { name: { en: string }; hp: number; max: number };
    expect([shown.name.en, shown.hp]).toEqual(["The Crawler", shown.max]);
    slash(2);
    wait(16);
    expect((last("boss") as typeof shown).hp).toBe(shown.max - 2);
    slash(999);
    wait(16);
    expect(last("boss")).toBeNull();
  });

  it("does not call more helpers while the ones it called are alive, and takes them along when it falls", () => {
    vi.mocked(Math.random).mockRestore();
    const { fight, wait, slash } = start(lair());
    wait(1500);
    // Into its last phase, where it calls.
    const boss = fight.enemies[0];
    boss.hit(Math.ceil(boss.rules.hp * 0.75), { x: 0, y: 0 });
    const summon = boss.rules.attacks!.find((attack) => attack.kind === "summon")!;
    let most = 0;
    for (let index = 0; index < 3000; index++) {
      wait(16, { x: 160, y: 200 });
      most = Math.max(most, fight.enemies.filter((enemy) => enemy.alive && enemy.from.id < 0).length);
    }
    expect(most).toBe(summon.count);

    slash(0.001);
    boss.hit(999, { x: 0, y: 0 });
    expect(boss.alive).toBe(false);
  });

  it("takes everybody of its fight along when the sword ends it", () => {
    const { wait, fight, kinds } = start([...lair(), foe(4, "spider", { arena: "pit" }, { x: 40, y: 40 })]);
    wait(1500);
    expect(kinds()).toHaveLength(2);
    const boss = fight.enemies.find((enemy) => enemy.from.boss)!;
    const { feet } = boss;
    fight.strike({ x: feet.x - 4, y: feet.y - 10, width: 8, height: 10 }, { ...SWING, damage: 999 } as never, feet, "right", 77);
    expect(kinds()).toEqual([]);
  });
});

describe("what flies", () => {
  const shot = (id: number) => enemyShot(id, { x: 200, y: 160 }, { dir: { x: -1, y: 0 }, speed: 100, damage: 1 }, 50);

  it("hurts the hero it reaches, and is gone", () => {
    const { fight, wait, seen } = start([]);
    fight.launch(shot(1));
    wait(1000);
    expect(seen.hurts).toEqual([1]);
  });

  it("stops at a wall", () => {
    const { fight, wait, seen } = start([], { walls: ({ x }) => x < 185 });
    fight.launch(shot(1));
    wait(1000);
    expect(seen.hurts).toEqual([]);
    expect(seen.effects).toContain("hit");
  });

  it("goes back to whoever is nearest when the sword meets it, and counts", () => {
    const { fight, wait, slash, seen, now } = start([foe(3, "goblin", {}, { x: 260, y: 160 })]);
    const { hp } = fight.enemies[0].state;
    fight.launch(shot(1));
    fight.enemies[0].hitBySwing = 1;
    slash(1);
    expect(seen.sounds).toContain("deflect");
    expect(getCounter(now(), "stat.returned")).toBe(1);
    wait(700, FAR);
    expect(seen.hurts).toEqual([]);
    expect(fight.enemies.every((enemy) => enemy.state.hp < hp)).toBe(true);
  });

  it("is what the hero throws: it hits the first one in its way", () => {
    const { fight, wait } = start([foe(3, "slime", {}, { x: 200, y: 160 }), foe(4, "slime", {}, { x: 260, y: 160 })]);
    const [near, next] = fight.enemies;
    fight.throwAt(MIDDLE, { x: 1, y: 0 }, { speed: 195, lifeMs: 720, damage: 1, knockback: 0 });
    wait(600, FAR);
    expect([near.state.hp, next.state.hp]).toEqual([near.rules.hp - 1, next.rules.hp]);
  });
});
