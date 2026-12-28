import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useToasts, { MAX_TOASTS, TOAST_MS } from "@/components/useToasts";
import { type GameEvents, createEmitter } from "@/lib/events";

const t = (en: string) => ({ en, "pt-br": en });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(paused = false) {
  const events = createEmitter<GameEvents>();
  const hook = renderHook(({ paused: stopped }) => useToasts(events, stopped), { initialProps: { paused } });
  return { events, ...hook };
}

describe("useToasts", () => {
  it("shows a toast, and removes it after a few seconds", () => {
    const { events, result } = setup();
    expect(result.current).toEqual([]);
    act(() => events.emit("toast", { kind: "post", post: "coding/a" }));
    expect(result.current.map((item) => item.toast)).toEqual([{ kind: "post", post: "coding/a" }]);
    act(() => vi.advanceTimersByTime(TOAST_MS - 1));
    expect(result.current).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toEqual([]);
  });

  it("keeps toasts in the order they came, each with its own time", () => {
    const { events, result } = setup();
    act(() => events.emit("toast", { kind: "item", name: t("Herb"), icon: "ui/plant.png", count: 1 }));
    act(() => vi.advanceTimersByTime(2000));
    act(() => events.emit("toast", { kind: "post", post: "coding/a" }));
    expect(result.current.map((item) => item.toast.kind)).toEqual(["item", "post"]);
    act(() => vi.advanceTimersByTime(TOAST_MS - 2000));
    expect(result.current.map((item) => item.toast.kind)).toEqual(["post"]);
  });

  it("replaces the save notice instead of stacking them", () => {
    const { events, result } = setup();
    act(() => events.emit("toast", { kind: "saved" }));
    act(() => events.emit("toast", { kind: "saved" }));
    act(() => events.emit("toast", { kind: "unavailable" }));
    expect(result.current.map((item) => item.toast.kind)).toEqual(["unavailable"]);
  });

  it("does not replace a pickup with a save notice", () => {
    const { events, result } = setup();
    act(() => events.emit("toast", { kind: "item", name: t("Herb"), icon: "x.png", count: 2 }));
    act(() => events.emit("toast", { kind: "saved" }));
    expect(result.current).toHaveLength(2);
  });

  it(`shows at most ${MAX_TOASTS}, dropping the oldest`, () => {
    const { events, result } = setup();
    for (let i = 0; i < MAX_TOASTS + 2; i++) act(() => events.emit("toast", { kind: "post", post: `coding/p${i}` }));
    expect(result.current).toHaveLength(MAX_TOASTS);
    expect((result.current[0].toast as { post: string }).post).toBe("coding/p2");
  });

  it("lets go of every toast when several come in the same frame", () => {
    const { events, result } = setup();
    act(() => {
      for (const post of ["a", "b", "c", "d"]) events.emit("toast", { kind: "post", post: `coding/${post}` });
    });
    expect(result.current).toHaveLength(4);
    act(() => vi.advanceTimersByTime(TOAST_MS + 200));
    expect(result.current).toEqual([]);
  });

  it("stops the clocks while paused, and goes on with the time that was left", () => {
    const { events, result, rerender } = setup();
    act(() => events.emit("toast", { kind: "post", post: "coding/a" }));
    act(() => vi.advanceTimersByTime(2000));
    rerender({ paused: true });
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current).toHaveLength(1);
    rerender({ paused: false });
    act(() => vi.advanceTimersByTime(1100));
    expect(result.current).toHaveLength(1);
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toEqual([]);
  });

  it("takes toasts that arrive while paused, and starts their clocks when it resumes", () => {
    const { events, result, rerender } = setup(true);
    act(() => events.emit("toast", { kind: "saved" }));
    act(() => vi.advanceTimersByTime(TOAST_MS * 2));
    expect(result.current).toHaveLength(1);
    rerender({ paused: false });
    act(() => vi.advanceTimersByTime(TOAST_MS));
    expect(result.current).toEqual([]);
  });

  it("stops listening, and cancels its timers, when it unmounts", () => {
    const { events, result, unmount } = setup();
    act(() => events.emit("toast", { kind: "saved" }));
    unmount();
    expect(() => {
      events.emit("toast", { kind: "saved" });
      vi.advanceTimersByTime(TOAST_MS * 2);
    }).not.toThrow();
    expect(result.current).toHaveLength(1);
  });
});
