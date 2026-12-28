"use client";

import { useEffect, useRef, useState } from "react";
import type { Credit } from "@/lib/credits";
import { type MenuEntry, menuView } from "@/lib/menus";
import { formatPlayTime } from "@/lib/save";
import { createState } from "@/lib/state";
import { fill } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import ConfirmDialog from "./ConfirmDialog";
import { useKeys } from "./ControlsContext";
import ControlsView from "./ControlsView";
import CreditsView from "./CreditsView";
import useGamepad from "./useGamepad";
import MenuList from "./MenuList";
import { LayerProvider, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import type { StartMode } from "@/lib/events";
import type { GameStrings } from "@/lib/strings";

/** What the title screen shows of the save: how long it was played and when it was written (0 when unknown). */
export type SaveSummary = { playedMs: number; savedAt: number };

type Props = {
  labels: GameStrings;
  lang: Locale;
  /** The save there is, or null when there is none. */
  summary: SaveSummary | null;
  /** True when the browser refuses to store anything, so nothing will be saved. */
  storageBlocked: boolean;
  /** The items of the title menu (menus.json). */
  menu: MenuEntry[];
  /** The controls help, one line per control (helpLines). */
  controlLines: string[];
  /** The credits (content/credits.json). */
  credits: Credit[];
  onStart: (mode: StartMode) => void;
  /** Delete the save. Only called after the player confirmed. */
  onReset: () => void;
};

const formatSaved = (savedAt: number, lang: Locale) =>
  new Intl.DateTimeFormat(lang === "pt-br" ? "pt-BR" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(savedAt));

/**
 * The first thing on screen, over a still of the map. The menu is whatever menus.json lists (New game,
 * Continue, Reset save and the way back to the blog, today), its items disabled by their conditions, and
 * the save's time played and date are shown when there is one. Starting over a save, and resetting it, ask first.
 */
export default function TitleScreen({ labels, lang, summary, storageBlocked, menu, controlLines, credits, onStart, onReset }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  useFocusTrap(root, isTop);
  const [confirm, setConfirm] = useState<"new" | "reset" | null>(null);
  const [panel, setPanel] = useState<"controls" | "credits" | null>(null);
  const is = useKeys();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  // Escape (or B) leaves the controls or the credits and goes back to the menu.
  const live = useRef(() => setPanel(null));
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (panel === null || !is("cancel", event) || event.repeat || !isTop()) return;
      event.preventDefault();
      live.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panel, isTop, is]);
  useGamepad({ cancel: () => live.current() }, panel !== null, isTop);

  const played = summary ? formatPlayTime(summary.playedMs) : "";
  const info = summary
    ? summary.savedAt > 0
      ? fill(labels.save_info, { time: played, date: formatSaved(summary.savedAt, lang) })
      : fill(labels.save_info_played, { time: played })
    : labels.no_save;

  const items = menuView(menu, { state: createState(), lang, hasSave: summary !== null }, labels as unknown as Record<string, string>);
  const select = (id: string) => {
    const action = items.find((item) => item.id === id)?.action;
    if (!action) return;
    if (action.type === "continue") onStart("continue");
    else if (action.type === "new_game") {
      if (summary) setConfirm("new");
      else onStart("new");
    } else if (action.type === "reset_save") setConfirm("reset");
    else if (action.type === "show_controls") setPanel("controls");
    else if (action.type === "show_credits") setPanel("credits");
  };
  // The cursor starts on what the player most likely wants: Continue with a save, New game without.
  const initial = items.find((item) => item.action.type === (summary ? "continue" : "new_game"))?.id;

  return (
    <LayerProvider value={isTop}>
      <div className="game-ui pointer-events-auto absolute inset-0 grid place-items-center overflow-y-auto bg-neutral/50 p-3">
        <div ref={root} role="dialog" aria-label={labels.title} aria-describedby="title-save-info" tabIndex={-1} className="pixel-box pixel-box-dark w-full max-w-sm outline-none">
          <h2 className="mb-1 text-center text-xl font-bold text-[var(--game-focus)] sm:text-2xl">{panel === "controls" ? labels.controls_title : panel === "credits" ? labels.credits : labels.title}</h2>
          <p id="title-save-info" className="mb-3 text-center text-sm text-[var(--game-text-dim)]">
            {info}
          </p>
          {panel === "controls" ? (
            <ControlsView lines={controlLines} title={labels.controls_title} closeLabel={labels.close} onClose={() => setPanel(null)} />
          ) : panel === "credits" ? (
            <CreditsView credits={credits} lang={lang} labels={labels} onClose={() => setPanel(null)} />
          ) : (
            <MenuList
              label={labels.title}
              initial={initial}
              items={items.map(({ id, label, disabled, href }) => ({ id, label, disabled, href }))}
              onSelect={select}
            />
          )}
          {storageBlocked && (
            <p role="note" className="mt-3 text-center text-xs text-[var(--game-text-dim)]">
              {labels.no_storage}
            </p>
          )}
        </div>
        {confirm === "new" && (
          <ConfirmDialog
            title={labels.confirm_new_title}
            text={fill(labels.confirm_new_text, { time: played })}
            confirmLabel={labels.confirm_new_yes}
            cancelLabel={labels.cancel}
            onCancel={() => setConfirm(null)}
            onConfirm={() => {
              setConfirm(null);
              onStart("new");
            }}
          />
        )}
        {confirm === "reset" && (
          <ConfirmDialog
            title={labels.confirm_reset_title}
            text={labels.confirm_reset_text}
            confirmLabel={labels.confirm_reset_yes}
            cancelLabel={labels.cancel}
            onCancel={() => setConfirm(null)}
            onConfirm={() => {
              setConfirm(null);
              onReset();
            }}
          />
        )}
      </div>
    </LayerProvider>
  );
}
