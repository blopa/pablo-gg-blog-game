"use client";

import useReducedMotion from "./useReducedMotion";

type Props = {
  name: string;
  hp: number;
  max: number;
  label: string;
  /** At the top, where the thumbs on the buttons do not cover it. */
  top?: boolean;
};

/**
 * A boss health bar, at the bottom of the screen or (on a phone) at the top: name over a wide pixel-styled bar.
 * When health drops, a lagging ghost layer behind the red fill drains slowly via CSS transition.
 */
export default function BossBar({ name, hp, max, label, top = false }: Props) {
  const reducedMotion = useReducedMotion();
  const safeMax = Math.max(0, max);
  const clamped = Math.min(safeMax, Math.max(0, hp));
  const percent = safeMax > 0 ? (clamped / safeMax) * 100 : 0;

  return (
    <div className={`game-ui pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3 ${top ? "top-32" : "bottom-10"}`}>
      <div className="pixel-box pixel-box-dark pixel-box-compact w-full max-w-lg">
        <p className="mb-1 truncate text-center text-xs font-bold text-[var(--game-text)] sm:text-sm">{name}</p>
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={safeMax}
          aria-valuenow={clamped}
          className="relative h-3 w-full overflow-hidden bg-[var(--game-ink)] sm:h-4"
        >
          <div
            data-boss-ghost=""
            aria-hidden="true"
            style={{ width: `${percent}%` }}
            className={`absolute inset-y-0 left-0 bg-[var(--game-focus)] ${
              reducedMotion ? "transition-none" : "transition-[width] duration-700 delay-150 ease-out"
            }`}
          />
          <div
            data-boss-fill=""
            aria-hidden="true"
            style={{ width: `${percent}%` }}
            className={`absolute inset-y-0 left-0 bg-error ${
              reducedMotion ? "transition-none" : "transition-[width] duration-150 ease-out"
            }`}
          />
        </div>
      </div>
    </div>
  );
}
