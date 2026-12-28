"use client";

import { useEffect, useRef, useState } from "react";

/** How long the name of a place stays over the world after the hero walks into it. */
export const MAP_TITLE_MS = 2800;

type Props = {
  title: string;
  /** A smaller line above it: the region, or how hard the place is. */
  above?: string;
  /** Called when it has been shown, so that it is not shown again after a menu was open. */
  onDone?: () => void;
};

/** The name of the place the hero just walked into, big and in the middle, for a moment. Give it a new `key` each time. */
export default function MapTitle({ title, above, onDone }: Props) {
  const [gone, setGone] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const timer = setTimeout(() => {
      setGone(true);
      done.current?.();
    }, MAP_TITLE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (gone) return null;
  return (
    <div role="status" className="map-title game-ui pointer-events-none absolute inset-x-0 top-[22%] z-10 flex flex-col items-center gap-1 px-4 text-center">
      {above && <p className="map-title-text text-xs text-[var(--game-focus)] sm:text-sm">{above}</p>}
      <p className="map-title-text line-clamp-3 max-w-2xl text-lg font-bold text-balance text-[var(--game-text)] sm:text-2xl">{title}</p>
    </div>
  );
}
