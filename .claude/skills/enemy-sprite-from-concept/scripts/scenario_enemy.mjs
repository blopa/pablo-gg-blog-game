// A cdp_drive.mjs scenario: put one enemy next to the hero on a map and film it idling, attacking and dying.
//
//   ENEMY=slime MAP=front_page node cdp_drive.mjs <out-dir> scenario_enemy.mjs
//
// Env: GAME_URL (default http://localhost:3000/en/, a `next dev` server: window.__game exists only in dev),
// ENEMY (the enemies.json id; the map must have one), MAP (default front_page), HERO (x,y, default the map's
// spawn), SPOT (x,y where the enemy is put; default 90px left of the hero).
//
// How it gets there: New game once (the autosave writes a valid save), rewrite that save's map and position,
// reload and Continue. That is the game's own path into a map, no special hooks.
//
// It prints the death animation's frames over three seconds and says LOOPS if the death restarts: an enemy's
// death must play once and hold its last frame (lib/phaser/Enemy.ts).
const URL = process.env.GAME_URL ?? "http://localhost:3000/en/";
const ENEMY = process.env.ENEMY ?? "slime";
const MAP = process.env.MAP ?? "front_page";
const point = (text) => (text ? text.split(",").map(Number) : null);

export default async function scenario({ send, key, shot, sleep, ev }) {
  const ready = async () => {
    for (let tries = 0; tries < 150; tries++) {
      if (await ev(`!!document.querySelector("canvas") && !!window.__game`)) return true;
      await sleep(1000);
    }
    throw new Error(`the game did not start at ${URL} (is \`npm run dev\` running? window.__game is dev only)`);
  };
  const world = `window.__game.scene.getScene("world")`;

  await send("Page.navigate", { url: URL });
  await ready();
  await sleep(4000);
  await ev(`document.querySelector('[aria-label="Cookie policy"] button')?.click()`);
  await sleep(500);
  await key("Enter");
  await sleep(1500);
  await key("Enter"); // New game
  await sleep(4000);

  const spawn = point(process.env.HERO);
  const seeded = await ev(`(() => {
    const save = JSON.parse(localStorage.getItem("pablogg_game_v2") || "null");
    if (!save) return "no save was written";
    save.map = ${JSON.stringify(MAP)};
    save.position = ${spawn ? `{ x: ${spawn[0]}, y: ${spawn[1]} }` : "null"};
    localStorage.setItem("pablogg_game_v2", JSON.stringify(save));
    return "ok";
  })()`);
  if (seeded !== "ok") throw new Error(seeded);
  await send("Page.navigate", { url: URL });
  await ready();
  await sleep(4000);
  await key("Enter"); // Continue
  await sleep(5000);

  const found = await ev(`(() => {
    const scene = ${world};
    const enemy = scene.fight.enemies.find((e) => e.rules.id === ${JSON.stringify(ENEMY)} && e.alive);
    if (!enemy) return "no " + ${JSON.stringify(ENEMY)} + " on " + scene.mapId + ": it has " + [...new Set(scene.fight.enemies.map((e) => e.rules.id))].join(", ");
    scene.physics.pause();
    const spot = ${JSON.stringify(point(process.env.SPOT))} ?? [scene.hero.x - 90, scene.hero.y];
    enemy.sprite.setPosition(spot[0], spot[1]);
    enemy.sprite.body.reset(spot[0], spot[1]);
    window.__enemy = enemy;
    return "ok";
  })()`);
  if (found !== "ok") throw new Error(found);
  await sleep(600);
  for (let i = 0; i < 4; i++) {
    await shot("idle");
    await sleep(150);
  }

  // Bring the hero into its reach: it winds up and attacks in place (the physics is paused, so nobody slides).
  await ev(`(() => { const s = ${world}; const e = window.__enemy; s.hero.setPosition(e.sprite.x + 22, e.sprite.y); })()`);
  for (let i = 0; i < 10; i++) {
    await shot("attack");
    await sleep(100);
  }

  // Kill it the way the sword does, and watch the death.
  await ev(`(() => { const s = ${world}; const e = window.__enemy; s.hero.setPosition(e.sprite.x + 120, e.sprite.y); e.hit(e.state.hp, { x: 0, y: 0 }); window.__t0 = performance.now(); })()`);
  const frames = [];
  for (let i = 0; i < 14; i++) {
    // Once the corpse has faded the enemy is gone and there is nothing to read: stop sampling, keep the shots.
    const state = await ev(`(() => { try { const a = window.__enemy.sprite.anims; return [Math.round(performance.now() - window.__t0), a.currentAnim && a.currentAnim.key, a.isPlaying, a.currentFrame && a.currentFrame.index]; } catch { return null; } })()`);
    if (state) frames.push(state);
    await shot("death");
    await sleep(80);
  }
  const deathFrames = frames.filter(([, anim]) => anim?.endsWith("-death")).map(([, , , index]) => index);
  const loops = deathFrames.some((index, i) => i > 0 && index < deathFrames[i - 1]);
  console.log("death (ms, anim, playing, frame):\n" + frames.map((f) => "  " + f.join(" ")).join("\n"));
  console.log(loops ? "LOOPS: the death animation restarted" : "death plays once and holds its last frame");
}
