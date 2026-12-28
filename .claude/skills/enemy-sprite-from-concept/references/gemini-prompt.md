# Asking the generator for a usable sheet

The conversion works best on a sheet drawn the way the game needs it. Give the user a prompt like this to paste
into Gemini (or another image model), with a goblin or the slime attached as the style reference: render it
with `preview.py` on `content/assets/characters/goblin` or `slime` and send that image.

```
Pixel art sprite sheet of a <monster>, in the same style as the attached reference: a tiny character about
16x16 pixels, 1-pixel dark outline, flat colors with one shade and one highlight, no anti-aliasing.
Side view, facing right. Five rows, one animation per row, 4 to 8 frames each, same size and baseline in
every frame:
1. IDLE (breathing)  2. WALK  3. ATTACK (wind-up, strike, recover)  4. HURT (flinch)  5. DEATH (collapses and
stays on the ground; no dissolving into transparent particles).
Eyes are two pixels tall, one above the other. Plain flat magenta background (#ff00ff), no checkerboard,
no shadows under the character, no text inside the frames, no glow or semi-transparent effects.
```

Why each part matters:

- **Tiny, outlined, flat**: the pack's characters are 13-18 pixels. A big detailed monster cannot be reduced
  without redrawing it.
- **Facing right, same baseline**: the game flips frames for facing left and stands every frame on one row.
- **Magenta background**: Gemini's default green checkerboard is close to the grass and to green monsters;
  magenta separates cleanly (`"background": {"rule": "colors", "colors": ["#ff00ff"], "tolerance": 60}`).
- **Death that stays**: the last frame is shown while the corpse lies there; a death that vanishes into
  translucent bubbles has to be redrawn.
- **No effects**: glows, shadows and semi-transparent dust become noise or have to be erased.

Generators still drift: expect labels in the image, uneven frame counts, a tinted hurt row instead of a pose,
and one-pixel eyes. The scripts deal with those. What they cannot fix is a sheet without a pixel grid
(smooth painting, gradients): `grid.py` warns about a weak grid; if the preview is smeared, ask for a new image.
