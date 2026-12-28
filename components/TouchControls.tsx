"use client";

import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
import type { WorldAction } from "@/lib/controls";
import type { TouchPad } from "@/lib/touch-pad";
import useCoarsePointer from "./useCoarsePointer";

type Props = {
  pad: TouchPad;
  labels: {
    stick: string;
    attack: string;
    roll: string;
    interact: string;
    throw: string;
    pause: string;
    inventory: string;
  };
  /** Text of what interact does here, or null when nothing is in reach. */
  prompt: string | null;
  canThrow: boolean;
  hidden?: boolean;
  onPause: () => void;
};

const STICK_RADIUS = 44;

type StickVisual = {
  originX: number;
  originY: number;
  dx: number;
  dy: number;
};

type StickTrack = {
  pointerId: number;
  originX: number;
  originY: number;
  startClientX: number;
  startClientY: number;
};

function capturePointer(target: Element, pointerId: number): void {
  try {
    target.setPointerCapture?.(pointerId);
  } catch {
    // Ignore when capture is unavailable (e.g. synthetic events).
  }
}

function releasePointer(target: Element, pointerId: number): void {
  try {
    target.releasePointerCapture?.(pointerId);
  } catch {
    // Ignore if capture was already released.
  }
}

function preventContext(event: { preventDefault: () => void }) {
  event.preventDefault();
}

function TouchControlsOverlay({ pad, labels, prompt, canThrow, onPause }: Omit<Props, "hidden">) {
  const stickRef = useRef<StickTrack | null>(null);
  const buttonPointers = useRef(new Map<number, WorldAction>());
  const pausePointer = useRef<number | null>(null);
  const pauseHandledByPointer = useRef(false);

  const [stick, setStick] = useState<StickVisual | null>(null);
  const [pressed, setPressed] = useState<ReadonlySet<WorldAction>>(() => new Set());
  const [pausePressed, setPausePressed] = useState(false);

  const syncPressed = useCallback(() => {
    setPressed(new Set(buttonPointers.current.values()));
  }, []);

  const releaseAll = useCallback(() => {
    stickRef.current = null;
    buttonPointers.current.clear();
    pausePointer.current = null;
    setStick(null);
    setPressed(new Set());
    setPausePressed(false);
    pad.clear();
  }, [pad]);

  useEffect(() => () => pad.clear(), [pad]);

  // If a conditional button disappears while held, release its action so it does not stick.
  useEffect(() => {
    if (canThrow) return;
    let changed = false;
    for (const [id, action] of [...buttonPointers.current]) {
      if (action === "throw") {
        buttonPointers.current.delete(id);
        changed = true;
      }
    }
    if (changed) {
      pad.release("throw");
      syncPressed();
    }
  }, [canThrow, pad, syncPressed]);

  useEffect(() => {
    if (prompt !== null) return;
    let changed = false;
    for (const [id, action] of [...buttonPointers.current]) {
      if (action === "interact") {
        buttonPointers.current.delete(id);
        changed = true;
      }
    }
    if (changed) {
      pad.release("interact");
      syncPressed();
    }
  }, [prompt, pad, syncPressed]);

  const onStickDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (stickRef.current !== null) return;
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    const originX = event.clientX - rect.left;
    const originY = event.clientY - rect.top;
    stickRef.current = {
      pointerId: event.pointerId,
      originX,
      originY,
      startClientX: event.clientX,
      startClientY: event.clientY,
    };
    setStick({ originX, originY, dx: 0, dy: 0 });
    pad.setMove({ x: 0, y: 0 });
  };

  const onStickMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = stickRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    const rawX = event.clientX - active.startClientX;
    const rawY = event.clientY - active.startClientY;
    const dist = Math.hypot(rawX, rawY);
    const dx = dist > STICK_RADIUS ? (rawX / dist) * STICK_RADIUS : rawX;
    const dy = dist > STICK_RADIUS ? (rawY / dist) * STICK_RADIUS : rawY;
    setStick({ originX: active.originX, originY: active.originY, dx, dy });
    pad.setMove({ x: dx / STICK_RADIUS, y: dy / STICK_RADIUS });
  };

  const onStickUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = stickRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    stickRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    setStick(null);
    pad.setMove({ x: 0, y: 0 });
  };

  const onStickCancel = () => {
    releaseAll();
  };

  const onStickLostCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (stickRef.current?.pointerId === event.pointerId) releaseAll();
  };

  const onActionDown = (action: WorldAction, event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
    buttonPointers.current.set(event.pointerId, action);
    pad.press(action);
    syncPressed();
  };

  const onActionUp = (action: WorldAction, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (buttonPointers.current.get(event.pointerId) !== action) return;
    event.preventDefault();
    buttonPointers.current.delete(event.pointerId);
    releasePointer(event.currentTarget, event.pointerId);
    const stillHeld = [...buttonPointers.current.values()].includes(action);
    if (!stillHeld) pad.release(action);
    syncPressed();
  };

  const onActionLostCapture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (buttonPointers.current.has(event.pointerId)) releaseAll();
  };

  const onPauseDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    capturePointer(event.currentTarget, event.pointerId);
    pausePointer.current = event.pointerId;
    setPausePressed(true);
  };

  const onPauseUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pausePointer.current !== event.pointerId) return;
    event.preventDefault();
    pausePointer.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    setPausePressed(false);
    pauseHandledByPointer.current = true;
    onPause();
  };

  const onPauseLostCapture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pausePointer.current === event.pointerId) releaseAll();
  };

  const onPauseClick = () => {
    if (pauseHandledByPointer.current) {
      pauseHandledByPointer.current = false;
      return;
    }
    onPause();
  };

  const actionButtonClass = (isPressed: boolean, tone: "default" | "attack" | "interact" = "default") => {
    const base =
      "pointer-events-auto flex select-none touch-none items-center justify-center rounded-full border-2 font-bold backdrop-blur-[1px] transition-transform";
    if (isPressed) {
      return `${base} scale-95 border-[var(--game-focus)] bg-[var(--game-focus)]/70 text-[var(--game-ink)]`;
    }
    if (tone === "attack") {
      return `${base} border-[var(--game-text)]/60 bg-error/55 text-[var(--game-text)]`;
    }
    if (tone === "interact") {
      return `${base} border-[var(--game-focus)]/80 bg-primary/65 text-[var(--game-text)]`;
    }
    return `${base} border-[var(--game-text)]/50 bg-neutral/50 text-[var(--game-text)]`;
  };

  return (
    <div
      className="game-ui pointer-events-none absolute inset-0 z-20 select-none touch-none"
      onContextMenu={preventContext}
      style={{
        touchAction: "none",
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
        paddingRight: "max(0.75rem, env(safe-area-inset-right))",
      }}
    >
      <div className="relative h-full w-full">
        {/* Top bar: compact pause and bag buttons kept clear of the corners. */}
        <div className="absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-2">
          <button
            type="button"
            tabIndex={-1}
            aria-label={labels.pause}
            data-pressed={pausePressed ? "true" : undefined}
            onPointerDown={onPauseDown}
            onPointerUp={onPauseUp}
            onPointerCancel={releaseAll}
            onLostPointerCapture={onPauseLostCapture}
            onClick={onPauseClick}
            onContextMenu={preventContext}
            className={`${actionButtonClass(pausePressed)} min-h-12 min-w-12 px-3 text-xs`}
          >
            <svg viewBox="0 0 12 12" className="h-4 w-4 fill-current" shapeRendering="crispEdges" aria-hidden="true">
              <rect x="2" y="2" width="3" height="8" />
              <rect x="7" y="2" width="3" height="8" />
            </svg>
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={labels.inventory}
            data-pressed={pressed.has("inventory") ? "true" : undefined}
            onPointerDown={(event) => onActionDown("inventory", event)}
            onPointerUp={(event) => onActionUp("inventory", event)}
            onPointerCancel={releaseAll}
            onLostPointerCapture={onActionLostCapture}
            onContextMenu={preventContext}
            className={`${actionButtonClass(pressed.has("inventory"))} min-h-12 min-w-12 px-3 text-xs`}
          >
            <svg viewBox="0 0 12 12" className="h-4 w-4 fill-current" shapeRendering="crispEdges" aria-hidden="true">
              <rect x="4" y="1" width="4" height="2" />
              <rect x="2" y="3" width="8" height="8" />
              <rect x="4" y="5" width="4" height="2" className="fill-neutral/60" />
            </svg>
          </button>
        </div>

        {/* Lower-left floating thumb stick zone. */}
        <div
          aria-label={labels.stick}
          data-stick-zone=""
          onPointerDown={onStickDown}
          onPointerMove={onStickMove}
          onPointerUp={onStickUp}
          onPointerCancel={onStickCancel}
          onLostPointerCapture={onStickLostCapture}
          onContextMenu={preventContext}
          className="pointer-events-auto absolute bottom-0 left-0 h-[55%] w-1/2 select-none touch-none"
          style={{ touchAction: "none" }}
        >
          {stick && (
            <div
              data-stick-base=""
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full border-2 border-[var(--game-text)]/60 bg-neutral/35"
              style={{
                width: STICK_RADIUS * 2,
                height: STICK_RADIUS * 2,
                left: stick.originX - STICK_RADIUS,
                top: stick.originY - STICK_RADIUS,
              }}
            >
              <div
                data-stick-knob=""
                className="absolute top-1/2 left-1/2 h-10 w-10 rounded-full border-2 border-[var(--game-focus)] bg-[var(--game-text)]/75"
                style={{
                  transform: `translate(calc(-50% + ${stick.dx}px), calc(-50% + ${stick.dy}px))`,
                }}
              />
            </div>
          )}
        </div>

        {/* Lower-right action buttons. */}
        <div className="absolute right-0 bottom-0 flex flex-col items-end gap-2">
          {prompt !== null && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={labels.interact}
              data-pressed={pressed.has("interact") ? "true" : undefined}
              onPointerDown={(event) => onActionDown("interact", event)}
              onPointerUp={(event) => onActionUp("interact", event)}
              onPointerCancel={releaseAll}
              onLostPointerCapture={onActionLostCapture}
              onContextMenu={preventContext}
              className={`${actionButtonClass(pressed.has("interact"), "interact")} min-h-12 min-w-12 max-w-44 px-4 text-[10px] leading-tight sm:text-xs`}
            >
              <span className="truncate">{prompt}</span>
            </button>
          )}

          <div className="flex items-end gap-2">
            {canThrow && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={labels.throw}
                data-pressed={pressed.has("throw") ? "true" : undefined}
                onPointerDown={(event) => onActionDown("throw", event)}
                onPointerUp={(event) => onActionUp("throw", event)}
                onPointerCancel={releaseAll}
                onLostPointerCapture={onActionLostCapture}
                onContextMenu={preventContext}
                className={`${actionButtonClass(pressed.has("throw"))} min-h-12 min-w-12 h-12 w-12 px-1 text-[9px] leading-tight`}
              >
                <span className="truncate">{labels.throw}</span>
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              aria-label={labels.roll}
              data-pressed={pressed.has("roll") ? "true" : undefined}
              onPointerDown={(event) => onActionDown("roll", event)}
              onPointerUp={(event) => onActionUp("roll", event)}
              onPointerCancel={releaseAll}
              onLostPointerCapture={onActionLostCapture}
              onContextMenu={preventContext}
              className={`${actionButtonClass(pressed.has("roll"))} min-h-12 min-w-12 h-13 w-13 px-1 text-[9px] leading-tight`}
            >
              <span className="truncate">{labels.roll}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={labels.attack}
              data-pressed={pressed.has("attack") ? "true" : undefined}
              onPointerDown={(event) => onActionDown("attack", event)}
              onPointerUp={(event) => onActionUp("attack", event)}
              onPointerCancel={releaseAll}
              onLostPointerCapture={onActionLostCapture}
              onContextMenu={preventContext}
              className={`${actionButtonClass(pressed.has("attack"), "attack")} min-h-16 min-w-16 h-16 w-16 px-1 text-[10px] leading-tight sm:h-20 sm:w-20 sm:text-xs`}
            >
              <span className="truncate">{labels.attack}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * On-screen controls for touch devices, feeding a TouchPad.
 * Only renders when the device reports a coarse pointer and `hidden` is false.
 */
export default function TouchControls({ pad, labels, prompt, canThrow, hidden = false, onPause }: Props) {
  const coarse = useCoarsePointer();
  const active = coarse && !hidden;

  useEffect(() => {
    if (!active) pad.clear();
  }, [active, pad]);

  if (!active) return null;
  return <TouchControlsOverlay pad={pad} labels={labels} prompt={prompt} canThrow={canThrow} onPause={onPause} />;
}
