import type { MapKit } from "../mapgen/kit";
import type { TiledMap } from "../tiled";
import { type PlaceInfo, type PlacePost, buildPlace, placeMapId } from "./build";
import type { PlaceRules } from "./catalog";
import { checkPlace } from "./check";

// Every post of the blog, as a map. The build calls this with whatever content/blog holds that day, which
// is how a new post turns into a new place without anybody opening Tiled.

export type GrownPlace = { id: string; map: TiledMap; info: PlaceInfo };

export type GrowInput = {
  posts: readonly PlacePost[];
  rules: PlaceRules;
  kit: MapKit;
  /** How many tiles each tileset of the kit has. */
  tilecounts: Readonly<Record<string, number>>;
  collisionTile: string;
  /** The ids of the maps drawn by hand, which a post's place must not take. */
  taken?: ReadonlySet<string>;
};

/** The places, newest post first, and what is wrong with them. */
export function growPlaces({ posts, taken = new Set(), ...build }: GrowInput): { places: GrownPlace[]; errors: string[] } {
  const errors: string[] = [];
  const places: GrownPlace[] = [];
  const owners = new Map<string, string>();
  // By date, and by id for the posts of one day, so the list does not depend on how the folder was read.
  const sorted = [...posts].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  for (const post of sorted) {
    const id = placeMapId(post.id);
    if (taken.has(id)) errors.push(`places: the post "${post.id}" needs the map id "${id}", which content/maps already has: rename that map`);
    const other = owners.get(id);
    if (other) {
      errors.push(`places: the posts "${other}" and "${post.id}" both make the map id "${id}"`);
      continue;
    }
    owners.set(id, post.id);
    try {
      const { map, info } = buildPlace({ post, ...build });
      errors.push(...checkPlace(map).map((problem) => `places: the place of "${post.id}": ${problem}`));
      places.push({ id, map, info });
    } catch (error) {
      errors.push(`places: the place of "${post.id}" could not be built (${error instanceof Error ? error.message : error})`);
    }
  }
  return { places, errors };
}
