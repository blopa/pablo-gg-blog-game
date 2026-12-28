---
name: enemy-sprite-from-concept
description: Turn an AI-generated monster concept (a Gemini, ChatGPT or Midjourney sprite sheet or single image) into a working enemy for The Lost Pages, the Phaser game under /[lang]/game. It finds the image's hidden pixel grid, recolors it to the Sunnyside / Endesga 32 palette, gives it the game's 1x2 eyes, lays it out on the 96x64 frame grid with feet at (48, 39), gives it a proper death, wires it into characters.json and enemies.json with tests, and checks it in a real browser. Use it whenever the user shares a generated creature, monster or enemy image or sprite sheet, asks whether one could become a game sprite, or asks to clean up, resize, trace, animate, recolor or add a new enemy, monster or mob to the game ("another one like the slime"), even if they never say "skill" or "sprite sheet".
---

# Enemy sprite from a concept

The game's art is the Sunnyside World pack: tiny characters (the goblin is 18x16 pixels) with a near-black
outline and flat colors. A generated "pixel art" image only looks like that: it is drawn on a grid, upscaled
and blurred by JPEG, and colored with whatever the generator picked. This skill turns it back into real pixels,
in the pack's colors, on the game's frame grid, and then into an enemy the game loads.

The slime (`content/assets/characters/slime/`) was made this way, and `references/slime-example/` holds
the exact inputs that rebuild it from Gemini's sheet. The scripts reproduce the shipped strips to within two
borderline pixels. When a step is unclear, look at how the slime did it.

## Before starting

- Read `AGENTS.md`, `docs/GAME.md` (characters.json, enemies.json),
  `content/assets/PALETTE.md` (colors and art rules) and `tests/lib/slime-art.test.ts` (what the
  slime's art is held to). Tests are mandatory here, and the user stages and commits: never commit.
- Copy the user's image into its own new folder in the scratchpad and work there. Keep every intermediate
  file (cells, mapped, strips, previews, JSON specs) in the scratchpad, not in the repo.
- The scripts are Pillow-only, because numpy is not installed: run them from the repo root with
  `SK=.claude/skills/enemy-sprite-from-concept/scripts` and `python3 -I $SK/<name>.py` (the commands below use
  `$SK`). Each one explains itself with `--help`.
- Pick a lowercase id for the monster (`bat`, `mushroom`, `fire_slime`): it becomes the folder, the file
  prefix (`bat_`), the character and the enemy id.

## 1. Look at it first

Read the image and decide what you have before measuring anything. The user often asks "is this possible?"
first: answer that, with the reasons, and stop if they asked only that.

- **A sprite sheet** (rows of poses, labelled or not) is the good case: frames get cut, not invented.
- **A single image** can become idle, hop and squash frames for a soft body (`squash_frames.py`), but a
  legged walk cycle drawn from one pose will not look hand-made. Suggest regenerating it as a sheet with
  `references/gemini-prompt.md`.
- The enemy needs five animations: idle, walk, attack, hurt, death. Note which rows exist, which are weak (a
  hurt row that is only a color tint, a death that dissolves into translucent bubbles), and what has to be drawn.
- Note the background (Gemini likes a green checkerboard close to the grass color), labels, baked shadows,
  "!" marks and soft particles: all of them have to go.

## 2. Find the real pixels

```bash
python3 -I $SK/grid.py concept.png
python3 -I $SK/sample.py concept.png --pitch 12 --ox 0.1 --oy 11.6 --out cells.png --preview cells_preview.png
```

`grid.py` measures the pitch (how many image pixels make one art pixel) and where the cells start. Text labels
and JPEG blocks make half the real pitch score well, so it also checks which pitch keeps each cell one solid
color. Read `cells_preview.png`: crisp blocks mean the grid is right, doubled or smeared pixels mean try the
next candidate. The monster should come out about 12 to 20 art pixels wide. Much bigger and it will tower over
the hero; say so instead of shrinking it, because resampling pixel art ruins it.

## 3. Colors by role

```bash
python3 -I $SK/clusters.py cells.png --region c0,r0,c1,r1     # one animation row at a time
python3 -I $SK/classify.py cells.png anchors.json --out mapped.png --preview mapped_preview.png
```

Give every tone the generator used a role, and every role a pack color. Then write `anchors.json`: the
generator's color, the pack color and the role, plus boxes to blank (titles, row labels). Map by role, not by
nearest color: Gemini's light blue is the highlight even if it sits closer to a grey.

- The outline and the eyes are `#181425`, the pack's near-black. Never pure black.
- Shade with a 3-tone ramp, from the suggested ramps in `references/wiring.md` or the tables in `PALETTE.md`.
  The slime is `#124e89`, `#0099db` and `#2ce8f5` with a `#181425` outline.
- A tinted row (a purple "hurt") gets its own anchors pointing at the normal colors, because the game flashes
  enemies white on a hit by itself.
- `classify.py` refuses a target color the pack does not have. That is on purpose: new art reuses the pack's
  colors.

Look at `mapped_preview.png` and fix the anchors until every frame reads right. Its blob list (rows and
columns of every shape) is what the next step points at.

## 4. Cut the frames onto the game's grid

```bash
python3 -I $SK/build_strips.py mapped.png frames.json --out strips --preview strips_preview.png
```

`frames.json` names each animation's band of rows, the row its resting body stands on, and the columns of
each frame (see the script's help and `references/slime-example/frames.json`). It writes
`<id>_<anim>_strip<N>.png`: N frames of 96x64, with the body centred on x=48, resting frames standing on
row 38, and hops kept in the air.

- `keep: main` drops labels, "!" marks and specks; `keep: all` keeps particles that belong to the frame.
- A lunge or dash uses `left`, so it grows forward from where the body stood. The game flips frames around
  x=48 for facing left, so frames face right.
- Use `order` to reuse frames: an idle that ping-pongs, or an attack that ends on its windup frames.
- Decide the attack's strike frames now (`strikeFrom`, `strikeTo` in characters.json): the frames where the
  hit lands.

## 5. Faces: eyes are 1x2

In this game an eye is two pixels, one on top of the other, never a single dot. Generators draw dots, or mix
dots, lines and diagonals between frames.

```bash
python3 -I $SK/faces.py strips --prefix bat_ --suggest eyes.json
python3 -I $SK/edit_pixels.py strips eyes.json
```

`faces.py` reports every frame's face and proposes growing each pair of dot eyes by a pixel: down, or up when a
mouth sits under them. It matched the slime's hand edits on 22 of 23 frames. Read its proposal, then fix by hand
what it cannot decide: a lone eye, a diagonal eye, an eye touching the outline. Leave the mouths (single
dots between and below the eyes) and squints on a hurt face. A body too thin for eyes (a puddle) has none.

## 6. Make the weak animations good

- **Death**: about one second, then it holds its last frame while the corpse lies there, and the engine fades
  it over the last half second of `corpseMs`. Three generator frames at 10 fps is over in 0.3 s and looks like
  a glitch. For a soft body, keep the generator's first frames and continue with `squash_frames.py`: flatter,
  wider, a puddle, droplets, settled (`references/slime-example/death.json`). Then set `"death": 8` in the
  character's `frameRates` for 8 frames. For anything else, reuse frames (fall, flatten) rather than inventing
  detail the generator never drew.
- **Hurt**: the face and pose only. The white flash comes from the code, not the art.
- Every frame you draw yourself, say so in the report: it is your art, not the generator's.

## 7. Check, look, and show it

```bash
python3 -I $SK/check_strips.py strips --prefix bat_
python3 -I $SK/preview.py strips --prefix bat_ --out preview.png
```

`check_strips.py` must report 0 failures: every color is in the pack, no half-transparent pixel, whole 96x64
frames, resting frames on row 38, nothing bleeding into the next frame. It warns about one-pixel eyes.
`preview.py` puts every frame next to the goblin and the skeleton. Read the preview and look at it: the
scripts check rules, but whether it looks good needs eyes. Show it to the user before wiring anything in.
Their eye for this is better than the scripts', and a "the eyes are wrong" now costs less than after the
tests are written.

## 8. Put it in the game

Follow `references/wiring.md`. It covers the assets folder, the characters.json and enemies.json entries
(reach and hurtbox measured from the strips), the art test (copy `tests/lib/slime-art.test.ts`), the
tests whose counts change, docs/GAME.md, CREDITS.md and PALETTE.md, and spawns on a map, but only if the user asks.

## 9. See it in a real browser

Follow `references/in-game-check.md`. `scripts/cdp_drive.mjs` with `scripts/scenario_enemy.mjs` puts the new
enemy next to the hero, films it idling, attacking and dying, and prints `LOOPS` if the death restarts. Look
at the frames: the size next to the hero, the direction it faces, the dash reaching the hero, the hit flash,
the puddle.

## 10. Finish

Run `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`. Report in plain words: what the
monster is now (animations, frame counts, colors), the judgment calls (frames dropped, frames drawn, rows
recolored), what you saw in the browser, and what you did not check. Do not commit.

## Things that went wrong before

- **Grid harmonics.** On the slime sheet, 6 px scored higher than the real 12 px because of the labels.
  `grid.py` handles it, but always look at the sampled preview.
- **Background close to the subject.** A green checkerboard behind a green monster: use
  `"background": {"rule": "colors", ...}` with the checker's two colors, or ask for a magenta background.
- **Frames that sit one row higher.** The generator does not keep one ground line: squashed or leaning frames
  often end a row above the standing ones, so they float. Give that frame's part its own `"baseline"` in
  `frames.json` (see `build_strips.py --help`).
- **Shade with no outline.** Where the cap's shade reaches the silhouette the generator often drops the outline,
  so the edge is jagged. Scan every frame for body pixels with transparency on their left, right or top
  (`tests/lib/mushroom-art.test.ts` has the check) and paint those cells with the outline color.
- **Baked shadows and particles.** Gemini draws soft shadows under hopping frames and translucent dust. The
  green rule drops the shadows. Particles either become a pack color (dust, sparks) or go.
- **The death that looped.** An enemy's death replayed every second until the corpse faded, because Phaser
  restarts a finished animation that is asked for again. `Enemy.ts` now holds the last frame, and
  `tests/lib/phaser/enemy.test.ts` keeps it that way. The browser scenario checks it too.
- **A monster drawn behind the ground.** That was map data: an `auto` layer took a dirt patch for a standing
  object. See docs/GAME.md "Tile layer properties". Fix the map layer, not the sprite.
- **Shared `public/game`.** The user's own `next dev` (usually on port 3000) serves the same `public/game`.
  After any experiment with other content, rebuild it from the real content with
  `node scripts/build-assets.mjs`.
