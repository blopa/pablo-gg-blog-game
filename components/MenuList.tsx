"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useKeys } from "./ControlsContext";
import { useIsTopLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

export type MenuItem = {
  id: string;
  label: string;
  /** Shown but cannot be chosen, and the cursor skips it. */
  disabled?: boolean;
  /** A link (a full url): choosing it follows it, like clicking. */
  href?: string;
  /** The link leaves the game: it opens in a new tab, so the game stays where it is. */
  external?: boolean;
  /** A second line under the label. */
  detail?: string;
};

type Props = {
  items: MenuItem[];
  /** The accessible name of the menu. */
  label: string;
  onSelect: (id: string) => void;
  /** The item the cursor starts on (the first one that can be chosen by default). */
  initial?: string;
};

/**
 * A vertical menu for the keyboard, the gamepad and the mouse: the menu_up and menu_down keys (or the
 * d-pad) move over what can be chosen, confirm chooses, a click chooses. The cursor has a visible focus
 * ring. It acts only while the overlay it sits in is the top one.
 */
export default function MenuList({ items, label, onSelect, initial }: Props) {
  const listId = useId();
  const isTop = useIsTopLayer();
  const is = useKeys();
  const firstEnabled = Math.max(0, items.findIndex((item) => !item.disabled));
  const [current, setCurrent] = useState(() => {
    const start = initial ? items.findIndex((item) => item.id === initial && !item.disabled) : -1;
    return start >= 0 ? start : firstEnabled;
  });
  const anchors = useRef<Record<string, HTMLAnchorElement | null>>({});

  const live = useRef({ items, current, onSelect });
  useEffect(() => {
    live.current = { items, current, onSelect };
  });

  const move = (step: 1 | -1) => {
    const { items: list, current: from } = live.current;
    for (let offset = 1; offset <= list.length; offset++) {
      const next = (from + step * offset + list.length * offset) % list.length;
      if (!list[next].disabled) return setCurrent(next);
    }
  };
  const choose = (index: number) => {
    const item = live.current.items[index];
    if (!item || item.disabled) return;
    if (item.href) anchors.current[item.id]?.click();
    else live.current.onSelect(item.id);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_up", event)) move(-1);
      else if (is("menu_down", event)) move(1);
      else if (is("confirm", event) && !event.repeat) choose(live.current.current);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTop, is]);

  useGamepad({ up: () => move(-1), down: () => move(1), confirm: () => choose(live.current.current) });

  return (
    <ul role="menu" aria-label={label} aria-activedescendant={`${listId}-${current}`} className="flex flex-col gap-1">
      {items.map((item, index) => {
        const selected = index === current;
        const classes = [
          "flex items-center gap-2 px-3 py-1.5 text-base sm:text-lg",
          item.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
          selected ? "bg-[var(--game-hover)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : "",
        ].join(" ");
        const marker = (
          <span
            aria-hidden="true"
            data-menu-marker=""
            className={`h-0 w-0 shrink-0 border-y-[6px] border-l-[8px] border-y-transparent border-l-[var(--game-focus)] ${selected ? "" : "invisible"}`}
          />
        );
        return (
          <li
            key={item.id}
            id={`${listId}-${index}`}
            role="menuitem"
            aria-disabled={item.disabled || undefined}
            onMouseEnter={() => !item.disabled && setCurrent(index)}
            onClick={item.href ? undefined : () => choose(index)}
            className={item.href ? undefined : classes}
          >
            {item.href && item.external ? (
              <a
                ref={(element) => {
                  anchors.current[item.id] = element;
                }}
                href={item.href}
                target="_blank"
                rel="noreferrer noopener"
                tabIndex={-1}
                className={classes}
              >
                {marker}
                <span>
                  {item.label}
                  {item.detail && <span className="block text-xs text-[var(--game-text-dim)]">{item.detail}</span>}
                </span>
              </a>
            ) : item.href ? (
              <a
                ref={(element) => {
                  anchors.current[item.id] = element;
                }}
                href={item.href}
                tabIndex={-1}
                className={classes}
              >
                {marker}
                {item.label}
              </a>
            ) : (
              <>
                {marker}
                <span>
                  {item.label}
                  {item.detail && <span className="block text-xs text-[var(--game-text-dim)]">{item.detail}</span>}
                </span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
