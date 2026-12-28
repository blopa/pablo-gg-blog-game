# The slime, as a worked example

The inputs that rebuild `content/assets/characters/slime/` from Gemini's sheet
(`Gemini_Generated_Image_3jmsg33jmsg33jms.jpg`, 2880x1440, a 239x119 grid of 12px art pixels). The result
matches the shipped strips except for two borderline pixels (cell colors are rounded to whole numbers here).

```bash
SK=.claude/skills/enemy-sprite-from-concept/scripts
EX=.claude/skills/enemy-sprite-from-concept/references/slime-example
W=<scratch>/slime                    # a scratch folder holding concept.jpg

python3 -I $SK/grid.py $W/concept.jpg                    # suggests --pitch 12 --ox 0.1 --oy 11.6
python3 -I $SK/sample.py $W/concept.jpg --pitch 12 --ox 11.5 --oy 11 --out $W/cells.png
python3 -I $SK/classify.py $W/cells.png $EX/anchors.json --out $W/mapped.png --preview $W/mapped_preview.png
python3 -I $SK/build_strips.py $W/mapped.png $EX/frames.json --out $W/strips
python3 -I $SK/edit_pixels.py $W/strips $EX/eyes.json
python3 -I $SK/squash_frames.py $EX/death.json --dir $W/strips   # writes slime_death_strip8.png
rm $W/strips/slime_death_strip3.png                               # the generator's 3 frames, now inside strip8
python3 -I $SK/check_strips.py $W/strips --prefix slime_
```

The session used `--ox 11.5 --oy 11` (measured by hand), which puts every cell one column further right than
`grid.py`'s `0.1` and keeps the column numbers in `frames.json` valid. With `--ox 0.1` the same frames sit
at column + 1.

What each file decided:

- `anchors.json`: the generator's tones and their roles. The hurt row was tinted purple and red, so it has
  its own anchors pointing at the normal body colors; the death row's translucent puddle too. Rows 0-19 (titles)
  and columns 0-44 (row labels) are blanked.
- `frames.json`: idle ping-pongs its five frames; the attack's dash grows forward from the resting body
  (`left: 41`) and its sparks follow it; the hurt row keeps only the main blob (its "!" marks go).
- `eyes.json`: every one-pixel eye grown to 1x2; down, or up where a mouth sits below; the dash's lopsided
  face (one diagonal eye, one dot) made into two lines.
- `death.json`: Gemini's first two death frames, then six drawn ones (flatten, puddle, two droplets, settled),
  played at 8 fps (`"death": 8` in characters.json).

Dropped from the sheet: the last three death frames (a translucent splash with no outline), the "!" marks,
the yellow sparks of the hurt row, the shadows under the hop.
