import { GAME_BASE } from "@/lib/base-path";
import { type Controls, keyLabel, padLabel } from "@/lib/controls";
import type { Prompt } from "@/lib/events";
import type { InventorySlot } from "@/lib/items";
import { localize } from "@/lib/text";
import type { Locale } from "@/lib/i18n";
import Hearts from "./Hearts";
import ScrapCounter from "./ScrapCounter";
import type { GameStrings } from "@/lib/strings";

export type HudToast = { id: number; text: string; icon?: string };

type Props = {
  /** Health in half hearts, or null before the game reports it. */
  health: { hp: number; maxHp: number } | null;
  /** What the hero carries. */
  slots: InventorySlot[];
  toasts: HudToast[];
  /** The torn pieces of the page in this place, or null where there are none. */
  scraps?: { found: number; all: number } | null;
  /** The hint for what the interact key does here, or null. */
  prompt: Prompt | null;
  lang: Locale;
  labels: Pick<GameStrings, "health" | "items" | "scraps"> & Record<string, string>;
  /** The key and button shown beside the prompt are the interact binding's. */
  controls: Controls;
  /** On a phone the button that uses things shows the hint, so it is not written here. */
  touch?: boolean;
  /** Hidden while a full-screen overlay (title, journal, book) is open. */
  hidden?: boolean;
};

/**
 * What the game always shows while you play: hearts, the items carried, a toast for what just happened,
 * and the hint for what the interact button does. Nothing here takes a click (pointer-events-none), and
 * everything sits in the top right or at the bottom (above the pause menu, so "Saved" is seen while it is open), so the back link (top left) and the controls hint
 * (bottom edge) stay free. Sizes step down on small screens.
 */
export default function Hud({ health, slots, toasts, scraps = null, prompt, lang, labels, controls, touch = false, hidden = false }: Props) {
  if (hidden) return null;
  return (
    <div className="game-ui pointer-events-none absolute inset-0 z-20">
      <div className="absolute top-3 right-3 flex max-w-[calc(100%-9rem)] flex-col items-end gap-1.5 sm:max-w-[calc(100%-11rem)]">
        {health && <Hearts hp={health.hp} max={health.maxHp} label={labels.health} />}
        {slots.length > 0 && (
          <ul aria-label={labels.items} className="pixel-box pixel-box-dark pixel-box-compact flex max-w-full flex-wrap justify-end gap-x-2 gap-y-0.5 text-xs sm:text-sm">
            {slots.map((slot) => (
              <li key={slot.id} className="flex items-center gap-0.5" title={localize(slot.name, lang)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${GAME_BASE}/${slot.icon}`} alt="" className="pixel-icon" />
                <span className="sr-only">{localize(slot.name, lang)}</span>
                {slot.count > 1 && <span aria-label={`×${slot.count}`}>×{slot.count}</span>}
              </li>
            ))}
          </ul>
        )}
        {scraps && <ScrapCounter found={scraps.found} all={scraps.all} label={labels.scraps} />}
        <ul role="status" aria-live="polite" className="flex w-full flex-col items-end gap-1">
          {toasts.map((toast) => (
            <li key={toast.id} className="pixel-box pixel-box-dark pixel-box-compact flex max-w-full items-center gap-1.5 text-xs sm:text-sm">
              {toast.icon && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${GAME_BASE}/${toast.icon}`} alt="" className="pixel-icon shrink-0" />
              )}
              <span className="min-w-0 break-words">{toast.text}</span>
            </li>
          ))}
        </ul>
      </div>
      {prompt && !touch && (
        <div className="absolute inset-x-0 bottom-10 flex justify-center px-3">
          <p role="status" className="pixel-box pixel-box-dark flex items-center gap-2 text-sm">
            <kbd className="kbd kbd-sm">{keyLabel(controls.world.interact.keys[0])}</kbd>
            {prompt.gamepad && controls.world.interact.pad[0] && <kbd className="kbd kbd-sm">{padLabel(controls.world.interact.pad[0])}</kbd>}
            <span>{labels[prompt.label] ?? prompt.label}</span>
          </p>
        </div>
      )}
    </div>
  );
}
