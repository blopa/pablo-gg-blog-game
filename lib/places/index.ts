import type { Text } from "../text";
import { type GameState } from "../state";
import { isPostUnlocked, pagesIn } from "../post-ids";
import type { PlaceInfo } from "./build";

// What the running game knows about the places grown from the posts (public/game/places.json, written by the
// build): which there are, newest post first, and how to get out of them.

export type Exit = { map: string; target: string };

export type PlaceCatalog = {
  /** Newest post first. */
  places: PlaceInfo[];
  /** Per blog category: the Passage that leads to its places, which is where the hero comes out again. "*" is for the rest. */
  exits: Record<string, Exit>;
  /** The name of each biome, for the list. */
  biomes: Record<string, Text>;
  /** The name of each blog category. */
  categories: Record<string, Text>;
  /** How many pages the player should have for a place of 1, 2, … stars. Left out: every place fits everybody. */
  ready?: readonly number[];
};

export const NO_PLACES: PlaceCatalog = { places: [], exits: {}, biomes: {}, categories: {} };

/** The categories a region's passages lead to: its own, and for the region that keeps the strays, every one without a passage of its own. */
export function regionPlaces(catalog: PlaceCatalog, region: string): PlaceInfo[] {
  const strays = catalog.exits["*"];
  const own = catalog.exits[region];
  const keepsStrays = strays !== undefined && own !== undefined && strays.map === own.map && strays.target === own.target;
  return catalog.places.filter((place) => place.category === region || (keepsStrays && !Object.hasOwn(catalog.exits, place.category)));
}

/**
 * The post behind the nth passage of a region whose page is still lost: the newest first, but the places that are
 * still too much for this player after the ones that fit, the gentlest of them first. Null when there are fewer.
 */
export function passagePlace(catalog: PlaceCatalog, state: GameState, region: string, slot: number): string | null {
  const pages = pagesIn(state);
  /** How many stars too many a place has. */
  const over = ({ stars }: PlaceInfo) => ((catalog.ready?.[stars - 1] ?? 0) > pages ? stars : 0);
  const lost = regionPlaces(catalog, region).filter((place) => !isPostUnlocked(state, place.post));
  // Sorting keeps the order of equals, which is newest first.
  return lost.sort((a, b) => over(a) - over(b))[slot - 1]?.post ?? null;
}

export const placeOfPost = (catalog: PlaceCatalog, post: string): PlaceInfo | undefined => catalog.places.find((place) => place.post === post);
export const placeOfMap = (catalog: PlaceCatalog, map: string): PlaceInfo | undefined => catalog.places.find((place) => place.map === map);

/** Where the hero comes out of the place of `category`. */
export const exitOf = (catalog: PlaceCatalog, category: string): Exit | undefined => catalog.exits[category] ?? catalog.exits["*"];

/** The exits of a set of maps: the first Passage that lists the places of each region, wherever it is. */
export function findExits(maps: readonly { id: string; contract: { passages: readonly { id: number; name: string; back: boolean; slot: number; region?: string }[]; info: { region?: string } } }[], startRegion: string): Record<string, Exit> {
  const exits: Record<string, Exit> = {};
  for (const { id, contract } of maps) {
    for (const passage of contract.passages) {
      const region = passage.region ?? contract.info.region;
      if (passage.back || passage.slot !== 0 || !region || !passage.name || exits[region]) continue;
      exits[region] = { map: id, target: passage.name };
    }
  }
  const strays = exits[startRegion] ?? Object.values(exits)[0];
  return strays ? { ...exits, "*": strays } : exits;
}
