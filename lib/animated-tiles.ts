import type { InlinedTileset } from "./collision";

// Tiled tile animations (a tile in a tileset with an `animation`: a list of frames and durations). Phaser
// plays them on the flat tile layers by itself; the standing tiles are single images (depth.ts), so the
// scene asks this which frame each animated one shows now. Pure: the time comes in.

export type TileAnimation = {
  /** The animated tile, as a gid of the map. */
  gid: number;
  /** Each frame as a gid of the map and how long it shows, in ms. */
  frames: { gid: number; duration: number }[];
  /** The length of one loop, in ms. */
  total: number;
};

/** Every animated tile of the map's tilesets, by gid. Animations with no time in them are skipped. */
export function tileAnimations(tilesets: readonly InlinedTileset[]): Map<number, TileAnimation> {
  const animations = new Map<number, TileAnimation>();
  for (const tileset of tilesets) {
    for (const tile of tileset.tiles ?? []) {
      if (!tile.animation || tile.animation.length === 0) continue;
      const frames = tile.animation.map((frame) => ({ gid: tileset.firstgid + frame.tileid, duration: Math.max(0, frame.duration) }));
      const total = frames.reduce((sum, frame) => sum + frame.duration, 0);
      if (total > 0) animations.set(tileset.firstgid + tile.id, { gid: tileset.firstgid + tile.id, frames, total });
    }
  }
  return animations;
}

/** The gid an animated tile shows `ms` after the map started. */
export function frameAt(animation: TileAnimation, ms: number): number {
  let time = ((ms % animation.total) + animation.total) % animation.total;
  for (const frame of animation.frames) {
    if (time < frame.duration) return frame.gid;
    time -= frame.duration;
  }
  /* c8 ignore next */
  return animation.frames[animation.frames.length - 1].gid;
}
