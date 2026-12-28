# Palette of the Sunnyside World art

What colors the art in this folder uses, so new art (an enemy, a prop, a UI icon) can match it. Counts are
pixels, measured on every PNG under `assets/` except the slime, the mushroom, the spider and the bee (which
are made *from* this palette, see below): 168 files, **428 opaque colors** in 332,743 opaque pixels.

## The short version

- The base is the 32-color palette **Endesga 32** ("EDG32", by Endesga). The pack does not say so, but **31 of its 32
  colors** are in it with the exact hex codes, so it is the base. `#ff0044` is the one that is missing. They are the first
  table below.
- The pack is **not a strict palette**. Only 40% of its opaque pixels are exactly EDG32; the rest is 397 extra
  colors (348 once one-off variants of an EDG32 color are folded in), almost all of them only in the tilesets (see
  "Outside EDG32").
- The things that fight monsters are tight: the **skeleton is 9 colors (98% EDG32)**, the goblin 49 colors but 97%
  within +-3 of an EDG32 color, and the UI and effects are 97% and 100% EDG32. So new enemy art should stay on EDG32.
- The outline is **`#181425`** (near-black with a purple tint), or a one-off variant of it. For new art, never use pure
  black `#000000`.
- The goblin, the skeleton and the UI have no half-transparent pixels at all. Soft pixels are in the tilesets (12,688),
  the animals (1,410), the human base layer (129) and the effects (100).

## Coverage by folder

| Folder | Colors | Exactly EDG32 | Within +-3 of EDG32 |
| --- | ---: | ---: | ---: |
| `characters/` | 87 | 59% | 82% |
| `tilesets/` | 348 | 32% | 34% |
| `ui/` | 36 | 97% | 97% |
| `vfx/` | 4 | 100% | 100% |
| `animals/` | 35 | 64% | 68% |
| `characters/goblin/` | 49 | 68% | 97% |
| `characters/human/` | 66 | 41% | 65% |
| `characters/skeleton/` | 9 | 98% | 98% |

## The 31 EDG32 colors in the pack

Sorted as in the EDG32 palette (reds and browns, yellows, greens, blues, greys, then skin and pinks).

| Hex | Family | Pixels | Where (pixels per folder) |
| --- | --- | ---: | --- |
| `#be4a2f` | brick red | 4,133 | characters 526, tilesets 3,415, ui 139, animals 53 |
| `#d77643` | orange | 840 | characters 322, tilesets 455, ui 63 |
| `#ead4aa` | cream | 4,171 | characters 3,506, tilesets 507, ui 158 |
| `#e4a672` | sand | 6,315 | tilesets 6,023, ui 20, animals 272 |
| `#b86f50` | light brown | 3,590 | characters 323, tilesets 3,081, ui 64, animals 122 |
| `#733e39` | brown | 9,618 | characters 452, tilesets 9,077, ui 89 |
| `#3e2731` | dark brown | 3,602 | characters 2,603, tilesets 924, ui 75 |
| `#a22633` | dark red | 754 | characters 62, tilesets 686, ui 6 |
| `#e43b44` | red | 2,205 | characters 873, tilesets 1,108, ui 176, animals 48 |
| `#f77622` | bright orange | 761 | tilesets 559, vfx 186, animals 16 |
| `#feae34` | amber | 792 | tilesets 555, ui 58, vfx 126, animals 53 |
| `#fee761` | yellow | 1,446 | characters 1,112, tilesets 212, ui 48, animals 74 |
| `#63c74d` | light green | 14,722 | characters 1,053, tilesets 13,488, ui 181 |
| `#3e8948` | green | 11,434 | characters 6,694, tilesets 4,726, ui 14 |
| `#265c42` | dark green | 3,910 | characters 1,135, tilesets 2,732, ui 43 |
| `#193c3e` | deep teal | 1,003 | characters 309, tilesets 622, ui 72 |
| `#124e89` | deep blue | 1,262 | tilesets 1,262 |
| `#0099db` | blue | 3,272 | tilesets 3,173, ui 99 |
| `#2ce8f5` | cyan | 86 | tilesets 23, ui 23, animals 40 |
| `#ffffff` | white | 10,610 | characters 354, tilesets 3,010, ui 1,330, vfx 5,090, animals 826 |
| `#c0cbdc` | pale grey-blue | 12,708 | characters 2,426, tilesets 4,421, ui 561, vfx 4,948, animals 352 |
| `#8b9bb4` | grey-blue | 4,709 | characters 814, tilesets 3,181, ui 504, animals 210 |
| `#5a6988` | slate | 5,863 | characters 834, tilesets 4,132, ui 360, animals 537 |
| `#3a4466` | dark slate | 1,338 | characters 182, tilesets 1,079, animals 77 |
| `#262b44` | night blue | 6,121 | characters 60, tilesets 4,279, ui 1,465, animals 317 |
| `#181425` | near-black | 10,894 | characters 8,808, tilesets 1,029, ui 1,023, animals 34 |
| `#ff0044` | hot red | 0 | not used |
| `#68386c` | purple | 136 | tilesets 136 |
| `#b55088` | magenta | 236 | tilesets 223, ui 13 |
| `#f6757a` | salmon | 622 | characters 224, tilesets 311, ui 66, animals 21 |
| `#e8b796` | pale skin | 1,399 | tilesets 1,399 |
| `#c28569` | skin | 5,739 | characters 1,478, tilesets 3,989, ui 205, animals 67 |

Confirmed on the pack's example scene: `#63c74d` is the grass, `#0099db` the water, `#e4a672` the sand,
`#3e8948` and `#265c42` the goblin's skin and shade, `#ead4aa` the skeleton's bone, `#c28569` its shade.

## Near-duplicates: one-off variants of an EDG32 color

Many pixels are an EDG32 color off by 1 to 3 per channel. They look identical. **When making new art, use the EDG32 value, not the variant.** The most common:

| Use this | Variants in the pack (pixels) |
| --- | --- |
| `#181425` | `#171424` (7,025), `#181424` (1,820), `#181525` (239) |
| `#e43b44` | `#e23a43` (2,960), `#e53c44` (18), `#e33a44` (9) |
| `#a22633` | `#a42633` (2,245), `#a22632` (9), `#a32734` (9), `#a12532` (9) |
| `#733e39` | `#743f39` (1,022), `#753d3a` (317), `#753c39` (274), `#733d38` (32) |
| `#3a4466` | `#374464` (545), `#3c4665` (88), `#384565` (77), `#3c4765` (53) |
| `#3e2731` | `#3f2832` (496), `#3f2731` (211), `#3e2630` (6), `#3e2832` (2) |
| `#c0cbdc` | `#bfcbdb` (382), `#bfccdb` (230), `#becbdb` (13) |
| `#8b9bb4` | `#899bb2` (162), `#899cb3` (144), `#8b9cb5` (2) |
| `#b86f50` | `#bb6d53` (221), `#b76f50` (6), `#b86f51` (2), `#b87051` (2) |
| `#262b44` | `#252c43` (138), `#242b42` (86) |

The goblin is the clearest case: its outline is drawn with `#171424` (3,698 px), `#181425` (1,989), `#181424` (811) and
`#181525` (109), all the same dark.

## Outside EDG32

348 colors are not EDG32 or a variant of it (54% of the pixels). The biggest 24:

| Hex | Pixels | Where (pixels per folder) |
| --- | ---: | --- |
| `#c58a63` | 18,089 | tilesets 18,089 |
| `#b27760` | 12,816 | tilesets 12,816 |
| `#d1b392` | 12,225 | tilesets 12,225 |
| `#5a3737` | 10,516 | tilesets 10,516 |
| `#ae694e` | 5,187 | tilesets 5,187 |
| `#e8ad7d` | 5,049 | characters 5,049 |
| `#e4d572` | 3,788 | tilesets 3,788 |
| `#4a2f35` | 3,108 | tilesets 3,108 |
| `#74849e` | 2,943 | tilesets 2,943 |
| `#32dce8` | 2,848 | tilesets 2,848 |
| `#61904b` | 2,791 | tilesets 2,791 |
| `#df6a28` | 2,791 | tilesets 2,791 |
| `#9e477e` | 2,791 | tilesets 2,791 |
| `#90bf5d` | 2,730 | tilesets 2,730 |
| `#eb646b` | 2,485 | tilesets 2,485 |
| `#ef9734` | 2,380 | tilesets 2,380 |
| `#b76baa` | 2,380 | tilesets 2,380 |
| `#265532` | 2,255 | tilesets 2,255 |
| `#97432a` | 2,201 | tilesets 2,201 |
| `#733566` | 2,201 | tilesets 2,201 |
| `#942a36` | 2,159 | tilesets 2,159 |
| `#dfae8f` | 2,026 | tilesets 2,026 |
| `#429048` | 1,936 | tilesets 1,936 |
| `#32b8e8` | 1,824 | tilesets 1,824 |

Almost all of them exist only in the tilesets (23 of the 24 above): extra browns and tans, greens, blues, purples and
pinks for terrain and props. The exception is `#e8ad7d`, only in `characters/`. If new art needs a tone EDG32 does not
have, take it from this list and not from a color picker.

## The slime

`characters/slime/` is **not** from the pack. It was generated as a sprite sheet with an AI image tool, cut into frames,
snapped to a real pixel grid (the generator drew every art pixel 12 screen pixels wide, so the slime is 15x11 pixels)
and recolored by script to these six colors, all of them in the pack:

| Hex | Role | Pixels in the pack |
| --- | --- | ---: |
| `#181425` | outline and eyes | 10,894 |
| `#124e89` | shade (bottom and left of the body) | 1,262 |
| `#0099db` | body | 3,272 |
| `#2ce8f5` | highlight | 86 |
| `#c0cbdc` | landing dust | 12,708 |
| `#fee761` | attack sparks | 1,446 |

`tests/lib/slime-art.test.ts` fails if a strip uses any other color, has a half-transparent pixel, or leaves its
frame grid (96x64, feet at x=48, lowest row 38).

## The mushroom

`characters/mushroom/` is the second generated monster, made the same way as the slime (12 px per art pixel on the
generator's sheet, 15x14 pixels in the game) and recolored by script to these seven colors, all of them in the pack:

| Hex | Role | Pixels in the pack |
| --- | --- | ---: |
| `#181425` | outline and eyes | 10,894 |
| `#e43b44` | cap | 2,205 |
| `#a22633` | cap shade (left and bottom of the cap) | 754 |
| `#ead4aa` | stem and the cap's spots | 4,171 |
| `#c28569` | stem shade (the skeleton's shade too) | 5,739 |
| `#c0cbdc` | landing dust | 12,708 |
| `#fee761` | attack sparks | 1,446 |

`tests/lib/mushroom-art.test.ts` holds it to the same rules as the slime: this palette, no half-transparent
pixel, a 96x64 frame grid with feet at (48, 39), and 1x2 eyes. A face seen from the side has one eye and a one pixel
notch in the outline next to it, which is not an eye.

## The spider

`characters/spider/` is the third generated monster, made the same way (12 px per art pixel on the generator's sheet,
16x12 pixels in the game) and recolored by script to these six colors, all of them in the pack. The body uses the
dark slate ramp of the stone and metal tiles, so the red stays the only warm color on it:

| Hex | Role | Pixels in the pack |
| --- | --- | ---: |
| `#181425` | outline | 10,894 |
| `#262b44` | shade (belly, left of the back) | 6,121 |
| `#3a4466` | body | 1,338 |
| `#5a6988` | highlight | 5,863 |
| `#e43b44` | eyes and the marks on the back | 2,205 |
| `#fee761` | attack sparks | 1,446 |

The eyes are **red** and still 1x2: a near-black eye would disappear on a dark body. A far eye that sits against the
outline in the three-quarter view has no room to grow and stays one pixel.
`tests/lib/spider-art.test.ts` holds it to the same rules as the slime and the mushroom.

## The bee

`characters/bee/` is not generated: the bee (11x8 pixels) was drawn by hand, in these four colors, every one of them in
the pack. The wings are white against the outline so they read on the grass, and the stripes use the amber of the tiles,
not a new orange:

| Hex | Role | Pixels in the pack |
| --- | --- | ---: |
| `#181425` | outline, the dark stripes and the eye | 10,894 |
| `#feae34` | stripes | 792 |
| `#fee761` | body and head | 1,446 |
| `#ffffff` | wings | 10,610 |

The eye is 1x2 and dark, set in the yellow head. The dark pixel between the stinger and the first stripe is a stripe,
not an eye, so `check_strips.py`'s "one-pixel dark dot" warning on it is expected. `tests/lib/bee-art.test.ts`
holds it to the same rules as the slime, the mushroom and the spider.

## Rules for new character art

1. Draw on the same grid as the pack: **1 art pixel = 1 pixel** of a 96x64 frame, feet at (48, 39). The goblin is
   18x16 pixels (ears out), the skeleton 13 to 15 wide and 16 tall and the slime 15x11, so a monster 12 to 18 pixels
   wide fits.
2. Outline everything in `#181425`. Eyes and other small dark details use it too. **An eye is two pixels, one on top
   of the other** (1 wide, 2 tall), never a single dot; a squinting or hurt face can use a diagonal pair. A body too
   thin to hold one (a puddle) simply has no eyes. `tests/lib/slime-art.test.ts` pins the slime's faces.
3. Shade with a 3-tone ramp from this palette, not a gradient: dark, mid, light (the slime is `#124e89`, `#0099db`,
   `#2ce8f5`), and a single patch of highlight.
4. No half-transparent pixels and no blur. Anything a generator or a resize produces has to be snapped back to a
   palette color; anything that cannot be, is dropped.
5. A variant (a red goblin, a big skeleton) is a drawing of its own: other clothes, another weapon, another
   silhouette, redrawn pixel by pixel from the plain one. Never a tint, and never a scaled sheet: scaling gives it pixels
   of another size than everything around it. Keep them modest: the champions are 25 to 35
   pixels wide with their weapon, the first three bosses 25 to 41, and the last one is 58x48.
6. Leave at least one empty pixel between the drawing and the frame's edge in every frame. If a sword needs more room,
   the frame gets bigger (`frame` and `feet` in `characters.json`), the drawing does not get cut.
7. The hurt flash is done in code (`hurtMs`), so a `hurt` strip is only the face and pose.
8. Use only colors that are in the pack (`tests/lib/character-art.test.ts` checks it).
