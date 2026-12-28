"use client";

import { type RefObject, createContext, useCallback, useContext, useEffect, useRef, useSyncExternalStore } from "react";

// The overlays that can be open at once (the pause menu, the journal, a book opened from it, a
// dialogue under a book...) form a stack, in the order they opened. Every overlay listens to the window's
// keys and to the gamepad, so without this they would all answer the same Escape. Each one asks
// `isTop()` before it acts, which is how "Escape closes the top-most overlay first" holds. There is one
// game on a page, so the stack is a module-level list.

/**
 * What a full-screen panel is laid out in. The one row must be exactly as high as the screen (grid-rows-1):
 * left to itself it grows with a long list, `max-h-full` in it means nothing, and the end of the list is off the
 * screen. It lies over the way back to the blog, which is in the corner a panel needs on a phone.
 */
export const PANEL_SCREEN = "game-ui pointer-events-auto absolute inset-0 z-10 grid grid-rows-1 place-items-center";

const layers: symbol[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** How many overlays are open now. */
export const layerCount = () => layers.length;

/** The number of open overlays, as state: the component renders again when it changes. */
export const useLayerCount = () => useSyncExternalStore(subscribe, layerCount, () => 0);

/**
 * Puts the calling overlay on the stack while it is mounted. Returns `isTop`: true while nothing was
 * opened over it. Call `isTop()` when an event arrives, not while rendering.
 */
export function useOverlayLayer(): () => boolean {
  const token = useRef<symbol | null>(null);
  useEffect(() => {
    const mine = Symbol("overlay");
    token.current = mine;
    layers.push(mine);
    notify();
    return () => {
      layers.splice(layers.indexOf(mine), 1);
      token.current = null;
      notify();
    };
  }, []);
  return useCallback(() => token.current !== null && layers[layers.length - 1] === token.current, []);
}

const LayerContext = createContext<() => boolean>(() => true);

/** Wraps the children of an overlay, so their own key and pad handlers (a list of answers) obey the overlay's place in the stack. */
export const LayerProvider = LayerContext.Provider;

/** The `isTop` of the overlay this component is inside, or one that is always true outside any overlay. */
export const useIsTopLayer = () => useContext(LayerContext);

const FOCUSABLE = ['a[href]', "button:not([disabled])", "input:not([disabled])", "[tabindex]", "video[controls]"].map((selector) => `${selector}:not([tabindex="-1"])`).join(", ");

/** Keeps Tab inside `root` while it is the top overlay, so focus never lands on the page behind it. */
export function useFocusTrap(root: RefObject<HTMLElement | null>, isTop: () => boolean) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const element = root.current;
      if (event.key !== "Tab" || !element || !isTop()) return;
      const focusable = [...element.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = document.activeElement;
      if (focusable.length === 0) {
        event.preventDefault();
        element.focus();
      } else if (!element.contains(active)) {
        event.preventDefault();
        focusable[0].focus();
      } else if (event.shiftKey && (active === focusable[0] || active === element)) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && active === focusable[focusable.length - 1]) {
        event.preventDefault();
        focusable[0].focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [root, isTop]);
}
