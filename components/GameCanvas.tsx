"use client";

import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { helpLines } from "@/lib/controls";
import { type Emitter, type GameEvents, createEmitter } from "@/lib/events";
import { type SaveStore, createSaveStore } from "@/lib/save";
import { type TouchPad, createTouchPad } from "@/lib/touch-pad";
import { watchFit, fitElement } from "@/lib/screen";
import { type UiData, fetchUiData } from "@/lib/ui-data";
import type { Locale } from "@/lib/i18n";
import GnafSplash from "@/components/GnafSplash";
import { useSplashHold } from "@/lib/splash-hold";
import { ControlsContext } from "./ControlsContext";
import useCoarsePointer from "./useCoarsePointer";
import GameOverlays, { type CategoryNames } from "./GameOverlays";
import type { GameStrings } from "@/lib/strings";

type Props = {
  lang: Locale;
  labels: GameStrings;
  /** What the blog calls its categories. Optional in tests. */
  categories?: CategoryNames;
  /** The menus, key bindings and quests. By default they are fetched from /game (tests pass them). */
  data?: UiData;
};

/** How long the controls stay written along the bottom once a game starts (the opening scene included). */
export const HINT_MS = 45000;

const NO_CATEGORIES: CategoryNames = {};

/**
 * Mounts the Phaser game, and the overlays that sit over it. Phaser touches `window` on import, so it
 * is loaded here, after the page is on screen, and destroyed on unmount: changing the [lang] root
 * param remounts this.
 */
export default function GameCanvas({ lang, labels, categories = NO_CATEGORIES, data: given }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  // One bus, one save store and one touch pad, for the life of the component: the game and the overlays share them.
  const [events] = useState<Emitter<GameEvents>>(createEmitter);
  const [saves] = useState<SaveStore>(() => createSaveStore());
  const [touch] = useState<TouchPad>(createTouchPad);
  const [fetched, setFetched] = useState<UiData | null>(null);
  const data = given ?? fetched;
  // "loading" until the world is built (it says so with game:ready), so there is no blank canvas.
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  // The logo stays up a little after the world is built, long enough to read it (but never over an error).
  const splash = useSplashHold(status === "loading") && status !== "error";

  useEffect(() => {
    if (given) return;
    let cancelled = false;
    fetchUiData().then(
      (loaded) => !cancelled && setFetched(loaded),
      () => !cancelled && setStatus("error"),
    );
    return () => {
      cancelled = true;
    };
  }, [given]);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    const off = events.on("game:ready", () => setStatus((now) => (now === "error" ? now : "ready")));

    import("@/lib/phaser/createGame")
      .then(({ createGame }) => {
        if (cancelled || !parent.current) return;
        const game = createGame(parent.current, events, saves, lang, touch);
        destroy = () => game.destroy(true);
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      destroy?.();
      off();
    };
  }, [events, saves, lang, touch]);

  // How big a pixel of the game is on this screen: the overlays draw their art with pixels of the same size.
  const [pixel, setPixel] = useState(3);
  useEffect(() => {
    const element = parent.current;
    if (!element) return;
    const update = () => setPixel(fitElement(element).pixel);
    update();
    return watchFit(element, (fit) => setPixel(fit.pixel));
  }, []);

  // The controls hint along the bottom edge is written from the key bindings, so it cannot disagree with them.
  const hint = useMemo(() => (data ? helpLines(data.controls, labels as unknown as Record<string, string>).join(" · ") : ""), [data, labels]);

  // On a phone there are buttons instead, with their names on them.
  const coarse = useCoarsePointer();
  // It leaves once the game is on its way: the same list is in the pause menu.
  const [taught, setTaught] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = events.on("game:start", () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTaught(true), HINT_MS);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [events]);

  return (
    <div className="contents" style={{ "--px": pixel } as CSSProperties}>
      <div ref={parent} className="absolute inset-0 overflow-hidden [&_canvas]:block [&_canvas]:[image-rendering:pixelated]" />
      {data && (
        <ControlsContext.Provider value={data.controls}>
          <GameOverlays events={events} lang={lang} labels={labels} saves={saves} categories={categories} data={data} touch={touch} ready={status === "ready"} />
        </ControlsContext.Provider>
      )}
      {hint && !taught && !coarse && <p className="pointer-events-none absolute right-3 bottom-3 left-3 hidden text-center text-xs text-white/80 [text-shadow:0_1px_2px_black] md:block">{hint}</p>}
      {/* The splash covers the game until the world is built (and is on the page at build time, so it is there before the JS). */}
      <GnafSplash show={splash} label={status === "loading" ? labels.loading : undefined} />
      {status === "error" && (
        <p role="alert" className="absolute inset-0 grid place-items-center text-sm text-white">
          {labels.error}
        </p>
      )}
    </div>
  );
}
