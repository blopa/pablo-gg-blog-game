"use client";

import { GAME_BASE } from "@/lib/base-path";
import { useState } from "react";
import useReducedMotion from "./useReducedMotion";

type Props = {
  found: number;
  all: number;
  label: string;
};

/**
 * Small HUD chip showing one frame of the 4-frame scrap strip and the found/all count.
 * Pops briefly when `found` goes up, and highlights with `--game-focus` once complete.
 */
export default function ScrapCounter({ found, all, label }: Props) {
  const reducedMotion = useReducedMotion();
  const [pop, setPop] = useState({ prev: found, count: 0 });

  if (found !== pop.prev) {
    setPop({ prev: found, count: found > pop.prev ? pop.count + 1 : 0 });
  }

  const complete = all > 0 && found >= all;
  const shouldPop = pop.count > 0 && !reducedMotion;

  return (
    <div
      role="status"
      aria-label={`${label}: ${found}/${all}`}
      data-complete={complete ? "true" : undefined}
      className={`game-ui pixel-box pixel-box-dark pixel-box-compact inline-flex items-center text-xs font-bold sm:text-sm ${
        complete ? "text-[var(--game-focus)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : "text-[var(--game-text)]"
      }`}
    >
      <span key={pop.count} className={`inline-flex items-center gap-1.5 ${shouldPop ? "scrap-pop" : ""}`}>
        <span
          aria-hidden="true"
          data-scrap-icon=""
          className="pixel-art inline-block h-[calc(8px*var(--px,3))] w-[calc(7px*var(--px,3))] shrink-0"
          style={{
            backgroundImage: `url("${GAME_BASE}/pages/scrap_strip4.png")`,
            backgroundRepeat: "no-repeat",
            backgroundPosition: "0 0",
            backgroundSize: "400% 100%",
          }}
        />
        <span>
          {found}/{all}
        </span>
      </span>
    </div>
  );
}
