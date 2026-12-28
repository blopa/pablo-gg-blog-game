"use client";

import { createContext, useCallback, useContext } from "react";
import { type Action, type Controls, bindingOf, matchesKey } from "@/lib/controls";

// The key bindings (controls.json) as the overlays see them. GameCanvas provides them once it has
// loaded them, so every overlay answers to the same keys the world does. `setFallbackControls` is for
// tests, which render one overlay on its own.

let fallback: Controls | null = null;

export const setFallbackControls = (controls: Controls | null) => {
  fallback = controls;
};

export const ControlsContext = createContext<Controls | null>(null);

export function useControls(): Controls {
  const controls = useContext(ControlsContext) ?? fallback;
  if (!controls) throw new Error("No key bindings: render the game inside a ControlsContext.Provider");
  return controls;
}

/** `is(action, event)`: whether a keyboard event is one of the keys bound to `action`. */
export function useKeys() {
  const controls = useControls();
  return useCallback((action: Action, event: { key: string }) => matchesKey(bindingOf(controls, action), event), [controls]);
}
