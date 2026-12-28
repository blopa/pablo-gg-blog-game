import { describe, expect, it } from "vitest";
import { cameraBounds } from "@/lib/camera";

describe("cameraBounds", () => {
  it("is the map itself when the map is bigger than the view", () => {
    expect(cameraBounds({ width: 1376, height: 768 }, { width: 384, height: 216 })).toEqual({ x: 0, y: 0, width: 1376, height: 768 });
  });

  it("centers a map smaller than the view, on both axes", () => {
    expect(cameraBounds({ width: 224, height: 144 }, { width: 384, height: 216 })).toEqual({ x: -80, y: -36, width: 384, height: 216 });
  });

  it("treats each axis on its own: a long narrow map scrolls one way and is centered the other", () => {
    expect(cameraBounds({ width: 1000, height: 100 }, { width: 384, height: 216 })).toEqual({ x: 0, y: -58, width: 1000, height: 216 });
  });

  it("leaves a map exactly the size of the view alone", () => {
    expect(cameraBounds({ width: 384, height: 216 }, { width: 384, height: 216 })).toEqual({ x: 0, y: 0, width: 384, height: 216 });
  });
});
