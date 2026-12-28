import Phaser from "phaser";
import type { Locale } from "../i18n";
import { readPostIndex } from "../api";
import type { CharacterSheet } from "../sprites";
import type { Item } from "../items";
import { type GameManifest, LOOPING_EFFECTS } from "../manifest";
import { GAME_BASE } from "../base-path";
import { type RuntimeFiles, buildRuntime } from "./runtime";

export { GAME_BASE };

/** The sheet of a character, and the image the sprites are cut from. */
export const sheetKey = (id: string) => `character:${id}`;
export const itemIconKey = (id: string) => `item:${id}`;
/** The texture and the animation of an effect of game.json (a slot: gateOpen, dig, digHint). */
export const effectKey = (slot: string) => `effect:${slot}`;

/**
 * Loads the content the game is made of, in passes, because each file says what to load next: the
 * indexes first, then the files they list (characters, dialogues, item icons), then the sheet images
 * (their size is in the manifests). Maps are not loaded here: the world loads each one when it needs it.
 */
export default class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload() {
    const { width, height } = this.scale;
    const bar = this.add.rectangle(width / 2 - 60, height / 2, 0, 6, 0xffffff).setOrigin(0, 0.5);
    this.load.on("progress", (value: number) => bar.setSize(120 * value, 6));

    for (const name of ["game", "controls", "items", "enemies", "quests", "conditions", "quest-slots", "quest-templates", "quest-dialog", "places", "achievements"]) this.load.json(name, `${GAME_BASE}/${name}.json`);
    this.load.json("maps-index", `${GAME_BASE}/maps/index.json`);
    this.load.json("characters-index", `${GAME_BASE}/characters/index.json`);
    this.load.json("dialogs-index", `${GAME_BASE}/dialogs/index.json`);
  }

  create() {
    const json = <T>(key: string) => this.cache.json.get(key) as T;

    // Pass two: everything the indexes list.
    for (const id of json<string[]>("characters-index")) this.load.json(sheetKey(id), `${GAME_BASE}/characters/${id}.json`);
    for (const id of json<string[]>("dialogs-index")) this.load.json(`dialog:${id}`, `${GAME_BASE}/dialogs/${id}.json`);
    for (const item of json<Item[]>("items")) this.load.image(itemIconKey(item.id), `${GAME_BASE}/${item.icon}`);

    this.load.once("complete", () => {
      // Pass three: the sheet images.
      const sheets = json<string[]>("characters-index").map((id) => json<CharacterSheet>(sheetKey(id)));
      for (const [slot, spec] of Object.entries(json<GameManifest>("game").effects ?? {})) {
        this.load.spritesheet(effectKey(slot), `${GAME_BASE}/${spec.image}`, { frameWidth: spec.frameWidth!, frameHeight: spec.frameHeight! });
      }
      for (const sheet of sheets) {
        this.load.spritesheet(sheet.id, `${GAME_BASE}/characters/${sheet.id}.png`, { frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight });
      }
      this.load.once("complete", () => {
        this.createAnimations(sheets);
        const lang = (this.game.registry.get("lang") as Locale | undefined) ?? "en";
        // The posts of the blog become quests. The game does not wait long for them, and does without them.
        void readPostIndex(lang).then((index) => {
          if (!this.sys.isActive() && !this.sys.isPaused()) return;
          const files: RuntimeFiles = {
            game: json("game"),
            controls: json("controls"),
            items: json("items"),
            enemies: json("enemies"),
            quests: json("quests"),
            templates: json("quest-templates") ?? null,
            questDialog: json("quest-dialog") ?? null,
            slots: json("quest-slots"),
            index,
            lang,
            conditions: json("conditions"),
            maps: json("maps-index"),
            sheets,
            places: json("places"),
            achievements: json("achievements"),
          };
          this.game.registry.set("runtime", buildRuntime(files));
          this.scene.start("world");
        });
      });
      this.load.start();
    });
    this.load.start();
  }

  private createAnimations(sheets: CharacterSheet[]) {
    for (const [slot, spec] of Object.entries((this.cache.json.get("game") as GameManifest).effects ?? {})) {
      this.anims.create({
        key: effectKey(slot),
        frames: this.anims.generateFrameNumbers(effectKey(slot), { start: 0, end: spec.frames! - 1 }),
        frameRate: spec.frameRate,
        repeat: (LOOPING_EFFECTS as readonly string[]).includes(slot) ? -1 : 0,
      });
    }
    for (const sheet of sheets) {
      for (const [key, anim] of Object.entries(sheet.anims)) {
        this.anims.create({
          key: `${sheet.id}-${key}`,
          frames: this.anims.generateFrameNumbers(sheet.id, { start: anim.start, end: anim.start + anim.frames - 1 }),
          frameRate: anim.frameRate,
          repeat: anim.repeat,
        });
      }
    }
  }
}
