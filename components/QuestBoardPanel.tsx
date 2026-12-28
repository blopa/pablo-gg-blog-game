"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type BoardEntry, paginate } from "@/lib/quests/board";
import { fill, localize } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import { useKeys } from "./ControlsContext";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";
import type { GameStrings } from "@/lib/strings";

type Props = {
  labels: GameStrings;
  lang: Locale;
  /** The board's open quests, in the order to show them (lib/quests/board.ts). */
  entries: BoardEntry[];
  /** How many fit on a page (game.json quests.boardPageSize). */
  pageSize: number;
  onAccept: (quest: string) => void;
  onTurnIn: (quest: string) => void;
  onClose: () => void;
};

/**
 * A notice board: the quests of its region that no giver holds, a page at a time, however many there are.
 * Up and down move over all of them (the page follows), left and right turn the page, Enter or A accepts the
 * quest under the cursor, or hands it in when its goals are done; Escape or B closes.
 */
export default function QuestBoardPanel({ labels, lang, entries, pageSize, onAccept, onTurnIn, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const listId = useId();
  const [cursor, setCursor] = useState(0);
  // A quest accepted or handed in changes the list under the cursor, so it is kept inside.
  const selected = Math.min(cursor, Math.max(0, entries.length - 1));
  const view = paginate(entries, Math.floor(selected / pageSize), pageSize);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const act = (entry: BoardEntry | undefined) => {
    if (!entry) return;
    if (entry.status === "offered") onAccept(entry.quest.id);
    else if (entry.ready) onTurnIn(entry.quest.id);
  };

  const live = useRef({ entries, selected, pageSize, onClose, act });
  useEffect(() => {
    live.current = { entries, selected, pageSize, onClose, act };
  });
  const move = (by: number) => setCursor(Math.min(live.current.entries.length - 1, Math.max(0, live.current.selected + by)));
  const turn = (by: number) => {
    const { entries: list, selected: at, pageSize: size } = live.current;
    const pages = Math.max(1, Math.ceil(list.length / size));
    const next = Math.min(pages - 1, Math.max(0, Math.floor(at / size) + by));
    setCursor(Math.min(list.length - 1, next * size));
  };
  const confirm = () => live.current.act(live.current.entries[live.current.selected]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_up", event)) move(-1);
      else if (is("menu_down", event)) move(1);
      else if (is("menu_left", event)) turn(-1);
      else if (is("menu_right", event)) turn(1);
      else if (is("confirm", event) && !event.repeat) confirm();
      else if (is("cancel", event) && !event.repeat) live.current.onClose();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  useGamepad({ up: () => move(-1), down: () => move(1), left: () => turn(-1), right: () => turn(1), confirm, cancel: () => live.current.onClose() }, true, isTop);

  return (
    <LayerProvider value={isTop}>
      <div className={`${PANEL_SCREEN} bg-neutral/60 p-3`}>
        <div ref={root} role="dialog" aria-modal="true" aria-label={labels.board_title} tabIndex={-1} className="pixel-box pixel-box-light flex max-h-full w-full max-w-2xl flex-col text-sm outline-none">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">{labels.board_title}</h2>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              {labels.close}
            </button>
          </div>

          {entries.length === 0 ? (
            <p role="status" className="py-6 text-center text-[var(--game-ink-dim)]">
              {labels.board_empty}
            </p>
          ) : (
            <ul role="listbox" aria-label={labels.board_title} aria-activedescendant={`${listId}-${selected}`} className="flex min-h-24 flex-col gap-1 overflow-y-auto pr-1">
              {view.items.map((entry, offset) => {
                const position = view.page * pageSize + offset;
                const on = position === selected;
                return (
                  <li
                    key={entry.quest.id}
                    id={`${listId}-${position}`}
                    role="option"
                    aria-selected={on}
                    onMouseEnter={() => setCursor(position)}
                    className={`px-2 py-1 ${on ? "bg-[var(--game-select)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold">{localize(entry.quest.title, lang)}</p>
                        <p className="text-[var(--game-ink-dim)]">{localize(entry.quest.description, lang)}</p>
                      </div>
                      {entry.status === "offered" ? (
                        <button type="button" className="btn btn-sm btn-primary shrink-0" onClick={() => onAccept(entry.quest.id)}>
                          {labels.board_accept}
                        </button>
                      ) : entry.ready ? (
                        <button type="button" className="btn btn-sm btn-success shrink-0" onClick={() => onTurnIn(entry.quest.id)}>
                          {labels.board_turn_in}
                        </button>
                      ) : (
                        <span className="shrink-0 text-xs text-[var(--game-ink-dim)]">{labels.quest_active}</span>
                      )}
                    </div>
                    {entry.objectives.length > 0 && (
                      <ul aria-label={labels.quest_objectives} className="mt-1 flex flex-col gap-0.5 text-xs">
                        {entry.objectives.map((objective) => (
                          <li key={objective.text.en} className={objective.done ? "opacity-70" : ""}>
                            <span aria-hidden="true">{objective.done ? "☑" : "☐"} </span>
                            <span className={objective.done ? "line-through" : ""}>{localize(objective.text, lang)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {view.pages > 1 && (
            <nav aria-label={labels.board_title} className="mt-2 flex items-center justify-between gap-2">
              <button type="button" className="btn btn-sm" disabled={view.page === 0} onClick={() => turn(-1)}>
                {labels.board_prev}
              </button>
              <p aria-live="polite" className="font-bold">
                {fill(labels.board_page, { page: view.page + 1, pages: view.pages })}
              </p>
              <button type="button" className="btn btn-sm" disabled={view.page >= view.pages - 1} onClick={() => turn(1)}>
                {labels.board_next}
              </button>
            </nav>
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
