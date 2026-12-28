import { VIEW } from "./config";
import { integerZoom } from "./input";

// How big a pixel of the game is on this screen. The game is drawn at its own size, one drawn pixel to one
// pixel of the canvas, and the browser enlarges the finished picture: so every sprite, effect, line and turned
// picture has pixels of the same size, whatever draws it. The overlays (HUD, menus) size their art with the
// same number, the CSS variable --px.

export type ScreenFit = {
  /** CSS pixels to one pixel of the game: a whole number of the screen's own pixels. */
  pixel: number;
  /** The canvas, in pixels of the game. It may stick out a little past the edge: never a gap. */
  width: number;
  height: number;
};

/** A screen held upright shows the same view on its side. */
const upright = { width: VIEW.height, height: VIEW.width };

export function fitScreen(width: number, height: number, density = 1): ScreenFit {
  const ratio = Number.isFinite(density) && density > 0 ? density : 1;
  const pixel = integerZoom(width * ratio, height * ratio, height > width ? upright : VIEW) / ratio;
  return { pixel, width: Math.max(1, Math.ceil(width / pixel)), height: Math.max(1, Math.ceil(height / pixel)) };
}

/** The fit of an element, now. */
export const fitElement = (element: Element): ScreenFit => {
  const { width, height } = element.getBoundingClientRect();
  return fitScreen(width, height, window.devicePixelRatio);
};

/** Calls back whenever the element changes size or the page moves to a screen of another density. Returns the way to stop. */
export function watchFit(element: Element, changed: (fit: ScreenFit) => void): () => void {
  const report = () => changed(fitElement(element));
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(report);
  observer?.observe(element);
  window.addEventListener("resize", report);
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", report);
  };
}
