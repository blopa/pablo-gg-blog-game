# Checking the enemy in a real browser

Unit tests check the content; only the browser shows whether the monster looks right next to the hero and
behaves. Phaser needs WebGL, which headless Chromium has through SwiftShader.

## The server

- `window.__game` (the hook the scenario uses) exists only in development, so use `next dev`, not `out/`.
- The user often has one running already: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/en/`.
  Starting a second one prints "Another next dev server is already running" and exits; use the running one.
  If none runs, start `npm run dev` in the background, remember its PID, and stop only that PID afterwards.
  Never `pkill -f "next dev"`: it matches and kills your own shell.
- `next dev` serves `public/game`, built from `content` by `node scripts/build-assets.mjs` (also run
  by predev and prebuild). After changing content, rebuild it and reload the page. If you built `public/game`
  from a scratch copy of the content for an experiment, rebuild it from the real content when done: the user's
  own browser is looking at the same folder.

## The scenario

```bash
SK=.claude/skills/enemy-sprite-from-concept/scripts
ENEMY=slime MAP=front_page HERO=480,652 SPOT=416,652 node $SK/cdp_drive.mjs <scratch>/game $SK/scenario_enemy.mjs
```

It starts a New game (the autosave writes a real save), rewrites that save's map and position, reloads and
continues, so it reaches any map the game's own way. Then it pauses the physics, puts the enemy next to the
hero, takes idle and attack screenshots, kills it with the same `hit()` the sword uses, and prints the death
animation's frame every ~180 ms. `LOOPS` means the death restarted (it must play once and hold).

- The map must contain the enemy (`ENEMY` not found prints which ids it has). To try a new monster before
  the user places it, use a scratch copy of `content` built
  into `public/game` with `GAME_DIR=<copy> node scripts/build-assets.mjs` (then rebuild from the real one).
- `HERO`/`SPOT` must be open ground. On the front page, the grass by the south road around (416, 652) is, and it has slimes.
- Screenshots take ~150 ms each in SwiftShader, so a contact sheet of every second shot covers about a
  second of animation per four tiles.

## Looking at the shots

Crop around the enemy (find it by its body color) and zoom 3-4x with nearest neighbour into one contact
sheet, then Read it. Check:

- size next to the hero and the goblins; the outline weight matches;
- it faces the hero when attacking (frames are drawn facing right; the game flips them);
- the attack reaches the hero (the hero flashes red when hit);
- the death: squash → final frame → it stays → fades; no restart;
- nothing draws over it where it should not (if ground covers it, that is a map layer problem, see docs/GAME.md
  "Tile layer properties").

The driver kills its browser at the end. Leave nothing listening on the CDP port (9444 by default).
