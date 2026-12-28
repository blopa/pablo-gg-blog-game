import { describe, expect, it } from "vitest";
import { parseMapKit, parseTile } from "@/lib/mapgen/kit";
import { readContent } from "../content";

function minimalKit(extra: Record<string, unknown> = {}) {
  return {
    tilesets: [
      { id: "main", file: "tilesets/main.tsj" },
      { id: "forest", file: "tilesets/forest.tsj" },
    ],
    layers: [
      { name: "land" },
      { name: "shadows" },
      { name: "trees", sort: "stand" },
      { name: "trees_far" },
      { name: "props", sort: "stand" },
      { name: "collision", collision: true, visible: false },
    ],
    brushes: {
      grass: {
        layer: "land",
        base: "10",
        chance: 0.2,
        variants: [["11", 2], ["12*8", 1]],
        corners: { nw: "20", ne: "21", sw: "22", se: "23" },
        sides: { n: "24", e: "25", s: "26", w: "27" },
        tips: { nw: "28", ne: "29", sw: "30", se: "31" },
      },
    },
    cliffs: {
      rock: {
        layer: "land",
        base: "40",
        sides: { n: "41", e: "42", s: "43", w: "44" },
        corners: { nw: "45", ne: "46", sw: "47", se: "48" },
        inner: { nw: "49", ne: "50", sw: "51", se: "52" },
        front: ["53", "54"],
        wall: { w: "55", e: "56" },
        foot: { w: "57", e: "58" },
        footInWater: { w: "59", e: "60" },
        foam: { s: "61", w: "62", e: "63", sw: "64", se: "65", topW: "66", topE: "67" },
        shadow: { layer: "shadows", full: "68", footW: "69", footE: "70", endW: "71", endE: "72" },
        ramp: { single: "73", w: "74", middle: "75", e: "76" },
        ladder: { top: "77", body: "78", layer: "props" },
      },
    },
    groves: {
      pine: {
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
        tiles: { "": "80", ew: "81", ns: "82", any: "83" },
        variants: { ew: ["81", "84"] },
      },
    },
    rooms: {
      cabin: {
        layer: "land",
        wallLayer: "props",
        base: "90",
        n: "91",
        e: "92",
        s: "93",
        w: "94",
        nw: "95",
        ne: "96",
        sw: "97",
        se: "98",
      },
    },
    stamps: {
      rock: { layer: "props", rows: ["100"] },
      hut: {
        layers: [
          { layer: "land", rows: ["101 102", "103 104"] },
          { layer: "props", rows: ["0 105", ". 106*8"] },
        ],
        solid: ["..", "##"],
        door: [1, 1],
      },
    },
    ...extra,
  };
}

describe("parseTile", () => {
  it("returns null for empty tiles", () => {
    expect(parseTile("0")).toBeNull();
    expect(parseTile(".")).toBeNull();
  });

  it("parses plain ids, named tilesets and hex flip flags", () => {
    expect(parseTile("193")).toEqual({ tileset: null, id: 193, flips: 0 });
    expect(parseTile("woods:65")).toEqual({ tileset: "woods", id: 65, flips: 0 });
    expect(parseTile("woods:0")).toEqual({ tileset: "woods", id: 0, flips: 0 });
    expect(parseTile("267*a")).toEqual({ tileset: null, id: 267, flips: 10 });
    expect(parseTile("forest_2:12*c")).toEqual({ tileset: "forest_2", id: 12, flips: 12 });
    expect(parseTile("193*0")).toEqual({ tileset: null, id: 193, flips: 0 });
  });

  it("throws a helpful error on malformed tile strings", () => {
    for (const bad of ["", "abc", "-1", "193*g", "193*A", "193*aa", "Main:10", "2nd:10", "main:", ":10", " 193"]) {
      expect(() => parseTile(bad), bad).toThrow(/is not a tile/);
    }
  });
});

describe("parseMapKit", () => {
  it("parses a small kit with all section kinds", () => {
    const { kit, errors } = parseMapKit(minimalKit());
    expect(errors).toEqual([]);
    expect(kit).not.toBeNull();
    expect(kit!.stamps.rock).toEqual({
      width: 1,
      height: 1,
      layers: [{ layer: "props", rows: [["100"]] }],
      solid: [[false]],
    });
    expect(kit!.stamps.hut).toEqual({
      width: 2,
      height: 2,
      layers: [
        { layer: "land", rows: [["101", "102"], ["103", "104"]] },
        { layer: "props", rows: [["0", "105"], [".", "106*8"]] },
      ],
      solid: [
        [false, false],
        [true, true],
      ],
      door: { x: 1, y: 1 },
    });
  });

  it("allows optional sections to be omitted", () => {
    const { kit, errors } = parseMapKit({
      tilesets: [{ id: "main", file: "tilesets/main.tsj" }],
      layers: [{ name: "land" }],
    });
    expect(errors).toEqual([]);
    expect(kit).toMatchObject({ brushes: {}, cliffs: {}, groves: {}, lines: {}, rooms: {}, stamps: {} });
  });

  it("rejects non-object roots with the given file name", () => {
    for (const bad of [null, "text", 42, []]) {
      const result = parseMapKit(bad, "custom.json");
      expect(result.kit).toBeNull();
      expect(result.errors).toEqual(["custom.json: must be an object with tilesets, layers, brushes, cliffs, groves, lines, rooms and stamps"]);
    }
  });

  it("reports bad layers, unknown tilesets, bad tiles and missing line fallback all at once", () => {
    const bad = minimalKit({
      brushes: {
        broken: {
          layer: "nowhere",
          base: "ghost:5",
          variants: [["not-a-tile", 1], ["10", "heavy"]],
        },
      },
      lines: {
        wall: { layer: "props", tiles: { ew: "81" } },
      },
      groves: {
        bad_grove: {
          layer: "trees",
          farLayer: "missing_layer",
          tree: ["1", "2", "3", "4"],
          between: [{ tiles: ["1", "2", "3", "4"], weight: "lots" }],
        },
      },
    });
    const { kit, errors } = parseMapKit(bad);
    expect(kit).toBeNull();
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/brushes\.broken: layer must be one of/),
        expect.stringMatching(/brushes\.broken\.base:.*"ghost".*not in tilesets/),
        expect.stringMatching(/brushes\.broken\.variants\[0\]:.*not a tile/),
        expect.stringMatching(/brushes\.broken\.variants\[1\]: must be \[tile, weight\]/),
        expect.stringMatching(/lines\.wall\.tiles: needs an "any" tile/),
        expect.stringMatching(/groves\.bad_grove\.farLayer: layer must be one of/),
        expect.stringMatching(/groves\.bad_grove\.between\[0\]: needs tiles and a weight/),
      ]),
    );
  });

  it("reports malformed stamps: empty rows, ragged sizes, bad solid and bad door", () => {
    const bad = minimalKit({
      stamps: {
        empty: { layer: "props", rows: [] },
        ragged: { layer: "props", rows: ["1 2", "3"] },
        mismatch: {
          layers: [
            { layer: "land", rows: ["1 2"] },
            { layer: "props", rows: ["3 4", "5 6"] },
          ],
        },
        bad_solid: { layer: "props", rows: ["1 2"], solid: ["#"] },
        bad_door: { layer: "props", rows: ["1 2"], door: [0.5, 0] },
      },
    });
    const { kit, errors } = parseMapKit(bad);
    expect(kit).toBeNull();
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/stamps\.empty: has no rows of tiles/),
        expect.stringMatching(/stamps\.ragged: every layer must be 2 x 2 tiles/),
        expect.stringMatching(/stamps\.mismatch: every layer must be 2 x 1 tiles/),
        expect.stringMatching(/stamps\.bad_solid: solid must be 1 rows of 2 characters/),
        expect.stringMatching(/stamps\.bad_door: door must be \[column, row\]/),
      ]),
    );
  });

  it("reports non-array tilesets and layers and invalid entries", () => {
    const { kit, errors } = parseMapKit({
      tilesets: [{ id: "main" }],
      layers: "land",
      brushes: ["not-a-record"],
    });
    expect(kit).toBeNull();
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/tilesets: each needs an id and a file/),
        expect.stringMatching(/layers: must be a list/),
        expect.stringMatching(/brushes: must be an object/),
      ]),
    );
  });

  // readStamp assumes json.rows, json.layers and json.solid are arrays and throws TypeError instead of collecting errors.
  it("collects errors instead of throwing when a stamp has non-array rows or solid", () => {
    const { kit, errors } = parseMapKit(
      minimalKit({
        stamps: { bad: { layer: "props", rows: "1 2", solid: "##" } },
      }),
    );
    expect(kit).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe("content/mapkit.json", () => {
  it("parses cleanly with all kit sections present", () => {
    const { kit, errors } = parseMapKit(readContent("mapkit.json"));
    expect(errors).toEqual([]);
    expect(kit).not.toBeNull();
    expect(kit!.tilesets.length).toBeGreaterThan(0);
    expect(Object.keys(kit!.brushes).length).toBeGreaterThan(0);
    expect(Object.keys(kit!.cliffs).length).toBeGreaterThan(0);
    expect(Object.keys(kit!.groves).length).toBeGreaterThan(0);
    expect(Object.keys(kit!.lines).length).toBeGreaterThan(0);
    expect(Object.keys(kit!.rooms).length).toBeGreaterThan(0);
    expect(Object.keys(kit!.stamps).length).toBeGreaterThan(0);
  });
});
