import type { TiledMap, TiledTileset } from "./tiled";

// A map as a tiny picture: one pixel per tile, in the average colour of what is drawn there. The world map
// (components/WorldMap.tsx) shows it with pixels as big as the game's own. Pure: the build reads the
// tileset images and writes the pictures.

export type Rgba = readonly [number, number, number, number];

/** Tiled keeps "flipped" in the highest bits of a tile number. */
const GID = 0x1fffffff;

/** The average colour of every tile of a tileset image (`data` is its raw RGBA), by its number in the tileset. */
export function tileColors(tileset: Pick<TiledTileset, "tilewidth" | "tileheight" | "tilecount" | "columns" | "margin" | "spacing">, data: Uint8Array, imageWidth: number): Rgba[] {
  const { tilewidth, tileheight, tilecount, columns, margin = 0, spacing = 0 } = tileset;
  return Array.from({ length: tilecount }, (_, id): Rgba => {
    const left = margin + (id % columns) * (tilewidth + spacing);
    const top = margin + Math.floor(id / columns) * (tileheight + spacing);
    let [r, g, b, a] = [0, 0, 0, 0];
    for (let y = top; y < top + tileheight; y++) {
      for (let x = left; x < left + tilewidth; x++) {
        const at = (y * imageWidth + x) * 4;
        const alpha = data[at + 3] ?? 0;
        r += data[at] * alpha;
        g += data[at + 1] * alpha;
        b += data[at + 2] * alpha;
        a += alpha;
      }
    }
    return a === 0 ? [0, 0, 0, 0] : [r / a, g / a, b / a, a / (255 * tilewidth * tileheight)];
  });
}

/** The picture: RGBA, `map.width` by `map.height`. `colorOf` answers a tile number of the map; what is empty stays see-through. */
export function drawMinimap(map: Pick<TiledMap, "width" | "height" | "layers">, colorOf: (gid: number) => Rgba | undefined): Uint8Array {
  const { width, height } = map;
  const out = new Uint8Array(width * height * 4);
  const layers = map.layers.filter((layer) => layer.type === "tilelayer" && layer.visible !== false && layer.data);
  for (let index = 0; index < width * height; index++) {
    let [r, g, b, a] = [0, 0, 0, 0];
    for (const { data } of layers) {
      const gid = data![index] & GID;
      const color = gid === 0 ? undefined : colorOf(gid);
      if (!color || color[3] === 0) continue;
      const [cr, cg, cb, ca] = color;
      const all = ca + a * (1 - ca);
      r = (cr * ca + r * a * (1 - ca)) / all;
      g = (cg * ca + g * a * (1 - ca)) / all;
      b = (cb * ca + b * a * (1 - ca)) / all;
      a = all;
    }
    out.set([Math.round(r), Math.round(g), Math.round(b), Math.round(a * 255)], index * 4);
  }
  return out;
}
