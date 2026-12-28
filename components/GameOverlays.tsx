"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DialogView } from "@/lib/dialog/engine";
import type { Emitter, GameEvents, Prompt, StartMode } from "@/lib/events";
import { helpLines } from "@/lib/controls";
import type { InventorySlot } from "@/lib/items";
import { spotIn } from "@/lib/atlas";
import { TILE } from "@/lib/config";
import { journalPosts } from "@/lib/journal";
import { trackedQuest } from "@/lib/tracker";
import { boardEntries } from "@/lib/quests/board";
import { buildQuestWorld } from "@/lib/quests/world";
import { type SaveStore, browserStorage } from "@/lib/save";
import { createState } from "@/lib/state";
import { fill, localize } from "@/lib/text";
import { regionPlaces } from "@/lib/places/index";
import { isPostUnlocked } from "@/lib/post-ids";
import type { TouchPad } from "@/lib/touch-pad";
import type { UiData } from "@/lib/ui-data";
import type { Locale } from "@/lib/i18n";
import AchievementsPanel from "./AchievementsPanel";
import BookReader from "./BookReader";
import BossBar from "./BossBar";
import ChoiceList from "./ChoiceList";
import { useKeys } from "./ControlsContext";
import DialogBox from "./DialogBox";
import GoalTracker from "./GoalTracker";
import Hud, { type HudToast } from "./Hud";
import InventoryPanel from "./InventoryPanel";
import Journal from "./Journal";
import MapTitle from "./MapTitle";
import PauseMenu from "./PauseMenu";
import PlacesPanel from "./PlacesPanel";
import QuestBoardPanel from "./QuestBoardPanel";
import TitleScreen, { type SaveSummary } from "./TitleScreen";
import TouchControls from "./TouchControls";
import WorldMap from "./WorldMap";
import { layerCount, useLayerCount } from "./overlayLayer";
import useBlog from "./useBlog";
import useCoarsePointer from "./useCoarsePointer";
import useGamepad from "./useGamepad";
import useSounds from "./useSounds";
import useToasts from "./useToasts";
import type { GameStrings } from "@/lib/strings";

/** What the blog calls each of its categories, in the page's language. */
export type CategoryNames = Readonly<Record<string, string>>;

type Props = {
  events: Emitter<GameEvents>;
  lang: Locale;
  labels: GameStrings;
  saves: SaveStore;
  categories: CategoryNames;
  /** The menus, key bindings, quests and named conditions (content, built to /game). */
  data: UiData;
  /** The on-screen controls write here and the game reads it. Left out (tests), there are none. */
  touch?: TouchPad;
  /**
   * True once the world was built. The overlays may mount after the game said so (their data came later), and
   * the event is not repeated, so GameCanvas, which heard it, tells them again.
   */
  ready?: boolean;
};

type Inventory = { mode: "browse" | "pick"; slots: InventorySlot[]; /** Opened from the pause menu, not by the game. */ local?: boolean };

/** The game before it can be played (the world is loading), at the title screen, or being played. */
type Phase = "booting" | "title" | "playing";

function readSavedSummary(saves: SaveStore): SaveSummary | null {
  const save = saves.load();
  return save ? { playedMs: save.playedMs, savedAt: save.savedAt } : null;
}

/**
 * Everything the game draws over the canvas: the HUD, the dialogue box and the inventory, the title
 * screen, the pause menu, the journal and the book. It only shows what Phaser sends through the event bus
 * and sends back what the player did. While a full-screen overlay is open it tells the game to hold the
 * world still, and Escape closes the top-most overlay first (overlayLayer.tsx).
 */
export default function GameOverlays({ events, lang, labels, saves, categories, data, touch, ready = false }: Props) {
  const is = useKeys();
  const [phase, setPhase] = useState<Phase>(ready ? "title" : "booting");
  const [health, setHealth] = useState<GameEvents["hud"] | null>(null);
  const [game, setGame] = useState<GameEvents["game:state"] | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  // `seq` makes every view a new element, so the same node shown twice (a menu) types again.
  const [dialog, setDialog] = useState<{ view: DialogView; seq: number } | null>(null);
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [heroAt, setHeroAt] = useState<GameEvents["hero:at"] | null>(null);
  /** Where each post was left: the book opens there again. */
  const [bookmarks] = useState(() => new Map<string, number>());
  const [book, setBook] = useState<string | null>(null);
  /** The place key of the notice board that is open (quests/assign.ts boardPlace), or null. */
  const [board, setBoard] = useState<string | null>(null);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  /** The region whose places are listed, or null. */
  const [placesOf, setPlacesOf] = useState<string | null>(null);
  const [boss, setBoss] = useState<GameEvents["boss"]>(null);
  const [scraps, setScraps] = useState<GameEvents["scraps"]>(null);
  const [arrival, setArrival] = useState<{ seq: number; map: GameEvents["map:enter"] } | null>(null);
  /** The arrival whose name was already shown. */
  const [greeted, setGreeted] = useState(0);
  const coarse = useCoarsePointer();
  const sound = useSounds(events, data.sounds);
  // The world may have been built before these overlays mounted (see `ready`): then they start at the title screen.
  const [summary, setSummary] = useState<SaveSummary | null>(() => (ready ? readSavedSummary(saves) : null));
  const { blog, retry } = useBlog(lang);
  const layers = useLayerCount();
  const covered = journalOpen || mapOpen || achievementsOpen || book !== null || board !== null || placesOf !== null;
  const hudHidden = phase !== "playing" || covered;
  const toasts = useToasts(events, hudHidden);

  const words = labels as unknown as Record<string, string>;

  const readSummary = useCallback((): SaveSummary | null => readSavedSummary(saves), [saves]);

  useEffect(() => {
    let seq = 0;
    const show = ({ view }: { view: DialogView }) => setDialog({ view, seq: ++seq });
    const offs = [
      events.on("game:ready", () => {
        setSummary(readSummary());
        setPhase((now) => (now === "booting" ? "title" : now));
      }),
      events.on("hud", setHealth),
      events.on("game:state", setGame),
      events.on("prompt", setPrompt),
      events.on("dialog:open", show),
      events.on("dialog:view", show),
      events.on("dialog:close", () => setDialog(null)),
      events.on("inventory:open", ({ mode, slots }) => setInventory({ mode, slots })),
      events.on("inventory:close", () => setInventory(null)),
      events.on("book:open", ({ post }) => setBook(post)),
      events.on("board:open", ({ place }) => setBoard(place)),
      events.on("places:open", ({ region }) => setPlacesOf(region)),
      events.on("boss", setBoss),
      events.on("scraps", setScraps),
      events.on("hero:at", setHeroAt),
      events.on("map:enter", (map) => setArrival({ map, seq: ++seq })),
    ];
    return () => offs.forEach((off) => off());
  }, [events, readSummary]);

  // The world holds still under any full-screen overlay (a dialogue stops it by itself).
  const paused = phase !== "playing" || pauseOpen || covered;
  useEffect(() => {
    events.emit("game:pause", { paused });
  }, [events, paused]);

  // The pause key opens the pause menu and the journal key the journal (controls.json), when nothing else
  // is open. An overlay that handled the key already marked it (preventDefault), and one that is still
  // open is on the stack, so neither fires twice.
  const idle = phase === "playing" && layers === 0;
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || layerCount() > 0) return;
      if (is("pause", event)) setPauseOpen(true);
      else if (is("journal", event)) setJournalOpen(true);
      else if (is("map", event)) setMapOpen(true);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, is]);
  useGamepad({ pause: () => setPauseOpen(true), journal: () => setJournalOpen(true), map: () => setMapOpen(true) }, idle);

  const start = (mode: StartMode) => {
    events.emit("game:start", { mode });
    setPhase("playing");
  };
  const reset = () => {
    saves.clear();
    setSummary(readSummary());
  };

  const view = dialog?.view;
  const seq = dialog?.seq ?? 0;
  const speaking = view && view.kind !== "end" ? { speaker: localize(view.speaker, lang), text: localize(view.text, lang) } : null;

  const bag = inventory ?? null;
  let content = null;
  if (bag) {
    content = (
      <InventoryPanel
        slots={bag.mode === "browse" ? (game?.slots ?? bag.slots) : bag.slots}
        lang={lang}
        mode={bag.mode}
        labels={{ title: labels.inventory, empty: labels.empty, close: labels.close, give: labels.give, use: labels.use, cancel: labels.cancel, pick_hint: labels.pick_hint }}
        prompt={bag.mode === "pick" ? (speaking ?? undefined) : undefined}
        onPick={(item) => events.emit("dialog:answer", { type: "pick", item })}
        onUse={(item) => events.emit("item:use", { item })}
        onClose={() => (bag.local ? setInventory(null) : events.emit("overlay:close", { overlay: "inventory" }))}
      />
    );
  } else if (view?.kind === "say" && speaking) {
    content = (
      <DialogBox
        key={seq}
        {...speaking}
        code={view.code}
        expression={view.expression}
        label={labels.dialog}
        continueLabel={labels.continue}
        onAdvance={() => events.emit("dialog:answer", { type: "advance" })}
        onClose={() => events.emit("overlay:close", { overlay: "dialog" })}
      />
    );
  } else if (view?.kind === "choice" && speaking) {
    content = (
      <DialogBox
        key={seq}
        {...speaking}
        expression={view.expression}
        label={labels.dialog}
        continueLabel={labels.continue}
        onClose={() => events.emit("overlay:close", { overlay: "dialog" })}
      >
        <ChoiceList
          label={labels.choices}
          options={view.options.map((option) => ({ id: option.index, label: localize(option.text, lang), disabled: !option.enabled }))}
          onChoose={(index) => events.emit("dialog:answer", { type: "choose", index })}
        />
      </DialogBox>
    );
  }

  const index = blog.status === "ready" ? blog.index : null;
  // The quests: the hand-written ones, and one for every post of the blog (until the blog is read, only the former).
  const world = useMemo(
    () => buildQuestWorld({ featured: data.quests, templates: data.templates, items: data.items, slots: data.slots, rules: data.rules, index, lang, conditions: data.conditions }),
    [data, index, lang],
  );
  const hudToasts: HudToast[] = useMemo(
    () =>
      toasts.map(({ id, toast }) => {
        switch (toast.kind) {
          case "item": {
            const item = localize(toast.name, lang);
            return { id, icon: toast.icon, text: toast.count > 1 ? fill(labels.toast_got_many, { item, count: toast.count }) : fill(labels.toast_got, { item }) };
          }
          case "post":
            return { id, text: fill(labels.toast_post, { title: index?.get(toast.post)?.summary.title ?? toast.post }) };
          case "saved":
            return { id, text: labels.toast_saved };
          case "unavailable":
            return { id, text: labels.toast_unavailable };
          case "place":
            return { id, text: localize(toast.name, lang) };
          case "quest":
            return { id, text: fill(toast.status === "started" ? labels.toast_quest_started : labels.toast_quest_done, { title: localize(toast.title, lang) }) };
          case "goal":
            return { id, text: fill(labels.toast_quest_goal, { text: localize(toast.text, lang) }) };
          case "heart":
            return { id, icon: "ui/heart_whole.png", text: labels.toast_heart };
          case "scrap":
            return { id, icon: "ui/letter.png", text: fill(labels.toast_scrap, { text: localize(toast.text, lang) }) };
          case "hint":
            return { id, ...(toast.icon ? { icon: toast.icon } : {}), text: words[toast.label] ?? toast.label };
          case "achievement":
            return { id, icon: toast.icon, text: fill(labels.toast_achievement, { name: localize(toast.name, lang) }) };
        }
      }),
    [toasts, labels, words, lang, index],
  );

  const here = arrival?.map;
  const place = here?.post ? data.places.places.find((entry) => entry.post === here.post) : undefined;
  const mapName = place?.title ?? here?.name;
  const placeEntries = useMemo(() => {
    if (placesOf === null) return [];
    const newest = data.places.places[0]?.post;
    return regionPlaces(data.places, placesOf).map(({ post, title, date, stars }) => ({ post, title: localize(title, lang), date, stars, found: game !== null && isPostUnlocked(game.state, post), newest: post === newest }));
  }, [data.places, placesOf, game, lang]);

  // The next goal: on screen while playing, and on the map.
  const state = game?.state;
  const post = here?.post;
  const tracked = useMemo(() => (state ? trackedQuest(state, world.catalog, { conditions: data.conditions, post, atlas: data.atlas }) : null), [state, world, data, post]);
  const found = useMemo(() => {
    if (book === null || !state || !index) return [];
    const posts = journalPosts(state, index).groups.flatMap((group) => group.posts);
    return posts.sort((a, b) => b.summary.date.localeCompare(a.summary.date) || a.id.localeCompare(b.id)).map(({ id, summary: { title } }) => ({ id, title }));
  }, [book, state, index]);
  /** Where he is on the world map: in the place of a post, that is the way in. */
  const heroSpot = () => {
    if (post) return data.atlas.passages[post.split("/")[0]] ?? data.atlas.passages["*"] ?? null;
    return heroAt ? spotIn(data.atlas, heroAt.map, { x: Math.floor(heroAt.x / TILE), y: Math.floor(heroAt.y / TILE) }) : null;
  };
  const pagesOf = (region: string | undefined) => {
    const places = region ? regionPlaces(data.places, region) : [];
    return places.length > 0 ? { found: places.filter((entry) => state && isPostUnlocked(state, entry.post)).length, all: places.length } : null;
  };

  const closeJournal = () => setJournalOpen(false);
  const controlLines = useMemo(() => helpLines(data.controls, words), [data.controls, words]);

  return (
    <>
      <Hud
        health={health}
        slots={(game?.slots ?? []).filter((slot) => data.items[slot.id]?.stackable !== false)}
        scraps={scraps}
        touch={coarse}
        toasts={hudToasts}
        prompt={content ? null : prompt}
        lang={lang}
        labels={words as Record<string, string> & GameStrings}
        controls={data.controls}
        hidden={hudHidden}
      />
      {!hudHidden && arrival && arrival.seq !== greeted && mapName && (
        <MapTitle key={arrival.seq} title={localize(mapName, lang)} above={place ? localize(data.places.biomes[place.biome] ?? mapName, lang) : undefined} onDone={() => setGreeted(arrival.seq)} />
      )}
      {!hudHidden && !content && tracked && <GoalTracker tracked={tracked} lang={lang} labels={{ goal: labels.goal, ready: labels.quest_ready }} />}
      {!hudHidden && boss && !content && <BossBar name={boss.name ? localize(boss.name, lang) : labels.boss} hp={boss.hp} max={boss.max} label={labels.boss} top={coarse} />}
      {touch && (
        <TouchControls
          pad={touch}
          labels={{ stick: labels.control_move, attack: labels.control_attack, roll: labels.control_roll, interact: labels.control_interact, throw: labels.control_throw, pause: labels.control_pause, inventory: labels.control_inventory }}
          prompt={prompt ? (words[prompt.label] ?? prompt.label) : null}
          canThrow={(game?.slots ?? []).some((slot) => data.items[slot.id]?.ability === "throw")}
          hidden={hudHidden || pauseOpen || content !== null}
          onPause={() => setPauseOpen(true)}
        />
      )}
      <div className="game-ui pointer-events-none absolute inset-x-0 bottom-10 z-[5] flex justify-center px-3">{content}</div>

      {phase === "title" && (
        <TitleScreen
          labels={labels}
          lang={lang}
          summary={summary}
          storageBlocked={browserStorage() === null}
          menu={data.menus.title}
          controlLines={controlLines}
          credits={data.credits}
          onStart={start}
          onReset={reset}
        />
      )}
      {pauseOpen && (
        <PauseMenu
          labels={labels}
          lang={lang}
          menu={data.menus.pause}
          state={game?.state}
          hasSave={summary !== null}
          controlLines={controlLines}
          credits={data.credits}
          onScript={(script) => {
            setPauseOpen(false);
            events.emit("script:run", { script });
          }}
          onResume={() => setPauseOpen(false)}
          onInventory={() => setInventory({ mode: "browse", slots: game?.slots ?? [], local: true })}
          onJournal={() => setJournalOpen(true)}
          onMap={() => setMapOpen(true)}
          onAchievements={() => setAchievementsOpen(true)}
          muted={sound.muted}
          onSound={sound.toggle}
          onSave={() => events.emit("game:save", {})}
        />
      )}
      {journalOpen && (
        <Journal
          labels={labels}
          lang={lang}
          state={game?.state ?? createState()}
          quests={world.catalog}
          conditions={data.conditions}
          blog={blog}
          categoryLabel={(category) => categories[category] ?? category}
          onOpenPost={setBook}
          onRetry={retry}
          onClose={closeJournal}
        />
      )}
      {mapOpen && (
        <WorldMap
          atlas={data.atlas}
          state={game?.state ?? createState()}
          lang={lang}
          here={heroSpot()}
          tracked={tracked}
          pagesOf={pagesOf}
          labels={{ title: labels.map, close: labels.close, here: labels.map_here, unknown: labels.map_unknown, pages: labels.map_pages, empty: labels.map_empty }}
          onClose={() => setMapOpen(false)}
        />
      )}
      {board !== null && (
        <QuestBoardPanel
          labels={labels}
          lang={lang}
          entries={boardEntries(world, board, game?.state ?? createState())}
          pageSize={world.rules.boardPageSize}
          onAccept={(quest) => events.emit("quest:accept", { quest, place: board })}
          onTurnIn={(quest) => events.emit("quest:turnin", { quest })}
          onClose={() => setBoard(null)}
        />
      )}
      {achievementsOpen && (
        <AchievementsPanel
          labels={{ title: labels.achievements, close: labels.close, earned: labels.achievements_earned, hidden_name: labels.achievement_hidden, hidden_description: labels.achievement_hidden_text, progress: labels.achievement_progress }}
          lang={lang}
          achievements={data.achievements}
          state={game?.state ?? createState()}
          onClose={() => setAchievementsOpen(false)}
        />
      )}
      {placesOf !== null && (
        <PlacesPanel
          title={categories[placesOf] ?? labels.places}
          lang={lang}
          pageSize={world.rules.boardPageSize}
          entries={placeEntries}
          labels={{ close: labels.close, empty: labels.places_empty, enter: labels.prompt_enter, found: labels.places_found, new: labels.places_new, found_count: labels.places_count, stars: labels.places_stars, page_of: labels.board_page }}
          onEnter={(post) => {
            setPlacesOf(null);
            events.emit("place:enter", { post });
          }}
          onClose={() => setPlacesOf(null)}
        />
      )}
      {book !== null && <BookReader key={book} postId={book} lang={lang} labels={labels} onClose={() => setBook(null)} found={found} onTurn={setBook} onRead={(post) => events.emit("book:read", { post })} bookmarks={bookmarks} />}
    </>
  );
}
