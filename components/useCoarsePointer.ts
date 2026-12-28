"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(pointer: coarse)";

const query = () => (typeof window === "undefined" || !window.matchMedia ? null : window.matchMedia(QUERY));

function subscribe(onChange: () => void): () => void {
  const list = query();
  list?.addEventListener?.("change", onChange);
  return () => list?.removeEventListener?.("change", onChange);
}

/** True on a phone or a tablet: the main pointer is a finger, so the game shows buttons to press. */
export default function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => Boolean(query()?.matches),
    () => false,
  );
}
