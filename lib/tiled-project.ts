import { LAYER_MEMBERS, MAP_MEMBERS, type Member, OBJECT_CLASSES, type RefKind, TILE_MEMBERS, VISIBILITY_MEMBERS } from "./map-objects";
import { SORT_MODES } from "./depth";
import { LOOPING_EFFECTS } from "./manifest";
import { PUZZLE_KINDS } from "./puzzles";
import { SKY_MODES } from "./sky";

// content/pablo-gg-game.tiled-project: the Tiled project that opens the game's maps with its custom
// property types, so every object class shows its fields, and the ids of enemies, characters, dialogues,
// items, maps, conditions, prompts and regions show as dropdowns. It is generated from map-objects.ts and
// the catalogs by `npm run game:tiled-types` (and by every build), so it never drifts; a test fails when
// the committed file is stale. Format: https://doc.mapeditor.org/en/stable/reference/tmx-map-format/ (JSON
// project files, "propertyTypes").

export type ProjectCatalogs = {
  enemies: string[];
  characters: string[];
  dialogs: string[];
  items: string[];
  maps: string[];
  conditions: string[];
  prompts: string[];
  regions: string[];
  tools: string[];
};

const ENUMS: Record<RefKind, { name: string; values: (catalogs: ProjectCatalogs) => string[] }> = {
  enemy: { name: "EnemyKind", values: (c) => c.enemies },
  character: { name: "Character", values: (c) => c.characters },
  dialog: { name: "Dialog", values: (c) => c.dialogs },
  item: { name: "Item", values: (c) => c.items },
  map: { name: "Map", values: (c) => c.maps },
  condition: { name: "Condition", values: (c) => c.conditions },
  prompt: { name: "Prompt", values: (c) => c.prompts },
  // Not "Region": that is the name of an object class.
  region: { name: "Category", values: (c) => c.regions },
  tool: { name: "Tool", values: (c) => c.tools },
  sort: { name: "SortMode", values: () => [...SORT_MODES] },
  puzzle: { name: "PuzzleKind", values: () => [...PUZZLE_KINDS] },
  sky: { name: "SkyMode", values: () => [...SKY_MODES] },
  effect: { name: "Effect", values: () => [...LOOPING_EFFECTS] },
};

type TiledMember = { name: string; type: string; value: string | number | boolean; propertyType?: string };

export function buildTiledProject(catalogs: ProjectCatalogs) {
  let nextId = 1;
  const propertyTypes: Record<string, unknown>[] = [];

  // An enum per catalog that has something in it: Tiled does not accept one with no values.
  const enumNames: Partial<Record<RefKind, string>> = {};
  for (const [kind, def] of Object.entries(ENUMS) as [RefKind, (typeof ENUMS)[RefKind]][]) {
    const values = def.values(catalogs);
    if (values.length === 0) continue;
    enumNames[kind] = def.name;
    propertyTypes.push({ id: nextId++, name: def.name, type: "enum", storageType: "string", valuesAsFlags: false, values });
  }

  const members = (list: readonly Member[]): TiledMember[] =>
    list.map((member) => {
      const propertyType = member.ref ? enumNames[member.ref] : undefined;
      // A dropdown starts on its first value, so a property that is "not set" by default stays a plain text one in Tiled's eyes
      // only when there is nothing to choose from; otherwise it carries the enum and the empty default.
      return { name: member.name, type: member.type, value: member.default, ...(propertyType ? { propertyType } : {}) };
    });

  for (const def of OBJECT_CLASSES) {
    propertyTypes.push({
      id: nextId++,
      name: def.name,
      type: "class",
      color: def.color,
      drawFill: def.shape !== "point",
      members: members([...def.members, ...VISIBILITY_MEMBERS]),
      useAs: ["object"],
    });
  }
  propertyTypes.push({ id: nextId++, name: "MapInfo", type: "class", color: "#ffa0a0a4", drawFill: true, members: members(MAP_MEMBERS), useAs: ["map"] });
  propertyTypes.push({ id: nextId++, name: "TileLayer", type: "class", color: "#ffa0a0a4", drawFill: true, members: members(LAYER_MEMBERS), useAs: ["layer"] });
  propertyTypes.push({ id: nextId++, name: "SolidTile", type: "class", color: "#ffa0a0a4", drawFill: true, members: members(TILE_MEMBERS), useAs: ["tile"] });

  return {
    automappingRulesFile: "",
    commands: [],
    compatibilityVersion: 1100,
    extensionsPath: "extensions",
    folders: ["maps"],
    properties: [],
    propertyTypes,
  };
}
