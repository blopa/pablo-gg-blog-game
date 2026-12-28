import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import useCoarsePointer from "@/components/useCoarsePointer";
import { mockMatchMedia } from "./helpers";

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
});

describe("useCoarsePointer", () => {
  it("returns false with a mouse (fine pointer)", () => {
    const media = mockMatchMedia({ "pointer: coarse": false });
    restoreMedia = media.restore;
    const { result } = renderHook(() => useCoarsePointer());
    expect(result.current).toBe(false);
  });

  it("returns true with a finger (coarse pointer)", () => {
    const media = mockMatchMedia({ "pointer: coarse": true });
    restoreMedia = media.restore;
    const { result } = renderHook(() => useCoarsePointer());
    expect(result.current).toBe(true);
  });

  it("returns false when matchMedia is not available", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: undefined });
    restoreMedia = () => Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: original });

    const { result } = renderHook(() => useCoarsePointer());
    expect(result.current).toBe(false);
  });

  it("follows changes between mouse and touch", () => {
    const media = mockMatchMedia({ "pointer: coarse": false });
    restoreMedia = media.restore;
    const { result } = renderHook(() => useCoarsePointer());
    expect(result.current).toBe(false);

    act(() => media.set("pointer: coarse", true));
    expect(result.current).toBe(true);

    act(() => media.set("pointer: coarse", false));
    expect(result.current).toBe(false);
  });

  it("cleans up its change listener on unmount", () => {
    const media = mockMatchMedia({ "pointer: coarse": false });
    restoreMedia = media.restore;
    const { unmount } = renderHook(() => useCoarsePointer());
    expect(media.listenerCount("pointer: coarse")).toBe(1);

    unmount();
    expect(media.listenerCount("pointer: coarse")).toBe(0);
    expect(() => act(() => media.set("pointer: coarse", true))).not.toThrow();
  });
});
