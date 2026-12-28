# Wiring a new enemy into the game

Everything below is content and tests; the engine needs no change for a new enemy (a test keeps content ids
out of engine code). `<id>` is the monster's id, `slime` in the examples.

## Suggested color ramps

All of these colors are in the pack (Endesga 32; `#ff0044` is the one EDG32 color the pack lacks). Dark to light;
pick three or four neighbours for a body, plus `#181425` for the outline and eyes.

| Ramp | Colors | Used by |
| --- | --- | --- |
| blue | `#124e89` `#0099db` `#2ce8f5` | slime, water |
| green | `#193c3e` `#265c42` `#3e8948` `#63c74d` | goblin, grass |
| red | `#3e2731` `#a22633` `#e43b44` `#f6757a` | |
| orange / yellow | `#be4a2f` `#d77643` `#f77622` `#feae34` `#fee761` | fire, sparks |
| brown | `#3e2731` `#733e39` `#b86f50` `#e4a672` `#ead4aa` | wood, sand |
| bone / skin | `#c28569` `#e8b796` `#ead4aa` | skeleton |
| grey-blue | `#262b44` `#3a4466` `#5a6988` `#8b9bb4` `#c0cbdc` `#ffffff` | stone, metal, dust |
| purple / pink | `#68386c` `#b55088` `#f6757a` | |

`content/assets/PALETTE.md` has which folder uses each color and how much.

## 1. Assets

Copy the checked strips to `content/assets/characters/<id>/` (`<id>_idle_strip8.png` ...). The build
cuts strips by the frame count in the name, so the name must match the width.

## 2. characters.json

```json
{
  "id": "slime",
  "layers": [{ "dir": "characters/slime", "prefix": "slime_" }],
  "anims": "skeleton",
  "frameRates": { "walk": 9, "hurt": 16, "death": 8 },
  "attack": { "frames": 7, "strikeFrom": 3, "strikeTo": 4 }
}
```

- `anims: "skeleton"` is the animation set with exactly the five enemy animations (idle 6, walk 8, attack
  12, hurt 12, death 10 fps). Override rates in `frameRates`, not in the set.
- `attack.frames` must equal the attack strip's frame count; `strikeFrom` / `strikeTo` are the frames (from 0)
  where the hit lands: the swing's timing comes from them.
- Death: about a second (`frames / rate`), well under the enemy's `corpseMs` minus the 500 ms fade.
- The hurt animation should last about `hurtMs` (slime: 5 frames at 16 fps = 312 ms for 300 ms).

## 3. enemies.json

Copy the closest existing enemy and change the numbers; docs/GAME.md "enemies.json" explains each field. Measure
from the strips, not by eye:

- `reach.forward`: how far the attack's furthest body pixel goes past x=48 on the strike frames (slime dash:
  26 → 28). `up` about the body height, `down` a few pixels.
- `hurtbox`: about the idle body's width and height minus a pixel (slime 15x11 → 13x10).
- `onDefeat`: always `{ "type": "add_counter", "counter": "defeated.<id>", "amount": 1 }` (quests count it).
- A weak small monster: compare to the goblin (hp 3, damage 1). A test should state the intent ("weakest
  enemy", "slower than the goblin") rather than repeat the numbers.

The build regenerates `content/pablo-gg-game.tiled-project` with the new id in Tiled's enemy dropdown:
that diff is expected.

## 4. Tests (mandatory)

- **New `tests/lib/<id>-art.test.ts`**: copy `tests/lib/slime-art.test.ts` and adapt the palette
  (its exact color list), the animation frame counts, the FACES table (take it from `faces.py`'s report once
  the eyes are right), and the death checks (or replace them with what this death does). It must fail on the
  generator's raw strips: check that once by pointing it at them.
- `tests/lib/characters.test.ts`: the list of character ids, plus a test of the new character (layers,
  rates, attack timing).
- `tests/lib/enemies.test.ts`: add the id to the characters set of "passes the checks", plus a test of
  the enemy's intent.
- `tests/lib/real-content.test.ts`: the counts (`characters`, `enemies`) and the characters index list.
- `tests/lib/phaser/enemy.test.ts` runs every enemy's death through the real `Enemy`: add the new id to
  its `it.each` list.

## 5. Docs

- `docs/GAME.md`, the `enemies.json` paragraph: it names which enemies have their own sheet.
- `content/assets/CREDITS.md`: a section saying the art was AI-generated (name the tool) and converted;
  it is not from the Sunnyside pack. Ask the user whether it should also appear in the in-game credits
  (`content/credits.json`, both languages).
- `content/assets/PALETTE.md`: add the monster's colors and roles (like "The slime" section) if the
  palette or its rules changed.

## 6. Maps (only when the user asks)

The `.tmj` maps are the user's, edited in Tiled. Add enemies only when asked, and as small edits:

- The files are single-line JSON. Check that `json.dumps(json.loads(raw), separators=(",", ":"), ensure_ascii=False) == raw`
  before editing with a JSON round trip; if it is not byte-identical, edit the text instead.
- An `EnemySpawn` is a point object: `{"id": <nextobjectid>, "name": "<id>", "type": "EnemySpawn", "x": .., "y": ..,
  "width": 0, "height": 0, "point": true, "rotation": 0, "visible": true, "properties": [{"name": "kind",
  "type": "string", "value": "<id>"}]}`; bump `nextobjectid`.
- Put it on open ground (collision 0 in the cell and around it), outside its aggro radius × 1.2 from the
  `Spawn`, and away from other objects. `tests/lib/real-content.test.ts` checks the
  maps; extend it when a rule is missing.
- To have it live in the places grown from the posts, add it to the `foes` of a biome in `content/places.json`
  (`{ "kind", "weight", "stars"? }`). No map has to be edited for that.
- Never give it a `body` wider than 16 px (`characters.json`): the build refuses it, since it would stick in gaps.
- Quest templates count defeats (`defeated.<id>`), so do not remove an enemy without looking there first.
