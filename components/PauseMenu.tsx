"use client";

import { useEffect, useRef, useState } from "react";
import type { Credit } from "@/lib/credits";
import { type MenuEntry, menuView } from "@/lib/menus";
import { type GameState, createState } from "@/lib/state";
import { fill } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import ControlsView from "./ControlsView";
import CreditsView from "./CreditsView";
import { useKeys } from "./ControlsContext";
import MenuList from "./MenuList";
import { LayerProvider, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";
import type { GameStrings } from "@/lib/strings";

type Props = {
  labels: GameStrings;
  lang: Locale;
  /** The items of the pause menu (menus.json). */
  menu: MenuEntry[];
  /** The conditions of the items are checked against this. */
  state?: GameState;
  /** True when a saved game exists, for `{ hasSave }` conditions. */
  hasSave?: boolean;
  /** The controls help, one line per control (helpLines). */
  controlLines: string[];
  /** The credits (content/credits.json). */
  credits: Credit[];
  onResume: () => void;
  onInventory: () => void;
  onJournal: () => void;
  onMap: () => void;
  onAchievements: () => void;
  /** Whether the sound is off, and what turns it on and off. */
  muted: boolean;
  onSound: () => void;
  onSave: () => void;
  /** A run_script item was chosen: the id of the script. */
  onScript: (script: string) => void;
};

/**
 * The pause menu, rendered from menus.json: whatever items it lists, in that order, each doing the action
 * it names. Escape (the cancel and pause keys) or B closes it, and from the controls list they go back to
 * the menu first. The world is frozen by whoever opened it.
 */
export default function PauseMenu({ labels, lang, menu, state, hasSave = false, controlLines, credits, onResume, onInventory, onJournal, onMap, onAchievements, muted, onSound, onSave, onScript }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const [panel, setPanel] = useState<"controls" | "credits" | null>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const back = () => (panel !== null ? setPanel(null) : onResume());
  const live = useRef(back);
  useEffect(() => {
    live.current = back;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(is("cancel", event) || is("pause", event)) || event.repeat || !isTop()) return;
      event.preventDefault();
      live.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);
  // Start opens the menu, so it closes it too.
  useGamepad({ cancel: () => live.current(), pause: onResume }, true, isTop);

  const items = menuView(menu, { state: state ?? createState(), lang, hasSave }, labels as unknown as Record<string, string>);
  const select = (id: string) => {
    const action = items.find((item) => item.id === id)?.action;
    if (!action) return;
    if (action.type === "resume") onResume();
    else if (action.type === "open_inventory") onInventory();
    else if (action.type === "open_journal") onJournal();
    else if (action.type === "open_map") onMap();
    else if (action.type === "open_achievements") onAchievements();
    else if (action.type === "toggle_sound") onSound();
    else if (action.type === "show_controls") setPanel("controls");
    else if (action.type === "show_credits") setPanel("credits");
    else if (action.type === "save_now") onSave();
    else if (action.type === "run_script") onScript(action.script);
  };

  return (
    <LayerProvider value={isTop}>
      <div className="game-ui pointer-events-auto absolute inset-0 grid place-items-center overflow-y-auto bg-neutral/50 p-3">
        <div ref={root} role="dialog" aria-label={labels.pause} tabIndex={-1} className="pixel-box pixel-box-dark w-full max-w-sm outline-none">
          <h2 className="mb-2 text-center text-xl font-bold text-[var(--game-focus)]">{panel === "controls" ? labels.controls_title : panel === "credits" ? labels.credits : labels.pause}</h2>
          {panel === "controls" ? (
            <ControlsView lines={controlLines} title={labels.controls_title} closeLabel={labels.close} onClose={() => setPanel(null)} />
          ) : panel === "credits" ? (
            <CreditsView credits={credits} lang={lang} labels={labels} onClose={() => setPanel(null)} />
          ) : (
            <MenuList label={labels.pause} items={items.map(({ id, label, disabled, href }) => ({ id, label: fill(label, { state: muted ? labels.off : labels.on }), disabled, href }))} onSelect={select} />
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
