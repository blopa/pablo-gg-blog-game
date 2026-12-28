import { afterEach, describe, expect, it, vi } from "vitest";
import { CSS_IMAGES, cssImageVar, cssImageVars } from "@/lib/asset-base";
import { withBase } from "@/lib/base-path";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("withBase", () => {
  it("puts the base path in front of a root-absolute path, and leaves it alone without one", () => {
    expect(withBase("/gnaf-logo.svg", "/pablo-gg-blog-game")).toBe("/pablo-gg-blog-game/gnaf-logo.svg");
    expect(withBase("/gnaf-logo.svg", "")).toBe("/gnaf-logo.svg");
  });

  it("reads NEXT_PUBLIC_BASE_PATH, and everything the game loads follows it: the files and the posts", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/pablo-gg-blog-game");
    vi.resetModules();
    expect((await import("@/lib/base-path")).GAME_BASE).toBe("/pablo-gg-blog-game/game");
    expect((await import("@/lib/api")).GAME_API_BASE).toBe("/pablo-gg-blog-game/game/blog");
  });

  it("is empty when nothing is set: a local build is served from the root", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "");
    vi.resetModules();
    expect((await import("@/lib/base-path")).GAME_BASE).toBe("/game");
  });
});

describe("the stylesheet's pictures", () => {
  it("get a custom property named after the file, with a full url under the base", () => {
    expect(cssImageVar("ui/box_dark.png")).toBe("--img-ui-box_dark");
    const vars = cssImageVars("/pablo-gg-blog-game/game");
    expect(Object.keys(vars)).toHaveLength(CSS_IMAGES.length);
    expect(vars["--img-ui-box_dark"]).toBe('url("/pablo-gg-blog-game/game/ui/box_dark.png")');
  });
});
