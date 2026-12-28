// The vocabulary of a Tiled map: every object class the game knows, with its properties, plus the
// properties of maps, layers and tiles. It is one table on purpose: the map reader (map-contract.ts)
// reads objects with it, the Tiled project generator (tiled-project.ts) turns it into custom property
// types so Tiled shows proper fields and dropdowns, and a test checks that docs/GAME.md documents every
// entry. Defaults here are what the game uses when a property is missing, and what Tiled shows, so a
// property left at its default (Tiled then does not write it) means the same thing in both.

export type MemberType = "string" | "bool" | "int" | "float" | "color";

/** Which list a property's value must come from. The Tiled project gets an enum for each. */
export type RefKind = "enemy" | "character" | "dialog" | "item" | "map" | "condition" | "prompt" | "region" | "sort" | "tool" | "puzzle" | "sky" | "effect";

export type Member = {
  name: string;
  type: MemberType;
  /** The value must be one of these ids (empty means "not set" for optional ones). */
  ref?: RefKind;
  /** The object is refused without it. */
  required?: boolean;
  default: string | number | boolean;
  doc: string;
};

/**
 * `point`: a point, a tile object or a rectangle (it stands at the bottom middle). `area`: a rectangle.
 * `block`: a rectangle, or a tile object (drawn as its tile, and as big as it).
 */
export type ObjectShape = "point" | "area" | "block";

export type ObjectClassDef = {
  name: string;
  shape: ObjectShape;
  doc: string;
  members: Member[];
  /** The colour Tiled draws these objects in, #aarrggbb. */
  color: string;
};

/** Every object class takes these: when the object is in the game at all. */
export const VISIBILITY_MEMBERS: Member[] = [
  { name: "if_flag", type: "string", default: "", doc: "Only there while this flag is set." },
  { name: "unless_flag", type: "string", default: "", doc: "Only there while this flag is not set." },
  { name: "condition", type: "string", ref: "condition", default: "", doc: "Only there while this named condition of conditions.json holds." },
];

const prompt = (fallback: string): Member => ({
  name: "prompt",
  type: "string",
  ref: "prompt",
  default: fallback,
  doc: "The hint shown next to the interact key: a prompt_* key of the game strings.",
});

export const OBJECT_CLASSES: readonly ObjectClassDef[] = [
  {
    name: "Spawn",
    shape: "point",
    color: "#ff3fbf3f",
    doc: "Where a new game starts in this map, and where the hero comes back when a save has no position for it. Exactly one per map.",
    members: [],
  },
  {
    name: "Marker",
    shape: "point",
    color: "#ffbfbfbf",
    doc: "A named place with no behaviour: somewhere a Door can send the hero. Make it a tile object to draw it: with a condition, something that is only there once the condition holds.",
    members: [{ name: "effect", type: "string", ref: "effect", default: "", doc: "An effect of game.json that plays here over and over (a fire)." }],
  },
  {
    name: "EnemySpawn",
    shape: "point",
    color: "#ffff4040",
    doc: "Where an enemy stands when the map loads.",
    members: [
      { name: "kind", type: "string", ref: "enemy", required: true, default: "", doc: "Which enemy: an id of enemies.json." },
      { name: "respawn", type: "bool", default: true, doc: "Comes back every time the map loads. When false, once defeated it stays defeated (kept in the save)." },
      { name: "arena", type: "string", default: "", doc: "The name of an Arena of this map: it only shows up in that fight." },
      { name: "wave", type: "int", default: 1, doc: "In an arena: which wave it comes in, from 1." },
      { name: "boss", type: "bool", default: false, doc: "Its health is shown as a bar with its name." },
      { name: "level", type: "int", default: 1, doc: "Harder than written in enemies.json: 1 is as written, 5 is the most." },
      { name: "name_en", type: "string", default: "", doc: "A boss's name in English, over its health bar." },
      { name: "name_pt-br", type: "string", default: "", doc: "The same in Portuguese." },
    ],
  },
  {
    name: "Npc",
    shape: "point",
    color: "#ff40a0ff",
    doc: "Someone to talk to: stands still, solid, and runs a dialogue when the hero interacts.",
    members: [
      { name: "npc", type: "string", required: true, default: "", doc: "The NPC's own id, unique in the map: lowercase letters, digits and underscores." },
      { name: "look", type: "string", ref: "character", required: true, default: "", doc: "Which character sheet: an id of characters.json." },
      { name: "dialog", type: "string", ref: "dialog", default: "", doc: "The dialogue it runs. Empty: the dialogue with the same id as the NPC." },
      { name: "tint", type: "color", default: "", doc: "A multiply tint, to tell two NPCs with the same look apart." },
      { name: "giver", type: "bool", default: false, doc: "Offers quests: the quests shared out to it (quests/assign.ts), in a conversation built from quest-dialog.json. `dialog` is then its idle dialogue, said when it has nothing to offer (empty: the template's)." },
      { name: "slots", type: "int", default: 3, doc: "A giver offers this many quests at a time (1 to 4); finished ones free a slot for the next." },
      { name: "crier", type: "bool", default: false, doc: "A town crier: a giver that always talks about the newest post. Implies giver." },
      { name: "region", type: "string", ref: "region", default: "", doc: "The blog category this giver belongs to for quests. Empty: the map's region." },
      prompt("prompt_talk"),
    ],
  },
  {
    name: "Sign",
    shape: "point",
    color: "#ffc08040",
    doc: "Something to read or look at: runs a dialogue or a script when the hero interacts, or just shows a text written here.",
    members: [
      { name: "dialog", type: "string", ref: "dialog", default: "", doc: "The dialogue or script it runs. Empty: it shows its text." },
      { name: "text_en", type: "string", default: "", doc: "What it says in English, when it has no dialog." },
      { name: "text_pt-br", type: "string", default: "", doc: "The same in Portuguese." },
      { name: "code", type: "bool", default: false, doc: "The text is code: shown as it is, in a code font." },
      prompt("prompt_read"),
    ],
  },
  {
    name: "QuestBoard",
    shape: "point",
    color: "#ffd0a060",
    doc: "A notice board: interact to see the quests its region offers that no giver holds, page by page, and to accept or hand them in. Make it a tile object to draw it.",
    members: [
      { name: "board", type: "string", required: true, default: "", doc: "The board's own id, unique in the game: lowercase letters, digits and underscores." },
      { name: "region", type: "string", ref: "region", default: "", doc: "The blog category whose quests it lists. Empty: the map's region." },
      prompt("prompt_board"),
    ],
  },
  {
    name: "Trigger",
    shape: "area",
    color: "#80ffff00",
    doc: "A rectangle that runs a script when the hero walks into it.",
    members: [
      { name: "script", type: "string", ref: "dialog", required: true, default: "", doc: "The script (or dialogue) it runs." },
      { name: "once", type: "bool", default: true, doc: "Runs only the first time (kept in the save). When false, every time the hero enters." },
    ],
  },
  {
    name: "Pickup",
    shape: "point",
    color: "#ff40ff40",
    doc: "An item lying on the ground: walking over it takes it, once (kept in the save). Drawn as the item's icon unless it is a tile object.",
    members: [
      { name: "item", type: "string", ref: "item", required: true, default: "", doc: "The item: an id of items.json." },
      { name: "count", type: "int", default: 1, doc: "How many." },
      { name: "script", type: "string", ref: "dialog", default: "", doc: "Also runs this script when taken." },
    ],
  },
  {
    name: "Chest",
    shape: "point",
    color: "#ffffa040",
    doc: "Opened with the interact key, once (kept in the save): gives its item and runs its script. Make it a tile object to draw it: once opened, the next tile of the tileset is drawn in its place. With a condition it also blocks only while the condition holds.",
    members: [
      { name: "item", type: "string", ref: "item", default: "", doc: "The item it gives: an id of items.json. Empty: none." },
      { name: "count", type: "int", default: 1, doc: "How many." },
      { name: "script", type: "string", ref: "dialog", default: "", doc: "The script (or dialogue) it runs when opened." },
      { name: "flag", type: "string", default: "", doc: "A flag it also sets: the key of a Barrier with `lock`." },
      prompt("prompt_open"),
    ],
  },
  {
    name: "Gate",
    shape: "block",
    color: "#ffb04020",
    doc: "Blocks the hero and the enemies until it is opened with a tool: the use-tool key, with a tool of that kind, next to it. Make it a tile object to draw it (it then disappears when opened); several gates with the same flag open together.",
    members: [
      { name: "tool", type: "string", ref: "tool", required: true, default: "", doc: "The kind of tool that opens it: the `tool` of an item in items.json." },
      { name: "flag", type: "string", default: "", doc: "The flag set when it is opened (kept in the save). Empty: gate.<map>.<name, or the Tiled id>. Gates sharing a flag open together." },
      { name: "script", type: "string", ref: "dialog", default: "", doc: "A script (or dialogue) that also runs when it is opened." },
      { name: "blocked", type: "string", ref: "dialog", default: "", doc: "A script (or dialogue) that runs when the use-tool key is pressed next to it without a tool of its kind: \"you need a tool\"." },
    ],
  },
  {
    name: "DigSpot",
    shape: "point",
    color: "#ffa07840",
    doc: "Something buried: the use-tool key, with a tool of that kind, next to it digs it up, once (kept in the save). Gives its item and runs its script.",
    members: [
      { name: "tool", type: "string", ref: "tool", required: true, default: "", doc: "The kind of tool that digs it up: the `tool` of an item in items.json." },
      { name: "item", type: "string", ref: "item", default: "", doc: "The item it gives: an id of items.json. Empty: none." },
      { name: "count", type: "int", default: 1, doc: "How many." },
      { name: "script", type: "string", ref: "dialog", default: "", doc: "The script (or dialogue) it runs when dug up." },
      { name: "hint", type: "bool", default: false, doc: "Shows a faint glint where something is buried, until it is dug up." },
    ],
  },
  {
    name: "Region",
    shape: "area",
    color: "#6040c0c0",
    doc: "A part of the map that belongs to a blog category, with a name shown when the hero walks in. The Npc and QuestBoard objects inside it (with no region of their own) belong to it for quests. Where Regions overlap, the smallest one counts.",
    members: [
      { name: "region", type: "string", ref: "region", required: true, default: "", doc: "The blog category: a key of blog_categories." },
      { name: "name_en", type: "string", required: true, default: "", doc: "The place's name in English, shown as a toast on entering." },
      { name: "name_pt-br", type: "string", required: true, default: "", doc: "The same in Portuguese." },
    ],
  },
  {
    name: "Door",
    shape: "area",
    color: "#ff8040ff",
    doc: "A rectangle that takes the hero to another map (or another place in this one) when he walks into it.",
    members: [
      { name: "map", type: "string", ref: "map", required: true, default: "", doc: "The map it leads to: a file name of content/maps without .tmj." },
      { name: "target", type: "string", required: true, default: "", doc: "The name of the object in that map where the hero arrives (a Marker, a Door, any named object)." },
    ],
  },
  {
    name: "Passage",
    shape: "point",
    color: "#ffe0e0ff",
    doc: "A whirl of loose pages: the way into the places grown from the blog's posts, and the way out of them.",
    members: [
      { name: "to", type: "string", default: "", doc: "`@back`: the way out of a post's place, to where the hero came in. Empty: a way in." },
      { name: "slot", type: "int", default: 0, doc: "A way in: 0 lists every place of the region; 1 leads to the newest post whose page is still lost, 2 to the one after it, and so on (nothing is there once they run out)." },
      { name: "region", type: "string", ref: "region", default: "", doc: "The blog category whose places it leads to. Empty: the map's region." },
      prompt("prompt_enter"),
    ],
  },
  {
    name: "Arena",
    shape: "area",
    color: "#60ff2020",
    doc: "A fight: when the hero is well inside, the Barriers that name it shut and its EnemySpawns come, wave by wave. Winning sets the flag arena.<map>.<name> (kept in the save) and opens them for good. It needs a name.",
    members: [
      { name: "script", type: "string", ref: "dialog", default: "", doc: "A script (or dialogue) that runs as the fight begins." },
      { name: "won", type: "string", ref: "dialog", default: "", doc: "A script (or dialogue) that runs when it is won." },
    ],
  },
  {
    name: "Barrier",
    shape: "block",
    color: "#ffa05050",
    doc: "Something in the way that opens by itself. Make it a tile object to draw it; a row of them with the same name opens together. It needs exactly one of arena, scraps and flag.",
    members: [
      { name: "arena", type: "string", default: "", doc: "The name of an Arena: shut only while that fight is on." },
      { name: "scraps", type: "bool", default: false, doc: "Shut until every Scrap of the map is found." },
      { name: "flag", type: "string", default: "", doc: "Shut until this flag is set." },
      { name: "lock", type: "bool", default: false, doc: "With `flag`: the flag is a key, and it opens when the hero walks up to it carrying it." },
    ],
  },
  {
    name: "Breakable",
    shape: "block",
    color: "#ffc0a020",
    doc: "Breaks when it is hit: what is inside falls out. It is whole again when the map loads. Make it a tile object to draw it.",
    members: [
      { name: "item", type: "string", ref: "item", default: "", doc: "What is in it: an id of items.json. Empty: whatever `breakables` of game.json rolls." },
      { name: "count", type: "int", default: 1, doc: "How many." },
    ],
  },
  {
    name: "Scrap",
    shape: "point",
    color: "#ffffffff",
    doc: "A torn piece of a page: walking over it takes it (kept in the save) and shows its text. Barriers with `scraps` open when the last one is found.",
    members: [
      { name: "text_en", type: "string", required: true, default: "", doc: "What it says in English." },
      { name: "text_pt-br", type: "string", required: true, default: "", doc: "The same in Portuguese." },
    ],
  },
  {
    name: "Puzzle",
    shape: "area",
    color: "#6040ff80",
    doc: "A puzzle, made of the Stones, Blocks and Plates with its name as their group. Solving it sets the flag puzzle.<map>.<name> (kept in the save); leaving it unsolved puts everything back. It needs a name.",
    members: [{ name: "kind", type: "string", ref: "puzzle", required: true, default: "", doc: "order: step on the stones in the order a text gives. echo: repeat the order they light up in. lights: every lamp turns its neighbours over too; light them all. blocks: push the blocks onto the plates." }],
  },
  {
    name: "Stone",
    shape: "point",
    color: "#ff80ffc0",
    doc: "A stone the hero steps on, in an order, echo or lights puzzle.",
    members: [
      { name: "group", type: "string", required: true, default: "", doc: "The name of its Puzzle." },
      { name: "order", type: "int", required: true, default: 1, doc: "Its turn, from 1 (order and echo)." },
      { name: "label_en", type: "string", default: "", doc: "What is carved on it, in English." },
      { name: "label_pt-br", type: "string", default: "", doc: "The same in Portuguese." },
      { name: "lit", type: "bool", default: false, doc: "Lit from the start (lights)." },
    ],
  },
  {
    name: "Block",
    shape: "block",
    color: "#ffb08040",
    doc: "A block the hero pushes a tile at a time by walking into it, in a blocks puzzle. Make it a tile object to draw it. It must sit on the tile grid.",
    members: [{ name: "group", type: "string", required: true, default: "", doc: "The name of its Puzzle." }],
  },
  {
    name: "Plate",
    shape: "area",
    color: "#80b0ff40",
    doc: "Where a Block has to go: one tile, on the tile grid.",
    members: [{ name: "group", type: "string", required: true, default: "", doc: "The name of its Puzzle." }],
  },
  {
    name: "Page",
    shape: "point",
    color: "#ffffff80",
    doc: "A lost page of the blog: taking it brings the post back to the archive (the flag post.<id>) and opens it to be read.",
    members: [{ name: "post", type: "string", default: "", doc: "The post: <category>/<slug>. Empty: the post of the map." }],
  },
];

export const OBJECT_CLASS_NAMES = OBJECT_CLASSES.map((def) => def.name);

export const classDef = (name: string) => OBJECT_CLASSES.find((def) => def.name === name);

/** The map's own properties (Map > Map Properties in Tiled, or class MapInfo). */
export const MAP_MEMBERS: Member[] = [
  { name: "name_en", type: "string", default: "", doc: "The map's name in English, shown when the hero arrives through a door." },
  { name: "name_pt-br", type: "string", default: "", doc: "The same in Portuguese. Both or neither." },
  { name: "region", type: "string", ref: "region", default: "", doc: "The blog category this part of the world belongs to." },
  { name: "post", type: "string", default: "", doc: "The post this map was grown from (<category>/<slug>). Only on the maps the build makes." },
  { name: "sky", type: "string", ref: "sky", default: "open", doc: "What the time of day and the weather do here: open (all of it), roof (a room: only the sound of the rain) or none (under the ground)." },
];

/** Tile layer properties (or class TileLayer). */
export const LAYER_MEMBERS: Member[] = [
  { name: "sort", type: "string", ref: "sort", default: "below", doc: "How it is drawn against characters: below, stand, auto or above (depth.ts)." },
  { name: "collision", type: "bool", default: false, doc: "Every tile on it blocks movement. The layer is not drawn." },
];

/** Tile properties, set on tiles in a tileset. */
export const TILE_MEMBERS: Member[] = [
  { name: "collides", type: "bool", default: false, doc: "This tile blocks movement on whatever layer it is drawn." },
  { name: "light", type: "int", default: 0, doc: "How far this tile lights up the dark around it, in pixels. 0 for not at all." },
  { name: "window", type: "bool", default: false, doc: "Its glass lights up in the dark (the colours are in game.json, sky.window). On a layer of standing things." },
];
