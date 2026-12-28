"use client";

import { useEffect, useRef, useState } from "react";
import type { Emitter, GameEvents, Toast } from "@/lib/events";

export type ToastItem = { id: number; toast: Toast };

/** How long a toast stays on screen, and how many can be there at once. */
export const TOAST_MS = 3200;
export const MAX_TOASTS = 4;
const TICK_MS = 100;

const isSaveNotice = (toast: Toast) => toast.kind === "saved" || toast.kind === "unavailable";

/**
 * The toasts the game sends, each gone after a few seconds. A new "saved" or "unavailable" replaces the
 * save notice already there instead of stacking up, and the oldest toast goes when too many are showing.
 * While `paused` (the HUD is hidden under a full-screen overlay) the clocks stop, so a "Post unlocked"
 * that happened right before the book opened is still there when the book closes.
 */
export default function useToasts(events: Emitter<GameEvents>, paused = false): ToastItem[] {
  const [items, setItems] = useState<ToastItem[]>([]);
  // Time left per toast, in ms. Kept out of state: it changes every tick and nothing renders from it. Every
  // toast's clock runs until it is out, also one that had to make room: React may not have got to the toasts
  // that came in the same frame yet, so nothing here may guess from the list which clocks are still needed.
  const left = useRef(new Map<number, number>());
  const next = useRef(0);

  useEffect(() => {
    return events.on("toast", (toast) => {
      const id = ++next.current;
      left.current.set(id, TOAST_MS);
      setItems((now) => [...now.filter((item) => !(isSaveNotice(toast) && isSaveNotice(item.toast))), { id, toast }].slice(-MAX_TOASTS));
    });
  }, [events]);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      const gone: number[] = [];
      for (const [id, remaining] of left.current) {
        if (remaining - TICK_MS <= 0) gone.push(id);
        else left.current.set(id, remaining - TICK_MS);
      }
      if (gone.length === 0) return;
      for (const id of gone) left.current.delete(id);
      setItems((now) => now.filter((item) => !gone.includes(item.id)));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [paused]);

  return items;
}
