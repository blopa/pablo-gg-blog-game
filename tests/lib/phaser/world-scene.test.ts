import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Phaser needs WebGL, so the scene itself is verified in a browser. This guards one bug found there.
describe("WorldScene respawn and doors", () => {
  const source = readFileSync(path.join(process.cwd(), "lib/phaser/WorldScene.ts"), "utf8");

  it("resets the world in place instead of restarting the scene", () => {
    // Phaser 4.2.1 draws the tilemap layers of a restarted scene as the same garbage tile everywhere.
    expect(source).not.toMatch(/scene\.(restart|start)\(/);
    expect(source).toMatch(/private async respawn\(\)/);
  });

  it("swaps maps in place for a door too: it tears the old one down and builds the new one in the same scene", () => {
    expect(source).toMatch(/private async warp\(/);
    expect(source).toMatch(/this\.teardownMap\(\);/);
    expect(source).toMatch(/private buildMap\(/);
  });

  it("cuts single tiles from a texture of their own, never from the tileset's: frames added there shrink the next tilemap built from the image", () => {
    expect(source).toMatch(/private tileFrames\(texture: string\)/);
    expect(source).toMatch(/addImage\(key, /);
    // Every place that adds a frame or an image of a tile goes through tileFrames.
    const adds = source.match(/texture\.add\(String\(gid\)/g) ?? [];
    expect(adds.length).toBe(2);
    expect(source).not.toMatch(/this\.textures\.get\(frame\.texture\)\s*;\s*\n\s*(\/\/[^\n]*\n\s*)?if \(!texture\.has/);
    expect(source).toMatch(/this\.tileFrames\(frame\.texture\)/);
  });

  it("takes down the standing tile images with the map: they are not part of the tilemap", () => {
    expect(source).toMatch(/this\.teardowns\.push\(\(\) => image\.destroy\(\)\)/);
  });

  it("loads a map by id when it is needed instead of at boot", () => {
    expect(source).toMatch(/private loadMap\(id: string\)/);
    const boot = readFileSync(path.join(process.cwd(), "lib/phaser/BootScene.ts"), "utf8");
    expect(boot).not.toMatch(/tilemapTiledJSON/);
  });
});

// The same goes for pausing under an overlay: it needs a browser, so these guard the decisions that were
// made there and are easy to undo by accident.
describe("WorldScene overlays", () => {
  const source = readFileSync(path.join(process.cwd(), "lib/phaser/WorldScene.ts"), "utf8");

  it("reads every button before it stops for an overlay, so a press is used up when it is seen", () => {
    const update = source.slice(source.indexOf("  update(time"));
    const reads = ["wantsRoll", "wantsAttack", "wantsTalk", "wantsInventory"].map((name) => update.indexOf(`const ${name}`));
    const stop = update.indexOf("if (this.overlayOpen) return;");
    expect(stop).toBeGreaterThan(0);
    for (const read of reads) expect(read).toBeGreaterThan(-1);
    for (const read of reads) expect(read).toBeLessThan(stop);
  });

  it("pauses the physics and the animations under an overlay, and resumes both", () => {
    expect(source).toMatch(/physics\.world\.pause\(\)/);
    expect(source).toMatch(/physics\.world\.resume\(\)/);
    expect(source).toMatch(/anims\.pause\(\)/);
    expect(source).toMatch(/anims\.resume\(\)/);
  });

  it("locks the keys for a moment when the overlay closes, so the key that closed it does not also roll", () => {
    expect(source).toMatch(/this\.resumeLock = this\.rt\.game\.interaction\.resumeLockMs/);
    expect(source).toMatch(/locked\s*\?/);
  });

  it("does not turn Tab into a captured key, so keyboard focus can still move: every key goes through isCapturable", () => {
    expect(source).toMatch(/addKey\(code, isCapturable\(code\)\)/);
  });

  it("does not register the pause and journal keys: Phaser would capture them and the overlays would never see Escape or J", () => {
    const list = /const SCENE_ACTIONS[^=]*= \[([^\]]*)\]/.exec(source)![1];
    expect(list).not.toMatch(/pause|journal/);
    for (const action of ["move_up", "attack", "roll", "interact", "inventory"]) expect(list).toContain(action);
    expect(source).toMatch(/for \(const action of SCENE_ACTIONS\)/);
  });

  it("saves on a flag too, so a solved puzzle or a won fight survives dying", () => {
    expect(source).toMatch(/before\.flags !== state\.flags\) this\.autosaver\?\.request\("object"\)/);
  });

  it("looks at the hero's hearts on every change, not only for a page: a spare heart is an item", () => {
    const change = source.slice(source.indexOf("private onStateChange("), source.indexOf("private award("));
    expect(change).toMatch(/\n    if \(this\.started\) this\.grow\(state\);/);
  });

  it("keeps the spot of a save out of the rooms whose fight is still to be won", () => {
    const track = /private trackSafeSpot[\s\S]*?\n  }/.exec(source)![0];
    expect(track).toMatch(/traps: this\.contract\.arenas\.filter\(\(zone\) => !hasFlag/);
  });

  it("reads its keys from controls.json, not from key codes written in the scene", () => {
    expect(source).not.toMatch(/KeyCodes\./);
    expect(source).toMatch(/keyCodes\(this\.rt\.controls\.world\[action\]\)/);
  });
});

describe("WorldScene and the map, the book and what is drawn", () => {
  const source = readFileSync(path.join(process.cwd(), "lib/phaser/WorldScene.ts"), "utf8");
  const method = (start: string) => new RegExp(`  ${start}[\\s\\S]*?\\n  }`).exec(source)![0];

  it("tells the world map where the hero is whenever the game pauses for a panel", () => {
    expect(source).toMatch(/if \(paused && this\.hero\) events\.emit\("hero:at", \{ map: this\.mapId, x: this\.hero\.x, y: this\.hero\.y \}\)/);
  });

  it("puts a map on the world map once he has been there, but never the place of a post", () => {
    expect(method("private announceMap\\(")).toMatch(/if \(!post && this\.started\) this\.apply\([^;]*beenFlag\(this\.mapId\)/);
  });

  it("counts a post read to its end once, however often it is read", () => {
    expect(method("private readPost\\(")).toMatch(/hasFlag\(state, readFlag\(post\)\) \? state : addCounter\(setFlag\(state, readFlag\(post\)\), "stat\.read", 1\)/);
  });

  it("draws a chest twice, shut and open, and shows the one that is true", () => {
    expect(source).toMatch(/gid: tile\.gid \+ 1/);
    expect(source).toMatch(/for \(const \{ image, when, used, solid \} of this\.drawn\)/);
  });

  it("draws the markers, signs and boards that are tiles, for as long as their condition holds", () => {
    for (const [list, one] of [["markers", "marker"], ["signs", "sign"], ["boards", "board"]]) {
      expect(source, list).toMatch(new RegExp(`of contract\\.${list}\\)[\\s\\S]{0,60}this\\.drawn\\.push\\(\\{ image: this\\.addTileVisual\\(${one}\\), when: ${one}\\.when \\}\\)`));
    }
  });
});

describe("WorldScene and the sky", () => {
  const source = readFileSync(path.join(process.cwd(), "lib/phaser/WorldScene.ts"), "utf8");
  const method = (start: string) => new RegExp(`  ${start}[\\s\\S]*?\\n  }`).exec(source)![0];

  it("moves the sky before it stops for an overlay, or the bed would leave it dark under the dialogue", () => {
    const update = source.slice(source.indexOf("  update(time"));
    const sky = update.indexOf("this.sky.update(time, this.playedMs, this.started)");
    expect(sky).toBeGreaterThan(-1);
    expect(sky).toBeLessThan(update.indexOf("if (this.overlayOpen) return;"));
  });

  it("takes the lights down with the map, and the rest with the scene", () => {
    expect(method("private teardownMap\\(")).toMatch(/this\.sky\.clear\(\)/);
    expect(source).toMatch(/this\.sky\.destroy\(\)/);
  });

  it("sleeps by moving the clock ahead, never by touching the time played", () => {
    const pass = method("private passTime\\(");
    expect(pass).toMatch(/addCounter\(state, SKIPPED_COUNTER/);
    expect(pass).toMatch(/minutesUntil\(this\.sky\.minutes\(this\.playedMs\), until\)/);
    expect(pass).not.toMatch(/playedMs\s*[+]?=/);
  });

  it("draws the effect of a marker, tile or not", () => {
    expect(source).toMatch(/marker\.effect \? this\.sprite\(marker\.effect, marker\.x, marker\.y\) : null/);
  });
});

describe("Enemy tint and scale", () => {
  const source = readFileSync(path.join(process.cwd(), "lib/phaser/Enemy.ts"), "utf8");

  it("never scales a sprite: every pixel of the game is the same size", () => {
    expect(source).not.toMatch(/setScale\(/);
  });

  it("puts the kind's tint back after the hit flash instead of clearing it", () => {
    expect(source).toMatch(/setTint\(this\.baseTint\)\.setTintMode\(Phaser\.TintModes\.MULTIPLY\)/);
    expect(source).not.toMatch(/clearTint\(\)/);
  });
});
