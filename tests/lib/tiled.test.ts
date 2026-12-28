import { describe, expect, it } from "vitest";
import { type TiledMap, type TiledTileset, getProperty, inlineTilesets } from "@/lib/tiled";

const tileset = (name: string): TiledTileset => ({
  name,
  tilewidth: 16,
  tileheight: 16,
  tilecount: 4,
  columns: 2,
  image: `${name}.png`,
  imagewidth: 32,
  imageheight: 32,
});

const baseMap = (tilesets: TiledMap["tilesets"]): TiledMap => ({
  width: 2,
  height: 2,
  tilewidth: 16,
  tileheight: 16,
  layers: [],
  tilesets,
});

describe("inlineTilesets", () => {
  it("replaces an external tileset with its contents and keeps the firstgid", () => {
    const loaded: string[] = [];
    const map = baseMap([{ firstgid: 1, source: "tilesets/land.tsj" }]);
    const result = inlineTilesets(map, (source) => {
      loaded.push(source);
      return tileset("land");
    });
    expect(loaded).toEqual(["tilesets/land.tsj"]);
    expect(result.tilesets).toHaveLength(1);
    expect(result.tilesets[0]).toMatchObject({ firstgid: 1, name: "land", columns: 2 });
    expect("source" in result.tilesets[0]).toBe(false);
  });

  it("keeps the order and the firstgids of several tilesets", () => {
    const map = baseMap([
      { firstgid: 1, source: "a.tsj" },
      { firstgid: 4097, source: "b.tsj" },
    ]);
    const result = inlineTilesets(map, (source) => tileset(source.replace(".tsj", "")));
    expect(result.tilesets.map((entry) => [entry.firstgid, (entry as TiledTileset).name])).toEqual([
      [1, "a"],
      [4097, "b"],
    ]);
  });

  it("leaves tilesets that are already embedded alone, without loading anything", () => {
    const embedded = { firstgid: 1, ...tileset("embedded") };
    const result = inlineTilesets(baseMap([embedded]), () => {
      throw new Error("should not load");
    });
    expect(result.tilesets[0]).toBe(embedded);
  });

  it("does not change the map it is given", () => {
    const map = baseMap([{ firstgid: 1, source: "a.tsj" }]);
    inlineTilesets(map, () => tileset("a"));
    expect(map.tilesets[0]).toEqual({ firstgid: 1, source: "a.tsj" });
  });

  it("keeps the rest of the map", () => {
    const map = { ...baseMap([{ firstgid: 1, source: "a.tsj" }]), orientation: "orthogonal" };
    expect(inlineTilesets(map, () => tileset("a")).orientation).toBe("orthogonal");
  });
});

describe("getProperty", () => {
  const owner = {
    properties: [
      { name: "category", type: "string", value: "coding" },
      { name: "locked", type: "bool", value: false },
    ],
  };

  it("reads a custom property by name", () => {
    expect(getProperty<string>(owner, "category")).toBe("coding");
  });

  it("returns false values as they are", () => {
    expect(getProperty<boolean>(owner, "locked")).toBe(false);
  });

  it("returns undefined for a missing property or an owner without properties", () => {
    expect(getProperty(owner, "nope")).toBeUndefined();
    expect(getProperty({}, "category")).toBeUndefined();
  });
});
