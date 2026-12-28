# Credits for the art in this folder

## Sunnyside World

Pixel art by **Daniel Diggle**: <https://danieldiggle.itch.io/sunnyside>.

The hero, the goblin and the skeleton (`characters/human`, `goblin`, `skeleton`), the tilesets (`tilesets/`, except
`props.png`), most of the interface (`ui/`), the effects (`vfx/`) and the animals (`animals/`) in this folder come from
the Sunnyside World pack.

The license on its itch.io page ("V1", read on 2026-12-28):

> This asset pack can be used in free and commercial projects. You can modify the assets as you need.
>
> Credit is not necessary, but always appreciated.
>
> You can redistribute the assets as part of tutorials or educational courses as long as a link to the Sunnyside World
> itch.io page is included: https://danieldiggle.itch.io/sunnyside.
>
> You may not repackage and resell the assets, no matter how much they are modified - this includes as NFT's.
>
> You may not use these assets to train AI.

So the art is here as part of this free game, and is not under the repo's MIT license. If you want to use it, get the pack from
its page.

## The slime

`characters/slime/` is **not** from the Sunnyside pack. It was generated as a sprite sheet with an AI image tool
(Gemini), then cut into frames, snapped to a pixel grid, recolored to the pack's palette and laid out on the
pack's 96x64 frame by script. It uses only colors the pack already has: see [PALETTE.md](PALETTE.md).

## The mushroom

`characters/mushroom/` is **not** from the Sunnyside pack either, and was made the same way as the slime: generated
as a sprite sheet with an AI image tool (Gemini), cut into frames, snapped to a pixel grid, recolored to the pack's
palette and laid out on the pack's 96x64 frame by script. The eyes were grown to the game's 1x2 size and a few stray
pixels were fixed by hand. It uses only colors the pack already has: see [PALETTE.md](PALETTE.md).

## The spider

`characters/spider/` is **not** from the Sunnyside pack either, and was made the same way as the slime and the mushroom:
generated as a sprite sheet with an AI image tool (Gemini), cut into frames, snapped to a pixel grid, recolored to the
pack's palette and laid out on the pack's 96x64 frame by script. The generator's idle was a still picture, so the idle
bob (the body a pixel up and down over planted legs), the death's last frames and the 1x2 red eyes were drawn by script
and by hand from its frames. It uses only colors the pack already has: see [PALETTE.md](PALETTE.md).

## The bee

`characters/bee/` is **not** from the Sunnyside pack either. The bee (11x8 pixels) was drawn by the game's author; no
image generator was used. Its pure black pixels were changed to the pack's outline color, the down stroke of the wings
(the same two wings brought down onto its back) was added, and the frames (the hover, the flight, the dart, the
knock-back and the belly-up death) were laid out on the pack's 96x64 frame by script. It uses only colors the pack
already has: see [PALETTE.md](PALETTE.md).

## The bosses, the champions, the villagers and the pages

None of these are from the pack. They were drawn for this game by an AI coding assistant, as scripts that place the
pixels (no image generator), in the pack's palette and at its size:

- `characters/crawler`, `paywall`, `popup` and `feed`: the four bosses.
- `characters/goblin_*`, `skeleton_*`, `slime_king`, `spider_spitter`, `spider_widow`, `mushroom_hopper`, `mushroom_king`,
  `bee_guard` and `bee_queen`: the other kinds of each enemy and the champions. They start from the frames of the plain
  one (the pack's goblin and skeleton, or the slime, spider, mushroom and bee above) with other clothes, weapons and
  sizes redrawn pixel by pixel. None is a scaled picture.
- `characters/people`: the 12 people to talk to, on the pack's human.
- `pages/`: the pages, scraps, paper whirl, stones, plates, shots and hit effects.
- `ui/`: the icons of the items, hearts, coin, trophy and key that the pack does not have.
- `tilesets/props.png`: the keepsakes on the shelf at home, the duck, the small Feed and the street lamp. The notice board in it is older.
- `weather/`: the raindrop and its splash. The campfire (`fire`) is three of the pack's flames put together.

`tests/lib/character-art.test.ts` fails when one of them is cut by its frame, is stretched, or uses a color the
pack does not have.

## Colors

[PALETTE.md](PALETTE.md) documents the palette of the pack (Endesga 32 plus extras), which colors each folder uses,
and the rules for drawing new art that matches it.

## Tools

- [Phaser](https://phaser.io), the game engine.
- [Tiled](https://www.mapeditor.org), the map editor.

The same credits are shown in the game (Credits in the title and pause menus, from `content/credits.json`).
