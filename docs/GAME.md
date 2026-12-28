# How the game works, and how to add to it

The Lost Pages is a top-down action RPG made of a blog, [pablo.gg](https://pablo.gg) (Phaser, source in `lib/`).
It's moving day, the cart with every post never arrived, and each post landed somewhere and grew a place of its
own. The story, who's who and where everything is are in `content/STORY.md` (spoilers).

**The code is the engine; Tiled maps and JSON files are the game.** The code knows the logic (movement, combat,
the AI state machines, draw order, the dialogue engine, puzzles, saves) and a fixed, documented vocabulary: the
Tiled object classes, the condition and effect types, the menu actions and the enemy behaviours listed below.
Everything concrete (which enemies exist and how strong they are, the characters and tilesets, the hero's numbers,
the maps and how they connect, menus, key bindings, quests, items, dialogues and scripts) is read from
`content/`. Nothing there is imported into the client bundle: `npm run dev` and `npm run build` check it all and
turn it into the git-ignored `public/game/`, which the game loads at runtime. A test keeps content ids (goblin,
elder, axe...) out of the engine code.

```
content/
  STORY.md           the story, the people and the maps, for whoever writes the next quest
  game.json          the game: title, start map, hero numbers, fight, growth, effects, sky
  i18n/<locale>.json the words of the game's own screens (menus, prompts, journal...), one file per language
  characters.json    the sheets: layers of art, animations, feet, body, swing timing
  enemies.json       every enemy: stats, behaviour, attacks, drops, what defeating it does
  items.json         every item: tools, food, the hero's moves
  achievements.json  the achievements, and the shapes of the ones made from the posts
  conditions.json    conditions with a name, for Tiled objects and anything else
  controls.json      key and gamepad bindings, and the controls help
  menus.json         the title and pause menus: items, labels, actions, conditions
  sounds.json        every sound, as a recipe for the browser's synthesiser (there are no audio files)
  credits.json       who made what the game is built from (the Credits menu item)
  places.json        what the place of a post is made of: a biome per blog category
  mapkit.json        what the tiles are ("a pine", "the left side of a cliff"), for the map painter
  quests/<id>.json   one file per hand-written quest: title, description, goals, reward
  quest-templates.json  the shapes of the quests generated for every blog post, per category
  quest-dialog.json  the conversation template givers talk with (offer, in progress, hand in)
  dialogs/<id>.json  dialogues and scripts
  maps/<id>.tmj      one Tiled map per file; maps/tilesets/*.tsj are the tilesets
  pablo-gg-game.tiled-project   the Tiled project (generated, see below)
  assets/            the art (CREDITS.md says where it is from, PALETTE.md which colors it uses: read it
                     before drawing anything new)
```

## A new post updates the game

Publishing a post never needs game work. Publish it on the blog, and the next build of the game (every morning, or
sooner: see the README) reads it from the blog's API and does the rest:

- **A map.** The post grows a place of its own (`lib/places/`): one room per section, painted in the biome of
  its category, with the post's own words on the scraps and signs, puzzles made from its code or its first
  sentences, enemies, and a champion named after one of its tags. The page is at the far end.
- **A way in.** The paper whirl of its region leads to it. The newest post whose page is still lost comes first.
- **A quest.** Cut from the templates of its category, offered by a villager or on the notice board of its region.
  The town crier always has the newest one.
- **An entry in the achievements** of its category and of its year ("every post about games").
- **A book.** Bring the page home and the post is on a shelf of the archive, to be read inside the game.

The same post always gives the same map, the same quest and the same enemies, and publishing one moves nothing
else. A new category works too: it takes the `"*"` biome, and its posts land in the region of the start map, until
somebody gives it its own.

**How a place is laid out** (`outline.ts`, `plan.ts`, `build.ts`): the post is cut into at most six sections by its
headings (a post with none is cut into pieces of a few paragraphs). Each section is a room that holds a `Scrap` with
a line of it. Fights and puzzles take turns, and every place has at least one puzzle. Long posts get rooms off the
road, one of them behind a locked door whose key is in another. All scraps found, the last door opens: behind it is
the champion, or in the shortest posts only a puzzle, and then the `Page`. The length also decides how hard it is,
from one star (a joke) to five (over 2600 words): the stars pick the enemies, their `level` and the number of
waves. `ready` in `places.json` says how many pages the player should have for each number of stars, and the whirls
offer the places that fit first.

**Every place is walked by the build** (`check.ts`): a scrap nobody can reach, a key behind its own door, a way round
the champion's door or a puzzle with no solution fails the build and names the post.

To see one: the game writes them to `public/game/maps/post_<category>_<slug>.tmj`, which Tiled opens. They are
made again on every build, so edits there are lost. To change what they look like, change `places.json`.

## The world

15 maps are drawn by hand. Eight are outdoors and join at their edges, one per blog category; the rest are
indoors. "Region" is the category whose posts land there.

| map | name | region | what is there |
|---|---|---|---|
| `front_page` | The Front Page (the start) | general | the square, Pablo's house, the archive, the shop, the crier |
| `stack` | The Stack | coding | terraces of rock, the pickaxe, the Crawler's lair |
| `queue` | The Queue | events | a fair with one long line, the Paywall's lair |
| `cemetery` | The Joke Cemetery | funny | graves, the shovel |
| `backlog` | The Backlog | games | the woods, the axe |
| `bay` | Sealed Bay | collectibles | the beach and the harbour lights |
| `shortcut` | The Shortcut | tips | fields, Dona Cida, the Pop-Up's lair |
| `drawer` | The Drawer | gadgets | cables |
| `home`, `archive`, `shop` | indoors, on The Front Page | general | |
| `lair_stack`, `lair_queue`, `lair_shortcut` | the three lairs | | |
| `endless_scroll` | The Endless Scroll, under the archive | general | |

**The world map** (`M`) is worked out from the maps, nobody draws it (`atlas.ts`, `minimap.ts`): two maps are
neighbours when a `Door` on the edge of one leads to the opposite edge of the other, and a house belongs to the map
its door is in. The build writes `atlas.json` and one small picture per map (one pixel per tile), and warns when two
maps would land in the same spot. A map shows up once the hero has been there (the flag `been.<map>`).

## Build checks

`npm run build` runs `scripts/build-assets.mjs` first. It parses every file (`lib/*.ts`, one pure
parser per file) and checks **every reference between files**: an enemy's character, an NPC's look and
dialogue, a drop's item, a door's map and target object, a quest id in an effect, a named condition, a post
id (in every language, for a hand-written quest's `post`), a menu action, a string key (in both languages), a map's
region, a quest's giver and region, a template's enemies and items, a biome's stamps and tiles. It lists **all**
problems in one error, each as `file: object: what is wrong`:

```
The game data has 2 problems:
 - enemies.json: enemy "goblin": character "gobblin" is not in characters.json (it has hero, goblin, skeleton or people)
 - maps/front_page.tmj: object "to_archive" (#9): Door leads to archive.tmj, which has no object named "entrence"
```

A typo fails the build; it never fails silently at runtime. Unreachable dialogue nodes only warn.

## Tiled

Open `content/pablo-gg-game.tiled-project` in Tiled (written for Tiled 1.12; the maps and the project were
checked by loading them with Tiled 1.12.2 on the command line). It defines a **custom class for every object
class** below, so Tiled shows the right fields, and **dropdowns** for enemies, characters, dialogues, items,
maps, conditions, prompts, regions, tools, puzzles and sort modes. The file is generated from the catalogs and
`lib/map-objects.ts` by `npm run build-assets` (every build runs it too), so it never drifts; a test
fails when the committed file is stale. After adding an enemy, dialogue, item or map, rebuild and reopen
the project to see it in the dropdowns.

Maps are `content/maps/<id>.tmj`; the file name is the map id. The committed `.tmj` files are the source of
truth: edit them in Tiled. Tiles are 16x16 and every tileset is read from the map itself (name and image), so a new
tileset needs no code, and two maps can share an image.

**Map properties** (Map > Map Properties, or set the map's class to `MapInfo`):

| property | meaning |
|---|---|
| `name_en`, `name_pt-br` | the name of the place, shown when the hero arrives through a door. Both or neither. |
| `region` | the blog category this part of the world belongs to (a key of `blog_categories`). |
| `post` | the post the map was grown from. Only on the maps the build makes. |
| `sky` | what the time of day and the weather do here: `open` (the default), `roof` (a room: it is always light, and the rain is only heard) or `none` (under the ground: nothing). See "Day, night and weather". |

**Tile layer properties** (or class `TileLayer`):

- `sort` (string) decides how a layer is drawn against characters:
  - `below` (the default): flat ground, always under characters.
  - `stand`: standing things (trees, houses, barrels, stools). Each tile is drawn on its own, in front of
    or behind characters depending on y. A tile sorts by the feet of its object: the bottom of the nearest
    **collision** tile at or below it in the same column. So give an object a collision tile where it
    touches the ground (the trunk of a tree, the base of a wall), and leave the top walkable if you want to
    walk behind it. With no collision, an object sorts by the lowest tile of its stack. A tile whose art
    stops short of its bottom edge (a boulder's last row, a stool's seat) ends its object, so objects that
    touch vertically do not take each other's feet. Anything flat that should not cover feet (a dirt patch,
    flowers) belongs in a `below` layer, not a `stand` one.
  - `auto`: a flat layer that also holds some standing objects. A stack of two to five tiles whose bottom
    tile's art stops short of its edge (a pine, a boulder, a bush) is drawn like `stand`, sorted by the end
    of its own art (collision is ignored); single tiles and strips that run to the edge (rails, paths) stay
    flat. The rule is a guess from the art, and ground can trip it: a dirt patch with a rounded bottom edge
    looks like a bush, so whoever is north of its bottom row walks *behind* the mud. If something flat hides
    characters, move its tiles to a `below` layer.
  - `above`: always over characters (clouds).
- `collision` (bool): **every tile on this layer blocks movement**, and the layer is not drawn. A layer called
  "collision" is not special; the property is what counts.

**Tile properties** (in a tileset, or class `SolidTile`):

- `collides` (bool): a tile with it blocks wherever it is drawn. (`collision.tsj` has one tile with it: paint it on a
  `collision: true` layer, or on any layer.)
- `light` (int): how far the tile lights up the dark around it, in pixels.
- `window` (bool): its glass (the pixels of exactly the colour `sky.window.glass` of `game.json`) lights up in the dark.
  For tiles of a `stand` layer.

**Tile animations** (Tiled's tile animation editor) play in the game: Phaser animates flat layers by itself,
and the standing tiles (single images) are animated by `lib/animated-tiles.ts`.

**Objects.** Objects live in object layers (any number, any name) and have a class. A point is a point object;
a rectangle is a rectangle object; a tile object (Insert Tile) is drawn as that tile, standing on its bottom
edge. Anything else is refused with the object's name and id. Every class also takes the three **visibility
properties**, so no JSON is ever typed into Tiled:

| property | meaning |
|---|---|
| `if_flag` | only in the game while this flag is set |
| `unless_flag` | only in the game while this flag is not set |
| `condition` | only in the game while this named condition of `conditions.json` holds (for anything complex) |

All that are given must hold. They are re-checked when the game state changes (an NPC can appear after a
quest), except on `EnemySpawn`, which is checked when the enemy spawns.

People, things to read and ways through:

| class | shape | properties (default) |
|---|---|---|
| `Spawn` | point | none. Where a new game starts in this map. Exactly one per map. |
| `Marker` | point | needs a **name**: somewhere a `Door` can send the hero. As a tile object with a condition, it is something that is only there once the condition holds. `effect` (empty) plays an effect of `game.json` there over and over: a campfire is a `Marker` with `fire`, `if_flag` `sky.night` and `unless_flag` `sky.rain`. |
| `Npc` | point | `npc` (its id: lowercase letters, digits, underscores; unique in the map; required), `look` (a character id, required), `dialog` (an id of `content/dialogs`; empty means the `npc` id), `tint` (a color, to tell two NPCs of one look apart), `prompt` (`prompt_talk`). Solid, idle, turns to face the hero. Quests: `giver` (false) makes it offer quests, and then `dialog` is its idle lines (empty: the template's); `slots` (3, from 1 to 4) is how many quests it holds at once; `crier` (false) makes it the town crier, a giver that talks about the newest post (implies `giver`); `region` (empty: the map's) is the blog category it belongs to. See "Quests from the blog". |
| `QuestBoard` | point | `board` (its id, unique in the whole game; required), `region` (empty: the map's), `prompt` (`prompt_board`). Interact opens a notice board listing the quests of its region that no giver holds, a page at a time. Make it a tile object to draw it. |
| `Sign` | point | `dialog` (a dialogue or script), or just a text written here: `text_en` and `text_pt-br`, with `code` (false) to show it in a code font. `prompt` (`prompt_read`). Press interact next to it. |
| `Trigger` | rectangle | `script` (a dialogue or script, required), `once` (true: only the first time, saved; false: every time the hero walks in). |
| `Door` | rectangle | `map` (a map id, required), `target` (the name of an object in that map, required). Walking into it fades out, loads that map and puts the hero at that object. |
| `Passage` | point | A whirl of loose pages: the way into the places grown from posts. `to` (empty: a way in; `@back`: the way out of a place, to where the hero came in), `slot` (0: lists every place of the region; 1 leads to the first post whose page is still lost, 2 to the one after it...), `region` (empty: the map's), `prompt` (`prompt_enter`). |
| `Region` | rectangle | `region` (a blog category, required), `name_en` and `name_pt-br` (required). A part of the map that belongs to a blog category: its name is shown when the hero walks in. Gives its category to the givers and boards inside it. See "Regions". |

Things to find:

| class | shape | properties (default) |
|---|---|---|
| `Pickup` | point | `item` (required), `count` (1), `script` (also run when taken). Drawn as the item's icon; walking over it takes it, once (saved). |
| `Chest` | point | `item`, `count` (1), `script`, `flag` (also set: the key of a `Barrier` with `lock`), `prompt` (`prompt_open`); it needs an item, a script or a flag. Interact opens it, once (saved). Make it a tile object to draw it: opened, the **next** tile of the tileset is drawn in its place. |
| `Gate` | rectangle or tile object | `tool` (a kind of tool, required), `flag` (empty: `gate.<map>.<name, or the Tiled id>`), `script`, `blocked`. Blocks the hero and the enemies until it is opened with a tool. See "Tools, gates and digging". |
| `DigSpot` | point | `tool` (required), `item`, `count` (1), `script`, `hint` (false); it needs an item, a script, or both. Digging it up with a tool of that kind gives them, once (saved). |
| `Breakable` | rectangle or tile object | `item` (empty: whatever `breakables` of `game.json` rolls), `count` (1). Breaks when it is hit. Whole again when the map loads. |
| `Page` | point | `post` (empty: the post of the map). A lost page: taking it brings the post home and opens it to be read. |
| `Scrap` | point | `text_en`, `text_pt-br` (required). A torn piece of a page: walking over it takes it (saved) and shows its text. |

Fights and puzzles:

| class | shape | properties (default) |
|---|---|---|
| `EnemySpawn` | point | `kind` (an id of `enemies.json`, required), `respawn` (true; off, once defeated it stays defeated), `level` (1; up to 5: more health, and from 4 a harder hit), `arena` (the name of an `Arena`: it only comes in that fight), `wave` (1: in which wave), `boss` (false: its health is a bar across the screen), `name_en` and `name_pt-br` (the boss's name). |
| `Arena` | rectangle | `script` (runs as the fight begins), `won` (runs when it is won). Needs a **name**. See "Fights". |
| `Barrier` | rectangle or tile object | Something in the way that opens by itself. Exactly one of: `arena` (shut only while that fight is on), `scraps` (shut until every `Scrap` of the map is found), `flag` (shut until it is set; with `lock` on, the flag is a key, and it opens when the hero walks up to it). A row with one name opens together. |
| `Puzzle` | rectangle | `kind` (required): `order`, `echo`, `lights` or `blocks`. Needs a **name**. See "Puzzles". |
| `Stone` | point | `group` (the name of its `Puzzle`, required), `order` (its turn, from 1; required), `label_en` and `label_pt-br` (what is carved on it), `lit` (false: lit from the start). |
| `Block` | rectangle or tile object | `group` (required). Pushed a tile at a time by walking into it. On the tile grid. |
| `Plate` | rectangle | `group` (required). One tile, on the tile grid: where a `Block` goes. |

The `prompt` is a `prompt_*` key of the game strings (`content/i18n/*.json`): the hint shown beside the
interact key. Add a key to both language files to add a prompt.

**Doors and places.** A door's `target` is the **name** of any object in the target map (a `Marker` is the
usual choice; a name must be unique in that map). A door can lead to another place in its own map. The hero
arrives at the object's position (a rectangle's bottom middle). He does not trigger a door or a trigger he
arrives inside until he has left it. Put the arrival point just outside the door that leads back. `Continue`
loads the map the save was made in (the start map if it is missing). A door on the edge of a map also makes the two
maps neighbours on the world map.

**What is saved for map objects** (a chest opened, a pickup or scrap taken, a gate opened, a dig spot dug up, a
`once` trigger that fired, a `respawn: false` enemy that was defeated): in the save's game state, `world`, keyed by
`<map id>:<Tiled object id>`. The **Tiled object id** was chosen over the name because Tiled gives every object a
unique id that it never reuses, and it survives moving and renaming the object, while names are free text that
repeat. The consequence: delete a chest and draw a new one, and the new one is a new chest (not opened); copy a map
to a new file and its objects start unused.

## Tools, gates and digging

A **tool** is an item (`items.json`) with `tool` (its kind: any word, the engine knows none by name) and `useAnim`
(the hero animation played when using it: a key of `characters.json`, like `axe`, `mining` or `dig`). The use-tool
key (the `tool` action of `controls.json`, `C` or `Q` on the keyboard, `lb` on a gamepad) plays that animation,
freezes the hero for its length (a roll does not cut it short, being hit does) and, at 60% of the animation
(`TOOL_STRIKE_AT` in `hero.ts`), acts on whatever is in the box in front of him (`tools.reach` of `game.json`, a
reach measured from the feet like the sword's):

- A `Gate` in the box is opened by a tool of its kind, a `DigSpot` is dug up by one. The nearest target in the
  box counts, and it **picks the tool**: the hero uses the tool of the target's kind, he carries all of them at
  once. With none of that kind in the bag, nothing swings and the gate's `blocked` script runs ("you need an axe").
- With nothing in the box he swings the tool of the first kind he carries in `tools.order` of `game.json`
  (kinds he carries that are not listed come after, in the order of `items.json`). He swings it at the air.

A **gate** blocks both the hero and the enemies (a static physics body over its rectangle) until it is opened.
Make it a tile object (Insert Tile, any tile of any tileset) to draw it: the tile fades out in a puff (the
`gateOpen` effect) and the body goes. A rectangle gate draws nothing, and the camera sees what is behind it, so
gate narrow spots with a tile object per cell. Opening a gate marks it used (saved in `world`, by `<map>:<Tiled id>`,
like a chest) and sets its `flag`; **a gate is open when either holds**, so gates that share a `flag` all open
when one does, and a script can open a gate by setting the flag. `script` runs when it opens. `blocked` is a script or
a dialogue; without one a gate says nothing when you try it without the tool, and the build warns.

A **dig spot** is a point: the tool of its kind digs up its `item` (`count` of it) and runs its `script`, once
(`<map>:<Tiled id>` in `world`). `hint` shows the `digHint` glint over it until it is dug up; without it the spot
is invisible and found by swinging the tool. (A walk-over pickup would not hide a secret; a dig spot does.)

`game.json` has two optional blocks for this: `tools` (`{ "order": ["axe", "pickaxe", "shovel"], "reach": { "forward": 26, "back": 4,
"up": 14, "down": 14 } }`) and, in `effects`, `gateOpen` (plays when a gate opens), `dig` (when something is dug up) and
`digHint` (loops over a dig spot with `hint`).

**Checks** (the build, `lib/progression.ts`): a `tool` of a Gate or DigSpot must be a kind some item provides
(error, with the file and the object); an item's `useAnim` must be an animation of the hero's character (error).
Then it walks the maps like the player (warnings, never errors): from the start `Spawn` it flood-fills the
collision grid (up, down and sideways), treats every gate whose tool is not in hand yet as a wall, follows `Door`s
to the place they lead to, and collects the tool items the reachable things give: the `give_item` effects of the
dialogues of Npcs, signs, triggers, chests, pickups, gate and dig-spot scripts (a dig spot or a gate only once its
own tool is in hand), the rewards of quests started or completed by those dialogues, the rewards of the quests a
giver or a board offers, enemy drops and `onDefeat`. A thing counts as reachable when a walkable cell is within two
tiles of it. It repeats with the tools found until nothing new turns up. It warns (1) about a tool that exists but
that nothing gives, (2) about a Gate or DigSpot whose tool kind is only given behind a gate or dig spot that needs
the same kind (a softlock), and (3) about a Gate with no `blocked` script. It cannot see a condition that is never true, or a way
round a gate through a hole in the collision (`tests/lib/real-content.test.ts` does that walk on the real maps).

## Regions

The map's `region` property gives a whole map its blog category. A big map needs several: draw a `Region` rectangle
(`region`, `name_en`, `name_pt-br`; give it any number of corners, but it is a rectangle). Walking into it shows
its name as a toast (the same toast as a place name), once per entry (leaving to no region and coming back counts;
the one the hero arrives in, by a door or a new game, does not). Where Regions overlap, the smallest one counts.
For quests, an `Npc` (giver) or `QuestBoard` with no `region` of its own belongs to the Region rectangle it stands in,
else to the map's `region`, else the build fails (`placeRegion` in `lib/quests/world.ts`).

## Fights

The hero's numbers are in `game.json`; the rules are in `hero.ts`, `ai.ts`, `arena.ts`, `projectiles.ts` and `ways.ts`,
all pure and tested. What makes a fight work:

- **He answers the button.** A button pressed while he is busy is kept for `bufferMs` and counts when he is free.
  Three swings in a row (each within `comboMs` of the last) are a `combo`: every hit has its own damage, lunge,
  knockback and `hitStopMs` (the moment both stand still, which is what a hit feels like). A roll passes through
  attacks.
- **Every enemy attack is announced.** It winds up for `windupMs` in plain sight, with the ground it will hit marked,
  and leaves the enemy open for `recoverMs`. That pause is when to hit it.
- **They take turns.** At most `fight.attackers` of them attack at once; the others wait or circle. A boss does not wait.
- **They walk round things.** One map of distances from the hero's cell serves everybody (`ways.ts`), so a wall is
  not a hiding place. For the same reason nobody's body is wider than 16 px: a wider one stops at a doorway the hero
  fits through, and the build refuses it.
- **They lose patience.** An attack has a nearest and a farthest distance (`range`). Whoever has been after the hero
  for `PATIENCE_MS` (`ai.ts`) without getting to attack forgets the nearest one, or it could dither at a corner for
  ever.

The hero learns three moves from items with an `ability`: `dash` (attack during a roll), `spin` (hold attack, let
go) and `throw` (the `throw` action). A shot can be hit back with a swing.

An **`Arena`** is a rectangle with a name. Well inside it (26 px), its `Barrier`s shut, its `script` runs and the
`EnemySpawn`s that name it come, wave by wave. Beating the last one sets `arena.<map>.<name>` (saved), runs `won`
and opens it for good. Dying in it puts the hero back just outside, with the gates open. Never put anything he can
get stuck behind on the line where a barrier shuts.

A **boss** is an `EnemySpawn` with `boss` on and an entry in `enemies.json` with `poise` (how much damage it takes to
stagger it), `phases` and more than one attack. Its body stays under the 16 px of everybody else, however big it is
drawn, and helpers it calls come one group at a time.

## Puzzles

A `Puzzle` is a rectangle with a name; the `Stone`s, `Block`s and `Plate`s with that name as their `group` are its
pieces. Solving it sets the flag `puzzle.<map>.<name>` (saved). What that opens is up to the map: a `Barrier` with
`flag`, a `Chest` or `Scrap` with `if_flag`. Leaving the rectangle unsolved puts everything back, so nobody can lock
themselves out.

| `kind` | how it goes |
|---|---|
| `order` | touch the stones in the order a text gives (a `Sign` near them, or their labels). A wrong one puts them all out. |
| `echo` | the stones light up one after another; do the same. |
| `lights` | touching a lamp turns it and the ones beside it over. Light them all. |
| `blocks` | push every block onto a plate. |

The build plays every `lights` and `blocks` puzzle of every map until it has solved it, and fails when it cannot.

## Day, night and weather

`sky` in `game.json` gives the game a clock and a forecast. Leave it out and it's always a dry day.

```json
"sky": {
  "dayMinutes": 24, "startHour": 9, "night": { "from": 20, "to": 6 },
  "light": [ { "hour": 0, "color": "#6f80c2" }, { "hour": 8.5, "color": "#ffffff" }, { "hour": 17, "color": "#ffffff" } ],
  "lamp": "#ffe9c0", "lantern": 44, "window": { "glass": "#262b44", "lit": "#fee761" },
  "seed": 8, "weatherHours": 3,
  "weather": { "rain": { "chance": 0.3, "shade": "#b4c1dc", "drops": 150, "speed": 330, "slant": 0.22 } }
}
```

- **The clock** is the time played: `dayMinutes` minutes of play are a day, so at 24 an hour of the game is a minute. It
  stops under a menu, and a bed moves it on (the effect `pass_time`). The minutes slept are the counter `sky.skipped`.
- **The light** is the colour everything is seen through (white is as drawn). It changes little by little from one `hour`
  to the next, and from the last one round to the first. Once it's dark enough whatever gives light shows: tiles with
  `light`, effects with `light`, windows one after the other, and the hero, whose own light reaches `lantern` pixels.
- **The weather** can change every `weatherHours` hours, and `chance` is the share of the time it's that weather. The
  forecast is worked out from `seed`, so it's the same for everybody and nothing about it is saved. Another number is
  another forecast. `drops` is how many are in the air on a screen of 384x216, `slant` how far they drift for every pixel
  they fall. `rain` is the only weather so far: another one is a name in `WEATHERS` (`lib/sky.ts`) and a way to draw it.
- **For the content** it's two flags, `sky.night` and `sky.rain`. A line of dialogue, an `Npc`, a `Marker` or a quest can look
  at them like at any other. They're about the world, so they're set indoors too.
- A map says with its property `sky` whether any of this gets in, and a biome of `places.json` with a field of the same name.

`lib/sky.ts` works out the hour and the weather, `lights.ts` and `rain.ts` what they look like, and `phaser/Sky.ts` draws it.

## JSON files

Every text that the player reads is `{ "en": "...", "pt-br": "..." }` and both are required. The words of the
game's own screens (menus, prompts, the journal, the book, the controls help) are not there: they are
the game strings, `content/i18n/en.json` and `pt-br.json`, with the same keys in
both (nested ones too, none empty: the build checks it and names the file and the string). Data refers to
them by key. The page reads them on the server (`lib/strings.ts`) and passes them to the game as props.
The names of the categories are the blog's, and come from its API with the posts. To add a language to the game, add
`content/i18n/<locale>.json` and the language to `locales` in `lib/i18n.ts` (the `{ en, pt-br }` texts of
the other files need the new language too).

**`game.json`**

```json
{
  "title": "title",
  "startMap": "front_page",
  "hero": { "character": "hero", "walkSpeed": 62, "rollSpeed": 135, "rollMs": 540, "rollCooldownMs": 180,
            "maxHp": 6, "hurtbox": { "width": 10, "height": 20 },
            "attack": { "damage": 1, "reach": { "forward": 40, "back": 4, "up": 22, "down": 8 },
                        "moveFactor": 0.3, "cooldownMs": 40, "knockback": 110 },
            "hurtMs": 320, "invulnMs": 1100, "knockbackDecay": 9, "deathMs": 1700,
            "combo": [ { "damage": 1, "speed": 1.45, "lunge": 48, "knockback": 70, "hitStopMs": 42 } ],
            "comboMs": 380, "bufferMs": 170,
            "dash": { "ms": 230, "speed": 235, "damage": 2, "knockback": 150, "hitStopMs": 70 },
            "spin": { "chargeMs": 620, "ms": 380, "damage": 2, "radius": 40, "knockback": 180, "hitStopMs": 80 },
            "throw": { "cooldownMs": 480, "speed": 195, "lifeMs": 720, "damage": 1, "knockback": 60 } },
  "fight": { "attackers": 2, "appearMs": 420 },
  "growth": { "pages": 5, "maxHp": 20 },
  "breakables": { "drops": [ { "item": "coin", "chance": 0.35 }, { "item": "heart", "chance": 0.12 } ] },
  "quests": { "giverShare": 0.4, "boardPageSize": 5 },
  "tools": { "order": ["axe", "pickaxe", "shovel"] },
  "interaction": { "talkRange": 30, "pickupRange": 12, "resumeLockMs": 150 },
  "feedback": { "flashMs": 110, "heroHitShake": { "ms": 160, "intensity": 0.006 },
                "enemyKillShake": { "ms": 110, "intensity": 0.003 }, "respawnFadeMs": 500, "warpFadeMs": 250 },
  "effects": { "passage": { "image": "pages/passage_strip8.png", "frameRate": 10 } }
}
```

`title` is a key of the game strings. `maxHp` is in half hearts. `hero.character` is a character id with an
attack. A reach is a box measured from the feet, in pixels. Times are in ms, speeds in pixels per second.
The rest is optional:

- `combo`: the swings in a row. `speed` is how fast the animation plays, `lunge` the push forward. `dash`, `spin` and
  `throw` are the moves that come with an item's `ability`.
- `fight`: `attackers` is how many enemies may attack at once, `appearMs` how long one takes to appear in an arena.
- `growth`: one more heart for every `pages` pages brought home, up to `maxHp` half hearts.
- `breakables`: what falls out of a `Breakable` that names no item.
- `quests`: `giverShare` (0 to 1) is the share of a region's quests that go to its givers instead of its board,
  `boardPageSize` is how many quests a board shows on a page.
- `tools`: see "Tools, gates and digging".
- `effects` names strips of `assets/` (the frame count is in the file name, `_strip30.png`, one row of frames of equal
  width). One that is not defined is not played: `gateOpen`, `dig`, `digHint`, `passage`, `page`, `scrap`, `stone`,
  `stoneLit`, `plate`, `plateDown`, `enemyShot`, `heroShot`, `hit`, `poof`, `spin`, `charge`, `fire`, `drop`, `splash`. One
  with a `light` lights up the dark that far around it, in pixels.
- `sky`: see "Day, night and weather".

`TILE` (16) and `VIEW` (24 x 13.5 tiles) stay in `lib/config.ts`: the depth sorting, the collision grid
and the size of the overlays are built around them, so they are engine constants, not game design.

**`characters.json`**: `defaults` (`frame`, `feet`, `body`, used by every character that does not say
otherwise), `animSets` (named lists of `{ key, frameRate, repeat }`; repeat -1 loops, 0 plays once) and
`characters`: `{ id, layers: [{ dir, prefix }], anims: "<set>" or a list, frameRates?, attack?, frame?, feet?, body? }`.
Layers are folders under `assets/` of strips called `<prefix><anim>_strip<frames>.png`, drawn bottom to top.
`attack` is the swing: `{ frames, strikeFrom, strikeTo }` (the hit window, counting frames from 0; `frames`
must match the strip). `feet` is where the character stands inside the frame, `body` is its small physics box
at the feet, at most 16 px wide. The build composites each character into one sheet and writes
`characters/index.json`; the game loads whatever is listed. A character an NPC wears needs `idle`; one a hero or an
enemy uses needs the animations it plays (hero: idle, walk, roll, attack, hurt, death; enemy: idle, walk, attack,
hurt, death).

**`enemies.json`**: a list of `{ id, character, behaviour, hp, walkSpeed, chaseSpeed, aggroRadius, leash,
damage, reach, knockback, hurtMs, cooldownMs, corpseMs, idleMs, wanderMs, hurtbox, attacks?, keep?, poise?, phases?,
tint?, drops?, onDefeat? }`. `damage` is in half hearts, `hurtbox` and `reach` are in pixels, `idleMs` and `wanderMs` are
`[min, max]`, `tint` is a color (`"#rrggbb"`, multiplied). There is no scale: **every sprite has pixels of the same
size**, so a bigger enemy is a bigger drawing (see `assets/PALETTE.md`; `tests/lib/*-art.test.ts` check the sheets).
Give each enemy `onDefeat` a `defeated.<id>` counter, which quest templates need.

`behaviour` is how it moves (`lib/ai.ts`), with the numbers above:

- `melee`: idles and wanders, chases inside the aggro radius, attacks, cools down.
- `guard`: the same, but it never wanders: it stands until the hero is inside the aggro radius.
- `ranged`: keeps `keep` pixels between it and the hero.
- `orbit`: circles the hero at `keep` pixels, waiting for its turn.

`attacks` is what it can do, a list of `{ kind, range, windupMs, recoverMs, ... }`; without it, it swings. `range` is
`[min, max]`, the distances at which it is used. Optional on any: `damage`, `weight` (how often it is picked, default 1)
and `phase` (only from that phase on, 0 is the start).

| `kind` | does | needs |
|---|---|---|
| `swing` | the blade of its attack animation (`reach`) | |
| `charge` | runs straight, hurting what it touches | `activeMs`, `speed` |
| `leap` | jumps to where the hero stood and hits all around | `activeMs`, `radius` |
| `slam` | hits everything around it | `radius` |
| `shoot` | throws `count` things, fanned out over `spread` degrees | `count`, `speed` |
| `ring` | throws `count` things all around | `count`, `speed` |
| `summon` | calls `count` of `enemy`; no more while they are alive | `count`, `enemy` |

`poise` is how much damage it takes before a hit stops it (left out: every hit does). `phases` (`[0.66, 0.33]`) are the
shares of its health at which a boss steps up. `drops` is a list of `{ item, count?, chance? }` (chance 0 to 1,
default 1): items left on the ground where it fell, for the hero to walk over (not saved). `onDefeat` is a list of
effects (below), applied when it dies.

**`items.json`**: `{ id, name, description, icon, stackable }`; `icon` is a path under `assets/`. Optional:
`tool` (a kind: lowercase letters, digits, underscores) with `useAnim` (an animation of the hero's character), see
"Tools, gates and digging"; `ability` (`dash`, `spin` or `throw`: the move that comes with having it); `heal` (half
hearts it gives back when used from the bag); `instant` (used at once when picked up, it never goes in the bag);
`hearts` (whole hearts added for as long as he has it); `quiet` (no message in the corner, for things there are a lot
of).

**`achievements.json`**: `{ list, generated }`. `list` holds the ones written by hand: `{ id, name, description, icon,
done, hidden? }`, where `done` is a condition (a `hidden` one keeps its name to itself until it is earned). `generated` has the
shapes of two families made from the posts at runtime, `category` (every post of a category: `{category}`, `{count}`)
and `year` (`{year}`, `{count}`), for the ones with at least two posts. Once earned it stays earned (the flag
`achievement.<id>`), also when a new post makes the set bigger. The game keeps these counters for them:
`stat.defeated`, `stat.returned` (shots hit back), `stat.untouched` (fights without a scratch), `stat.broken`,
`stat.puzzles`, `stat.fell` and `stat.read` (posts read to the end).

**`sounds.json`**: `{ "<name>": [ Voice ] }`. There are no audio files: every sound is one to eight voices the browser
plays, `{ wave, from, to?, at?, ms, gain?, curve? }`. `wave` is `square`, `triangle`, `sawtooth`, `sine` or `noise`, `from` and `to` are
pitches in Hz, `at` and `ms` when it starts and how long it lasts, `gain` how loud (0 to 1), `curve` `exp` or `lin`.
The names are fixed (`SOUND_NAMES` in `lib/sounds.ts`); one that is missing is silent. `rain` goes on for as long as it
rains: its voices play all together without an end, and `ms` is how long each one takes to swell from `from` to `to`.

**`places.json`**: what the places of the posts are made of.

- `biomes`: `{ name, frame, sky?, ground, road?, grove?, barrier, breakables, sign, tablet?, chest, block, scatter, features,
  foes, champions }`. `frame` is how the ground is cut out: `grove` (clearings in the trees), `cave` or `shore`. The
  ground, the trees and the `scatter` and `features` stamps are names of `mapkit.json`. `foes` and `champions` are
  `{ kind, weight, stars? }`: who lives there, and from how many stars to how many.
- `categories`: the biome of each blog category, and `"*"` for the ones not listed.
- `champions`: names for the champions, with `{tag}` in each, as many in one language as in the other.
- `loot`: the items that lie about (`coin`, `heal`).
- `ready`: how many pages the player should have for a place of one, two, three, four and five stars.

**`mapkit.json`**: names for tiles, so that no code and no other file ever says a tile number. A tile is
written as text: its number in the first tileset (`"193"`), another tileset with its id in front (`"forest:65"`), and
its flips after a star (`"267*a"`: 8 mirrored, 4 upside down, 2 along the diagonal, added up as a hex digit). `tilesets`
and `layers` (bottom first) come first, then the words: `brushes` (ground that finishes its own edges), `cliffs`
(raised ground with a wall on its south side), `groves` (trees packed so they overlap), `lines` (a fence, rails: a
tile for each way it joins), `rooms` (a floor with walls round it) and `stamps` (a house, a rock, a flower: `rows` of
tiles and which cells are `solid`). `lib/mapgen/` paints with it.

**`conditions.json`**: `{ "<name>": <condition> }`. A condition may refer to another by name with `{ "ref" }`
(not in a loop).

**`controls.json`**: `world` (while walking around) and `menu` (inside menus and overlays) map each action to
`{ keys, pad }`: keyboard keys and gamepad buttons.

- World actions: `move_up`, `move_down`, `move_left`, `move_right`, `attack`, `roll`, `interact`,
  `tool`, `throw`, `inventory`, `journal`, `map`, `pause`. Menu actions: `menu_up`, `menu_down`, `menu_left`,
  `menu_right`, `confirm`, `cancel`.
- Keys: `A` to `Z`, `0` to `9`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Space`, `Enter`,
  `Escape`, `Tab`, `Shift`, `Backspace`, `PageUp`, `PageDown`, `Home`, `End`. Buttons (standard layout):
  `a`, `b`, `x`, `y`, `lb`, `rb`, `lt`, `rt`, `back`, `start`, `ls`, `rs`, `dpad_up`, `dpad_down`,
  `dpad_left`, `dpad_right`. The left stick always moves.
- The same key or button on two actions **in one context** fails the build.
- `help` is the controls help (the pause menu's Controls, the line along the bottom): `{ label, actions }`
  writes "Label: keys" from the bindings of those actions (the label is a key of the game strings), and
  `{ text }` is a plain line. It is always written from the bindings, so it cannot drift from them.
- Phaser (the world) and the overlays (React) read the same file. Reader navigation keys in the book
  (PageUp, PageDown, Home, End, Space) and the number keys that pick a dialogue answer (1 to 5) are fixed.
- On a touch screen a stick and buttons are drawn over the game (`touch-pad.ts`); they need no bindings.

**`menus.json`**: `title` and `pause`, each an ordered list of `{ id?, label, action, enabled?, visible? }`.
`label` is a key of the game strings (checked in both languages). `id` defaults to the action name (give
one when two items share an action). `enabled` greys an item out while its condition does not hold;
`visible` hides it. Menu actions:

| action | does | menu |
|---|---|---|
| `new_game` | starts a new game (asks first when there is a save) | title |
| `continue` | loads the save | title |
| `reset_save` | deletes the save (asks first) | title |
| `show_controls` | shows the controls help | title, pause |
| `show_credits` | shows the credits (`credits.json`) | title, pause |
| `resume` | closes the pause menu | pause |
| `open_inventory` | opens the inventory | pause |
| `open_journal` | opens the journal | pause |
| `open_map` | opens the world map | pause |
| `open_achievements` | opens the achievements | pause |
| `toggle_sound` | turns the sound on or off (remembered) | pause |
| `save_now` | saves | pause |
| `link:<href>` | goes to a page of the blog; `{lang}` is the page's language: `link:/{lang}/` | both |
| `run_script:<id>` | closes the menu and runs the script `<id>` in the world | pause |

Conditions in a menu may also use `{ "hasSave": true }` (a saved game exists).

**`quests/<id>.json`**

```json
{ "id": "sam_axe",
  "title": { "en": "Two for the pile", "pt-br": "..." },
  "description": { "en": "...", "pt-br": "..." },
  "objectives": [ { "text": { "en": "Bring home two pages about games", "pt-br": "..." }, "done": { "pages": 2, "in": "games" } } ],
  "reward": [ { "type": "give_item", "item": "axe" } ],
  "story": false, "post": "coding/my-post", "giver": "mira", "region": "coding" }
```

A quest's progress is two flags (`quest.<id>.started`, `quest.<id>.done`), set by the effects `start_quest` and
`complete_quest`, which the build checks against the files in `quests/`. `objectives` are conditions on the
game state, shown ticked in the journal while the quest is active. `reward` is a list of effects applied
**the first time** `complete_quest` runs for it (a reward cannot complete another quest; a quest that asks for
items takes them here with `take_item`). The journal reads titles, descriptions and goals from here
(`questEntries` in `lib/quests.ts` is the one place that turns the state into the quest list).

`story` (optional, false) marks the main story: its next goal is the one the game keeps in the corner of the screen
and pins on the world map (`tracker.ts`). Inside a post's place that is the quest of the post.

The last three fields are optional and decide how the quest is offered (see "Quests from the blog"): `post` is the
post it unlocks (`<category>/<slug>` of the English post; completing the quest then also unlocks it and opens it
in the book, you do not write those two effects), `giver` is the `Npc` (with `giver` on) that offers it, `region`
is the blog category whose part of the world offers it (default: the category of its `post`). A quest with none
of the three is scripted: only a dialogue that says `start_quest` ever starts it.

**`credits.json`**: a list of `{ name, what, url, license? }`. `name` is a name (not translated), `what` says what
it was used for and `license` is optional (both `{ "en", "pt-br" }`), `url` is a web link. The Credits item of the
menus shows them, each opening its link in a new tab.

**`quest-templates.json`**: the quests generated for every post of the blog. See "Quests from the blog".

**`quest-dialog.json`**: the conversation template of the quest givers. See "Quests from the blog".

**`dialogs/<id>.json`** (dialogues and scripts): a graph of nodes. A **script** is a dialogue with no `speaker`
whose nodes only branch and apply effects: it runs from `start` to `end` at once and shows nothing (a line of
a script has to name its own `speaker`). Signs, triggers, chests, pickups, menu items and the dialogues of
NPCs all run through the same engine.

```json
{ "id": "elder", "speaker": { "en": "Elder", "pt-br": "Ancião" }, "start": "entry",
  "nodes": { "entry": { "type": "say", "text": { "en": "Hi.", "pt-br": "Oi." }, "next": "end" }, "end": { "type": "end" } } }
```

- `say`: `text`, `next`; optional `speaker` (this line only) and `expression` (`alerted`, `attack`, `chat`,
  `confused`, `love`, `stress`, `working`).
- `choice`: `text` (the question) and 2 to 5 `options`, each with `text`, `next` and optionally `if` (a
  condition) and `ifFalse` (`hide`, the default, or `disable` to show it greyed out).
- `branch`: `cases` (`{ if, next }`, the first that holds wins) and `else`.
- `effect`: `effects` (a list) and `next`.
- `request_item`: the NPC asks for something. The inventory opens in pick mode; picking `item` (at least
  `count`, default 1) takes it (unless `consume` is false) and goes to `onRight`, any other item goes to
  `onWrong`, closing the inventory to `onCancel`.
- `end`.

## Quests from the blog

**Every post becomes a quest.** At boot the game reads
the list of posts in the page's language (`public/game/blog/{lang}/blog.json`, the copy of the blog's API that the build
serves next to the game) and turns every post that has no
hand-written quest into a generated one (`lib/quests/`, all pure and tested). If the file cannot be read
(the connection dropped), the game starts with the hand-written quests only.

**Hand-written (featured) quests** are `quests/*.json` files with a `post` (and maybe a `giver`). They win over
the generated quest of the same post, and are offered the same way.

**Generated quests** are cut from `quest-templates.json`:

```json
{ "defeatCounter": "defeated.{enemy}",
  "default": [ Template ],
  "categories": { "coding": [ Template ] } }

Template  { "id", "title": Text, "description": Text, "objectives": [ Objective ], "reward"?: [ Effect ] }
Objective { "type": "page",   "text": Text }                       find the page, in the place the post grew
          { "type": "talk",   "text": Text }                       go back and talk to the giver
          { "type": "defeat", "text": Text, "enemy", "count" }     defeat that many of an enemy
          { "type": "bring",  "text": Text, "item", "count" }      carry that many of an item (taken when handed in)
```

A post gets a template from its category's pool (the `default` pool when the category has none), chosen by a hash
of its slug, so a post always gets the same quest. Holes in any text: `{title}` (the post's title), `{tag}` (its
first tag), `{tags}`, `{year}` (when it was written), `{minutes}` (how long it takes to read); in an objective's text also `{count}` and, for `bring`, `{item}` (the item's name). The
reward is the template's `reward` and the items a `bring` goal takes. A template with no `page` goal also gets the two
effects that bring the post home (unlock it, open it in the book). Quest ids are `post.<category>.<slug>`: they contain a dot, so they
cannot clash with a file. Goals are plain conditions on the game state: `defeat` reads the counter
`defeatCounter` names, which the enemy raises in its `onDefeat` (`{ "type": "add_counter", "counter":
"defeated.goblin", "amount": 1 }`; the build fails when a template defeats an enemy that does not). Defeats are
counted from the start of the game, so a quest for enemies you already beat is done the moment you accept it.

**Where quests are offered.** Tiled objects: an `Npc` with `giver` on, and a `QuestBoard`, each in a region (the
blog category of the map, or its own `region`). A hand-written quest with a `giver` goes to that Npc. The rest of
the quests of a region are shared out between its givers and its board by a hash of the quest id
(`lib/quests/assign.ts`): `giverShare` of them to givers (in proportion to their `slots`), the rest to the
board. The town crier (`crier` on) gets the quest of the newest post. A category with no region in any map, or a
quest with no region, goes to the region of the start map (`region` of its Map Properties), with a build warning.
Where a quest is offered never depends on the other quests, on their order or on dates, so **publishing a post
moves nothing else**. A giver holds `slots` quests at a time: the ones you started first, then the rest in the
same stable order, and a finished quest frees its slot for the next. The board lists everything of its region
that no giver holds, `boardPageSize` per page. When you accept a quest the place it was accepted at is saved
as a flag (`quest_at.<place>.<quest>`), so a quest you started never changes hands, even if the map changes.
The crier is the one exception for quests you have not started: when a newer post appears, the old news goes
back to its hash place.

**The conversation.** `quest-dialog.json` is a dialogue template the engine builds a giver's whole conversation
from when you talk to them:

```json
{ "speaker": Text, "idle": { "start", "nodes" }, "menu": { "text": Text, "bye": Text, "talk"?: Text },
  "crier": { "intro": Text }, "quest": { "start", "nodes" } }
```

`quest` is an ordinary dialogue graph (see `dialogs/` below) built once per quest on offer, behind a question that
lists them (at most 4, then a way out); `idle` is what the giver says when it has nothing to offer (an `Npc`'s own
`dialog` replaces it, and its `speaker` names the giver). With `talk`, an `Npc` that has a `dialog` of its own says it
the first time they meet (the flag `met.<npc>`), and it stays an answer to the question afterwards. In `quest` and `idle` the node ids `menu` and `end` are
the giver's (back to the question, end the conversation). Holes: `{title}`, `{description}`, `{intro}` (the
description, or the crier's `intro`) in texts, `{quest}` (the quest id) in effects, the flag names
`{started_flag}`, `{done_flag}`, `{talked_flag}` (set when you come back; the `talk` goal reads it) and `{pin_flag}`,
and `"{ready}"` alone as a condition that holds when the quest's goals do. The build builds sample
conversations from the template and checks them like any dialogue.

**Build checks** (inside `npm run build`, listed with the others): a hand-written quest's `post` must exist in
**every language** (the English post and its translation), its `giver` must be an `Npc` with `giver` on, and
its `region` a blog category; every giver and board needs a region (its own or the map's) and a unique id; every
template needs both languages, known enemies and items, and an enemy that raises the counter. A category with no
region, and a post that no giver or board can offer, only warn. Rename a featured quest's `post` to a slug that
does not exist, and the build says which file, which field and which language.

**The posts are a saved copy** (`content/blog`, written by `npm run fetch-blog`; see the README). `npm run dev` and
`npm run build` refresh it first, so restart `npm run dev` after publishing a post.

## Vocabularies

**Conditions** (a test on the game state; exactly one key per condition): `{ "flag": "x" }`,
`{ "item": "coin", "atLeast": 3 }`, `{ "counter": "n", "atLeast": 1, "atMost": 5, "equals": 2 }`,
`{ "pages": 3, "in": "games" }` (that many posts are home; `in`, a blog category, is optional), `{ "and": [...] }`, `{ "or": [...] }`, `{ "not": {...} }`, `{ "ref": "<name of conditions.json>" }`, and
(menus only) `{ "hasSave": true }`.

**Effects** (what dialogues, scripts, quest rewards, chests, pickups and enemies change): `set_flag` (`flag`,
`value`), `add_counter` (`counter`, `amount`, negative takes away), `give_item` / `take_item` (`item`,
`count`), `start_quest` / `complete_quest` (`quest`), `heal` (`amount` in half hearts, or `"full"`),
`unlock_post` (`post`: `<category>/<slug>` of the English post, checked against the blog),
`open_book` (`post`: opens the reader; pair it with `unlock_post`), `pass_time` (`hours`: so many go by, or `until`: the hour
of the day it will be).

**Flags the engine sets**, for conditions to look at: `post.<category>/<slug>` (the page is home), `read.<category>/<slug>` (read to the
end), `quest.<id>.started` and `quest.<id>.done`, `arena.<map>.<name>`, `puzzle.<map>.<name>`, `gate.<map>.<name>`, `met.<npc>`,
`been.<map>`, `achievement.<id>`, `sky.night` (while it is night) and `sky.rain` (while it rains).

**Enemy behaviours**: `melee`, `guard`, `ranged`, `orbit`. **Puzzles**: `order`, `echo`, `lights`, `blocks`. **Sort modes**: `below`, `stand`, `auto`, `above`.

## How to add things (no code changes)

- **An enemy**: add an entry to `enemies.json` (a `character` that has the animations, numbers, maybe `attacks`, `drops`
  and `onDefeat`). Place an `EnemySpawn` in a map and pick it in the `kind` dropdown, or add it to the `foes` of a biome
  in `places.json` and it lives in the places of those posts.
- **A character look**: add an entry to `characters.json` with its art folders under `assets/`. Use it as an
  enemy's `character` or an NPC's `look`.
- **An NPC**: place an `Npc` object (`npc`, `look`), and write `dialogs/<npc>.json` (or set `dialog`).
- **An item**: add it to `items.json` (put its icon under `assets/`). Give it with `give_item`, a `Pickup` or a `Chest`.
- **A tool**: an item with `tool` and `useAnim`; give it out with a dialogue, chest, pickup or dig spot, and put it
  in `tools.order` of `game.json` if the order he swings them at the air matters.
- **A gate**: place a `Gate` (a tile object to draw it) with `tool` and a `blocked` script; several with one `flag` open together.
- **A dig spot**: place a `DigSpot` with `tool`, `item` (and `hint` to show a glint).
- **A region**: draw a `Region` rectangle with a blog category and both names; givers and boards inside it use it.
- **A sign, a chest, a trigger**: place a `Sign`, `Chest` or `Trigger` and point it at a dialogue or script.
- **A fight**: draw an `Arena` rectangle with a name, `EnemySpawn`s with that `arena`, and `Barrier`s with it across the ways out.
- **A puzzle**: draw a `Puzzle` rectangle with a name and a `kind`, put its pieces in it with that `group`, and a `Barrier`
  with `flag` = `puzzle.<map>.<name>` in front of what it hides.
- **An achievement**: add it to `list` in `achievements.json` with a `done` condition.
- **A lamp, a fire**: draw the lamp of `props.tsj` on a `stand` layer, or give any tile of a tileset `light`. For something that
  moves, place a `Marker` with an `effect` that has a `light` in `game.json`.
- **Something only there at night**, or only when it rains: `if_flag` with `sky.night` or `sky.rain`.
- **A biome**: add it to `places.json` and point a category at it. A new blog category works without one.
- **A sound**: change its voices in `sounds.json`.
- **A map**: save a new `.tmj` in `content/maps/` with a `Spawn` (and map properties `name_en`,
  `name_pt-br`, `region`). Rebuild: it is in the dropdowns. Change `startMap` in `game.json` to start there.
- **A door**: place a `Door` rectangle with `map` and `target`, and a named `Marker` in the target map.
  Do the same back. On the edge of the map, that also puts the two next to each other on the world map.
- **A scripted quest**: add `quests/<id>.json`, and `start_quest` / `complete_quest` it from a dialogue or script.
- **A featured quest for a post**: add `quests/<id>.json` with `post` (and `giver`, `region`). Its reward unlocks the post.
- **A quest giver**: place an `Npc` with `giver` on (and `slots`). A notice board: place a `QuestBoard` with an id.
- **A quest template**: add it to a pool of `quest-templates.json` (a category's, or `default`).
- **A credit**: add an entry to `credits.json`.
- **A menu item**: add `{ "label": "<string key>", "action": "..." }` to `menus.json`, and the label to both `i18n` files.
- **A key binding**: edit `controls.json`; the help and the overlays follow.
- **A condition for the common case**: type the flag in `if_flag` or `unless_flag`. For anything
  complex, name it in `conditions.json` and pick it in `condition`.

## Saves

One localStorage slot (`pablogg_game_v2`), a versioned document (`SAVE_VERSION` in `lib/save.ts`; older
versions are migrated on load): the map, the hero's position (the last safe spot), his health, the time played,
and the game state (flags, counters, inventory, used-up map objects). It saves by itself; dying reloads the last save, in
the map it was made in. What the game remembers is `lib/state.ts`: plain JSON with a version.

## What stays in code

The state machines and the rules (movement, combat, the AI, the dialogue engine), the vocabularies above
(adding a new kind of object, effect, condition, menu action or behaviour is an engine change, with a parser and
a test), the draw-order algorithm, `TILE` and `VIEW`, the fixed reader and answer keys listed above, the
box styles built from the UI art (`BOX_STYLES` in `lib/build-assets.ts`), the list of animation names the
hero and the enemies play, the moment a tool lands (`TOOL_STRIKE_AT`), and the names of the effects and the sounds.

**Pixels.** The game is drawn at its own size, 384x216 or a little more, and the browser enlarges the finished picture by a
whole number of screen pixels (`lib/screen.ts`, the CSS variable `--px`, which the overlays use too). So everything has
pixels of one size. Keep it that way: no `scale` on a sprite, no art drawn at another density, no other size of the pixel
font inside the canvas.
