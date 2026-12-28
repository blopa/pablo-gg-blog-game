"use client";

import { GAME_BASE } from "@/lib/base-path";
import { type CSSProperties, useEffect, useRef } from "react";
import { type Atlas, type Spot, knownRooms } from "@/lib/atlas";
import type { GameState } from "@/lib/state";
import { fill, localize } from "@/lib/text";
import type { Tracked } from "@/lib/tracker";
import type { Locale } from "@/lib/i18n";
import { useKeys } from "./ControlsContext";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

type Props = {
  atlas: Atlas;
  state: GameState;
  lang: Locale;
  /** Where the hero stands, or null when the map does not say. */
  here: Spot | null;
  tracked: Tracked | null;
  /** The pages of a room: how many are back, of how many. Null for a room with none. */
  pagesOf: (region: string | undefined) => { found: number; all: number } | null;
  labels: { title: string; close: string; here: string; unknown: string; pages: string; empty: string };
  onClose: () => void;
};

// Both marks are drawn in map pixels: "o" is the outline, "x" the fill.
const HERE = [".ooo.", "ooxoo", "oxxxo", "ooxoo", ".ooo."];
const GOAL = ["ooooo", "ooxoo", "ooxoo", "ooxoo", "ooooo", "ooxoo", "ooooo", "..o.."];

function Mark({ rows, x, y, name }: { rows: string[]; x: number; y: number; name: string }) {
  return (
    <g data-mark={name} transform={`translate(${x} ${y})`} className="motion-safe:animate-pulse">
      {rows.flatMap((row, dy) =>
        [...row].map((cell, dx) => (cell === "." ? null : <rect key={`${dx}-${dy}`} x={dx} y={dy} width="1" height="1" className={cell === "o" ? "fill-[var(--game-ink)]" : "fill-[var(--game-focus)]"} />)),
      )}
    </g>
  );
}

/**
 * The world map: the regions the hero has been to, drawn one pixel per tile (lib/minimap.ts), the
 * shape of the ones next to them, where he is and where the goal on screen is. Any of the keys that open or
 * close things closes it.
 */
export default function WorldMap({ atlas, state, lang, here, tracked, pagesOf, labels, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const live = useRef(onClose);
  useEffect(() => {
    live.current = onClose;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !isTop()) return;
      if (!is("cancel", event) && !is("map", event)) return;
      event.preventDefault();
      live.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);
  useGamepad({ cancel: () => live.current(), map: () => live.current() }, true, isTop);

  const rooms = knownRooms(atlas, state, here?.room);
  const known = new Map(rooms.map((room) => [room.map, room]));
  const roads = atlas.roads.filter(({ between: [a, b] }) => known.has(a) && known.has(b) && (known.get(a)!.seen === "been" || known.get(b)!.seen === "been"));
  /** The corner of a mark that has its foot (or its middle) on a spot. */
  const at = (spot: Spot | null | undefined, dx: number, dy: number) => {
    const room = spot && known.get(spot.room);
    return room ? { x: room.x + spot.x - dx, y: room.y + spot.y - dy } : null;
  };
  const heroAt = at(here, 2, 2);
  const goalAt = at(tracked?.at, 2, 8);
  const percent = (value: number, all: number) => `${(value / all) * 100}%`;
  // As big as the pixels of the game, or as big as fits: always a whole number of screen pixels.
  const size = {
    "--map-px": `max(1px, round(down, min(var(--px, 3) * 1px, (100vw - 3.5rem) / ${atlas.width || 1}, (100dvh - var(--map-chrome)) / ${atlas.height || 1}), var(--map-step)))`,
    width: `calc(${atlas.width} * var(--map-px))`,
    aspectRatio: `${atlas.width} / ${atlas.height}`,
  } as CSSProperties;

  return (
    <LayerProvider value={isTop}>
      <div className={`${PANEL_SCREEN} bg-neutral/60 p-1 sm:p-3`}>
        <div ref={root} role="dialog" aria-modal="true" aria-label={labels.title} tabIndex={-1} className="pixel-box pixel-box-light flex max-h-full max-w-full flex-col text-xs outline-none sm:text-sm">
          <div className="mb-1 flex items-center justify-between gap-3 sm:mb-2">
            <h2 className="font-bold sm:text-base">{labels.title}</h2>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              {labels.close}
            </button>
          </div>
          {rooms.length === 0 ? (
            <p className="py-6 text-center text-[var(--game-ink-dim)]">{labels.empty}</p>
          ) : (
            <div className="relative self-center [--map-chrome:8rem] [--map-step:1px] [@media(max-height:30rem)]:[--map-chrome:6.5rem] [@media(min-resolution:2dppx)]:[--map-step:0.5px]" style={size}>
              <svg viewBox={`0 0 ${atlas.width} ${atlas.height}`} className="absolute inset-0 h-full w-full overflow-visible" shapeRendering="crispEdges" aria-hidden="true">
                {roads.map(({ between, path }) => (
                  <polyline key={between.join()} points={path.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" strokeWidth="2" className="stroke-[var(--game-ink-dim)]" />
                ))}
                {rooms.map((room) =>
                  room.seen === "been" ? (
                    <g key={room.map}>
                      <rect x={room.x - 1} y={room.y - 1} width={room.width + 2} height={room.height + 2} className="fill-[var(--game-ink)]" />
                      <image href={`${GAME_BASE}/atlas/${room.map}.png`} x={room.x} y={room.y} width={room.width} height={room.height} className="pixel-art" />
                    </g>
                  ) : (
                    <rect key={room.map} data-room={room.map} x={room.x} y={room.y} width={room.width} height={room.height} className="fill-[var(--game-ink)] opacity-25" />
                  ),
                )}
                {heroAt && <Mark rows={HERE} name="here" {...heroAt} />}
                {goalAt && <Mark rows={GOAL} name="goal" {...goalAt} />}
              </svg>
              {/* On a phone the names do not fit on the map: only the one he is in is written. */}
              <ul aria-label={labels.title}>
                {rooms.map((room) => {
                  const pages = room.seen === "been" ? pagesOf(room.region) : null;
                  const mine = here?.room === room.map;
                  return (
                    <li
                      key={room.map}
                      aria-current={mine ? "location" : undefined}
                      style={{ left: percent(room.x, atlas.width), width: percent(room.width, atlas.width), top: percent(room.y, atlas.height), height: percent(room.height, atlas.height) }}
                      className="absolute flex items-end justify-center text-center"
                    >
                      <span className={`px-1 text-[10px] leading-tight sm:text-[11px] sm:whitespace-nowrap ${mine ? "bg-[var(--game-focus)] text-[var(--game-ink)]" : "bg-[var(--game-ink)] text-[var(--game-text)] [@media(max-height:30rem)]:sr-only"}`}>
                        {room.seen === "been" ? localize(room.name, lang) : labels.unknown}
                        {mine && <span className="sr-only"> ({labels.here})</span>}
                      </span>
                      {pages && <span className="absolute top-0 right-0 bg-[var(--game-ink)] px-1 text-[10px] leading-tight text-[var(--game-text)] sm:text-[11px]">{fill(labels.pages, pages)}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {tracked && (
            <p className="mt-1 max-w-prose self-center text-center text-[11px] sm:text-xs">
              <span aria-hidden="true" className="mr-1 bg-[var(--game-ink)] px-1 font-bold text-[var(--game-focus)]">
                !
              </span>
              {localize(tracked.goal ?? tracked.title, lang)}
            </p>
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
