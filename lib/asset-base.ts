import { GAME_BASE } from "./base-path";

/**
 * The pictures the stylesheet draws (app/globals.css). CSS cannot know the base path, so it never writes a url():
 * it says `var(--img-ui-box_dark)`, and the root layout sets that variable (cssImageVars) to the full url. A test keeps
 * this list and the stylesheet in step.
 */
export const CSS_IMAGES = [
  "ui/box_dark.png",
  "ui/box_light.png",
  "ui/box_white.png",
  "ui/selectbox_tl.png",
  "ui/selectbox_tr.png",
  "ui/selectbox_bl.png",
  "ui/selectbox_br.png",
  "ui/itemdisc_01.png",
] as const;

/** "ui/box_dark.png" -> "--img-ui-box_dark" */
export const cssImageVar = (file: string) => `--img-${file.replace(/\.[a-z]+$/, "").replace(/\//g, "-")}`;

/** The custom properties for the root element: every picture of the stylesheet, as a url under `base`. */
export function cssImageVars(base = GAME_BASE): Record<string, string> {
  return Object.fromEntries(CSS_IMAGES.map((file) => [cssImageVar(file), `url("${base}/${file}")`]));
}
