import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChoiceList from "@/components/ChoiceList";
import { mockGamepad } from "./helpers";

const options = [
  { id: 10, label: "Who are you?" },
  { id: 11, label: "Give herb", disabled: true },
  { id: 12, label: "Heal me" },
  { id: 13, label: "Bye" },
];
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...init });
const selected = () => screen.getAllByRole("option").findIndex((option) => option.getAttribute("aria-selected") === "true");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ChoiceList", () => {
  const setup = (extra: Partial<React.ComponentProps<typeof ChoiceList>> = {}) => {
    const onChoose = vi.fn();
    render(<ChoiceList label="Answers" options={options} onChoose={onChoose} {...extra} />);
    return onChoose;
  };

  it("lists the options by number, with the first one selected", () => {
    setup();
    expect(screen.getByRole("listbox", { name: "Answers" })).toBeInTheDocument();
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["1Who are you?", "2Give herb", "3Heal me", "4Bye"]);
    expect(selected()).toBe(0);
  });

  it("starts on the first option that can be picked", () => {
    render(<ChoiceList label="Answers" onChoose={() => {}} options={[{ id: 1, label: "No", disabled: true }, { id: 2, label: "Yes" }]} />);
    expect(selected()).toBe(1);
  });

  it("moves with the arrows and with W and S, skipping what is disabled and wrapping around", () => {
    setup();
    press("ArrowDown");
    expect(selected()).toBe(2);
    press("s");
    expect(selected()).toBe(3);
    press("ArrowDown");
    expect(selected()).toBe(0);
    press("ArrowUp");
    expect(selected()).toBe(3);
    press("w");
    expect(selected()).toBe(2);
    press("W");
    expect(selected()).toBe(0);
  });

  it("picks the selected option with Enter or Space", () => {
    const onChoose = setup();
    press("ArrowDown");
    press("Enter");
    expect(onChoose).toHaveBeenLastCalledWith(12);
    press(" ");
    expect(onChoose).toHaveBeenCalledTimes(2);
  });

  it("picks by number with 1 to 5, ignoring a number past the last option and a disabled one", () => {
    const onChoose = setup();
    press("4");
    expect(onChoose).toHaveBeenLastCalledWith(13);
    press("1");
    expect(onChoose).toHaveBeenLastCalledWith(10);
    onChoose.mockClear();
    press("2");
    press("5");
    press("0");
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("picks with a click, and a click on a disabled option does nothing", () => {
    const onChoose = setup();
    fireEvent.click(screen.getByRole("option", { name: /Heal me/ }));
    expect(onChoose).toHaveBeenLastCalledWith(12);
    onChoose.mockClear();
    fireEvent.click(screen.getByRole("option", { name: /Give herb/ }));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("shows a disabled option as disabled and cannot select it with the mouse", () => {
    setup();
    const disabled = screen.getByRole("option", { name: /Give herb/ });
    expect(disabled).toHaveAttribute("aria-disabled", "true");
    fireEvent.mouseEnter(disabled);
    expect(selected()).toBe(0);
    fireEvent.mouseEnter(screen.getByRole("option", { name: /Bye/ }));
    expect(selected()).toBe(3);
  });

  it("ignores a held Enter and a modified key", () => {
    const onChoose = setup();
    press("Enter", { repeat: true });
    press("Enter", { metaKey: true });
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("still moves and picks on keys the game already prevented: Phaser captures the arrows and Space", () => {
    const onChoose = setup();
    for (const key of ["ArrowDown", " "]) {
      const event = new KeyboardEvent("keydown", { key, cancelable: true });
      event.preventDefault();
      fireEvent(window, event);
    }
    expect(onChoose).toHaveBeenCalledWith(12);
  });

  it("does not listen while it is not active", () => {
    const onChoose = setup({ active: false });
    press("Enter");
    press("1");
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("is driven by the d-pad and A", () => {
    const pad = mockGamepad();
    const onChoose = setup();
    pad.hold({ down: true });
    act(() => vi.advanceTimersByTime(50));
    expect(selected()).toBe(2);
    pad.hold({});
    act(() => vi.advanceTimersByTime(50));
    pad.hold({ a: true });
    act(() => vi.advanceTimersByTime(50));
    expect(onChoose).toHaveBeenLastCalledWith(12);
    pad.restore();
  });

  it("repeats a direction that is held, after a pause", () => {
    const pad = mockGamepad();
    setup();
    pad.hold({ down: true });
    act(() => vi.advanceTimersByTime(50));
    expect(selected()).toBe(2);
    act(() => vi.advanceTimersByTime(300));
    expect(selected()).toBe(2);
    act(() => vi.advanceTimersByTime(200));
    expect(selected()).toBe(3);
    pad.restore();
  });
});
