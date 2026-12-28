import { arenaFlag } from "../arena";
import { beenFlag } from "../atlas";
import { achievementFlag, newlyEarned } from "../achievements";
import Phaser from "phaser";
import { type Rect, attackRect, hurtRect, rectsOverlap } from "../combat";
import { diffStates, inventoryChanged } from "../changes";
import { type InlinedTileset, collidingGids, collisionGrid, isCollisionLayer } from "../collision";
import { TILE } from "../config";
import { cameraBounds } from "../camera";
import { type WorldAction, WORLD_DIRECTIONS, isCapturable, keyCodes } from "../controls";
import { DEPTH, decodeGid, feetDepth, imageTransform, layerSortMode, opaqueBottom, sortStandingTiles, splitAutoLayer, tileFrame } from "../depth";
import { type TileAnimation, frameAt, tileAnimations } from "../animated-tiles";
import { DialogController } from "../dialog/controller";
import type { Dialog, Effect } from "../dialog/types";
import type { Emitter, GameEvents, StartMode } from "../events";
import { type HeroState, type HeroHit, type HeroStep, comboOf, facingToward, growHero, healHero, hurtHero, initialHero, initialHeroWithHealth, stepHero } from "../hero";
import { nearestTalkable } from "../interact";
import { EdgeDetector, combineMove, keyboardVector, readPad } from "../input";
import { abilitiesOf, extraHealth, inventorySlots } from "../items";
import { type ChestObject, type DigSpotObject, type GateObject, type MapContract, type NpcSpawn, type PickupObject, type Rect as AreaRect, type RegionZone, type SignObject, type TileVisual, type Visibility, findPlace, readMapContract } from "../map-contract";
import { LOOPING_EFFECTS, toolRules, type EffectSlot, type Shake, maxHpFor } from "../manifest";
import { cornerNudge } from "../nudge";
import { ARRIVAL } from "../places/arrival";
import { type Exit, exitOf, placeOfPost } from "../places/index";
import { pagesIn, readFlag } from "../post-ids";
import { type ToolTarget, animMs, digRect, planToolUse } from "../tools";
import { acceptEffects, boardPlace, giverPlace } from "../quests/assign";
import { buildGiverDialog } from "../quests/dialog";
import { questIdForPost } from "../quests/generate";
import { canTurnIn, turnInEffects } from "../quests/state";
import { Autosaver, type SaveStore, saveNotice, savedMap, startFrom } from "../save";
import { SafeSpotTracker, isSafeSpot } from "../safe-spot";
import { SKIPPED_COUNTER, minutesUntil } from "../sky";
import type { SoundName } from "../sounds";
import { type GameState, type StateStore, addCounter, createState, isUsed, itemCount, markUsed, objectKey, setFlag, hasFlag } from "../state";
import type { TouchPad } from "../touch-pad";
import type { TiledMap, TiledMapTileset } from "../tiled";
import { RegionTracker, ZoneTracker, isGateOpen, isPresent, openGate } from "../world-objects";
import Fight from "./Fight";
import Npc from "./Npc";
import PlaceObjects, { type PassageUse } from "./PlaceObjects";
import Sky from "./Sky";
import { effectKey, itemIconKey } from "./BootScene";
import { GAME_BASE } from "../base-path";
import type { GameRuntime } from "./runtime";
import type { EffectOptions, Solid, World } from "./world";

/**
 * The world actions this scene reads. `journal` and `pause` are not here on purpose: the overlays own those
 * keys, and a key the scene registers is captured by Phaser (preventDefault), which the overlays would see
 * as "already handled" and ignore.
 */
const SCENE_ACTIONS: readonly WorldAction[] = ["move_up", "move_down", "move_left", "move_right", "attack", "roll", "interact", "tool", "throw", "inventory"];

/** How long the hero holds a page over his head before it opens. */
const PAGE_MS = 1250;

/** A long frame (a background tab, a debugger) must not teleport anyone through a wall. */
const MAX_STEP_MS = 50;

type Tileset = TiledMapTileset & { name: string; tilecount: number; columns: number; tilewidth: number; image: string };

/** Something the hero can use with the interact key: an NPC, a sign, a chest. */
type Usable = {
  key: string;
  readonly feet: { x: number; y: number };
  /** A prompt_* key of the game dictionary. */
  prompt: string;
  present: boolean;
  run: (heroFeet: { x: number; y: number }) => void;
};

/** An item on the ground the hero takes by walking over it: a Pickup of the map, or what an enemy dropped. */
type Pickup = {
  /** The key the save remembers it by, or null for a drop (a drop is not saved). */
  key: string | null;
  feet: { x: number; y: number };
  item: string;
  count: number;
  script?: string;
  when: Visibility;
  sprite: Phaser.GameObjects.Image;
  present: boolean;
};

/** A rectangle the hero walks into: a Trigger or a Door. */
type Zone = { id: number; rect: AreaRect; when: Visibility; run: () => void; key: string | null; /** It takes the hero somewhere: arriving inside it does not set it off. */ door?: boolean };

/** A Gate of the map: a physics zone that blocks until it is opened, and the tile it is drawn with. */
type GateEntry = { gate: GateObject; zone: Phaser.GameObjects.Zone; image: Phaser.GameObjects.Image | null; open: boolean };

/** A DigSpot of the map: where something is buried, and the glint that hints at it. */
type DigEntry = { spot: DigSpotObject; key: string; hint: Phaser.GameObjects.Sprite | null; present: boolean };

type Standing = { image: Phaser.GameObjects.Image; animation: TileAnimation; texture: string };

type Teardown = () => void;

/** Walks the hero around the Tiled maps of the game. Everything it knows about the content comes from the runtime (runtime.ts). */
export default class WorldScene extends Phaser.Scene implements World {
  rt!: GameRuntime;
  private hero!: Phaser.Physics.Arcade.Sprite;
  private body!: HeroState;
  private keys = {} as Record<WorldAction, Phaser.Input.Keyboard.Key[]>;
  private pads = {} as Record<WorldAction, EdgeDetector>;
  private controller?: DialogController;
  /** Dialogues built when someone is talked to (a giver's quests), by id; they are not files. */
  private generated = new Map<string, Dialog>();
  /**
   * The world is paused while a dialogue or the inventory is open (`dialogActive`) and while the React
   * side has a full-screen overlay open: the title, the pause menu, the journal, the book (`externalPause`).
   * Physics stops, the hero and the enemies hold their pose, nothing reads the keys. Pausing is the
   * simple safe choice: an enemy that kept hunting a hero who is busy reading would be a cheap way to
   * lose hearts. The game starts paused, behind the title screen.
   */
  private overlayOpen = false;
  private dialogActive = false;
  private externalPause = true;
  /** Set while a map is loading or being switched: nothing is updated until it is built. */
  private busy = true;
  mapId = "";
  contract!: MapContract;
  private blocked: boolean[] = [];
  private mapWidth = 0;
  /** The size of the map in pixels, for the camera. */
  private mapPixels = { width: 0, height: 0 };
  private teardowns: Teardown[] = [];
  private colliders: Phaser.Physics.Arcade.Collider[] = [];
  private npcs: Npc[] = [];
  private usables: Usable[] = [];
  /** Tile objects that come and go with their condition, and with having been used. */
  private drawn: { image: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite | null; when: Visibility; used?: { key: string; is: boolean }; solid?: Solid }[] = [];
  private pickups: Pickup[] = [];
  private zones: Zone[] = [];
  private gates: GateEntry[] = [];
  private digs: DigEntry[] = [];
  private gateBodies?: Phaser.Physics.Arcade.StaticGroup;
  private regionTracker = new RegionTracker<RegionZone>();
  /** What the swing in progress will do when the tool lands (see TOOL_STRIKE_AT in hero.ts). */
  private pendingTool: ToolTarget | null = null;
  /** Everyone who fights, and what lies about and reacts by itself (Fight.ts, PlaceObjects.ts). */
  private fight!: Fight;
  private things!: PlaceObjects;
  /** The time of day and the weather (Sky.ts). */
  private sky!: Sky;
  private passages: PassageUse[] = [];
  private enemyBodies!: Phaser.Physics.Arcade.Group;
  private npcBodies!: Phaser.Physics.Arcade.Group;
  private standing: Standing[] = [];
  private zoneTracker = new ZoneTracker();
  /** Set once the title screen sent New game or Continue: from then on the game is played and saved. */
  private started = false;
  private starting = false;
  private playedMs = 0;
  private saves?: SaveStore;
  private store?: StateStore;
  private autosaver?: Autosaver;
  private safeSpot = new SafeSpotTracker({ x: 0, y: 0 });
  /** The state as of the last change the scene looked at, to tell what changed (items, posts). */
  private lastState: GameState | null = null;
  /** True while the scene puts a state in on purpose (a new game, a loaded save), so it is not announced as a pickup. */
  private restoring = false;
  private warnedSave = false;
  private teardown: (() => void)[] = [];
  /** After an overlay closes, how long the keys stay ignored (see interaction.resumeLockMs). */
  private resumeLock = 0;
  private promptKey: string | null = null;
  private flashLeft = 0;
  /** While above zero the world holds its breath: a blow landed (see freeze). */
  private frozen = 0;
  /** The hero holds up what he found, and nothing else happens. */
  private found: { left: number; post: string; sprite: Phaser.GameObjects.Sprite | null } | null = null;
  private throwLeft = 0;
  private lastSwing = 0;
  private chargeGlow: Phaser.GameObjects.Sprite | null = null;
  /** Where the hero went into the place he is in, to come out there again. Forgotten with the page: then the region's Passage is used. */
  private cameFrom: { map: string; at: { x: number; y: number } } | null = null;
  private fadingOut = false;
  /** Draws every hurt and attack box. A switch for debugging from the console of `next dev`. */
  showBoxes = false;
  private boxes?: Phaser.GameObjects.Graphics;

  constructor() {
    super("world");
  }

  private bus() {
    return this.game.registry.get("events") as Emitter<GameEvents> | undefined;
  }

  create() {
    this.rt = this.game.registry.get("runtime") as GameRuntime;
    this.body = initialHero(this.rt.hero);
    this.npcs = [];
    this.generated = new Map();
    this.flashLeft = 0;
    this.fadingOut = false;
    this.overlayOpen = false;
    this.dialogActive = false;
    this.externalPause = true;
    this.started = false;
    this.starting = false;
    this.playedMs = 0;
    this.resumeLock = 0;
    this.promptKey = null;
    this.busy = true;
    this.teardowns = [];

    const heroSheet = this.rt.sheets[this.rt.game.hero.character];
    this.hero = this.physics.add.sprite(0, 0, heroSheet.id);
    this.hero.setOrigin(heroSheet.origin.x, heroSheet.origin.y).setCollideWorldBounds(true);
    this.hero.body!.setSize(heroSheet.body.width, heroSheet.body.height).setOffset(heroSheet.body.offsetX, heroSheet.body.offsetY);
    this.hero.play(`${heroSheet.id}-idle`);

    const camera = this.cameras.main;
    camera.startFollow(this.hero, true, 0.15, 0.15);
    camera.setRoundPixels(true);
    this.frameMap();
    this.scale.on("resize", this.frameMap, this);
    this.events.once("shutdown", () => this.scale.off("resize", this.frameMap, this));

    // The keys come from controls.json. Only the actions the world reads here: the pause menu and the
    // journal belong to the overlays, which read the same bindings.
    const keyboard = this.input.keyboard!;
    for (const action of SCENE_ACTIONS) {
      this.keys[action] = keyCodes(this.rt.controls.world[action]).map((code) => keyboard.addKey(code, isCapturable(code)));
      this.pads[action] = new EdgeDetector();
    }

    this.fight = new Fight(this, () => this.enemyBodies);
    this.things = new PlaceObjects(this);
    this.sky = new Sky(this);
    this.events.on("effects", (effects: Effect[]) => this.controller?.apply(effects));
    this.boxes = this.add.graphics().setDepth(DEPTH.above);
    this.events.once("shutdown", () => {
      this.boxes?.destroy();
      this.teardownMap();
      this.fight.destroy();
      this.sky.destroy();
    });

    this.startDialogs();
    this.startSession();
    this.boot().catch((error) => console.error(error));
  }

  /** Builds the first map, still and silent behind the title screen. */
  private async boot() {
    const first = this.rt.game.startMap;
    await this.loadMap(first);
    this.buildMap(first);
    this.placeHero(this.contract.spawn, this.rt.hero.maxHp);
    this.things.build();
    this.syncOverlay();
    this.busy = false;
    this.bus()?.emit("game:ready", {});
  }

  /** The dialogue engine's controller for this scene: what the overlays show and what the player did. */
  private startDialogs() {
    const events = this.bus();
    const store = this.game.registry.get("store") as StateStore | undefined;
    if (!events || !store) return;

    this.controller = new DialogController({
      store,
      items: this.rt.items,
      quests: this.rt.quests,
      conditions: this.rt.conditions,
      events,
      loadDialog: (id) => this.generated.get(id) ?? (this.cache.json.get(`dialog:${id}`) as Dialog | undefined),
      onEffect: (effect) => this.onDialogEffect(effect),
      onActiveChange: (active) => this.setDialogActive(active),
    });
    this.events.once("shutdown", () => {
      this.controller?.dispose();
      this.controller = undefined;
      events.emit("prompt", null);
    });
  }

  private onDialogEffect(effect: Effect) {
    if (effect.type === "heal") {
      this.body = healHero(this.body, effect.amount);
      this.emitHealth();
    } else if (effect.type === "open_book") {
      // The book is a React overlay; it pauses the world itself (game:pause), over the dialogue.
      this.bus()?.emit("book:open", { post: effect.post });
    } else if (effect.type === "pass_time") {
      this.passTime(effect);
    }
  }

  /** The hero sleeps: the clock jumps ahead, and he opens his eyes. */
  private passTime({ hours, until }: Extract<Effect, { type: "pass_time" }>) {
    if (!this.rt.game.sky) return;
    const minutes = until === undefined ? (hours ?? 0) * 60 : minutesUntil(this.sky.minutes(this.playedMs), until);
    this.apply((state) => addCounter(state, SKIPPED_COUNTER, Math.round(minutes)));
    this.cameras.main.fadeIn(this.rt.game.feedback.respawnFadeMs * 2);
  }

  /** A dialogue or the inventory opened or closed. A finished conversation is a reason to save. */
  private setDialogActive(active: boolean) {
    this.dialogActive = active;
    this.syncOverlay();
    if (!active) this.autosaver?.request("dialog");
  }

  /** Freezes the world while any overlay is open, and hands it back (with the keys locked a moment) when the last one closes. */
  private syncOverlay() {
    const active = this.dialogActive || this.externalPause;
    if (active === this.overlayOpen) return;
    this.overlayOpen = active;
    const sprites = [this.hero, ...this.fight.enemies.map((enemy) => enemy.sprite)];
    const keyboard = this.input.keyboard;
    const idle = `${this.rt.game.hero.character}-idle`;
    if (active) {
      this.hero.setVelocity(0, 0);
      this.hero.play(idle);
      this.physics.world.pause();
      for (const sprite of sprites) sprite.anims.pause();
      this.setPrompt(null);
      // The overlays use the arrows, Space and the like: Phaser stops swallowing them (preventDefault).
      keyboard?.disableGlobalCapture();
    } else {
      this.physics.world.resume();
      for (const sprite of sprites) sprite.anims.resume();
      this.resumeLock = this.rt.game.interaction.resumeLockMs;
      keyboard?.enableGlobalCapture();
    }
  }

  /**
   * Hooks the scene up to the save, the state store and the React overlays (new game, pause, save now),
   * and to the browser closing the tab. Everything it adds is taken off again when the scene shuts down.
   */
  private startSession() {
    const events = this.bus();
    this.saves = this.game.registry.get("saves") as SaveStore | undefined;
    this.store = this.game.registry.get("store") as StateStore | undefined;
    const { store, saves } = this;
    if (!events || !store) return;

    this.lastState = store.get();
    if (saves) {
      this.autosaver = new Autosaver({
        store: saves,
        // Nothing is saved before the game starts, or while the hero is dead: the last safe spot is kept, not where he fell.
        snapshot: () =>
          !this.started || this.body.mode === "dead" || this.busy
            ? null
            : { state: store.get(), hp: this.body.health.hp, map: this.mapId, position: this.safeSpot.get(), playedMs: this.playedMs },
        onResult: (status, reasons) => {
          const notice = saveNotice(status, reasons, this.warnedSave);
          if (status === "unavailable") this.warnedSave = true;
          if (notice) events.emit("toast", { kind: notice });
        },
      });
    }

    const flush = () => this.autosaver?.flush();
    const onHidden = () => document.hidden && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      flush();
      this.autosaver?.dispose();
      this.autosaver = undefined;
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
      for (const off of this.teardown.splice(0)) off();
    };
    this.teardown.push(
      store.subscribe((state) => this.onStateChange(state)),
      events.on("game:start", ({ mode }) => void this.beginGame(mode).catch((error) => console.error(error))),
      events.on("game:pause", ({ paused }) => {
        this.externalPause = paused;
        if (paused && this.hero) events.emit("hero:at", { map: this.mapId, x: this.hero.x, y: this.hero.y });
        this.syncOverlay();
      }),
      events.on("game:save", () => this.autosaver?.saveNow()),
      events.on("script:run", ({ script }) => this.controller?.start("menu", script)),
      events.on("place:enter", ({ post }) => this.enterPlace(post)),
      events.on("book:read", ({ post }) => this.readPost(post)),
      events.on("item:use", ({ item }) => this.useItem(item)),
      events.on("quest:accept", ({ quest, place }) => this.acceptQuest(quest, place)),
      events.on("quest:turnin", ({ quest }) => this.turnInQuest(quest)),
    );
    // A page that navigates away destroys the game; either event can come first.
    this.events.once("shutdown", cleanup);
    this.events.once("destroy", cleanup);
  }

  /** The player chose New game or Continue on the title screen. */
  private async beginGame(mode: StartMode) {
    if (this.started || this.starting || this.busy) return;
    this.starting = true;
    const saved = mode === "continue" ? (this.saves?.load() ?? null) : null;
    const rules = this.startRules(saved?.state);
    if (mode === "new") this.saves?.clear();

    const target = savedMap(saved, rules, this.rt.maps.map((entry) => entry.id));
    if (target !== this.mapId) {
      // The world behind the title screen is another map: swap it out of sight.
      this.cameras.main.fadeOut(0);
      this.busy = true;
      await this.loadMap(target);
      this.buildMap(target);
      this.busy = false;
      this.cameras.main.fadeIn(this.rt.game.feedback.warpFadeMs);
    }
    const start = startFrom(saved, { map: this.mapId, spawn: this.contract.spawn }, rules);
    this.playedMs = start.playedMs;
    // The state first: what was used up decides which objects and enemies the map starts with.
    this.restoreState(start.state);
    this.placeHero(start.position, start.hp);
    this.settle();
    this.started = true;
    this.starting = false;
    this.autosaver?.start();
    // The save exists from the first moment, so Continue works even if the page is closed at once.
    this.autosaver?.request("map");
    this.announceMap();
    if (this.store) this.award(this.store.get());
  }

  /** How a game starts, with the health that comes with the pages in `state`. */
  private startRules(state: GameState | undefined) {
    return { startMap: this.rt.game.startMap, maxHp: this.maxHp(state ?? createState()) };
  }

  private maxHp(state: GameState) {
    return maxHpFor(this.rt.game, pagesIn(state), extraHealth(state, this.rt.items));
  }

  /** The hero is in a map with its state in place: everyone and everything takes its place too. */
  private settle() {
    this.things.destroy();
    this.things.build();
    this.passages = this.things.uses();
    this.fight.reset();
    this.refreshPresence();
  }

  /** Tells the overlays which map this is (the tracker, the achievements), and puts it on the world map. */
  private announceMap() {
    const { name, region, post } = this.contract.info;
    if (!post && this.started) this.apply((state) => (hasFlag(state, beenFlag(this.mapId)) ? state : setFlag(state, beenFlag(this.mapId))));
    this.bus()?.emit("map:enter", { map: this.mapId, ...(name ? { name } : {}), ...(region ? { region } : {}), ...(post ? { post } : {}) });
  }

  /** Puts the hero at `position` with `hp` half hearts, as if he had just arrived. */
  private placeHero(position: { x: number; y: number }, hp: number) {
    const maxHp = this.maxHp(this.store?.get() ?? createState());
    this.body = initialHeroWithHealth({ ...this.rt.hero, maxHp }, hp);
    this.flashLeft = 0;
    this.frozen = 0;
    this.endFound();
    this.fadingOut = false;
    this.pendingTool = null;
    this.hero.body!.reset(position.x, position.y);
    this.hero.clearTint().setTintMode(Phaser.TintModes.MULTIPLY).setAlpha(1).setFlipX(false);
    this.hero.play(`${this.rt.game.hero.character}-idle`);
    this.safeSpot.reset(position);
    this.cameras.main.centerOn(position.x, position.y);
    // A door the hero arrives inside (right where another leads) opens only after he has left it.
    this.zoneTracker.arrive(position, this.zones.filter((zone) => zone.door && this.zoneActive(zone)));
    this.regionTracker.arrive(position, this.contract.regions);
    this.emitHealth();
  }

  /** Replaces the game state (new game, a loaded save, coming back from death) without announcing it as pickups. */
  private restoreState(state: GameState) {
    if (!this.store) return;
    this.restoring = true;
    try {
      this.store.set(state);
    } finally {
      this.restoring = false;
    }
    this.lastState = state;
    this.emitState(state);
  }

  private emitState(state: GameState) {
    this.bus()?.emit("game:state", { state, slots: inventorySlots(state, this.rt.items) });
  }

  /** The state changed (a dialogue effect, a pickup): tell the overlays, toast what was gained or unlocked, and ask for a save. */
  private onStateChange(state: GameState) {
    if (this.restoring) return;
    const before = this.lastState ?? state;
    this.lastState = state;
    this.emitState(state);
    const events = this.bus();
    const changes = diffStates(before, state, this.rt.items, { catalog: this.rt.quests, conditions: this.rt.conditions });
    for (const gain of changes.gained) if (!this.rt.items[gain.item]?.quiet) events?.emit("toast", { kind: "item", name: gain.name, icon: gain.icon, count: gain.count });
    for (const title of changes.quests.started) events?.emit("toast", { kind: "quest", status: "started", title });
    for (const text of changes.quests.goals) events?.emit("toast", { kind: "goal", text });
    for (const title of changes.quests.done) events?.emit("toast", { kind: "quest", status: "done", title });
    for (const post of changes.unlocked) events?.emit("toast", { kind: "post", post });
    // On any change: a page adds hearts, and so does something in the bag (a spare heart).
    if (this.started) this.grow(state);
    if (changes.quests.started.length > 0 || changes.quests.done.length > 0) this.autosaver?.request("quest");
    if (inventoryChanged(before, state)) this.autosaver?.request("item");
    if (changes.unlocked.length > 0) this.autosaver?.request("post");
    // A solved puzzle and a won fight are flags: dying later must not undo them.
    if (before.world !== state.world || before.flags !== state.flags) this.autosaver?.request("object");
    if (this.started) this.refreshPresence();
    if (this.started) this.award(state);
  }

  /** The achievements this change earned, for good (a post published later does not take one away). */
  private award(state: GameState) {
    const earned = newlyEarned(this.rt.achievements, state, this.conditionContext());
    if (earned.length === 0) return;
    this.store?.set(earned.reduce((now, { id }) => setFlag(now, achievementFlag(id)), state));
    this.sfx("achievement");
    for (const { name, icon } of earned) this.bus()?.emit("toast", { kind: "achievement", name, icon });
  }

  /** A post was read to its end: counted once. */
  private readPost(post: string) {
    this.apply((state) => (hasFlag(state, readFlag(post)) ? state : addCounter(setFlag(state, readFlag(post)), "stat.read", 1)));
  }

  /** More pages, or something that adds a heart in the bag: more hearts. */
  private grow(state: GameState) {
    const max = this.maxHp(state);
    if (max <= this.body.health.max) return;
    this.body = growHero(this.body, max);
    this.emitHealth();
    this.bus()?.emit("toast", { kind: "heart" });
  }

  /** Shows the hint for what the hero stands next to (or hides it). It is sent again when a gamepad appears, to name its button. */
  private setPrompt(label: string | null) {
    const gamepad = Boolean(navigator.getGamepads?.()[0]);
    const key = label === null ? null : `${label}:${gamepad}`;
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.bus()?.emit("prompt", label === null ? null : { label, gamepad });
  }

  private emitHealth() {
    this.bus()?.emit("hud", { hp: this.body.health.hp, maxHp: this.body.health.max });
  }

  // ---------------------------------------------------------------------------------------------
  // Maps: loaded by id when they are needed, built from the Tiled data, torn down when left.
  // ---------------------------------------------------------------------------------------------

  /** Loads the map `id` and the tileset images it uses that are not loaded yet. */
  private loadMap(id: string): Promise<void> {
    return new Promise((resolve) => {
      const loadImages = () => {
        const raw = this.cache.tilemap.get(id).data as TiledMap;
        for (const tileset of raw.tilesets as Tileset[]) {
          if (!this.textures.exists(tileset.image)) this.load.image(tileset.image, `${GAME_BASE}/${tileset.image}`);
        }
        if (this.load.list.size === 0) return resolve();
        this.load.once("complete", () => resolve());
        this.load.start();
      };
      if (this.cache.tilemap.exists(id)) return loadImages();
      this.load.tilemapTiledJSON(id, `${GAME_BASE}/maps/${id}.json`);
      this.load.once("complete", loadImages);
      this.load.start();
    });
  }

  /** Takes down everything the current map made, so the next one starts clean. */
  private teardownMap() {
    for (const undo of this.teardowns.splice(0)) undo();
    for (const collider of this.colliders.splice(0)) collider.destroy();
    this.fight.clear();
    this.sky.clear();
    this.things.destroy();
    this.passages = [];
    for (const npc of this.npcs.splice(0)) npc.destroy();
    for (const pickup of this.pickups.splice(0)) pickup.sprite.destroy();
    for (const entry of this.gates.splice(0)) entry.zone.destroy();
    for (const entry of this.digs.splice(0)) entry.hint?.destroy();
    this.gateBodies?.destroy();
    this.gateBodies = undefined;
    this.pendingTool = null;
    this.usables = [];
    // Their images and bodies went with the teardowns and the bodies above.
    this.drawn = [];
    this.zones = [];
    this.standing = [];
    this.enemyBodies?.destroy();
    this.npcBodies?.destroy();
    this.setPrompt(null);
  }

  private buildMap(id: string) {
    this.teardownMap();
    this.mapId = id;
    const map = this.make.tilemap({ key: id });
    this.teardowns.push(() => map.destroy());
    const raw = this.cache.tilemap.get(id).data as TiledMap;
    const tilesets = raw.tilesets as Tileset[];
    this.mapWidth = raw.width;
    this.blocked = collisionGrid(raw as never);
    this.contract = readMapContract(raw, {}, `${id}.tmj`);
    const gids = collidingGids(tilesets as unknown as InlinedTileset[]);
    this.sky.build(raw, tilesets as unknown as InlinedTileset[]);
    // Each tileset takes the texture its image was loaded as: maps that share an image share a texture.
    const images = tilesets.map((tileset) => map.addTilesetImage(tileset.name, tileset.image)!);

    const baseOffset = this.tileBaseOffset(tilesets);
    // The data of every layer that holds standing objects, bottom first (see addStanding).
    const standing: number[][] = [];
    const autoStanding: number[][] = [];
    const flatColliding: Phaser.Tilemaps.TilemapLayer[] = [];
    for (const layerData of map.layers) {
      const rawLayer = raw.layers.find((layer) => layer.name === layerData.name)!;
      const mode = layerSortMode(rawLayer);
      const solid = isCollisionLayer(rawLayer);
      const hasSolidTiles = (rawLayer.data ?? []).some((value) => gids.has(decodeGid(value).gid));
      // Standing layers are not tile layers on screen: each tile becomes an image (see addStanding).
      // One that holds tiles with `collides` still gets a hidden layer, which is what collides.
      if (mode === "stand" && !hasSolidTiles) {
        standing.push(rawLayer.data ?? []);
        continue;
      }
      // The third argument of createLayer would make a GPU layer; the plain layer is what collides.
      const layer = map.createLayer(layerData.name, images, 0, 0) as Phaser.Tilemaps.TilemapLayer | null;
      if (!layer) continue;
      if (solid) {
        // Any tile on a collision layer blocks, whatever its properties say. The layer is not drawn.
        layer.setCollisionByExclusion([-1]);
        layer.setVisible(false);
        flatColliding.push(layer);
        continue;
      }
      if (hasSolidTiles) {
        layer.setCollisionByProperty({ collides: true });
        flatColliding.push(layer);
      }
      if (mode === "stand") {
        standing.push(rawLayer.data ?? []);
        layer.setVisible(false);
        continue;
      }
      if (mode === "auto") {
        // Flat ground stays in the tile layer; the tall objects move out of it into standing images.
        const split = splitAutoLayer({ width: raw.width, height: raw.height, data: rawLayer.data ?? [], baseOffset });
        split.standing.forEach((value, index) => {
          if (value !== 0) layer.removeTileAt(index % raw.width, Math.floor(index / raw.width), true, false);
        });
        autoStanding.push(split.standing);
      }
      layer.setDepth(mode === "above" ? DEPTH.above : DEPTH.below);
      // The overlay layers (clouds) are authored hidden in the map.
      layer.setVisible(layerData.visible !== false);
    }
    this.addStanding(raw, tilesets, { auto: autoStanding, stand: standing }, baseOffset);

    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    for (const layer of flatColliding) this.colliders.push(this.physics.add.collider(this.hero, layer));

    // One collider for the whole group, so enemies can come and go without leaving colliders behind.
    this.enemyBodies = this.physics.add.group();
    for (const layer of flatColliding) this.colliders.push(this.physics.add.collider(this.enemyBodies, layer));
    // Enemies do not stack on top of each other. They pass through the hero: hurting him is the
    // sword's job, and a body that pushes would make rolling past them a puzzle.
    this.colliders.push(this.physics.add.collider(this.enemyBodies, this.enemyBodies));
    // Closed gates block both. Opening one destroys its zone, so one collider each is enough.
    this.gateBodies = this.physics.add.staticGroup();
    this.colliders.push(this.physics.add.collider(this.hero, this.gateBodies), this.physics.add.collider(this.enemyBodies, this.gateBodies));
    // NPCs are solid: the hero and the enemies walk around them.
    this.npcBodies = this.physics.add.group({ immovable: true, allowGravity: false });
    this.buildObjects();
    this.colliders.push(this.physics.add.collider(this.hero, this.npcBodies), this.physics.add.collider(this.enemyBodies, this.npcBodies));

    this.mapPixels = { width: map.widthInPixels, height: map.heightInPixels };
    this.frameMap();
  }

  /** NPCs, signs, chests, pickups, triggers and doors of the map, from its objects. */
  private buildObjects() {
    const { contract } = this;
    const id = this.mapId;

    this.npcs = contract.npcs.map((spawn) => new Npc(this, spawn, this.rt.sheets[spawn.look]));
    this.npcs.forEach((npc, index) => {
      this.npcBodies.add(npc.sprite);
      const spawn = contract.npcs[index];
      this.usables.push({
        key: objectKey(id, spawn.id),
        feet: npc.feet,
        prompt: npc.prompt,
        present: true,
        run: (heroFeet) => {
          npc.faceToward(heroFeet.x);
          this.faceHeroToward(npc.feet.x);
          this.controller?.start(npc.id, spawn.giver ? this.giverDialog(spawn) : npc.dialog);
        },
      });
    });

    for (const marker of contract.markers) {
      this.drawn.push({ image: this.addTileVisual(marker), when: marker.when });
      const effect = marker.effect ? this.sprite(marker.effect, marker.x, marker.y) : null;
      if (!effect) continue;
      this.drawn.push({ image: effect, when: marker.when });
      this.teardowns.push(() => effect.destroy());
    }
    for (const sign of contract.signs) {
      this.drawn.push({ image: this.addTileVisual(sign), when: sign.when });
      this.usables.push({
        key: objectKey(id, sign.id),
        feet: { x: sign.x, y: sign.y },
        prompt: sign.prompt,
        present: true,
        run: () => {
          this.faceHeroToward(sign.x);
          this.controller?.start(sign.name || `sign_${sign.id}`, sign.dialog || this.signDialog(sign));
        },
      });
    }

    for (const chest of contract.chests) {
      const key = objectKey(id, chest.id);
      this.addChestVisual(chest, key);
      this.usables.push({
        key,
        feet: { x: chest.x, y: chest.y },
        prompt: chest.prompt,
        present: true,
        run: () => {
          // Used up first, so a script that closes at once cannot open it twice.
          this.useUp(key);
          this.sfx(chest.item ? "item" : "open");
          if (chest.item) this.take(chest.item, chest.count);
          if (chest.flag) this.controller?.apply([{ type: "set_flag", flag: chest.flag }]);
          if (chest.flag && !chest.item && !chest.script) this.bus()?.emit("toast", { kind: "hint", label: "hint_key", icon: "ui/key.png" });
          if (chest.script) this.controller?.start(chest.name || `chest_${chest.id}`, chest.script);
        },
      });
    }

    // After the chests: refreshPresence reads the usables in this order.
    for (const board of contract.boards) {
      this.drawn.push({ image: this.addTileVisual(board), when: board.when });
      this.usables.push({
        key: objectKey(id, board.id),
        feet: { x: board.x, y: board.y },
        prompt: board.prompt,
        present: true,
        run: () => {
          this.faceHeroToward(board.x);
          this.bus()?.emit("board:open", { place: boardPlace(board.board) });
        },
      });
    }

    for (const pickup of contract.pickups) this.addPickup(pickup, objectKey(id, pickup.id));

    for (const gate of contract.gates) {
      const image = this.addTileVisual(gate);
      const { rect } = gate;
      const zone = this.add.zone(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width, rect.height);
      this.gateBodies!.add(zone);
      this.gates.push({ gate, zone, image, open: false });
    }
    this.gateBodies!.refresh();
    const hint = this.rt.game.effects?.digHint;
    for (const spot of contract.digSpots) {
      const glint = hint ? this.add.sprite(spot.x, spot.y, effectKey("digHint")).setDepth(feetDepth(spot.y)).setVisible(spot.hint) : null;
      if (glint && spot.hint) glint.play(effectKey("digHint"));
      this.digs.push({ spot, key: objectKey(id, spot.id), hint: glint, present: true });
    }

    for (const trigger of contract.triggers) {
      this.zones.push({
        id: trigger.id,
        rect: trigger.rect,
        when: trigger.when,
        key: trigger.once ? objectKey(id, trigger.id) : null,
        run: () => {
          if (trigger.once) this.useUp(objectKey(id, trigger.id));
          this.controller?.start(trigger.name || `trigger_${trigger.id}`, trigger.script);
        },
      });
    }
    for (const door of contract.doors) {
      this.zones.push({ id: door.id, rect: door.rect, when: door.when, key: null, door: true, run: () => void this.warp(door.map, door.target) });
    }
  }

  /**
   * A texture of its own, over the same image, to cut single tiles from (standing tiles, tile objects).
   * It must not be the tileset's texture: Phaser works out a tileset's size from the bounds of every frame
   * on its texture, so frames added there make the next tilemap built from that image read it as smaller
   * (64 columns became 61 and every tile showed another tile's art). The first map is built before any frame
   * exists, so the bug only showed from the second build of a map on.
   */
  private tileFrames(texture: string): string {
    const key = `${texture}#tiles`;
    if (!this.textures.exists(key)) this.textures.addImage(key, this.textures.get(texture).getSourceImage() as HTMLImageElement);
    return key;
  }

  /** What a sign with a text of its own says, as a dialogue of one line. */
  private signDialog(sign: SignObject): string {
    const id = `sign.${this.mapId}.${sign.id}`;
    const text = sign.text ?? { en: "", "pt-br": "" };
    this.generated.set(id, { id, speaker: { en: "", "pt-br": "" }, start: "say", nodes: { say: { type: "say", text, next: "end", ...(sign.code ? { code: true } : {}) }, end: { type: "end" } } });
    return id;
  }

  /** A tile object is drawn as its tile, standing on its bottom edge. */
  private addTileVisual(object: { tile?: { gid: number }; x: number; y: number }, keep = true) {
    if (!object.tile) return null;
    const { gid } = decodeGid(object.tile.gid);
    const tilesets = (this.cache.tilemap.get(this.mapId).data as TiledMap).tilesets as Tileset[];
    const frame = tileFrame(tilesets, gid);
    if (!frame) return null;
    const key = this.tileFrames(frame.texture);
    const texture = this.textures.get(key);
    if (!texture.has(String(gid))) texture.add(String(gid), 0, frame.x, frame.y, frame.size, frame.size);
    const image = this.add.image(object.x, object.y, key, String(gid)).setOrigin(0.5, 1).setDepth(feetDepth(object.y));
    if (keep) this.teardowns.push(() => image.destroy());
    return image;
  }

  /** A chest is drawn shut, and open once it was opened: the tile after its own in the tileset. */
  private addChestVisual(chest: ChestObject, key: string) {
    const { tile, when } = chest;
    if (!tile) return;
    const conditional = Object.keys(when).length > 0;
    // One that is not always there cannot be part of the map's collision, so it blocks on its own.
    const solid = conditional ? this.solid({ x: chest.x - tile.width / 2, y: chest.y - tile.height, width: tile.width, height: tile.height }) : undefined;
    this.drawn.push({ image: this.addTileVisual(chest), when, used: { key, is: false }, solid });
    this.drawn.push({ image: this.addTileVisual({ ...chest, tile: { ...tile, gid: tile.gid + 1 } }), when, used: { key, is: true } });
  }

  private addPickup(pickup: PickupObject, key: string) {
    const sprite = this.add.image(pickup.x, pickup.y, itemIconKey(pickup.item)).setOrigin(0.5, 1).setDepth(feetDepth(pickup.y));
    this.pickups.push({ key, feet: { x: pickup.x, y: pickup.y }, item: pickup.item, count: pickup.count, script: pickup.script, when: pickup.when, sprite, present: true });
  }

  /** What an enemy left: an item on the ground, not saved, gone when the map is left. */
  private dropAt(feet: { x: number; y: number }, item: string, count: number) {
    const sprite = this.add.image(feet.x, feet.y, itemIconKey(item)).setOrigin(0.5, 1).setDepth(feetDepth(feet.y));
    this.pickups.push({ key: null, feet, item, count, when: {}, sprite, present: true });
  }

  /** Marks a map object as used up: it is saved by the Tiled object id (see objectKey in state.ts). */
  private useUp(key: string) {
    if (!this.store) return;
    this.store.set(markUsed(this.store.get(), key));
  }

  /**
   * The conversation of a giver, built now from what it offers this save (quests/dialog.ts): its quests as a
   * question, or its idle lines when it has nothing. Returns the id to run. A dialogue file named by the Npc
   * is its idle lines; with none, the template's are used.
   */
  private giverDialog(spawn: NpcSpawn): string {
    const { world, questDialog } = this.rt;
    const state = this.store?.get();
    // A game with no quest template has no conversation to build: the Npc's own dialogue is all it has.
    if (!questDialog || !state) return spawn.dialog;
    const place = giverPlace(spawn.npc);
    const offers = world
      .offered(place, state)
      .flatMap((id) => (Object.hasOwn(world.catalog, id) ? [{ quest: world.catalog[id], crier: spawn.crier === true }] : []));
    const idle = spawn.dialog ? ((this.cache.json.get(`dialog:${spawn.dialog}`) as Dialog | undefined) ?? null) : null;
    const dialog = buildGiverDialog(questDialog, { id: `giver.${spawn.npc}`, idle, offers, ...(idle?.speaker ? { speaker: idle.speaker } : {}) }, place);
    this.generated.set(dialog.id, dialog);
    return dialog.id;
  }

  /** A quest accepted at a notice board: it starts, and remembers the board it came from. */
  private acceptQuest(quest: string, place: string) {
    const state = this.store?.get();
    if (!state || this.rt.world.progress(quest, state)?.status !== "offered") return;
    this.controller?.apply(acceptEffects(quest, place));
  }

  /** A quest handed in at a notice board: it completes if its goals hold, and its reward comes once. */
  private turnInQuest(quest: string) {
    const state = this.store?.get();
    if (!state || !canTurnIn(this.rt.world.progress(quest, state))) return;
    this.controller?.apply(turnInEffects(quest));
  }

  private conditionContext() {
    return { conditions: this.rt.conditions };
  }

  /** Shows and hides objects as their conditions, and what was used up, change. */
  private refreshPresence() {
    const state = this.store?.get();
    if (!state) return;
    const ctx = this.conditionContext();
    this.npcs.forEach((npc, index) => {
      const present = isPresent(this.contract.npcs[index].when, state, ctx);
      npc.setPresent(present);
      this.usables[index].present = present;
    });
    // Signs, chests and boards come after the NPCs in `usables`, in that order.
    [...this.contract.signs, ...this.contract.chests, ...this.contract.boards].forEach((object, index) => {
      const usable = this.usables[this.npcs.length + index];
      usable.present = isPresent(object.when, state, ctx) && !isUsed(state, usable.key);
    });
    for (const { image, when, used, solid } of this.drawn) {
      const there = isPresent(when, state, ctx);
      image?.setVisible(there && (!used || isUsed(state, used.key) === used.is));
      solid?.set(there);
    }
    for (const entry of this.gates) {
      if (isGateOpen(state, this.mapId, entry.gate)) this.setGateOpen(entry, false);
      else if (!entry.open) {
        const present = isPresent(entry.gate.when, state, ctx);
        if (entry.zone.body) (entry.zone.body as Phaser.Physics.Arcade.StaticBody).enable = present;
        entry.image?.setVisible(present);
      }
    }
    for (const dig of this.digs) {
      dig.present = isPresent(dig.spot.when, state, ctx) && !isUsed(state, dig.key);
      dig.hint?.setVisible(dig.present && dig.spot.hint);
    }
    this.things.refresh();
    for (const pickup of this.pickups) {
      const present = isPresent(pickup.when, state, ctx) && !(pickup.key !== null && isUsed(state, pickup.key));
      pickup.present = present;
      pickup.sprite.setVisible(present);
    }
  }

  /** A gate stops blocking: its zone goes, and its tile fades out in a puff (not when it is only being restored from a save). */
  private setGateOpen(entry: GateEntry, effect: boolean) {
    if (entry.open) return;
    entry.open = true;
    entry.zone.destroy();
    const { image } = entry;
    if (!image) return;
    if (!effect) return void image.destroy();
    this.sfx("open");
    this.effect("gateOpen", entry.gate.x, entry.gate.y);
    this.tweens.add({ targets: image, alpha: 0, duration: 260, onComplete: () => image.destroy() });
  }

  // -- What the parts of the world ask of the scene (world.ts) --------------------------------------------------

  /** The scene itself, under a name Phaser does not use. */
  readonly stage = this;

  get heroAlive() {
    return this.body.mode !== "dead";
  }

  get dark() {
    return this.sky.dark;
  }

  get feet() {
    return { x: this.hero.x, y: this.hero.y };
  }

  get heroHurtRect(): Rect {
    return hurtRect(this.feet, this.rt.hero.hurtbox);
  }

  state(): GameState {
    return this.store?.get() ?? createState();
  }

  apply(change: (state: GameState) => GameState) {
    this.store?.set(change(this.store.get()));
  }

  /** The part of the hero that bumps into things. */
  private heroBox(): AreaRect {
    const { x, y, width, height } = this.hero.body as Phaser.Physics.Arcade.Body;
    return { x, y, width, height };
  }

  walled({ x, y }: { x: number; y: number }) {
    const col = Math.floor(x / TILE);
    const row = Math.floor(y / TILE);
    return col < 0 || row < 0 || col >= this.mapWidth || this.blocked[row * this.mapWidth + col] !== false;
  }

  /** Everything that stops a walk now, as a test for cells: the map, and whatever stands on it (shut barriers, boxes, barrels, people). */
  solids(): (cell: { x: number; y: number }) => boolean {
    const taken = new Set<number>();
    for (const group of [this.gateBodies, this.npcBodies]) {
      for (const child of group?.getChildren() ?? []) {
        const body = child.body as Phaser.Physics.Arcade.StaticBody | null;
        if (!body?.enable) continue;
        for (let y = Math.floor(body.y / TILE); y * TILE < body.y + body.height; y++) for (let x = Math.floor(body.x / TILE); x * TILE < body.x + body.width; x++) taken.add(y * this.mapWidth + x);
      }
    }
    return ({ x, y }) => x < 0 || y < 0 || x >= this.mapWidth || this.blocked[y * this.mapWidth + x] !== false || taken.has(y * this.mapWidth + x);
  }

  solid(rect: AreaRect): Solid {
    const zone = this.add.zone(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width, rect.height);
    this.gateBodies!.add(zone);
    const body = zone.body as Phaser.Physics.Arcade.StaticBody;
    body.updateFromGameObject();
    return {
      set: (on) => void (body.enable = on),
      move: (to) => {
        zone.setPosition(to.x + to.width / 2, to.y + to.height / 2);
        body.updateFromGameObject();
      },
      destroy: () => zone.destroy(),
    };
  }

  tileImage(object: { tile?: TileVisual; x: number; y: number }) {
    return this.addTileVisual(object, false);
  }

  effect(slot: EffectSlot, x: number, y: number, options: EffectOptions = {}) {
    if (!this.rt.game.effects?.[slot]) return;
    const { over = 1, angle = 0, origin = { x: 0.5, y: 1 } } = options;
    const sprite = this.add.sprite(x, y, effectKey(slot)).setOrigin(origin.x, origin.y).setDepth(feetDepth(y) + over).setAngle(angle);
    sprite.once("animationcomplete", () => sprite.destroy());
    sprite.play(effectKey(slot));
    this.teardowns.push(() => sprite.destroy());
  }

  sprite(slot: EffectSlot, x: number, y: number) {
    if (!this.rt.game.effects?.[slot]) return null;
    const sprite = this.add.sprite(x, y, effectKey(slot)).setOrigin(0.5, 1).setDepth(feetDepth(y));
    if (LOOPING_EFFECTS.includes(slot)) sprite.play(effectKey(slot));
    this.sky.watch(sprite);
    return sprite;
  }

  sfx(name: SoundName, pitch?: number) {
    this.bus()?.emit("sfx", { name, ...(pitch ? { pitch } : {}) });
  }

  /** Counts something for the achievements: "stat.<name>". */
  count(name: string, amount = 1) {
    this.apply((state) => addCounter(state, `stat.${name}`, amount));
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]) {
    this.bus()?.emit(event, payload);
  }

  shake({ ms, intensity }: Shake) {
    this.cameras.main.shake(ms, intensity);
  }

  freeze(ms: number) {
    if (ms <= this.frozen) return;
    if (this.frozen <= 0) this.setStill(true);
    this.frozen = ms;
  }

  /** Stops (and starts again) everything that moves, for the instant a blow lands. */
  private setStill(still: boolean) {
    if (this.overlayOpen) return;
    if (still) this.physics.world.pause();
    else this.physics.world.resume();
    for (const { anims } of [this.hero, ...this.fight.enemies.map((enemy) => enemy.sprite)]) if (still) anims.pause();
    else anims.resume();
  }

  run(source: string, script: string) {
    this.controller?.start(source, script);
  }

  drop(feet: { x: number; y: number }, item: string, count: number) {
    this.dropAt(feet, item, count);
  }

  /** Gives the hero an item: into the bag, or used at once when it is that kind. */
  private take(item: string, count: number) {
    const known = this.rt.items[item];
    if (!known?.instant) return this.controller?.apply([{ type: "give_item", item, count }]);
    this.body = healHero(this.body, (known.heal ?? 0) * count);
    this.emitHealth();
  }

  /** The player used something from the bag: food is eaten, one at a time, unless he is not hungry. */
  private useItem(item: string) {
    const known = this.rt.items[item];
    const state = this.store?.get();
    if (!state || !known?.heal || itemCount(state, item) === 0 || this.body.mode === "dead" || this.body.health.hp >= this.body.health.max) return;
    this.controller?.apply([
      { type: "take_item", item, count: 1 },
      { type: "heal", amount: known.heal },
    ]);
    this.sfx("heart");
  }

  /** A lost page: the hero holds it up for a moment, and then it opens. */
  takePage(post: string) {
    if (this.found || !this.heroAlive) return;
    this.sfx("page");
    this.hero.setVelocity(0, 0);
    this.hero.play(`${this.rt.game.hero.character}-idle`);
    this.found = { left: PAGE_MS, post, sprite: this.sprite("page", this.hero.x, this.hero.y - 22)?.setDepth(DEPTH.above - 1) ?? null };
    // Safe from here on, whatever happens to the browser: the page is his.
    this.controller?.apply([{ type: "unlock_post", post }]);
  }

  private endFound() {
    this.found?.sprite?.destroy();
    this.found = null;
  }

  /** Into the place of a post: its quest begins on the way in. */
  enterPlace(post: string) {
    const place = placeOfPost(this.rt.places, post);
    if (!place || this.busy) return;
    const quest = questIdForPost(post);
    const state = this.store?.get();
    if (state && this.rt.world.progress(quest, state)?.status === "offered") this.controller?.apply([{ type: "start_quest", quest }]);
    this.cameFrom = this.contract.info.post ? this.cameFrom : { map: this.mapId, at: this.feet };
    void this.warp(place.map, ARRIVAL);
  }

  leavePlace() {
    const back = this.cameFrom;
    this.cameFrom = null;
    if (back) return void this.warp(back.map, back.at);
    const exit: Exit = exitOf(this.rt.places, this.contract.info.region ?? "") ?? { map: this.rt.game.startMap, target: "" };
    void this.warp(exit.map, exit.target);
  }

  /** What the tool in the hero's hands can act on now: the gates still shut and the spots still buried. */
  private toolTargets(): ToolTarget[] {
    const gates = this.gates.filter((entry) => !entry.open && entry.zone.active).map((entry) => ({ kind: "gate" as const, id: entry.gate.id, tool: entry.gate.tool, rect: entry.gate.rect }));
    const digs = this.digs.filter((entry) => entry.present).map((entry) => ({ kind: "dig" as const, id: entry.spot.id, tool: entry.spot.tool, rect: digRect(entry.spot) }));
    return [...gates, ...digs];
  }

  /**
   * The use-tool key: swing the tool the target needs (or the default one at the air), or, with a target
   * and no tool of its kind, run the gate's `blocked` script. Returns the swing to play, if any.
   */
  private useTool(heroFeet: { x: number; y: number }): { anim: string; ms: number } | undefined {
    const state = this.store?.get();
    if (!state) return undefined;
    const rules = toolRules(this.rt.game);
    const plan = planToolUse(heroFeet, this.body.facing, rules.reach, this.toolTargets(), state, this.rt.items, rules.order);
    if (!plan) return undefined;
    if (!plan.item) {
      const gate = plan.target?.kind === "gate" ? this.gates.find((entry) => entry.gate.id === plan.target!.id)?.gate : undefined;
      if (gate?.blocked) this.controller?.start(gate.name || `gate_${gate.id}`, gate.blocked);
      return undefined;
    }
    const anim = plan.item.useAnim!;
    const clip = this.rt.sheets[this.rt.game.hero.character].anims[anim];
    this.pendingTool = plan.target ?? null;
    return { anim, ms: animMs(clip) };
  }

  /** The tool landed on its target: the gate opens, or the buried thing is dug up. */
  private toolLands(target: ToolTarget) {
    if (target.kind === "gate") {
      const entry = this.gates.find((other) => other.gate.id === target.id);
      if (!entry || entry.open || !this.store) return;
      this.setGateOpen(entry, true);
      this.store.set(openGate(this.store.get(), this.mapId, entry.gate));
      if (entry.gate.script) this.controller?.start(entry.gate.name || `gate_${entry.gate.id}`, entry.gate.script);
      return;
    }
    const dig = this.digs.find((other) => other.spot.id === target.id);
    if (!dig || !dig.present) return;
    const { spot } = dig;
    dig.present = false;
    this.useUp(dig.key);
    this.effect("dig", spot.x, spot.y);
    this.sfx("item");
    if (spot.item) this.take(spot.item, spot.count);
    if (spot.script) this.controller?.start(`dig_${spot.id}`, spot.script);
  }

  private zoneActive(zone: Zone) {
    const state = this.store?.get();
    if (!state) return false;
    return isPresent(zone.when, state, this.conditionContext()) && !(zone.key !== null && isUsed(state, zone.key));
  }

  private faceHeroToward(x: number) {
    this.body = { ...this.body, facing: facingToward(this.body, this.hero.x, x) };
    this.hero.setFlipX(this.body.facing === "left");
  }

  /** A door: fade out, load the other map, put the hero at the object the door names (or at a spot), fade in. */
  private async warp(map: string, target: string | { x: number; y: number }) {
    if (this.busy) return;
    this.busy = true;
    const { warpFadeMs } = this.rt.game.feedback;
    const camera = this.cameras.main;
    this.hero.setVelocity(0, 0);
    camera.fadeOut(warpFadeMs);
    await new Promise<void>((resolve) => this.time.delayedCall(warpFadeMs, () => resolve()));
    const before = this.mapId;
    await this.loadMap(map);
    this.buildMap(map);
    const place = typeof target === "string" ? findPlace(this.contract, target) : target;
    this.placeHero(typeof place === "string" ? this.contract.spawn : place, this.body.health.hp);
    this.settle();
    camera.fadeIn(warpFadeMs);
    this.busy = false;
    if (before !== map) {
      this.announceMap();
      this.autosaver?.request("map");
    }
  }

  /**
   * How many pixels down a tile its art reaches (lib/depth.ts, opaqueBottom), read from the
   * tileset image the first time each tile is asked about.
   */
  private tileBaseOffset(tilesets: Tileset[]): (rawGid: number) => number {
    // Pixel data of each tileset image, read once.
    const pixels = new Map<string, ImageData>();
    const alpha = (texture: string) => {
      let data = pixels.get(texture);
      if (!data) {
        const image = this.textures.get(texture).getSourceImage() as HTMLImageElement;
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(image, 0, 0);
        data = context.getImageData(0, 0, image.width, image.height);
        pixels.set(texture, data);
      }
      return data;
    };
    const offsets = new Map<number, number>();
    return (rawGid) => {
      const { gid } = decodeGid(rawGid);
      let offset = offsets.get(gid);
      if (offset === undefined) {
        const frame = tileFrame(tilesets, gid);
        // A tile the tilesets do not hold is not drawn, so its feet do not matter.
        const data = frame ? alpha(frame.texture) : null;
        offset = frame && data ? opaqueBottom(data.data, data.width, frame) : TILE;
        offsets.set(gid, offset);
      }
      return offset;
    };
  }

  /**
   * Draws the standing layers (`stand`, and the tall objects of `auto` ones) one image per tile, each
   * at the depth of its object's feet (lib/depth.ts decides which). Collision tells feet from the
   * rest for `stand` layers. The objects of `auto` layers are sorted by the end of their own art alone:
   * nobody drew collision for them, and what the collision around them (the sea under a pine at the
   * shore) says nothing about their feet. Each group is bottom first. Animated tiles (Tiled tile
   * animations) get their frame updated every frame, since an image is not a tile layer.
   */
  private addStanding(raw: TiledMap, tilesets: Tileset[], groups: { auto: number[][]; stand: number[][] }, baseOffset: (rawGid: number) => number) {
    const blocked = (col: number, row: number) => this.blocked[row * this.mapWidth + col] === true;
    const sort = (layers: number[][], isBlocked: (col: number, row: number) => boolean) =>
      layers.length === 0 ? [] : sortStandingTiles({ baseOffset, width: raw.width, height: raw.height, layers, blocked: isBlocked });
    // The auto objects come first, so at exactly equal depth they stay under the `stand` tiles.
    const tiles = [...sort(groups.auto, () => false), ...sort(groups.stand, blocked)];
    const animations = tileAnimations(tilesets as unknown as InlinedTileset[]);
    const windows = this.sky.windows(tilesets as unknown as InlinedTileset[]);
    const ensureFrame = (gid: number) => {
      const frame = tileFrame(tilesets, gid);
      if (!frame) return null;
      const texture = this.textures.get(this.tileFrames(frame.texture));
      // One frame per tile id, cut from the tileset image the first time it is used.
      if (!texture.has(String(gid))) texture.add(String(gid), 0, frame.x, frame.y, frame.size, frame.size);
      return frame;
    };

    for (const tile of tiles) {
      const { gid, flips } = decodeGid(tile.raw);
      const frame = ensureFrame(gid);
      if (!frame) continue;
      const { angle, flipX } = imageTransform(flips);
      const image = this.add
        .image(tile.col * TILE + TILE / 2, tile.row * TILE + TILE / 2, this.tileFrames(frame.texture), String(gid))
        .setAngle(angle)
        .setScale(flipX ? -1 : 1, 1)
        .setDepth(tile.depth);
      // Taken down with the map: these are not part of the tilemap, so tearing it down does not remove them.
      this.teardowns.push(() => image.destroy());
      if (windows.has(gid)) this.sky.window(image);
      const animation = animations.get(gid);
      if (animation) {
        for (const step of animation.frames) ensureFrame(step.gid);
        this.standing.push({ image, animation, texture: frame.texture });
      }
    }
  }

  /** The camera bounds for the map on this screen (a small map is centered). */
  private frameMap() {
    const camera = this.cameras.main;
    if (this.mapPixels.width === 0) return;
    const bounds = cameraBounds(this.mapPixels, { width: this.scale.width, height: this.scale.height });
    camera.setBounds(bounds.x, bounds.y, bounds.width, bounds.height);
  }

  update(time: number, rawDelta: number) {
    if (this.busy) return;
    const delta = Math.min(rawDelta, MAX_STEP_MS);
    const { rt } = this;
    // The browser's own Gamepad API: it is polled, so a pad plugged in later just works.
    const pad = readPad<WorldAction>(navigator.getGamepads?.()[0], rt.controls.world, WORLD_DIRECTIONS);
    const touch = this.game.registry.get("touch") as TouchPad | undefined;
    const down = (action: WorldAction) => this.keys[action].some((key) => key.isDown);
    const keyboardMove = keyboardVector({ left: down("move_left"), right: down("move_right"), up: down("move_up"), down: down("move_down") });

    // Read every button every frame, overlay or not: a press is used up when it is seen, so one that
    // happened while an overlay was open (or that closed it) is not waiting when the world resumes.
    const pressed = (action: WorldAction) => this.keys[action].some((key) => Phaser.Input.Keyboard.JustDown(key)) || this.pads[action].pressed(pad.held[action] === true || touch?.isDown(action) === true);
    const wantsRoll = pressed("roll");
    const wantsAttack = pressed("attack");
    const wantsTool = pressed("tool");
    const wantsTalk = pressed("interact");
    const wantsInventory = pressed("inventory");
    const wantsThrow = pressed("throw");
    const holding = down("attack") || pad.held.attack === true || touch?.isDown("attack") === true;

    // The clock runs while the game is played, a conversation included, and stops under a menu.
    if (this.started && !this.externalPause) this.playedMs += delta;
    this.updateStanding(time);
    this.sky.update(time, this.playedMs, this.started);

    const walk = touch && (touch.move.x || touch.move.y) ? touch.move : combineMove(keyboardMove, pad.move);

    // An overlay has the keys. Nothing moves, so there is nothing else to do.
    if (this.overlayOpen) return;
    if (this.frozen > 0) {
      this.frozen -= delta;
      // A press in the middle of a blow is not lost: the hero's own buffer keeps it.
      if (wantsAttack || wantsRoll) this.body = { ...this.body, buffered: wantsRoll ? "roll" : "attack", bufferLeft: rt.hero.bufferMs ?? 0 };
      if (this.frozen > 0) return;
      this.setStill(false);
    }
    if (this.found) return this.updateFound(delta);
    const locked = this.resumeLock > 0;
    if (locked) this.resumeLock -= delta;

    const abilities = abilitiesOf(this.state(), rt.items);
    // The tool key does something only while he is free to act, and only once the game has begun.
    const tool = !locked && this.started && wantsTool && this.body.mode === "free" ? this.useTool({ x: this.hero.x, y: this.hero.y }) : undefined;
    const input = locked
      ? { move: { x: 0, y: 0 }, roll: false, attack: false }
      : { move: walk, roll: wantsRoll, attack: wantsAttack, tool, holding, abilities };
    const rolling = this.body.mode === "roll";
    const step = stepHero(this.body, input, delta, rt.hero);
    this.body = step.state;
    if (step.toolStrike && this.pendingTool) {
      this.toolLands(this.pendingTool);
      this.pendingTool = null;
    }
    if (this.body.mode !== "tool") this.pendingTool = null;

    const character = rt.game.hero.character;
    const slide = this.body.mode === "free" ? cornerNudge(this.heroBox(), step.velocity, (at) => this.walled(at)) : { x: 0, y: 0 };
    this.hero.setVelocity(step.velocity.x + slide.x * rt.hero.walkSpeed, step.velocity.y + slide.y * rt.hero.walkSpeed);
    this.hero.setFlipX(step.state.facing === "left");
    this.hero.setDepth(feetDepth(this.hero.y));
    this.hero.setAlpha(step.visible ? 1 : 0.3);
    // A new swing starts its animation again, even in the middle of the last one.
    const fresh = step.anim === "attack" && this.body.swing !== this.lastSwing;
    this.hero.play(`${character}-${step.anim === "tool" ? step.toolAnim : step.anim}`, !fresh);
    this.hero.anims.timeScale = step.attackSpeed ?? 1;
    if (fresh) this.startSwing(step);
    if (!rolling && this.body.mode === "roll") this.sfx("roll");
    this.updateCharge(step.charged ?? 0);
    this.updateHeroFlash(delta);

    const heroFeet = { x: this.hero.x, y: this.hero.y };
    this.trackSafeSpot(heroFeet);
    if (this.started) this.announceRegion(heroFeet);
    if (step.strike) this.swordHits(step, heroFeet);
    this.throwLeft = Math.max(0, this.throwLeft - delta);
    if (wantsThrow && !locked && rt.hero.throw && abilities.has("throw") && this.throwLeft === 0 && this.body.mode === "free") {
      this.throwLeft = rt.hero.throw.cooldownMs;
      this.sfx("shot", 1.4);
      this.fight.throwAt(heroFeet, input.move.x || input.move.y ? this.body.aim : { x: this.body.facing === "right" ? 1 : -1, y: 0 }, rt.hero.throw);
    }

    const heroAlive = this.body.mode !== "dead";
    this.fight.update(delta, heroAlive ? heroFeet : null);
    this.things.update(delta, { feet: heroAlive ? heroFeet : null, move: input.move, free: this.body.mode === "free" && !locked, fight: this.fight.fight });

    this.handleDeath(step.respawn);
    if (this.busy) return;
    if (heroAlive && !locked) this.updateWalkOvers(heroFeet);
    if (!locked && !this.busy) this.updateTalking(heroFeet, wantsTalk, wantsInventory);
    if (this.showBoxes) this.drawBoxes(heroFeet);
    else this.boxes?.clear();
  }

  /** Shows the name of a Region when the hero walks into it. */
  private announceRegion(heroFeet: { x: number; y: number }) {
    const entered = this.regionTracker.update(heroFeet, this.contract.regions);
    if (entered) this.bus()?.emit("toast", { kind: "place", name: entered.title });
  }

  /** The frame of every animated standing tile, from the clock. */
  private updateStanding(time: number) {
    for (const { image, animation } of this.standing) image.setFrame(String(frameAt(animation, time)));
  }

  /** Walking over pickups and into triggers and doors. */
  private updateWalkOvers(heroFeet: { x: number; y: number }) {
    const range = this.rt.game.interaction.pickupRange;
    for (const pickup of [...this.pickups]) {
      if (!pickup.present || Math.hypot(pickup.feet.x - heroFeet.x, pickup.feet.y - heroFeet.y) > range) continue;
      pickup.present = false;
      this.sfx(this.rt.items[pickup.item]?.instant ? "heart" : pickup.key ? "item" : "coin");
      if (pickup.key) this.useUp(pickup.key);
      else {
        pickup.sprite.destroy();
        this.pickups = this.pickups.filter((other) => other !== pickup);
      }
      this.take(pickup.item, pickup.count);
      if (pickup.script) this.controller?.start(`pickup_${pickup.item}`, pickup.script);
    }
    const active = this.zones.filter((zone) => this.zoneActive(zone));
    for (const id of this.zoneTracker.update(heroFeet, active)) active.find((zone) => zone.id === id)?.run();
  }

  /**
   * Remembers where the hero stood while it was safe to be loaded there: not in a wall, not on an enemy,
   * and not in the middle of a roll or a hit. A save is made at this spot, not wherever he is now. A room
   * whose fight is still to be won is never one, so nobody is loaded into it with the gates shut behind them.
   */
  private trackSafeSpot(feet: { x: number; y: number }) {
    const safe =
      this.body.mode === "free" &&
      isSafeSpot(feet, {
        traps: this.contract.arenas.filter((zone) => !hasFlag(this.state(), arenaFlag(this.mapId, zone.name))).map((zone) => zone.rect),
        blocked: (at) => this.walled(at),
        enemies: this.fight.enemies.filter((enemy) => enemy.alive).map((enemy) => enemy.feet),
      });
    this.safeSpot.update(feet, safe);
  }

  /** The prompt over whatever the hero stands next to, and what the interact and inventory buttons do. */
  private updateTalking(heroFeet: { x: number; y: number }, wantsTalk: boolean, wantsInventory: boolean) {
    const ready = this.body.mode === "free";
    const target = ready ? nearestTalkable(heroFeet, [...this.usables, ...this.passages].filter((usable) => usable.present), this.rt.game.interaction.talkRange) : null;
    this.setPrompt(target?.prompt ?? null);

    if (wantsTalk && target) target.run(heroFeet);
    else if (wantsInventory && this.body.mode !== "dead") this.controller?.openInventory();
  }

  /** A page held over the hero's head, until it opens. */
  private updateFound(delta: number) {
    const { found } = this;
    if (!found) return;
    found.left -= delta;
    this.hero.setVelocity(0, 0);
    if (found.left > 0) return;
    this.endFound();
    this.controller?.apply([{ type: "open_book", post: found.post }]);
  }

  /** A swing, a dash strike or a spin begins: its sound, and the ring of the spin. */
  private startSwing({ state }: HeroStep) {
    this.lastSwing = state.swing;
    if (state.move === "spin") {
      this.sfx("spin");
      this.effect("spin", this.hero.x, this.hero.y - 6, { origin: { x: 0.5, y: 0.5 }, over: 12 });
    } else this.sfx("swing", 1 + state.combo * 0.12);
  }

  /** What gathers round the hero while he charges the spin. */
  private updateCharge(charged: number) {
    if (charged <= 0) {
      this.chargeGlow?.destroy();
      this.chargeGlow = null;
      return;
    }
    if (!this.chargeGlow) {
      this.chargeGlow = this.sprite("charge", this.hero.x, this.hero.y);
      this.chargeGlow?.setOrigin(0.5, 0.5);
      this.sfx("charge");
    }
    this.chargeGlow?.setPosition(this.hero.x, this.hero.y - 9).setDepth(feetDepth(this.hero.y) + 1).setAlpha(0.4 + charged * 0.6).setTint(charged >= 1 ? 0xffffff : 0xfee761);
  }

  /** The sword is out: enemies, what flies and what breaks are hit, once per swing. */
  private swordHits(step: HeroStep, heroFeet: { x: number; y: number }) {
    const { hero } = this.rt;
    const hit: HeroHit = step.hit ?? comboOf(hero)[0];
    const box = attackRect(heroFeet, this.body.facing, hero.attack.reach);
    this.fight.strike(box, hit, heroFeet, this.body.facing, this.body.swing);
    this.things.strike((rect) => (hit.radius ? Math.hypot(rect.x + rect.width / 2 - heroFeet.x, rect.y + rect.height / 2 - heroFeet.y) <= hit.radius + rect.width / 2 : rectsOverlap(box, rect)));
  }

  /** Something hit the hero. False when he rolled through it or was hit a moment ago. */
  hurt(damage: number, from: { x: number; y: number }, knockback: number): boolean {
    const hit = hurtHero(this.body, damage, from, this.feet, knockback, this.rt.hero);
    if (!hit.applied) return false;
    const { feedback } = this.rt.game;
    this.body = hit.state;
    this.flashLeft = feedback.flashMs;
    this.hero.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.shake(feedback.heroHitShake);
    this.sfx("hurt");
    this.freeze(70);
    this.fight.heroHit();
    if (hit.dead) this.count("fell");
    this.emitHealth();
    return true;
  }

  private updateHeroFlash(delta: number) {
    if (this.flashLeft <= 0) return;
    this.flashLeft -= delta;
    if (this.flashLeft <= 0) this.hero.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
  }

  /** After the death animation the screen fades out and the scene starts again at the spawn. */
  private handleDeath(respawn: boolean) {
    const fade = this.rt.game.feedback.respawnFadeMs;
    if (this.body.mode === "dead" && !this.fadingOut && this.body.deadLeft <= fade) {
      this.fadingOut = true;
      this.cameras.main.fadeOut(fade);
    }
    if (respawn) void this.respawn().catch((error) => console.error(error));
  }

  /**
   * Dying reloads the last save: its map, position, items and flags, with full health (a save made at
   * one heart would just be a death loop). With no save at all the hero starts over at the spawn of the
   * start map. This does not restart the scene: Phaser 4.2.1 draws the tilemap layers of a restarted scene
   * as garbage (the same tile over and over; see tileFrames for the likely cause), so the hero and the
   * enemies are reset in place and only the camera fade comes back. Played time keeps counting, it is not rolled back with the save.
   */
  private async respawn() {
    if (this.busy) return;
    this.busy = true;
    const saved = this.saves?.load() ?? null;
    const rules = this.startRules(saved?.state);
    const target = savedMap(saved, rules, this.rt.maps.map((entry) => entry.id));
    if (target !== this.mapId) {
      await this.loadMap(target);
      this.buildMap(target);
      this.announceMap();
    }
    const start = startFrom(saved, { map: this.mapId, spawn: this.contract.spawn }, rules, true);
    this.restoreState(start.state);
    this.placeHero(start.position, start.hp);
    this.settle();
    this.cameras.main.fadeIn(this.rt.game.feedback.respawnFadeMs);
    this.busy = false;
  }

  private drawBoxes(heroFeet: { x: number; y: number }) {
    const g = this.boxes!;
    g.clear();
    const draw = (rect: Rect, color: number) => g.lineStyle(1, color, 1).strokeRect(rect.x, rect.y, rect.width, rect.height);
    draw(hurtRect(heroFeet, this.rt.hero.hurtbox), 0x00ff00);
    if (this.body.mode === "attack") draw(attackRect(heroFeet, this.body.facing, this.rt.hero.attack.reach), 0xffff00);
    for (const enemy of this.fight.enemies) {
      draw(enemy.hurtRect, 0xff00ff);
      if (enemy.state.mode === "windup" || enemy.state.mode === "attack") draw(enemy.attackRect, 0xff0000);
    }
    for (const zone of this.zones) draw(zone.rect, 0x00ffff);
    this.things.drawBoxes(g);
  }
}

