import { describe, expect, it } from "vitest";
import { WHITE, brightness, cssColor, filterColor, isHexColor, mixColors, parseColor, sameColor } from "@/lib/color";

describe("colours", () => {
  it("reads #rrggbb and nothing else", () => {
    expect(parseColor("#fee761")).toEqual([254, 231, 97]);
    expect(isHexColor("#FEE761")).toBe(true);
    for (const wrong of ["fee761", "#fee", "#fee76g", "", 5, null]) expect(isHexColor(wrong)).toBe(false);
  });

  it("mixes from one to the other", () => {
    expect(mixColors([0, 0, 0], [100, 200, 50], 0)).toEqual([0, 0, 0]);
    expect(mixColors([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
    expect(mixColors([0, 0, 0], [100, 200, 50], 1)).toEqual([100, 200, 50]);
  });

  it("sees a colour through another: white changes nothing, black leaves nothing", () => {
    expect(filterColor([10, 120, 240], WHITE)).toEqual([10, 120, 240]);
    expect(filterColor([10, 120, 240], [0, 0, 0])).toEqual([0, 0, 0]);
    expect(filterColor([255, 255, 255], [111, 128, 194])).toEqual([111, 128, 194]);
  });

  it("tells how bright a colour looks, writes it for a canvas, and compares two", () => {
    expect(brightness(WHITE)).toBeCloseTo(1);
    expect(brightness([0, 0, 0])).toBe(0);
    expect(brightness([0, 255, 0])).toBeGreaterThan(brightness([0, 0, 255]));
    expect(cssColor([1, 2, 3])).toBe("rgb(1, 2, 3)");
    expect(sameColor([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(sameColor([1, 2, 3], [1, 2, 4])).toBe(false);
  });
});
