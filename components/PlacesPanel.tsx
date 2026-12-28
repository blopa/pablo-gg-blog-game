"use client";

import { useEffect, useId, useRef, useState } from "react";
import { formatPostDate } from "@/lib/journal";
import { paginate } from "@/lib/quests/board";
import { fill } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import { useKeys } from "./ControlsContext";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

export type PlaceEntry = {
  post: string;
  title: string;
  date: string;
  stars: number;
  found: boolean;
  newest?: boolean;
};

type Props = {
  title: string;
  lang: Locale;
  pageSize: number;
  entries: PlaceEntry[];
  labels: {
    close: string;
    empty: string;
    enter: string;
    found: string;
    new: string;
    found_count: string;
    stars: string;
    page_of: string;
  };
  onEnter: (post: string) => void;
  onClose: () => void;
};

const MAX_STARS = 5;

// A 7 x 7 pixel star. "o" is the outline, "x" the fill.
const STAR = [
  "...o...",
  "..oxo..",
  "ooxxxoo",
  ".oxxxo.",
  "..oxo..",
  ".ox.xo.",
  ".o...o.",
];

function StarIcon({ filled }: { filled: boolean }) {
  const colors = filled
    ? { o: "fill-[var(--game-ink)]", x: "fill-[var(--game-focus)]" }
    : { o: "fill-[var(--game-ink-dim)]", x: "fill-transparent" };
  return (
    <svg viewBox="0 0 7 7" className="h-3 w-3 sm:h-3.5 sm:w-3.5" shapeRendering="crispEdges" aria-hidden="true" data-filled={filled ? "true" : "false"}>
      {STAR.flatMap((row, y) =>
        [...row].map((cell, x) =>
          colors[cell as "o" | "x"] ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" className={colors[cell as "o" | "x"]} /> : null,
        ),
      )}
    </svg>
  );
}

/**
 * Lists the places the hero can walk into, a page at a time.
 * Up/down move across all entries (the page follows), left/right turn pages, confirm enters the
 * selected row, tapping selects a row and tapping the selected row (or its enter button) enters.
 */
export default function PlacesPanel({ title, lang, pageSize, entries, labels, onEnter, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const listId = useId();
  const safePageSize = Math.max(1, pageSize);
  const [cursor, setCursor] = useState(0);
  const selected = Math.min(cursor, Math.max(0, entries.length - 1));
  const view = paginate(entries, Math.floor(selected / safePageSize), safePageSize);
  const foundCount = entries.filter((entry) => entry.found).length;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    document.getElementById(`${listId}-${selected}`)?.scrollIntoView?.({ block: "nearest" });
  }, [listId, selected]);

  const enterCurrent = () => {
    const entry = entries[selected];
    if (entry) onEnter(entry.post);
  };

  const live = useRef({ entries, selected, pageSize: safePageSize, onClose, enterCurrent });
  useEffect(() => {
    live.current = { entries, selected, pageSize: safePageSize, onClose, enterCurrent };
  });

  const move = (by: number) => {
    if (live.current.entries.length === 0) return;
    setCursor(Math.min(live.current.entries.length - 1, Math.max(0, live.current.selected + by)));
  };
  const turn = (by: number) => {
    const { entries: list, selected: at, pageSize: size } = live.current;
    if (list.length === 0) return;
    const pages = Math.max(1, Math.ceil(list.length / size));
    const next = Math.min(pages - 1, Math.max(0, Math.floor(at / size) + by));
    setCursor(Math.min(list.length - 1, next * size));
  };
  const confirm = () => live.current.enterCurrent();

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

  useGamepad(
    { up: () => move(-1), down: () => move(1), left: () => turn(-1), right: () => turn(1), confirm, cancel: () => live.current.onClose() },
    true,
    isTop,
  );

  return (
    <LayerProvider value={isTop}>
      <div className={`${PANEL_SCREEN} bg-neutral/60 p-2 sm:p-3`}>
        <div
          ref={root}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          tabIndex={-1}
          className="pixel-box pixel-box-light flex max-h-full w-full max-w-2xl flex-col text-xs outline-none sm:text-sm"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold sm:text-base">{title}</h2>
              {entries.length > 0 && (
                <p className="text-[11px] text-[var(--game-ink-dim)] sm:text-xs" aria-live="polite">
                  {fill(labels.found_count, { found: foundCount, all: entries.length })}
                </p>
              )}
            </div>
            <button type="button" className="btn btn-sm shrink-0" onClick={onClose}>
              {labels.close}
            </button>
          </div>

          {entries.length === 0 ? (
            <p role="status" className="py-6 text-center text-[var(--game-ink-dim)]">
              {labels.empty}
            </p>
          ) : (
            <ul
              role="listbox"
              aria-label={title}
              aria-activedescendant={`${listId}-${selected}`}
              className="flex min-h-24 flex-col gap-1 overflow-y-auto pr-1"
            >
              {view.items.map((entry, offset) => {
                const position = view.page * safePageSize + offset;
                const on = position === selected;
                const stars = Math.min(MAX_STARS, Math.max(0, Math.round(entry.stars)));
                return (
                  <li
                    key={entry.post}
                    id={`${listId}-${position}`}
                    role="option"
                    aria-selected={on}
                    data-found={entry.found ? "true" : undefined}
                    onClick={() => {
                      if (on) onEnter(entry.post);
                      else setCursor(position);
                    }}
                    className={`cursor-pointer px-2 py-1.5 ${
                      on ? "bg-[var(--game-select)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className={`min-w-0 flex-1 ${entry.found ? "opacity-65" : ""}`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="line-clamp-2 min-w-0 font-bold break-words">{entry.title}</p>
                          {entry.newest && <span className="badge badge-xs badge-secondary shrink-0">{labels.new}</span>}
                          {entry.found && (
                            <span className="shrink-0 text-[11px] text-[var(--game-ink-dim)]">
                              <span aria-hidden="true">✓ </span>
                              {labels.found}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--game-ink-dim)] sm:text-xs">
                          <span>{formatPostDate(entry.date, lang)}</span>
                          <span role="img" aria-label={fill(labels.stars, { stars })} className="inline-flex items-center gap-0.5">
                            {Array.from({ length: MAX_STARS }, (_, idx) => (
                              <StarIcon key={idx} filled={idx < stars} />
                            ))}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm shrink-0 ${on ? "btn-primary" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onEnter(entry.post);
                        }}
                      >
                        {labels.enter}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {view.pages > 1 && (
            <nav aria-label={title} className="mt-2 flex items-center justify-between gap-2">
              <button type="button" className="btn btn-sm min-w-10" disabled={view.page === 0} onClick={() => turn(-1)}>
                ←
              </button>
              <p aria-live="polite" className="font-bold">
                {fill(labels.page_of, { page: view.page + 1, pages: view.pages })}
              </p>
              <button type="button" className="btn btn-sm min-w-10" disabled={view.page >= view.pages - 1} onClick={() => turn(1)}>
                →
              </button>
            </nav>
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
