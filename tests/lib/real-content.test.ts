// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildGameAssets, type BuildGameAssetsResult } from "@/lib/build-assets";
import { TILE } from "@/lib/config";
import { type InlinedTileset, collisionGrid } from "@/lib/collision";
import { parseColor } from "@/lib/color";
import { glassPixels, tileLights, windowGids } from "@/lib/lights";
import { hourOf, isNight, skyMinutes, weatherAt } from "@/lib/sky";
import { checkMapContract, findPlace, type MapContract } from "@/lib/map-contract";
import type { TiledMap } from "@/lib/tiled";
import { gameLabelKeys } from "@/lib/strings";
import { type Atlas, goalSpot } from "@/lib/atlas";
import type { Quest } from "@/lib/quests";
import { type Blog, categoryNames, readBlog } from "@/lib/blog";
import { blogPostIds } from "@/lib/blog-source";
import { decodeGid, layerSortMode } from "@/lib/depth";
import { walkMaps } from "@/lib/progression";
import { enemies, game, gameDir, readContent } from "./content";
import { realBlogDir } from "../helpers";

/** The maps made by hand. The places grown from the posts are built, and counted apart. */
const mapIds = readdirSync(path.join(gameDir, "maps"))
  .filter((file) => file.endsWith(".tmj"))
  .map((file) => file.replace(/\.tmj$/, ""))
  .sort();

// The whole real game, through the same build `npm run build` runs: every file parsed, every reference
// checked, then what it wrote looked at. A mistake in content fails here before it fails a build.
describe("the real content, built", () => {
  let out: string;
  let result: BuildGameAssetsResult;
  let blog: Blog;
  const outJson = (file: string) => JSON.parse(readFileSync(path.join(out, file), "utf8"));

  beforeAll(async () => {
    out = mkdtempSync(path.join(tmpdir(), "real-game-"));
    blog = await readBlog(realBlogDir);
    result = await buildGameAssets(gameDir, out, blogPostIds(blog), { labels: gameLabelKeys(gameDir), categories: new Set(Object.keys(categoryNames(blog))) });
  }, 120_000);

  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it("passes every check with no warnings: every map can be reached and every puzzle solved", () => {
    expect(result.warnings).toEqual([]);
    expect(result.maps).toBe(mapIds.length);
    expect(result.quests).toBe(readdirSync(path.join(gameDir, "quests")).length);
  });

  it("writes the files the game loads, and an index of each folder it loads from", () => {
    for (const file of ["game.json", "controls.json", "menus.json", "items.json", "enemies.json", "quests.json", "conditions.json", "achievements.json", "places.json", "atlas.json", "sounds.json", "maps/index.json", "characters/index.json", "dialogs/index.json"]) {
      expect(existsSync(path.join(out, file)), file).toBe(true);
    }
    expect(outJson("characters/index.json")).toEqual(expect.arrayContaining(["hero", "gatsby", "slime", "feed"]));
    expect(outJson("maps/index.json").map((entry: { id: string }) => entry.id)).toEqual(expect.arrayContaining(mapIds));
    expect(outJson("dialogs/index.json")).toEqual(expect.arrayContaining(["intro", "gatsby"]));
  });

  it("puts every region on the world map, with a picture, and every house and lair at a door of one", () => {
    const atlas = outJson("atlas.json") as Atlas;
    const rooms = atlas.rooms.map((room) => room.map);
    expect([...rooms, ...Object.keys(atlas.inside)].sort()).toEqual(mapIds);
    for (const map of rooms) expect(existsSync(path.join(out, `atlas/${map}.png`)), map).toBe(true);
    // Every region is on the way to at least two others: the world is a net, not a corridor.
    for (const map of rooms) expect(atlas.roads.filter(({ between }) => between.includes(map)).length, map).toBeGreaterThan(1);
    for (const [index, a] of atlas.rooms.entries())
      for (const b of atlas.rooms.slice(index + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.map} and ${b.map}`).toBe(true);
  });

  it("can point at every goal that is somewhere: a fight, a puzzle, a person", () => {
    const atlas = outJson("atlas.json") as Atlas;
    const quests = outJson("quests.json") as Quest[];
    expect(quests.filter((quest) => quest.story).map((quest) => quest.id)).toEqual(quests.filter((quest) => quest.id.startsWith("main_")).map((quest) => quest.id));
    for (const { id, objectives = [] } of quests) {
      for (const { done } of objectives) {
        if (!("flag" in done) || done.flag === "story.last_page") continue;
        // "story.gatsby" is a talk with somebody whose id ends the flag.
        expect(goalSpot(atlas, done), `${id}: ${done.flag}`).not.toBeNull();
      }
    }
  });

  it("writes the menus parsed: every item has an id and an action object", () => {
    for (const entry of [...outJson("menus.json").title, ...outJson("menus.json").pause]) {
      expect(typeof entry.id).toBe("string");
      expect(typeof entry.action.type).toBe("string");
    }
  });

  it("serves one copy of each tileset image, at the path its maps name", () => {
    for (const id of mapIds) {
      for (const tileset of outJson(`maps/${id}.json`).tilesets as { image: string }[]) expect(existsSync(path.join(out, tileset.image)), tileset.image).toBe(true);
    }
  });

  it("begins on a dry morning, and has both a dry night and a wet one in the first days", () => {
    const sky = game.sky!;
    const at = (hours: number) => skyMinutes(sky, (hours / 24) * sky.dayMinutes * 60_000);
    expect(hourOf(at(0))).toBeGreaterThanOrEqual(8);
    expect(hourOf(at(0))).toBeLessThan(12);
    for (let hour = 0; hour < 6; hour += 0.25) expect(weatherAt(sky, at(hour)), `${hour} hours in`).toBeNull();
    const nights = Array.from({ length: 24 * 5 }, (_, hour) => at(hour)).filter((minutes) => isNight(sky, minutes));
    expect(nights.some((minutes) => weatherAt(sky, minutes))).toBe(true);
    expect(nights.some((minutes) => !weatherAt(sky, minutes))).toBe(true);
  });

  describe("the maps", () => {
    const load = (id: string) => readContent(`maps/${id}.tmj`) as TiledMap;
    const contracts = new Map(mapIds.map((id) => [id, checkMapContract(load(id), {}, id).contract as MapContract]));
    const read = (id: string) => contracts.get(id)!;
    const blockedIn = (id: string) => {
      const map = load(id);
      const grid = collisionGrid(map as never);
      return (x: number, y: number) => grid[Math.floor(y / TILE) * map.width + Math.floor(x / TILE)];
    };
    const inside = (contract: MapContract, point: { x: number; y: number }) =>
      contract.doors.some(({ rect }) => point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height);

    it("start in the map game.json says, which has a spawn", () => {
      expect(mapIds).toContain(game.startMap);
      expect(read(game.startMap).spawn).toBeTruthy();
    });

    it("connect both ways: every door has a door back, and arrives on open ground and not inside another door", () => {
      for (const id of mapIds) {
        for (const door of read(id).doors) {
          const there = read(door.map);
          expect(there?.doors.map((back) => back.map), `${id} ${door.name}`).toContain(id);
          const place = findPlace(there, door.target) as { x: number; y: number };
          expect(typeof place, `${id} ${door.name} target`).toBe("object");
          expect(blockedIn(door.map)(place.x, place.y), `${id} ${door.name} arrival`).toBe(false);
          expect(inside(there, place), `${id} ${door.name} arrives in a door`).toBe(false);
        }
      }
    });

    it("keep every door, sign, trigger, dig spot and NPC on ground the hero can stand on, and the spawn out of the doors", () => {
      for (const id of mapIds) {
        const contract = read(id);
        const blocked = blockedIn(id);
        for (const object of [...contract.pickups, ...contract.npcs, ...contract.digSpots, ...contract.passages]) expect(blocked(object.x, object.y - 1), `${id} ${object.name}`).toBe(false);
        for (const zone of [...contract.doors, ...contract.triggers]) expect(blocked(zone.rect.x + zone.rect.width / 2, zone.rect.y + zone.rect.height / 2), `${id} ${zone.name}`).toBe(false);
        expect(inside(contract, contract.spawn), `${id} spawn`).toBe(false);
      }
    });

    it("have a name in both languages for the title on arrival, and a region", () => {
      for (const id of mapIds) {
        expect(read(id).info.name?.en, id).toBeTruthy();
        expect(read(id).info.name?.["pt-br"], id).toBeTruthy();
        expect(read(id).info.region, id).toBeTruthy();
      }
    });

    it("use the collision property, not the layer's name", () => {
      for (const id of mapIds) {
        const layer = load(id).layers.find((entry) => entry.name === "collision")!;
        expect(layer.properties).toEqual([{ name: "collision", type: "bool", value: true }]);
      }
    });

    it("give every category of the blog a region with a giver, a board and a whirl that lists its places", () => {
      const all = mapIds.map(read);
      for (const category of Object.keys(categoryNames(blog))) {
        const region = all.filter((contract) => contract.info.region === category);
        expect(region.some((contract) => contract.npcs.some((npc) => npc.giver)), `${category} giver`).toBe(true);
        expect(region.some((contract) => contract.boards.length > 0), `${category} board`).toBe(true);
        expect(region.some((contract) => contract.passages.some((passage) => passage.slot === 0)), `${category} whirl`).toBe(true);
      }
    });

    /** Every cell the hero can ever stand on, with every gate open. */
    const walked = walkMaps(
      mapIds.map((id) => ({ id, file: id, width: load(id).width, height: load(id).height, blocked: collisionGrid(load(id) as never), contract: read(id) })),
      game.startMap,
      () => true,
    );

    it("fill every layer to the size of the map, with tiles of the map's own tilesets", () => {
      for (const id of mapIds) {
        const map = load(id);
        const sets = map.tilesets.map((set) => set as unknown as { firstgid: number; source: string }).map(({ firstgid, source }) => ({ firstgid, count: (readContent(`maps/${source}`) as { tilecount: number }).tilecount }));
        for (const layer of map.layers) {
          if (layer.type !== "tilelayer") continue;
          expect(layer.data, `${id} ${layer.name}`).toHaveLength(map.width * map.height);
          const strange = layer.data!.map((raw) => decodeGid(raw).gid).filter((gid) => gid !== 0 && !sets.some((set) => gid >= set.firstgid && gid < set.firstgid + set.count));
          expect(strange, `${id} ${layer.name}`).toEqual([]);
        }
      }
    });

    it("sort what stands up and keep the ground flat: every layer has a mode the engine knows", () => {
      for (const id of mapIds) {
        const modes = load(id).layers.filter((layer) => layer.type === "tilelayer").map((layer) => layerSortMode(layer));
        expect(modes[0], `${id}: the first layer is the ground`).toBe("below");
        expect(modes.some((mode) => mode !== "below"), `${id}: nothing the hero can walk behind`).toBe(true);
      }
    });

    it("never let the hero walk off the map: the border is shut, except where a door is", () => {
      for (const id of mapIds) {
        const { width, height } = load(id);
        const open = [...(walked.get(id) ?? [])]
          .map((index) => ({ x: index % width, y: Math.floor(index / width) }))
          .filter(({ x, y }) => x === 0 || y === 0 || x === width - 1 || y === height - 1)
          .filter(({ x, y }) => !inside(read(id), { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 }));
        expect(open, id).toEqual([]);
      }
    });

    it("give the hero room on arriving, and nobody close enough to jump on them", () => {
      for (const id of mapIds) {
        const contract = read(id);
        const blocked = blockedIn(id);
        const targets = new Set(mapIds.flatMap((from) => read(from).doors.filter((door) => door.map === id).map((door) => door.target)));
        const arrivals = [...targets].map((target) => ({ target, ...(findPlace(contract, target) as { x: number; y: number }) }));
        for (const { target, x, y } of [{ target: "spawn", ...contract.spawn }, ...arrivals]) {
          const free = [[0, -1], [0, 1], [-1, 0], [1, 0]].filter(([dx, dy]) => !blocked(x + dx * TILE, y + dy * TILE)).length;
          expect(free, `${id} ${target} has no room`).toBeGreaterThanOrEqual(2);
          for (const enemy of contract.enemies.filter((entry) => !entry.arena)) {
            expect(Math.hypot(enemy.x - x, enemy.y - y), `${id}: ${enemy.kind} #${enemy.id} by ${target}`).toBeGreaterThan(enemies[enemy.kind].aggroRadius);
          }
        }
      }
    });

    it("stand every NPC where people can get to them: a dialogue file, room around, no enemy that sees them, and never two in reach at once", () => {
      const { talkRange } = game.interaction;
      for (const id of mapIds) {
        const { npcs, enemies: foes } = read(id);
        const blocked = blockedIn(id);
        for (const [index, npc] of npcs.entries()) {
          if (!npc.giver || npc.dialog) expect(existsSync(path.join(gameDir, "dialogs", `${npc.dialog}.json`)), npc.npc).toBe(true);
          const free = [[0, -1], [0, 1], [-1, 0], [1, 0]].filter(([dx, dy]) => !blocked(npc.x + dx * TILE, npc.y + dy * TILE)).length;
          expect(free, `${id} ${npc.npc} has no room`).toBeGreaterThanOrEqual(2);
          for (const foe of foes.filter((entry) => !entry.arena)) expect(Math.hypot(npc.x - foe.x, npc.y - foe.y), `${id} ${npc.npc} / ${foe.kind} #${foe.id}`).toBeGreaterThan(enemies[foe.kind].aggroRadius);
          for (const other of npcs.slice(index + 1)) expect(Math.hypot(npc.x - other.x, npc.y - other.y), `${id} ${npc.npc} / ${other.npc}`).toBeGreaterThan(talkRange * 1.5);
        }
      }
    });

    /** The tilesets of a map as the engine gets them: each with what its tiles say about themselves. */
    const tilesetsOf = (id: string) => outJson(`maps/${id}.json`).tilesets as InlinedTileset[];
    const isOutside = (id: string) => read(id).info.sky === undefined;

    it("have no sky in a cave, and only hear it in a house", () => {
      expect(mapIds.filter((id) => read(id).info.sky === "roof")).toEqual(["archive", "home", "shop"]);
      expect(mapIds.filter((id) => read(id).info.sky === "none")).toEqual(["endless_scroll", "lair_queue", "lair_stack", "stack"]);
      // The places that grow from posts take it from their biome: the ones of the Stack are caves too.
      const { categories, biomes } = readContent("places.json") as { categories: Record<string, string>; biomes: Record<string, { sky?: string }> };
      expect(Object.keys(biomes).filter((id) => biomes[id].sky)).toEqual([categories.coding]);
      expect(biomes[categories.coding].sky).toBe("none");
    });

    it("have a light of some kind on every one under the open sky where people live, and never one in the way", () => {
      for (const id of mapIds.filter(isOutside)) {
        if (read(id).npcs.length === 0) continue;
        const lights = tileLights(load(id), tilesetsOf(id));
        const fires = read(id).markers.filter((marker) => marker.effect === "fire");
        expect(lights.length + fires.length + read(id).passages.length, id).toBeGreaterThan(0);
      }
      expect(tileLights(load(game.startMap), tilesetsOf(game.startMap)).length).toBeGreaterThan(10);
    });

    it("light the campfires at night, and not in the rain", () => {
      const fires = mapIds.flatMap((id) => read(id).markers.filter((marker) => marker.effect));
      expect(fires.length).toBeGreaterThan(0);
      for (const fire of fires) expect(fire.when).toEqual({ ifFlag: "sky.night", unlessFlag: "sky.rain" });
    });

    it("have glass of the right colour in every window, or it would stay dark at night", async () => {
      const glass = parseColor(game.sky!.window!.glass);
      const seen = new Map<string, InlinedTileset>();
      for (const id of mapIds) for (const tileset of tilesetsOf(id)) seen.set((tileset as unknown as { image: string }).image, tileset);
      let windows = 0;
      for (const [image, tileset] of seen) {
        const columns = (tileset as unknown as { columns: number }).columns;
        for (const gid of windowGids([tileset])) {
          const at = gid - tileset.firstgid;
          const pixels = await sharp(path.join(out, image))
            .extract({ left: (at % columns) * TILE, top: Math.floor(at / columns) * TILE, width: TILE, height: TILE })
            .ensureAlpha()
            .raw()
            .toBuffer();
          expect(glassPixels(pixels, TILE, glass).length, `${image} tile ${at}`).toBeGreaterThan(0);
          windows++;
        }
      }
      expect(windows).toBeGreaterThan(0);
    });

    it("draw every quest board, so there is something to walk up to", () => {
      for (const id of mapIds) {
        const boards = load(id).layers.flatMap((layer) => layer.objects ?? []).filter((object) => (object.type ?? (object as { class?: string }).class) === "QuestBoard");
        for (const board of boards) expect(board.gid !== undefined || blockedIn(id)(board.x, board.y - TILE / 2), `${id} ${board.name}`).toBe(true);
      }
    });
  });
});
