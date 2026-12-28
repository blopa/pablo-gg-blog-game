"use client";

import { useEffect, useRef } from "react";
import { type MenuAction, type WorldAction, MENU_DIRECTIONS, WORLD_DIRECTIONS } from "@/lib/controls";
import { EdgeDetector, type MenuDirection, menuDirection, readPad } from "@/lib/input";
import { useControls } from "./ControlsContext";
import { useIsTopLayer } from "./overlayLayer";

export type PadHandlers = Partial<Record<MenuDirection | "confirm" | "cancel" | "inventory" | "pause" | "journal" | "map", () => void>>;

/** A held direction repeats after this long, then at this rate, like a key does. */
const REPEAT_DELAY_MS = 400;
const REPEAT_RATE_MS = 140;
const POLL_MS = 16;

/**
 * Lets a gamepad drive an overlay, through the buttons of controls.json: the menu context moves, confirms
 * and cancels, the world context opens the inventory, the pause menu and the journal. While an overlay is
 * open it reads the pad itself (the game stopped reading it), with the same bindings as the game. Buttons
 * already held when it starts do not count, so the A press that opened a conversation does not also skip
 * its first line. Only the top-most overlay acts (overlayLayer.tsx): `isTop` is for the overlay that owns
 * the layer, whose own context is not set yet; a child of an overlay gets it from the context.
 */
export default function useGamepad(handlers: PadHandlers, enabled = true, isTop?: () => boolean) {
  const latest = useRef(handlers);
  const controls = useControls();
  const bindings = useRef(controls);
  const inherited = useIsTopLayer();
  const top = useRef(isTop ?? inherited);
  useEffect(() => {
    latest.current = handlers;
    bindings.current = controls;
    top.current = isTop ?? inherited;
  });

  useEffect(() => {
    if (!enabled) return;
    const read = () => {
      const raw = navigator.getGamepads?.()[0];
      const { menu, world } = bindings.current;
      return { menu: readPad<MenuAction>(raw, menu, MENU_DIRECTIONS), world: readPad<WorldAction>(raw, world, WORLD_DIRECTIONS) };
    };

    const first = read();
    const confirm = new EdgeDetector(first.menu.held.confirm);
    const cancel = new EdgeDetector(first.menu.held.cancel);
    const inventory = new EdgeDetector(first.world.held.inventory);
    const pause = new EdgeDetector(first.world.held.pause);
    const journal = new EdgeDetector(first.world.held.journal);
    let direction = menuDirection(first.menu.move);
    let repeatAt = Date.now() + REPEAT_DELAY_MS;

    const timer = setInterval(() => {
      const { menu, world } = read();
      // Every press is used up as it is seen, so one that happened under another overlay is not waiting for this one.
      const presses = {
        confirm: confirm.pressed(menu.held.confirm),
        cancel: cancel.pressed(menu.held.cancel),
        inventory: inventory.pressed(world.held.inventory),
        pause: pause.pressed(world.held.pause),
        journal: journal.pressed(world.held.journal),
      };
      const now = Date.now();
      const next = menuDirection(menu.move);
      let step: MenuDirection | null = null;
      if (next === null) {
        direction = null;
      } else if (next !== direction) {
        direction = next;
        repeatAt = now + REPEAT_DELAY_MS;
        step = next;
      } else if (now >= repeatAt) {
        repeatAt = now + REPEAT_RATE_MS;
        step = next;
      }

      if (!top.current()) return;
      for (const [name, pressed] of Object.entries(presses)) {
        if (pressed) latest.current[name as keyof typeof presses]?.();
      }
      if (step) latest.current[step]?.();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [enabled]);
}
