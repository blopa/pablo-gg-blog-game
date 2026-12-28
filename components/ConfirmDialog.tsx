"use client";

import { useEffect, useRef } from "react";
import { useKeys } from "./ControlsContext";
import MenuList from "./MenuList";
import { LayerProvider, useFocusTrap, useOverlayLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

type Props = {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * A yes or no over something that cannot be undone (replacing or deleting the save). "No" is where the
 * cursor starts, so a stray Enter does not destroy anything. Escape, B or "No" cancel.
 */
export default function ConfirmDialog({ title, text, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer();
  const is = useKeys();
  useFocusTrap(root, isTop);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const live = useRef(onCancel);
  useEffect(() => {
    live.current = onCancel;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!is("cancel", event) || event.repeat || !isTop()) return;
      event.preventDefault();
      live.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);
  useGamepad({ cancel: () => live.current() }, true, isTop);

  return (
    <LayerProvider value={isTop}>
      <div className="pointer-events-auto absolute inset-0 z-10 grid place-items-center bg-neutral/60 p-3">
        <div ref={root} role="alertdialog" aria-modal="true" aria-label={title} aria-describedby="confirm-text" tabIndex={-1} className="pixel-box pixel-box-dark w-full max-w-sm outline-none">
          <h2 className="mb-1 text-lg font-bold text-[var(--game-focus)]">{title}</h2>
          <p id="confirm-text" className="mb-3">
            {text}
          </p>
          <MenuList
            label={title}
            initial="cancel"
            items={[
              { id: "cancel", label: cancelLabel },
              { id: "confirm", label: confirmLabel },
            ]}
            onSelect={(id) => (id === "confirm" ? onConfirm() : onCancel())}
          />
        </div>
      </div>
    </LayerProvider>
  );
}
