// Colours as three numbers, for what has to be mixed: the light of the sky and of the lamps (sky.ts, lights.ts).

/** Red, green and blue, 0 to 255. */
export type Rgb = readonly [number, number, number];

export const WHITE: Rgb = [255, 255, 255];

const HEX = /^#[0-9a-f]{6}$/i;

export const isHexColor = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

/** Reads "#rrggbb". */
export function parseColor(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** From `a` (0) to `b` (1), in whole steps. */
export const mixColors = (a: Rgb, b: Rgb, share: number): Rgb => {
  const at = (index: number) => Math.round(a[index] + (b[index] - a[index]) * share);
  return [at(0), at(1), at(2)];
};

/** `color` seen through `filter`: white changes nothing, black leaves nothing. */
export const filterColor = (color: Rgb, filter: Rgb): Rgb => {
  const at = (index: number) => Math.round((color[index] * filter[index]) / 255);
  return [at(0), at(1), at(2)];
};

export const cssColor = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

export const sameColor = (a: Rgb, b: Rgb) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** How bright a colour looks, 0 to 1. */
export const brightness = ([r, g, b]: Rgb) => (r * 0.3 + g * 0.59 + b * 0.11) / 255;
