import Phaser from "phaser";
import type { Locale } from "../i18n";
import BootScene from "./BootScene";
import type { Emitter, GameEvents } from "../events";
import { type SaveStore, createSaveStore } from "../save";
import { createStore } from "../state";
import type { TouchPad } from "../touch-pad";
import { fitElement, watchFit } from "../screen";
import WorldScene from "./WorldScene";

/**
 * Starts the game inside `parent`, covering it. The caller destroys it with `game.destroy(true)`
 * (the [lang] layout remounts when the language changes, and Phaser must not outlive its page).
 * `events` is where the game reports what the overlays show and hears what the player did in them;
 * scenes find it in the registry, together with the `store` that holds what the game remembers and the
 * `saves` that keep it between visits (the scene never touches localStorage itself), the `lang` of the
 * page and the `touch` pad of a phone.
 */
export function createGame(parent: HTMLElement, events?: Emitter<GameEvents>, saves: SaveStore = createSaveStore(), lang: Locale = "en", touch?: TouchPad): Phaser.Game {
  // Drawn at its own size and enlarged as a whole (screen.ts), so all of it has pixels of one size.
  const fit = fitElement(parent);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "#0b1020",
    pixelArt: true,
    scale: { mode: Phaser.Scale.NONE, width: fit.width, height: fit.height, zoom: fit.pixel },
    physics: { default: "arcade", arcade: { debug: false } },
    scene: [BootScene, WorldScene],
  });
  const stop = watchFit(parent, ({ pixel, width, height }) => {
    if (!game.isBooted || (pixel === game.scale.zoom && width === game.scale.width && height === game.scale.height)) return;
    game.scale.setZoom(pixel);
    game.scale.resize(width, height);
  });
  game.events.once("destroy", stop);
  if (events) game.registry.set("events", events);
  game.registry.set("store", createStore());
  game.registry.set("saves", saves);
  // The language of the page: the blog's posts are read in it to make the quests.
  game.registry.set("lang", lang);
  if (touch) game.registry.set("touch", touch);
  // Only in `next dev`: lets a browser test script move the hero around. Not in production builds.
  if (process.env.NODE_ENV !== "production") (window as unknown as { __game?: Phaser.Game }).__game = game;
  return game;
}
