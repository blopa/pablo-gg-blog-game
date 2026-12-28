import { localize } from "@/lib/text";
import type { Tracked } from "@/lib/tracker";
import type { Locale } from "@/lib/i18n";

type Props = {
  tracked: Tracked;
  lang: Locale;
  labels: { goal: string; ready: string };
};

/**
 * The next goal, small, under the way back to the blog: what to do now, for whoever comes back after a week.
 * It says one thing only. The rest is in the journal.
 */
export default function GoalTracker({ tracked, lang, labels }: Props) {
  const { title, goal, count } = tracked;
  return (
    <section aria-label={labels.goal} className="game-ui pointer-events-none absolute top-14 left-3 max-w-[min(calc(84px*var(--px,3)),42vw)] text-[11px] leading-snug text-[var(--game-text)] [text-shadow:0_1px_2px_black] sm:text-xs">
      <p className="line-clamp-2 break-words font-bold text-[var(--game-focus)]">{localize(title, lang)}</p>
      <p className="line-clamp-3 break-words">
        {goal ? localize(goal, lang) : labels.ready}
        {count && (
          <span className="ml-1 whitespace-nowrap">
            ({count.have}/{count.need})
          </span>
        )}
      </p>
    </section>
  );
}
