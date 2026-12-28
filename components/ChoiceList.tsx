"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useKeys } from "./ControlsContext";
import { useIsTopLayer } from "./overlayLayer";
import useGamepad from "./useGamepad";

export type ChoiceOption = { id: number; label: string; disabled?: boolean };

type Props = {
  options: ChoiceOption[];
  /** Called with the `id` of the option picked. */
  onChoose: (id: number) => void;
  /** The accessible name of the list: the question. */
  label: string;
  /** False while something else has the keys. */
  active?: boolean;
};

/**
 * The answers to a question. Move with the menu_up and menu_down keys or a gamepad's d-pad; pick with confirm
 * or a click; or press the number of the option (1 to 5). A disabled option is shown but cannot
 * be picked.
 */
export default function ChoiceList({ options, onChoose, label, active = true }: Props) {
  const listId = useId();
  const isTop = useIsTopLayer();
  const is = useKeys();
  const firstEnabled = Math.max(0, options.findIndex((option) => !option.disabled));
  const [current, setCurrent] = useState(firstEnabled);

  // The state the key handlers see, without re-adding them on every render.
  const live = useRef({ options, current, onChoose });
  useEffect(() => {
    live.current = { options, current, onChoose };
  });

  const move = (step: 1 | -1) => {
    const { options: list, current: from } = live.current;
    for (let offset = 1; offset <= list.length; offset++) {
      const next = (from + step * offset + list.length * offset) % list.length;
      if (!list[next].disabled) return setCurrent(next);
    }
  };
  const pick = (index: number) => {
    const option = live.current.options[index];
    if (option && !option.disabled) live.current.onChoose(option.id);
  };

  useEffect(() => {
    if (!active) return;
    // Phaser captures the arrows and Space (and prevents their default) before this runs, so a key that
    // is already prevented is still ours: no defaultPrevented check.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !isTop()) return;
      if (is("menu_up", event)) move(-1);
      else if (is("menu_down", event)) move(1);
      else if (is("confirm", event) && !event.repeat) pick(live.current.current);
      else if (/^[1-5]$/.test(event.key) && !event.repeat) pick(Number(event.key) - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, isTop, is]);

  useGamepad({ up: () => move(-1), down: () => move(1), confirm: () => pick(live.current.current) }, active);

  return (
    <ul role="listbox" aria-label={label} aria-activedescendant={`${listId}-${current}`} className="mt-2 flex flex-col gap-1">
      {options.map((option, index) => (
        <li
          key={option.id}
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === current}
          aria-disabled={option.disabled || undefined}
          onMouseEnter={() => !option.disabled && setCurrent(index)}
          onClick={() => pick(index)}
          className={[
            "flex cursor-pointer items-baseline gap-2 px-2 py-0.5",
            index === current ? "bg-[var(--game-hover)] outline-2 -outline-offset-2 outline-[var(--game-focus)]" : "",
            option.disabled ? "cursor-not-allowed opacity-50" : "",
          ].join(" ")}
        >
          <span aria-hidden="true" className="w-4 text-right text-[var(--game-text-dim)]">
            {index + 1}
          </span>
          <span>{option.label}</span>
        </li>
      ))}
    </ul>
  );
}
