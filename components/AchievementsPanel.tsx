"use client";

import { GAME_BASE } from "@/lib/base-path";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type Achievement, isEarned, progressOf } from "@/lib/achievements";
import type { GameState } from "@/lib/state";
import { fill, localize } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import { useKeys } from "./ControlsContext";
import { LayerProvider, PANEL_SCREEN, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

export type AchievementsLabels = {
  title: string;
  close: string;
  /** "{done} of {all}" */
  earned: string;
  hidden_name: string;
  hidden_description: string;
  /** "{have} of {need}" */
  progress: string;
};

type Props = {
  labels: AchievementsLabels;
  lang: Locale;
  achievements: readonly Achievement[];
  state: GameState;
  onClose: () => void;
};

const PAGE_STEP = 5;

/**
 * Full-screen achievements list: earned first, then in catalog order. Up and down move the cursor,
 * PageUp and PageDown jump faster, Home and End reach the ends, and cancel closes. Hidden achievements
 * stay masked until earned.
 */
export default function AchievementsPanel({ labels, lang, achievements, state, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);
  const listId = useId();
  const [cursor, setCursor] = useState(0);

  const { ordered, earnedCount } = useMemo(() => {
    const done: Achievement[] = [];
    const pending: Achievement[] = [];
    for (const item of achievements) (isEarned(state, item) ? done : pending).push(item);
    return { ordered: [...done, ...pending], earnedCount: done.length };
  }, [achievements, state]);

  const selected = Math.min(cursor, Math.max(0, ordered.length - 1));

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (ordered.length > 0) document.getElementById(`${listId}-${selected}`)?.scrollIntoView?.({ block: "nearest" });
  }, [listId, selected, ordered.length]);

  const live = useRef({ count: ordered.length, onClose });
  useEffect(() => {
    live.current = { count: ordered.length, onClose };
  });

  const move = (by: number) => {
    const { count } = live.current;
    if (count === 0) return;
    setCursor((value) => Math.min(count - 1, Math.max(0, Math.min(value, count - 1) + by)));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_up", event)) move(-1);
      else if (is("menu_down", event)) move(1);
      else if (event.key === "PageUp") move(-PAGE_STEP);
      else if (event.key === "PageDown") move(PAGE_STEP);
      else if (event.key === "Home" && live.current.count > 0) setCursor(0);
      else if (event.key === "End" && live.current.count > 0) setCursor(live.current.count - 1);
      else if (is("cancel", event) && !event.repeat) live.current.onClose();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  useGamepad(
    {
      up: () => move(-1),
      down: () => move(1),
      left: () => move(-PAGE_STEP),
      right: () => move(PAGE_STEP),
      cancel: () => live.current.onClose(),
    },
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
          aria-label={labels.title}
          tabIndex={-1}
          className="pixel-box pixel-box-light flex max-h-full w-full max-w-2xl flex-col text-xs outline-none sm:text-sm"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold sm:text-base">{labels.title}</h2>
            <div className="flex items-center gap-2">
              <p className="font-bold" aria-live="polite">
                {fill(labels.earned, { done: earnedCount, all: achievements.length })}
              </p>
              <button type="button" className="btn btn-sm" onClick={onClose}>
                {labels.close}
              </button>
            </div>
          </div>

          {ordered.length > 0 && (
            <ul
              role="listbox"
              aria-label={labels.title}
              aria-activedescendant={`${listId}-${selected}`}
              className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1"
            >
              {ordered.map((achievement, position) => {
                const earned = isEarned(state, achievement);
                const concealed = Boolean(achievement.hidden) && !earned;
                const name = concealed ? labels.hidden_name : localize(achievement.name, lang);
                const description = concealed ? labels.hidden_description : localize(achievement.description, lang);
                const progress = earned || concealed ? null : progressOf(achievement, state);
                const progressText = progress ? fill(labels.progress, { have: progress.have, need: progress.need }) : null;
                const on = position === selected;
                return (
                  <li
                    key={achievement.id}
                    id={`${listId}-${position}`}
                    role="option"
                    aria-selected={on}
                    data-earned={earned ? "true" : "false"}
                    onMouseEnter={() => setCursor(position)}
                    onClick={() => setCursor(position)}
                    className={`flex items-start gap-2.5 px-2 py-1.5 sm:gap-3 ${on ? "bg-[var(--game-select)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : ""}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${GAME_BASE}/${achievement.icon}`}
                      alt=""
                      className={`pixel-art mt-0.5 h-8 w-8 shrink-0 sm:h-10 sm:w-10 ${earned ? "" : "opacity-40 grayscale"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`break-words font-bold ${earned ? "" : "text-[var(--game-ink-dim)]"}`}>{name}</p>
                      <p className="mt-0.5 break-words text-[var(--game-ink-dim)]">{description}</p>
                      {progress && progressText && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <div
                            role="progressbar"
                            aria-label={name}
                            aria-valuenow={progress.have}
                            aria-valuemin={0}
                            aria-valuemax={progress.need}
                            aria-valuetext={progressText}
                            className="h-2.5 min-w-12 flex-1 overflow-hidden border border-[var(--game-ink)] bg-[var(--game-hover)]"
                          >
                            <div
                              className="h-full bg-[var(--game-focus)]"
                              style={{ width: `${Math.round((progress.have / progress.need) * 100)}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-[var(--game-ink-dim)]">{progressText}</span>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </LayerProvider>
  );
}
