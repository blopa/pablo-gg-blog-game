import { afterEach, describe, expect, it, vi } from "vitest";
import { fitElement, fitScreen, watchFit } from "@/lib/screen";

describe("fitScreen", () => {
  it("is a whole number of screen pixels to a game pixel", () => {
    expect(fitScreen(1152, 648)).toEqual({ pixel: 3, width: 384, height: 216 });
    expect(fitScreen(1920, 1080)).toEqual({ pixel: 5, width: 384, height: 216 });
    // A laptop with two screen pixels to a CSS one can show half steps.
    expect(fitScreen(1440, 900, 2).pixel).toBe(3.5);
  });

  it("covers the whole screen, never short of its edge", () => {
    for (const [width, height, density] of [[1366, 768, 1], [844, 390, 3], [390, 844, 3], [1001, 555, 1.25]]) {
      const fit = fitScreen(width, height, density);
      expect(fit.width * fit.pixel).toBeGreaterThanOrEqual(width);
      expect(fit.height * fit.pixel).toBeGreaterThanOrEqual(height);
      expect((fit.width - 1) * fit.pixel).toBeLessThan(width);
      expect(Number.isInteger(Math.round(fit.pixel * density * 1000) / 1000)).toBe(true);
    }
  });

  it("does not make a phone's pixels tiny, held either way", () => {
    expect(fitScreen(844, 390, 3).pixel).toBeCloseTo(5 / 3);
    expect(fitScreen(390, 844, 3).pixel).toBeCloseTo(5 / 3);
  });

  it("survives a screen of nothing and a strange density", () => {
    expect(fitScreen(0, 0)).toEqual({ pixel: 1, width: 1, height: 1 });
    expect(fitScreen(1152, 648, 0).pixel).toBe(3);
    expect(fitScreen(1152, 648, Number.NaN).pixel).toBe(3);
  });
});

describe("watchFit", () => {
  afterEach(() => vi.unstubAllGlobals());
  const box = (width: number, height: number) => ({ getBoundingClientRect: () => ({ width, height }) }) as unknown as Element;

  it("reads the element with the page's density", () => {
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    expect(fitElement(box(1152, 648)).pixel).toBe(3);
  });

  it("reports a change until it is told to stop", () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal("window", {
      devicePixelRatio: 1,
      addEventListener: (name: string, run: () => void) => listeners.set(name, run),
      removeEventListener: (name: string) => listeners.delete(name),
    });
    const observed: unknown[] = [];
    const disconnect = vi.fn();
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(run: () => void) {
          resized = run;
        }
        observe = (element: unknown) => observed.push(element);
        disconnect = disconnect;
      },
    );
    const seen: number[] = [];
    const element = box(1920, 1080);
    const stop = watchFit(element, (fit) => seen.push(fit.pixel));
    expect(observed).toEqual([element]);
    resized();
    listeners.get("resize")!();
    expect(seen).toEqual([5, 5]);
    stop();
    expect(disconnect).toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});
