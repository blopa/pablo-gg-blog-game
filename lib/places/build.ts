import type { Locale } from "../i18n";
import { type CellRect, Mask } from "../mapgen/mask";
import type { MapKit } from "../mapgen/kit";
import { MapPainter } from "../mapgen/painter";
import { type Rng, createRng } from "../mapgen/random";
import type { Text } from "../text";
import type { TiledMap } from "../tiled";
import { ARRIVAL } from "./arrival";
import { type Biome, type Foe, type PlaceRules, biomeOf } from "./catalog";
import type { Section } from "./outline";
import { cut } from "./outline";
import { type Link, type Plan, type Room, isPuzzle, planPlace } from "./plan";
import { addPuzzle } from "./puzzle-rooms";
import { type Way, type Work, acrossWay, bottom, claim, feet, middle, narrow, right, spotIn, tileAt } from "./work";

// A post's place as a Tiled map: the plan (plan.ts) painted with the biome of its category. What comes out
// is an ordinary map with ordinary objects, checked like the ones drawn by hand, and the same post always
// gives the same map. Runs in the build (build-assets.ts).

export type PlacePost = {
  /** "<category>/<slug>" of the English post. */
  id: string;
  category: string;
  date: string;
  title: Text;
  subtitle: Text;
  tags: Record<Locale, string[]>;
  sections: Section[];
};

/** What the game keeps about a place without loading its map (public/game/places.json). */
export type PlaceInfo = {
  post: string;
  map: string;
  category: string;
  title: Text;
  date: string;
  biome: string;
  stars: number;
  /** How many scraps are lying around. */
  scraps: number;
  /** Who has the page. Null in a shrine: nobody. */
  champion: Text | null;
};

/** The map a post's place is: "coding/my-post" is `post_coding_my_post`. */
export const placeMapId = (post: string) => `post_${post.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;


const ROAD_WIDTH = 3;

/** The straight road between two neighbouring rooms, along the line where both have ground. */
function wayBetween(plan: Plan, link: Link, rng: Rng): Way {
  const a = plan.rooms[link.from].area;
  const b = plan.rooms[link.to].area;
  const apartX = a.x >= right(b) || b.x >= right(a);
  const [low, high] = apartX ? [Math.max(a.y, b.y) + 3, Math.min(bottom(a), bottom(b)) - 4] : [Math.max(a.x, b.x) + 4, Math.min(right(a), right(b)) - 5];
  const at = low >= high ? Math.round((low + high) / 2) : rng.int(low, high);
  const [first, second] = apartX ? (a.x < b.x ? [a, b] : [b, a]) : a.y < b.y ? [a, b] : [b, a];
  return { ...link, axis: apartX ? "x" : "y", at, start: apartX ? right(first) : bottom(first), end: (apartX ? second.x : second.y) - 1 };
}

function carveRoom(open: Mask, room: Room, frame: Biome["frame"], roads: Mask, rng: Rng) {
  const { area } = room;
  const shape = new Mask(open.width, open.height);
  const kind = rng.weighted(["octagon", "round", "bay"] as const, (name) => (name === "octagon" ? 3 : 2));
  if (kind === "round") {
    const { x, y } = middle(area);
    shape.ellipse(x, y, area.width / 2, area.height / 2).union(new Mask(open.width, open.height).octagon({ x: area.x + 1, y: area.y + 1, width: area.width - 2, height: area.height - 2 }, 3));
  } else if (kind === "bay") {
    const wide = Math.max(8, Math.round(area.width * 0.7));
    const tall = Math.max(6, Math.round(area.height * 0.7));
    const flip = rng.chance(0.5);
    shape.octagon({ x: area.x, y: flip ? area.y : bottom(area) - tall, width: area.width, height: tall }, 2);
    shape.union(new Mask(open.width, open.height).octagon({ x: rng.chance(0.5) ? area.x : right(area) - wide, y: area.y, width: wide, height: area.height }, 2));
  } else shape.octagon(area, rng.int(2, 3));
  if (frame === "grove") shape.roughen(rng, 0.18);
  shape.intersect(new Mask(open.width, open.height).rect(area));
  open.union(shape.subtract(pillarsOf(room, frame, roads, rng)));
}

/**
 * Something to walk round in a big room: rock in a cave, a clump of trees in a clearing, a pool on a beach. It is
 * cover in a fight, and a wall to push blocks along. They stand in the corners the roads leave free, whole: a road
 * through one would leave half a rock and a path that stops at it.
 */
function pillarsOf(room: Room, frame: Biome["frame"], roads: Mask, rng: Rng): Mask {
  const none = new Mask(roads.width, roads.height);
  const { area, kind, challenge } = room;
  if (area.width < 15 || area.height < 10 || challenge === "echo" || challenge === "lights") return none;
  if ((kind !== "champion" && kind !== "section") || !rng.chance(kind === "champion" ? 0.75 : 0.65)) return none;
  const { x, y } = middle(area);
  const across = rng.int(4, 5);
  const free = [-1, 1]
    .flatMap((side) => [-1, 1].map((level) => none.clone().rect({ x: x - 1 + side * across, y: y - 1 + level * 3, width: 3, height: 3 })))
    // The land grows over a tile of its shore, pools included.
    .map((pillar) => (frame === "shore" ? pillar.grow(1) : pillar))
    .filter((pillar) => pillar.list().every((cell) => !roads.get(cell.x, cell.y)));
  const wanted = kind === "champion" ? free.length : rng.int(1, 2);
  return rng.shuffle(free).slice(0, wanted).reduce((all, pillar) => all.union(pillar), none);
}

/** The line through every room from one way in to the next, and between them. */
function roadsOf(plan: Plan, ways: readonly Way[]): Mask {
  const road = new Mask(plan.width, plan.height);
  for (const way of ways) {
    const from = middle(plan.rooms[way.from].area);
    const to = middle(plan.rooms[way.to].area);
    road.stroke(way.axis === "x" ? [[from.x, from.y], [from.x, way.at], [to.x, way.at], [to.x, to.y]] : [[from.x, from.y], [way.at, from.y], [way.at, to.y], [to.x, to.y]], 2);
    road.rect(wayArea(way, 1, 0));
  }
  return road;
}

/** The road as a rectangle of cells, `width` wide, reaching `into` cells inside both rooms. */
function wayArea(way: Way, width: number, into: number): CellRect {
  const half = Math.floor(width / 2);
  const length = way.end - way.start + 1 + into * 2;
  return way.axis === "x" ? { x: way.start - into, y: way.at - half, width: length, height: width } : { x: way.at - half, y: way.start - into, width, height: length };
}

/** Paints the ground and what grows round it. Returns the cells the hero can walk on. */
function paintGround(work: Omit<Work, "taken">): Mask {
  const { painter, biome, open, rng } = work;
  const everything = painter.mask().fill();
  if (biome.frame === "cave") {
    painter.fill("void", everything);
    const floor = painter.paint(biome.ground, open);
    for (const { x, y } of everything.list()) painter.block(x, y, !floor.get(x, y));
    return floor;
  }
  if (biome.frame === "shore") {
    painter.fill("sea", everything);
    const land = painter.paint(biome.ground, open.grow(1).roughen(rng.fork("beach"), 0.2));
    for (const { x, y } of everything.list()) painter.block(x, y, !land.get(x, y));
    return land;
  }
  painter.fill(biome.ground, everything);
  painter.grove(biome.grove!, open.invert(), { x: rng.int(0, 1), y: rng.int(0, 1) }, open);
  // Deep in the trees there is nothing to walk on, whatever the trees' feet leave free.
  open.grow(1).invert().each((x, y) => painter.block(x, y));
  return open.clone();
}

/** The flag of the key of a place's locked door. */
const keyFlag = (map: string) => `key.${map}`;

function shutWay(work: Work, way: Way, along: number, name: string, props: Record<string, string | boolean>) {
  for (const cell of acrossWay(work, way, along)) {
    work.painter.object({ class: "Barrier", name, ...tileAt(cell), tile: work.biome.barrier, props });
    work.taken.set(cell.x, cell.y);
  }
}

const pickFoe = (foes: readonly Foe[], stars: number, rng: Rng) => rng.weighted(foes.filter((foe) => stars >= (foe.stars?.[0] ?? 1) && stars <= (foe.stars?.[1] ?? 5)), (foe) => foe.weight).kind;

/** A name for the champion, out of the post's tags: the sort of headline that would have eaten it. */
export function championName(rules: PlaceRules, post: PlacePost, rng: Rng): Text {
  const index = rng.int(0, rules.champions.en.length - 1);
  // A tag that fits in a health bar.
  const usable = post.tags.en.map((tag, at) => ({ tag, at })).filter(({ tag }) => tag.length <= 18);
  const chosen = usable.length > 0 ? rng.pick(usable.slice(0, 5)) : null;
  const upper = (text: string) => text.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());
  const tag = (lang: Locale) => {
    const own = post.tags[lang].length === post.tags.en.length && chosen ? post.tags[lang][chosen.at] : chosen?.tag;
    return upper(own && own.length <= 18 ? own : (chosen?.tag ?? post.category));
  };
  const name = (lang: Locale) => rules.champions[lang][index].replace("{tag}", tag(lang));
  return { en: name("en"), "pt-br": name("pt-br") };
}

/** Dresses a room: a feature in the middle when there is room for one, then what lies about. */
function decorate(work: Work) {
  const { painter, plan, biome, open, taken, rng } = work;
  const solidOk = open.clone();
  for (const room of plan.rooms) {
    // A puzzle needs its floor, and so does a champion.
    if (room.kind === "champion" || isPuzzle(room.challenge)) continue;
    const own = rng.fork(`feature:${room.id}`);
    const options = biome.features.filter((feature) => feature.width + 4 <= room.area.width && feature.height + 3 <= room.area.height);
    if (options.length === 0 || !own.chance(room.images > 0 || room.kind === "nook" ? 1 : 0.75)) continue;
    const feature = own.weighted(options, (entry) => entry.weight);
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = own.int(room.area.x + 1, right(room.area) - feature.width - 1);
      const y = own.int(room.area.y + 1, bottom(room.area) - feature.height - 1);
      const area = { x, y, width: feature.width, height: feature.height };
      const cells = painter.mask().rect(area);
      const fits = cells.list().every((cell) => open.get(cell.x, cell.y) && !taken.get(cell.x, cell.y) && !painter.solid.get(cell.x, cell.y) && !painter.keep.get(cell.x, cell.y));
      if (!fits) continue;
      if (feature.cliff) {
        painter.raise(feature.cliff, painter.mask().octagon({ ...area, height: area.height - 1 }, 1), { rows: 1, layer: "high" });
        cells.each((cx, cy) => painter.block(cx, cy));
      }
      if (feature.brush) painter.paint(feature.brush, painter.mask().octagon(area, Math.min(2, Math.floor(Math.min(feature.width, feature.height) / 2))));
      for (const [stamp, dx, dy] of feature.stamps ?? []) painter.stamp(stamp, x + dx, y + dy);
      taken.union(cells);
      break;
    }
  }
  const inner = open.shrink(1);
  const zones = { edge: solidOk.clone().subtract(open.shrink(3)).intersect(inner), floor: inner, outside: open.grow(2).invert() };
  biome.scatter.forEach((scatter, index) => painter.scatter(zones[scatter.where], scatter.stamps, scatter.density, taken, scatter.margin ?? 0, `scatter:${index}`));
}

function addObjects(work: Work, post: PlacePost, champion: Text | null): { scraps: number } {
  const { painter, plan, ways, biome, rules, map, rng } = work;
  const { stars, rooms } = plan;
  const waysOf = (room: Room) => ways.filter((way) => way.from === room.id || way.to === room.id);
  const zone = (room: Room, name: string, className: string, props: Record<string, string | boolean>) => painter.object({ class: className, name, ...MapPainter.pixels(room.area), props });

  const entry = rooms[0];
  const start = claim(work, spotIn(work, entry, rng.fork("start")), 1);
  painter.object({ class: "Spawn", name: ARRIVAL, ...feet(start) });
  const wayOut = claim(work, spotIn(work, entry, rng.fork("exit"), { deep: true, margin: 1 }), 1);
  painter.object({ class: "Passage", name: "way_out", ...feet(wayOut), props: { to: "@back" } });
  const signAt = claim(work, spotIn(work, entry, rng.fork("sign"), { near: { x: start.x + 2, y: start.y - 1 }, margin: 0 }));
  const signText = (lang: Locale) => [post.title[lang], post.date, post.subtitle[lang]].filter(Boolean).join("\n");
  painter.object({ class: "Sign", name: "title", ...tileAt(signAt), tile: biome.sign, props: { text_en: signText("en"), "text_pt-br": signText("pt-br") } });
  painter.block(signAt.x, signAt.y);

  let scraps = 0;
  for (const room of rooms) {
    const own = rng.fork(`room:${room.id}`);
    const name = `room_${room.id}`;
    if (room.title) zone(room, name, "Region", { region: post.category, name_en: room.title.en, "name_pt-br": room.title["pt-br"] });
    if (room.kind === "nook") {
      const at = claim(work, spotIn(work, room, own, { deep: true }), 1);
      if (room.key) {
        painter.object({ class: "Chest", name: "key_chest", ...tileAt(at), tile: biome.chest, props: { flag: keyFlag(map) } });
        painter.block(at.x, at.y);
        for (let index = 0; index < Math.ceil(stars / 2); index++) painter.object({ class: "EnemySpawn", ...feet(claim(work, spotIn(work, room, own, { deep: true }))), props: { kind: pickFoe(biome.foes, stars, own) } });
        continue;
      }
      const heal = own.chance(0.3);
      painter.object({ class: "Chest", name: `chest_${room.id}`, ...tileAt(at), tile: biome.chest, props: heal ? { item: rules.loot.heal, count: 1 } : { item: rules.loot.coin, count: 3 + stars * 2 } });
      painter.block(at.x, at.y);
      if (stars >= 3) painter.object({ class: "EnemySpawn", ...feet(claim(work, spotIn(work, room, own, { deep: true }))), props: { kind: pickFoe(biome.foes, stars, own) } });
      continue;
    }
    if (room.kind !== "section") continue;
    scraps++;
    let after = "";
    if (room.challenge === "arena") {
      after = `arena.${map}.${name}`;
      zone(room, name, "Arena", {});
      for (const way of waysOf(room)) shutWay(work, way, narrow(work, way, room)[0], `${name}_gate`, { arena: name });
      for (let wave = 1; wave <= room.waves; wave++) {
        for (let index = 0; index < room.foes; index++) {
          const at = spotIn(work, room, own, { deep: true });
          painter.object({ class: "EnemySpawn", ...feet(claim(work, at)), props: { kind: pickFoe(biome.foes, stars, own), arena: name, wave } });
        }
      }
    } else if (isPuzzle(room.challenge)) {
      after = addPuzzle(work, room, room.challenge, name, own);
    } else {
      for (let index = 0; index < room.foes; index++) painter.object({ class: "EnemySpawn", ...feet(claim(work, spotIn(work, room, own, { deep: true }))), props: { kind: pickFoe(biome.foes, stars, own) } });
    }
    const scrap = claim(work, spotIn(work, room, own, { deep: true }), 1);
    const quote = (lang: Locale) => cut(room.quote?.[lang] || room.title?.[lang] || post.title[lang], 170);
    painter.object({ class: "Scrap", name: `scrap_${room.id}`, ...feet(scrap), props: { text_en: quote("en"), "text_pt-br": quote("pt-br"), ...(after ? { if_flag: after } : {}) } });
  }

  if (plan.locked !== null) {
    const way = ways[plan.locked];
    shutWay(work, way, narrow(work, way, rooms[way.to])[0], "locked_door", { flag: keyFlag(map), lock: true });
  }

  const shrine = rooms.find((room) => room.kind === "shrine");
  if (shrine && isPuzzle(shrine.challenge)) {
    const own = rng.fork("shrine");
    const flag = addPuzzle(work, shrine, shrine.challenge, "shrine", own);
    const at = claim(work, spotIn(work, shrine, own, { deep: true }), 1);
    painter.object({ class: "Page", name: "page", ...feet(at), props: { post: post.id, if_flag: flag } });
    painter.object({ class: "Passage", name: "way_home", ...feet(claim(work, spotIn(work, shrine, own, { near: { x: at.x, y: at.y - 3 } }), 1)), props: { to: "@back", if_flag: `post.${post.id}` } });
    return { scraps };
  }

  // The champion's room shuts behind the hero, and before that it is shut until every scrap is found.
  const last = rooms.find((room) => room.kind === "champion")!;
  const own = rng.fork("champion");
  zone(last, "champion", "Arena", {});
  for (const way of waysOf(last)) {
    const [gate, ...others] = narrow(work, way, last);
    shutWay(work, way, gate, "champion_gate", { arena: "champion" });
    // Two rows of logs side by side look like a mistake, so the door goes a step further out when it can.
    if (scraps > 0) shutWay(work, way, others.find((along) => Math.abs(along - gate) > 1) ?? others[0], "champion_door", { scraps: true });
  }
  const { x, y } = middle(last.area);
  painter.object({ class: "EnemySpawn", name: "champion", ...feet(claim(work, { x, y }, 1)), props: { kind: pickFoe(biome.champions, stars, own), arena: "champion", wave: 1, boss: true, level: stars, "name_en": champion?.en ?? "", "name_pt-br": champion?.["pt-br"] ?? "" } });
  if (stars >= 4) for (let index = 0; index < stars - 3; index++) painter.object({ class: "EnemySpawn", ...feet(claim(work, spotIn(work, last, own))), props: { kind: pickFoe(biome.foes, stars, own), arena: "champion", wave: 1 } });
  const flag = `arena.${map}.champion`;
  painter.object({ class: "Page", name: "page", ...feet({ x, y }), props: { post: post.id, if_flag: flag } });
  painter.object({ class: "Passage", name: "way_home", ...feet(claim(work, spotIn(work, last, own, { near: { x, y: y - 3 }, margin: 1 }), 1)), props: { to: "@back", if_flag: `post.${post.id}` } });
  return { scraps };
}

/** Things that break, near the walls, never in the way. */
function addBreakables(work: Work) {
  const { painter, plan, biome, rng } = work;
  for (const room of plan.rooms) {
    if (room.challenge === "blocks") continue;
    const own = rng.fork(`breakables:${room.id}`);
    const groups = room.kind === "champion" ? 1 : own.int(1, 2);
    for (let group = 0; group < groups; group++) {
      const first = spotIn(work, room, own, { deep: own.chance(0.5), margin: 0 });
      const cells = [first, { x: first.x + 1, y: first.y }, { x: first.x, y: first.y + 1 }, { x: first.x + 1, y: first.y + 1 }].slice(0, own.int(1, 3));
      for (const cell of cells) {
        if (work.taken.get(cell.x, cell.y) || painter.solid.get(cell.x, cell.y) || painter.keep.get(cell.x, cell.y) || !work.open.get(cell.x, cell.y)) continue;
        painter.object({ class: "Breakable", ...tileAt(cell), tile: own.weighted(biome.breakables, (entry) => entry.weight).tile });
        work.taken.set(cell.x, cell.y);
      }
    }
  }
}

export type BuildPlaceInput = { post: PlacePost; rules: PlaceRules; kit: MapKit; tilecounts: Readonly<Record<string, number>>; collisionTile: string };

export function buildPlace({ post, rules, kit, tilecounts, collisionTile }: BuildPlaceInput): { map: TiledMap; info: PlaceInfo; plan: Plan } {
  const map = placeMapId(post.id);
  const biome = biomeOf(rules, post.category);
  const rng = createRng(post.id);
  const plan = planPlace(post.sections, rng.fork("plan"));
  const painter = new MapPainter(kit, plan.width, plan.height, tilecounts, rng.fork("paint"));
  const ways = plan.links.map((link, index) => wayBetween(plan, link, rng.fork(`way:${index}`)));

  const road = roadsOf(plan, ways);
  const carved = ways.reduce((all, way) => all.rect(wayArea(way, ROAD_WIDTH, 5)), painter.mask());
  const roads = carved.clone().union(road);
  const open = painter.mask();
  for (const room of plan.rooms) carveRoom(open, room, biome.frame, roads, rng.fork(`shape:${room.id}`));
  open.union(carved);
  open.settle();
  const base = { painter, plan, ways, open, biome, rules, map, rng };
  const floor = paintGround(base);
  const work: Work = { ...base, open: floor, taken: painter.mask() };

  // The roads stay clear of everything.
  road.intersect(floor);
  road.each((x, y) => painter.open(x, y));
  if (biome.road) painter.paint(biome.road, road.clone().intersect(floor.shrink(1)));

  const champion = plan.rooms.some((room) => room.kind === "champion") ? championName(rules, post, rng.fork("champion name")) : null;
  const { scraps } = addObjects(work, post, champion);
  addBreakables(work);
  work.taken.union(road);
  decorate(work);

  const tiled = painter.toTiled(collisionTile, {
    name_en: cut(post.title.en, 60),
    "name_pt-br": cut(post.title["pt-br"], 60),
    region: post.category,
    post: post.id,
    ...(biome.sky && biome.sky !== "open" ? { sky: biome.sky } : {}),
  });
  return { map: tiled, info: { post: post.id, map, category: post.category, title: post.title, date: post.date, biome: biome.id, stars: plan.stars, scraps, champion }, plan };
}
