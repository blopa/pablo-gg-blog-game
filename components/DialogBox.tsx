"use client";

import { GAME_BASE } from "@/lib/base-path";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useKeys } from "./ControlsContext";
import { LayerProvider, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";
import useReducedMotion from "./useReducedMotion";

type Props = {
  speaker: string;
  text: string;
  /** The text is code, or something carved letter by letter: every line as written, in letters of one width. */
  code?: boolean;
  /** One of the pack's expression icons ("chat", "love"...), shown next to the name. */
  expression?: string;
  /**
   * Called when the player moves past a finished line. Leave it out for a question: the box then only
   * completes the line, and the answers (`children`) take over.
   */
  onAdvance?: () => void;
  /** Escape was pressed. */
  onClose?: () => void;
  /** Shown under the line once it is complete: the choices of a question. */
  children?: ReactNode;
  /** The accessible name of the box ("Conversation"), and the hint for the key that moves on. */
  label: string;
  continueLabel: string;
  /** Characters per second for the typewriter. */
  charsPerSecond?: number;
};

/**
 * One line of dialogue with a typewriter. The confirm or interact keys, A or a click finishes the line first, and
 * the next one moves on. With reduced motion the whole line shows at once.
 */
export default function DialogBox({
  speaker,
  text,
  code = false,
  expression,
  onAdvance,
  onClose,
  children,
  label,
  continueLabel,
  charsPerSecond = 45,
}: Props) {
  const reducedMotion = useReducedMotion();
  const isTop = useOverlayLayer();
  const is = useKeys();
  // How much of `text` is typed. It remembers which text, so a new line starts from nothing.
  const [progress, setProgress] = useState({ text, count: 0 });
  const typed = progress.text === text ? progress.count : 0;
  const root = useRef<HTMLDivElement>(null);
  const textId = useId();

  const letters = [...text];
  const complete = reducedMotion || typed >= letters.length;
  // Once the answers are on screen they have the keys.
  const answering = complete && children !== undefined;

  useEffect(() => {
    if (reducedMotion) return;
    const total = [...text].length;
    const timer = setInterval(() => {
      setProgress((now) => {
        const count = Math.min(total, (now.text === text ? now.count : 0) + 1);
        if (count >= total) clearInterval(timer);
        return { text, count };
      });
    }, 1000 / charsPerSecond);
    return () => clearInterval(timer);
  }, [text, reducedMotion, charsPerSecond]);

  // Focus moves into the box, and goes back to where it was when the box closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const next = () => {
    if (!complete) setProgress({ text, count: letters.length });
    else if (!answering) onAdvance?.();
  };
  const live = useRef({ next, answering });
  useEffect(() => {
    live.current = { next, answering };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("cancel", event)) {
        event.preventDefault();
        onClose?.();
      } else if ((is("confirm", event) || is("interact", event)) && !event.repeat) {
        // The answers have these keys now: leave the event alone, or they would see it as already taken.
        if (live.current.answering) return;
        event.preventDefault();
        live.current.next();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, isTop, is]);

  useGamepad({ confirm: () => live.current.next(), cancel: () => onClose?.() }, !answering, isTop);

  return (
    <LayerProvider value={isTop}>
      <div
        ref={root}
        role="dialog"
        aria-label={label}
        aria-describedby={textId}
        tabIndex={-1}
        onClick={() => live.current.next()}
        className="pixel-box pixel-box-dark pointer-events-auto w-full max-w-2xl text-base outline-none"
      >
        {(speaker || expression) && (
          <div className="flex items-center gap-2 font-bold text-[var(--game-focus)]">
            {expression && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${GAME_BASE}/ui/expression_${expression}.png`} alt="" className="pixel-icon" />
            )}
            <span>{speaker}</span>
          </div>
        )}
        {/* The whole line is always there for screen readers; the typed part is only for the eyes. */}
        <p id={textId} className="sr-only" aria-live="polite">
          {text}
        </p>
        <p aria-hidden="true" className={`min-h-[3.5rem] whitespace-pre-wrap ${code ? "font-mono text-sm break-words" : ""}`}>
          {reducedMotion ? text : letters.slice(0, typed).join("")}
        </p>
        {complete && answering && children}
        {complete && !answering && onAdvance && (
          <span aria-hidden="true" className="float-right animate-pulse text-[var(--game-text-dim)]">
            ▼
          </span>
        )}
        {complete && !answering && onAdvance && <span className="sr-only">{continueLabel}</span>}
      </div>
    </LayerProvider>
  );
}
