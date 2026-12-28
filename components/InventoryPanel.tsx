"use client";

import { GAME_BASE } from "@/lib/base-path";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n";
import type { InventorySlot } from "@/lib/items";
import { localize } from "@/lib/text";
import { useKeys } from "./ControlsContext";
import { LayerProvider, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

export type InventoryLabels = {
  title: string;
  empty: string;
  close: string;
  give: string;
  use: string;
  cancel: string;
  /** Said above the grid in pick mode when the NPC did not add anything. */
  pick_hint: string;
};

type Props = {
  slots: InventorySlot[];
  lang: Locale;
  /** `browse` only looks. `pick` is a request: choosing an item hands it over. */
  mode: "browse" | "pick";
  labels: InventoryLabels;
  /** What the NPC said when asking, shown in pick mode. */
  prompt?: { speaker: string; text: string };
  /** The player gave this item (pick mode). */
  onPick?: (item: string) => void;
  /** The player uses this item (browse mode): something that heals. */
  onUse?: (item: string) => void;
  /** Closed with nothing picked: Escape, I, B, Y or the button. In pick mode that is cancelling. */
  onClose: () => void;
};

export const COLUMNS = 4;

/**
 * The bag: a grid of items with a count, and the description of the one in focus. Arrows or WASD (or
 * the d-pad) move, Enter, Space or A give the focused item in pick mode (or use it, when it is something that
 * can be used), Escape, I, B or Y close. A click
 * focuses an item and a double click (or the Give button) hands it over.
 */
export default function InventoryPanel({ slots, lang, mode, labels, prompt, onPick, onUse, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const gridId = useId();
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const selected = slots[Math.min(index, slots.length - 1)];

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const live = useRef({ slots, index, mode, onPick, onUse, onClose });
  useEffect(() => {
    live.current = { slots, index, mode, onPick, onUse, onClose };
  });

  const move = (dx: number, dy: number) => {
    const { slots: list, index: from } = live.current;
    if (list.length === 0) return;
    const column = from % COLUMNS;
    const row = Math.floor(from / COLUMNS);
    const target = (row + dy) * COLUMNS + Math.min(COLUMNS - 1, Math.max(0, column + dx));
    // Stepping off the end of the last row lands on the last item instead of nowhere.
    if (target >= 0 && target < list.length) setIndex(target);
    else if (dy > 0 && row < Math.floor((list.length - 1) / COLUMNS)) setIndex(list.length - 1);
  };
  const give = (position = live.current.index) => {
    const { slots: list, mode: current, onPick: picked, onUse: used } = live.current;
    const slot = list[position];
    if (!slot) return;
    if (current === "pick") picked?.(slot.id);
    else if (slot.heal) used?.(slot.id);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_left", event)) move(-1, 0);
      else if (is("menu_right", event)) move(1, 0);
      else if (is("menu_up", event)) move(0, -1);
      else if (is("menu_down", event)) move(0, 1);
      else if (is("confirm", event) && !event.repeat) give();
      else if ((is("cancel", event) || is("inventory", event)) && !event.repeat) live.current.onClose();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  useGamepad({
    left: () => move(-1, 0),
    right: () => move(1, 0),
    up: () => move(0, -1),
    down: () => move(0, 1),
    confirm: () => give(),
    cancel: () => live.current.onClose(),
    inventory: () => live.current.onClose(),
  }, true, isTop);

  return (
    <LayerProvider value={isTop}>
      <div
        ref={root}
        role="dialog"
        aria-label={labels.title}
        tabIndex={-1}
        className="pixel-box pixel-box-light pointer-events-auto w-full max-w-2xl text-sm outline-none"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 className="pixel-box pixel-box-compact pixel-box-dark self-start text-base font-bold">{labels.title}</h2>
            {mode === "pick" && (
              <p className="pixel-box pixel-box-compact pixel-box-white">
                {prompt ? <strong>{prompt.speaker}: </strong> : null}
                {prompt?.text ?? labels.pick_hint}
              </p>
            )}

            {slots.length === 0 ? (
              <p className="py-4 text-center text-[var(--game-ink-dim)]">{labels.empty}</p>
            ) : (
              <ul
                role="listbox"
                aria-label={labels.title}
                aria-activedescendant={`${gridId}-${index}`}
                className="grid grid-cols-[repeat(4,4rem)] gap-3 p-2"
              >
                {slots.map((slot, position) => (
                  <li
                    key={slot.id}
                    id={`${gridId}-${position}`}
                    role="option"
                    aria-selected={position === index}
                    onClick={() => setIndex(position)}
                    onDoubleClick={() => give(position)}
                    className="inv-slot flex h-[calc(21px*var(--px,3))] w-[calc(21px*var(--px,3))] cursor-pointer items-center justify-center"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${GAME_BASE}/${slot.icon}`} alt="" className="pixel-icon" />
                    <span className="sr-only">{localize(slot.name, lang)}</span>
                    {slot.count > 1 && (
                      <span aria-label={`×${slot.count}`} className="inv-count">
                        ×{slot.count}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:w-52">
            <div className="pixel-box pixel-box-white min-h-24 flex-1" aria-live="polite">
              {selected && (
                <>
                  <p className="font-bold">
                    {localize(selected.name, lang)}
                    {selected.count > 1 ? ` ×${selected.count}` : ""}
                  </p>
                  <p className="text-[var(--game-ink-dim)]">{localize(selected.description, lang)}</p>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2">
              {mode === "pick" && (
                <button type="button" className="btn btn-sm btn-primary" disabled={slots.length === 0} onClick={() => give()}>
                  {labels.give}
                </button>
              )}
              {mode === "browse" && onUse && selected?.heal !== undefined && (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => give()}>
                  {labels.use}
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={onClose}>
                {mode === "pick" ? labels.cancel : labels.close}
              </button>
            </div>
          </div>
        </div>
      </div>
    </LayerProvider>
  );
}
