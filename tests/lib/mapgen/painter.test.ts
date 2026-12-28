import { describe, expect, it } from "vitest";
import { TILE } from "@/lib/config";
import { type MapKit, parseMapKit } from "@/lib/mapgen/kit";
import { Mask } from "@/lib/mapgen/mask";
import { MapPainter, gidResolver } from "@/lib/mapgen/painter";
import { createRng } from "@/lib/mapgen/random";
import { readContent } from "../content";

const TILECOUNTS = { main: 200, forest: 100 };

function makeKit(): MapKit {
  const { kit, errors } = parseMapKit({
    tilesets: [
      { id: "main", file: "tilesets/main.tsj" },
      { id: "forest", file: "tilesets/forest.tsj" },
    ],
    layers: [
      { name: "sea" },
      { name: "land" },
      { name: "high" },
      { name: "shadows" },
      { name: "trees_far" },
      { name: "trees", sort: "stand" },
      { name: "props", sort: "stand" },
      { name: "collision", collision: true, visible: false, opacity: 0.6 },
    ],
    brushes: {
      sea: { layer: "sea", base: "1", solid: true },
      grass: {
        layer: "land",
        base: "10",
        chance: 0.5,
        variants: [["11", 1], ["12", 1]],
      },
      path: {
        layer: "land",
        base: "20",
        corners: { nw: "21", ne: "22", sw: "23", se: "24" },
        sides: { n: "25", e: "26", s: "27", w: "28" },
        tips: { nw: "29", ne: "30", sw: "31", se: "32" },
        sideTips: { nw: "33", ne: "34", sw: "35", se: "36" },
      },
      cave: {
        layer: "land",
        base: "40",
        sides: { n: "41", e: "42", s: "43", w: "44" },
        solidOutside: true,
      },
    },
    cliffs: {
      hill: {
        layer: "land",
        base: "50",
        sides: { n: "51", e: "52", s: "53", w: "54" },
        corners: { nw: "55", ne: "56", sw: "57", se: "58" },
        inner: { nw: "59", ne: "60", sw: "61", se: "62" },
        front: ["63", "64"],
        wall: { w: "65", e: "66" },
        foot: { w: "67", e: "68" },
        footInWater: { w: "69", e: "70" },
        foam: { s: "71", w: "72", e: "73", sw: "74", se: "75", topW: "76", topE: "77" },
        shadow: { layer: "shadows", full: "78", footW: "79", footE: "80", endW: "81", endE: "82" },
        ramp: { single: "83", w: "84", middle: "85", e: "86" },
        ladder: { top: "87", body: "88", layer: "props" },
      },
    },
    groves: {
      woods: {
        layer: "trees",
        farLayer: "trees_far",
        tree: ["forest:1", "forest:2", "forest:3", "forest:4"],
        between: [{ tiles: ["forest:5", "forest:6", "forest:7", "forest:8"], weight: 1 }],
      },
    },
    lines: {
      fence: {
        layer: "props",
        solid: true,
        tiles: { "": "90", e: "91", w: "92", ew: "93", ns: "94", es: "95", any: "96" },
        variants: { ew: ["93", "97"] },
      },
    },
    rooms: {
      cabin: {
        layer: "land",
        wallLayer: "props",
        base: "100",
        n: "101",
        e: "102",
        s: "103",
        w: "104",
        nw: "105",
        ne: "106",
        sw: "107",
        se: "108",
      },
    },
    stamps: {
      flower: { layer: "props", rows: ["110"] },
      hut: {
        layers: [
          { layer: "land", rows: ["111 112", "113 114"] },
          { layer: "props", rows: ["0 115", ". 116"] },
        ],
        solid: ["..", "##"],
        door: [1, 1],
      },
    },
  });
  if (!kit || errors.length > 0) throw new Error(errors.join("\n"));
  return kit;
}

const kit = makeKit();
const { gid } = gidResolver(kit, TILECOUNTS);

const makePainter = (width = 10, height = 10, seed = "seed") => new MapPainter(kit, width, height, TILECOUNTS, createRng(seed));

describe("gidResolver", () => {
  it("computes sequential firstgids and encodes tilesets and flip flags", () => {
    const resolved = gidResolver(kit, TILECOUNTS);
    expect(resolved.firstgids).toEqual({ main: 1, forest: 201 });
    expect(resolved.gid("0")).toBe(0);
    expect(resolved.gid(".")).toBe(0);
    expect(resolved.gid("10")).toBe(11);
    expect(resolved.gid("forest:5")).toBe(206);
    expect(resolved.gid("10*8")).toBe(11 + 8 * 0x10000000);
    expect(resolved.gid("forest:5*c")).toBe(206 + 12 * 0x10000000);
  });
});

describe("MapPainter basics", () => {
  it("reads and writes tiles, ignores out of bounds and rejects unknown layers", () => {
    const painter = makePainter(4, 4);
    painter.put("land", 1, 2, "10");
    expect(painter.at("land", 1, 2)).toBe(gid("10"));

    painter.put("land", -1, 0, "10");
    painter.put("land", 4, 0, "10");
    expect(painter.at("land", -1, 0)).toBe(0);
    expect(painter.at("land", 4, 0)).toBe(0);
    expect(painter.at("missing", 0, 0)).toBe(0);

    expect(() => painter.put("missing", 0, 0, "10")).toThrow(/no layer "missing"/);
    expect(() => painter.put("collision", 0, 0, "10")).toThrow(/no layer "collision"/);
  });

  it("lets open protect cells from later block calls", () => {
    const painter = makePainter(4, 4);
    painter.block(1, 1);
    expect(painter.solid.get(1, 1)).toBe(true);

    painter.open(1, 1);
    expect(painter.solid.get(1, 1)).toBe(false);
    expect(painter.keep.get(1, 1)).toBe(true);

    painter.block(1, 1);
    expect(painter.solid.get(1, 1)).toBe(false);

    painter.block(2, 2);
    painter.block(2, 2, false);
    expect(painter.solid.get(2, 2)).toBe(false);
  });

  it("fills an area deterministically and blocks when the brush is solid", () => {
    const area = new Mask(5, 5).rect({ x: 1, y: 1, width: 3, height: 3 });
    const a = makePainter(5, 5, "same");
    const b = makePainter(5, 5, "same");
    a.fill("grass", area);
    b.fill("grass", area);
    expect(a.grids.get("land")).toEqual(b.grids.get("land"));
    expect(a.at("land", 0, 0)).toBe(0);

    a.open(2, 2);
    a.fill("sea", area);
    expect(a.solid.get(1, 1)).toBe(true);
    expect(a.solid.get(2, 2)).toBe(false);

    expect(() => a.fill("nope", area)).toThrow(/no brush "nope"/);
  });
});

describe("MapPainter.paint", () => {
  it("draws corners, side strips, tips and sideTips around a rectangle", () => {
    const painter = makePainter(8, 8);
    const area = painter.mask().rect({ x: 2, y: 2, width: 4, height: 4 });
    painter.paint("path", area);

    // Own corners.
    expect(painter.at("land", 2, 2)).toBe(gid("21"));
    expect(painter.at("land", 5, 2)).toBe(gid("22"));
    expect(painter.at("land", 2, 5)).toBe(gid("23"));
    expect(painter.at("land", 5, 5)).toBe(gid("24"));
    // Interior fill.
    expect(painter.at("land", 3, 3)).toBe(gid("20"));
    // Outside sides.
    expect(painter.at("land", 3, 1)).toBe(gid("25"));
    expect(painter.at("land", 6, 3)).toBe(gid("26"));
    expect(painter.at("land", 3, 6)).toBe(gid("27"));
    expect(painter.at("land", 1, 3)).toBe(gid("28"));
    // Tips above and below corners use tips; tips left and right use sideTips.
    expect(painter.at("land", 2, 1)).toBe(gid("29"));
    expect(painter.at("land", 5, 6)).toBe(gid("32"));
    expect(painter.at("land", 1, 2)).toBe(gid("33"));
    expect(painter.at("land", 6, 5)).toBe(gid("36"));
  });

  it("rounds an inside corner of an L-shape and returns the covered mask", () => {
    const painter = makePainter(8, 8);
    const area = painter.mask().rect({ x: 1, y: 1, width: 2, height: 5 }).rect({ x: 1, y: 4, width: 5, height: 2 });
    const covered = painter.paint("path", area);
    expect(covered.get(3, 3)).toBe(true);
    expect(painter.at("land", 3, 3)).toBe(gid("22"));
  });

  it("skips masked cells without ending the edge against them and blocks solidOutside", () => {
    const painter = makePainter(8, 8);
    const area = painter.mask().rect({ x: 2, y: 2, width: 4, height: 4 });
    const skip = painter.mask().rect({ x: 3, y: 2, width: 2, height: 1 });
    painter.paint("cave", area, { skip });

    expect(painter.at("land", 3, 2)).toBe(0);
    expect(painter.at("land", 3, 3)).toBe(gid("40"));
    expect(painter.solid.get(2, 1)).toBe(true);
    expect(painter.solid.get(3, 3)).toBe(false);
  });
});

describe("MapPainter.raise, ramp and ladder", () => {
  it("raises a plateau with lip, wall, water foam, shadow and edge blocking", () => {
    const painter = makePainter(10, 10);
    const area = painter.mask().rect({ x: 2, y: 1, width: 4, height: 3 });
    painter.raise("hill", area, { rows: 2, inWater: (_x, y) => y >= 4 });

    // Top corners and sides.
    expect(painter.at("land", 2, 1)).toBe(gid("55"));
    expect(painter.at("land", 5, 1)).toBe(gid("56"));
    expect(painter.at("land", 2, 3)).toBe(gid("57"));
    expect(painter.at("land", 5, 3)).toBe(gid("58"));
    expect(painter.at("land", 3, 2)).toBe(gid("50"));

    // Top interior and middle south lip are walkable; back, side edges and wall rows block.
    expect(painter.solid.get(3, 2)).toBe(false);
    expect(painter.solid.get(3, 3)).toBe(false);
    expect(painter.solid.get(3, 1)).toBe(true);
    expect(painter.solid.get(2, 2)).toBe(true);
    expect(painter.solid.get(3, 4)).toBe(true);
    expect(painter.solid.get(3, 5)).toBe(true);

    // Wall ends in water feet and foam, and casts shadow.
    expect(painter.at("land", 2, 4)).toBe(gid("65"));
    expect(painter.at("land", 2, 5)).toBe(gid("69"));
    expect(painter.at("land", 5, 5)).toBe(gid("70"));
    expect(painter.at("land", 3, 6)).toBe(gid("71"));
    expect(painter.at("shadows", 2, 5)).toBe(gid("79"));
    expect(painter.at("shadows", 3, 6)).toBe(gid("78"));
  });

  it("supports edges: false and a custom layer on raise", () => {
    const painter = makePainter(8, 8);
    const area = painter.mask().rect({ x: 2, y: 1, width: 3, height: 3 });
    painter.raise("hill", area, { rows: 1, edges: false, layer: "high" });
    expect(painter.at("high", 2, 1)).toBe(gid("55"));
    expect(painter.at("land", 2, 1)).toBe(0);
    expect(painter.solid.get(3, 1)).toBe(false);
    expect(painter.solid.get(3, 4)).toBe(true);
  });

  it("cuts ramps and ladders through a wall and opens their cells", () => {
    const painter = makePainter(10, 10);
    const area = painter.mask().rect({ x: 1, y: 1, width: 7, height: 3 });
    painter.raise("hill", area, { rows: 1 });

    painter.ramp("hill", 2, 4, 1);
    expect(painter.at("land", 2, 4)).toBe(gid("83"));
    expect(painter.at("shadows", 2, 5)).toBe(0);
    expect(painter.solid.get(2, 4)).toBe(false);
    expect(painter.keep.get(2, 4)).toBe(true);

    painter.ramp("hill", 4, 4, 3);
    expect([painter.at("land", 4, 4), painter.at("land", 5, 4), painter.at("land", 6, 4)]).toEqual([gid("84"), gid("85"), gid("86")]);

    const painter2 = makePainter(8, 8);
    painter2.raise("hill", painter2.mask().rect({ x: 1, y: 1, width: 4, height: 2 }), { rows: 2 });
    painter2.ladder("hill", 2, 3, 2);
    expect(painter2.at("props", 2, 2)).toBe(gid("87"));
    expect(painter2.at("props", 2, 3)).toBe(gid("88"));
    expect(painter2.at("props", 2, 4)).toBe(gid("88"));
    for (const row of [2, 3, 4, 5]) expect(painter2.solid.get(2, row)).toBe(false);
  });
});

describe("MapPainter.grove, line and room", () => {
  it("packs 2x2 trees, overlays between tiles, leaves top row behind walkable and splits farLayer", () => {
    const painter = makePainter(12, 6);
    const area = painter.mask().rect({ x: 0, y: 0, width: 12, height: 4 });
    const near = painter.mask().rect({ x: 0, y: 0, width: 2, height: 2 });
    const covered = painter.grove("woods", area, { x: 0, y: 0 }, near);

    expect(covered.count()).toBe(48);
    // Four trees at (0,0), (2,0), (0,2), (2,2) produce between tiles at (1..2, 1..2).
    expect(painter.at("trees", 0, 0)).toBe(gid("forest:1"));
    expect(painter.at("trees", 1, 1)).toBe(gid("forest:5"));
    expect(painter.at("trees", 2, 2)).toBe(gid("forest:8"));
    // Trees far from `near` go to trees_far.
    expect(painter.at("trees_far", 10, 0)).toBe(gid("forest:1"));
    expect(painter.at("trees", 10, 0)).toBe(0);
    // Top row of the first tree row stays walkable; feet and covered second row top block.
    expect(painter.solid.get(0, 0)).toBe(false);
    expect(painter.solid.get(0, 1)).toBe(true);
    expect(painter.solid.get(0, 2)).toBe(true);
    expect(painter.solid.get(0, 3)).toBe(true);
  });

  it("joins line neighbours, connects to joined cells without drawing on them and falls back to any", () => {
    const painter = makePainter(6, 6);
    const cells = painter.mask().set(1, 1).set(2, 1).set(1, 2).set(4, 4);
    const joined = painter.mask().set(3, 1);
    painter.line("fence", cells, joined);

    expect(painter.at("props", 1, 1)).toBe(gid("95")); // es
    expect([gid("93"), gid("97")]).toContain(painter.at("props", 2, 1)); // ew (joined east to 3,1)
    expect(painter.at("props", 1, 2)).toBe(gid("96")); // n -> falls back to any
    expect(painter.at("props", 4, 4)).toBe(gid("90")); // standalone ""
    expect(painter.at("props", 3, 1)).toBe(0);
    expect(painter.solid.get(1, 1)).toBe(true);
    expect(painter.solid.get(3, 1)).toBe(false);
  });

  it("builds a room with floor, surrounding walls and open door columns", () => {
    const painter = makePainter(8, 8);
    painter.room("cabin", { x: 2, y: 2, width: 3, height: 2 }, [3]);

    expect(painter.at("land", 2, 2)).toBe(gid("100"));
    expect(painter.solid.get(2, 2)).toBe(false);
    expect(painter.at("props", 1, 1)).toBe(gid("105")); // nw
    expect(painter.at("props", 3, 1)).toBe(gid("101")); // n
    expect(painter.at("props", 5, 1)).toBe(gid("106")); // ne
    expect(painter.at("props", 1, 2)).toBe(gid("104")); // w
    expect(painter.at("props", 5, 2)).toBe(gid("102")); // e
    expect(painter.at("props", 1, 4)).toBe(gid("107")); // sw
    expect(painter.at("props", 2, 4)).toBe(gid("103")); // s wall
    expect(painter.solid.get(2, 4)).toBe(true);
    // Door column at (3, 4) gets floor and stays open.
    expect(painter.at("land", 3, 4)).toBe(gid("100"));
    expect(painter.at("props", 3, 4)).toBe(0);
    expect(painter.solid.get(3, 4)).toBe(false);
  });

  it("lets furniture stand on a room's floor, but keeps the doorway clear", () => {
    const painter = makePainter(8, 8);
    painter.room("cabin", { x: 2, y: 2, width: 3, height: 2 }, [3]);
    painter.block(2, 2);
    painter.block(3, 4);
    expect(painter.solid.get(2, 2)).toBe(true);
    expect(painter.solid.get(3, 4)).toBe(false);
  });
});

describe("MapPainter.fits, stamp and scatter", () => {
  it("checks bounds, taken, margin and keep in fits", () => {
    const painter = makePainter(6, 6);
    const taken = painter.mask();

    expect(painter.fits("hut", 0, 0, taken, 1)).toBe(true); // margin outside the map is allowed
    expect(painter.fits("hut", 5, 0, taken)).toBe(false); // stamp itself goes out of bounds

    taken.set(3, 0);
    expect(painter.fits("hut", 0, 0, taken, 1)).toBe(true);
    expect(painter.fits("hut", 1, 0, taken, 1)).toBe(false);

    painter.open(0, 1);
    expect(painter.fits("hut", 0, 0, taken)).toBe(false);
  });

  it("draws multi-layer stamps, skips empty tiles, applies solid and marks taken", () => {
    const painter = makePainter(6, 6);
    const taken = painter.mask();
    painter.put("props", 1, 1, "110");

    expect(painter.stamp("hut", 1, 1, { taken })).toBe(true);
    expect(painter.at("land", 1, 1)).toBe(gid("111"));
    expect(painter.at("props", 1, 1)).toBe(gid("110")); // "0" in hut did not wipe existing tile
    expect(painter.at("props", 2, 2)).toBe(gid("116"));
    expect(painter.solid.get(1, 1)).toBe(false);
    expect(painter.solid.get(1, 2)).toBe(true);
    expect(taken.get(2, 2)).toBe(true);

    // Overlapping placement is refused when taken is passed.
    expect(painter.stamp("hut", 2, 1, { taken })).toBe(false);
    expect(() => painter.stamp("unknown", 0, 0)).toThrow(/no stamp "unknown"/);
  });

  it("scatters stamps deterministically and returns 0 on empty inputs", () => {
    const area = new Mask(8, 8).rect({ x: 1, y: 1, width: 6, height: 6 });
    const a = makePainter(8, 8, "scatter-seed");
    const b = makePainter(8, 8, "scatter-seed");
    const takenA = a.mask();
    const takenB = b.mask();

    const countA = a.scatter(area, [{ stamp: "flower", weight: 1 }], 0.5, takenA, 1);
    const countB = b.scatter(area, [{ stamp: "flower", weight: 1 }], 0.5, takenB, 1);
    expect(countA).toBeGreaterThan(0);
    expect(countA).toBe(countB);
    expect(a.grids.get("props")).toEqual(b.grids.get("props"));

    expect(a.scatter(a.mask(), [{ stamp: "flower", weight: 1 }], 1, a.mask())).toBe(0);
    expect(a.scatter(area, [], 1, a.mask())).toBe(0);
  });
});

describe("MapPainter objects, coordinates and toTiled", () => {
  it("converts cells to feet and pixel rectangles", () => {
    expect(MapPainter.feet({ x: 2, y: 3 })).toEqual({ x: 2 * TILE + TILE / 2, y: 3 * TILE + TILE - 4 });
    expect(MapPainter.pixels({ x: 1, y: 2, width: 3, height: 4 })).toEqual({
      x: TILE,
      y: 2 * TILE,
      width: 3 * TILE,
      height: 4 * TILE,
    });
  });

  it("creates point, rectangle and tile objects with sequential or fixed ids and typed properties", () => {
    const painter = makePainter(6, 6);
    const spawn = painter.object({ class: "Spawn", name: "arrival", x: 24, y: 28 });
    const zone = painter.object({ class: "Region", name: "intro", x: 0, y: 0, width: 64, height: 48, props: { flag: true, count: 3, ratio: 0.5, label: "hi" } }, 10);
    const sign = painter.object({ class: "Sign", x: 16, y: 32, tile: "110" });

    expect(spawn).toMatchObject({ id: 1, point: true, width: 0, height: 0 });
    expect(zone).toMatchObject({
      id: 10,
      width: 64,
      height: 48,
      properties: [
        { name: "flag", type: "bool", value: true },
        { name: "count", type: "int", value: 3 },
        { name: "ratio", type: "float", value: 0.5 },
        { name: "label", type: "string", value: "hi" },
      ],
    });
    expect(zone.point).toBeUndefined();
    expect(sign).toMatchObject({ id: 11, gid: gid("110"), width: TILE, height: TILE });
  });

  it("exports a Tiled map omitting empty layers and encoding collision and metadata", () => {
    const painter = makePainter(4, 3);
    painter.put("land", 1, 1, "10");
    painter.block(0, 0);
    painter.object({ class: "Spawn", name: "start", x: 8, y: 12 });

    const map = painter.toTiled("199", { region: "coding", stars: 2, featured: true });
    expect(map.width).toBe(4);
    expect(map.height).toBe(3);
    expect(map.tilewidth).toBe(TILE);
    expect(map.tileheight).toBe(TILE);
    expect(map.tilesets).toEqual([
      { firstgid: 1, source: "tilesets/main.tsj" },
      { firstgid: 201, source: "tilesets/forest.tsj" },
    ]);

    const layerNames = map.layers.map((layer) => layer.name);
    expect(layerNames).toEqual(["land", "collision", "objects"]);

    const collision = map.layers.find((layer) => layer.name === "collision")!;
    expect(collision.visible).toBe(false);
    expect(collision.data?.[0]).toBe(gid("199"));
    expect(collision.data?.[1]).toBe(0);
    expect(collision.properties).toEqual([{ name: "collision", type: "bool", value: true }]);
    expect(map.properties).toEqual([
      { name: "region", type: "string", value: "coding" },
      { name: "stars", type: "int", value: 2 },
      { name: "featured", type: "bool", value: true },
    ]);
  });

  it("paints a small map using the real content/mapkit.json without errors", () => {
    const { kit: realKit, errors } = parseMapKit(readContent("mapkit.json"));
    expect(errors).toEqual([]);
    const counts = Object.fromEntries(realKit!.tilesets.map((ts) => [ts.id, 4000]));
    const painter = new MapPainter(realKit!, 12, 10, counts, createRng("real-kit"));
    const area = painter.mask().rect({ x: 2, y: 2, width: 8, height: 6 });
    painter.fill("grass", painter.mask().fill());
    painter.paint("path", area);
    painter.stamp("rock", 5, 4);
    const map = painter.toTiled("collision:0");
    expect(map.layers.some((layer) => layer.name === "land")).toBe(true);
    expect(map.layers.some((layer) => layer.name === "paths")).toBe(true);
    expect(map.layers.some((layer) => layer.name === "collision")).toBe(true);
  });
});
