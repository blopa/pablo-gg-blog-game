import { describe, expect, it } from "vitest";
import { parseYouTubeId, remarkYoutube } from "@/lib/markdown/remark-youtube";
import { toHtml } from "./pipeline";

describe("parseYouTubeId", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["http://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/ewfv4yfjgNs", "ewfv4yfjgNs"],
    ["https://www.youtube-nocookie.com/embed/ewfv4yfjgNs", "ewfv4yfjgNs"],
  ])("extracts the id from %s", (url, id) => {
    expect(parseYouTubeId(url)).toBe(id);
  });

  it("returns null for non-YouTube urls", () => {
    expect(parseYouTubeId("https://vimeo.com/123456789")).toBeNull();
    expect(parseYouTubeId("not a url")).toBeNull();
  });
});

describe("remarkYoutube", () => {
  it("turns a lone `youtube: URL` inline code into a placeholder div", async () => {
    const html = await toHtml("`youtube: https://www.youtube.com/watch?v=dQw4w9WgXcQ`", [
      remarkYoutube,
    ]);
    expect(html).toBe('<div data-youtube="dQw4w9WgXcQ"></div>');
  });

  it("is case-insensitive on the keyword and trims whitespace", async () => {
    const html = await toHtml("`YouTube:   https://youtu.be/dQw4w9WgXcQ `", [remarkYoutube]);
    expect(html).toBe('<div data-youtube="dQw4w9WgXcQ"></div>');
  });

  it("leaves ordinary inline code alone", async () => {
    const html = await toHtml("`const a = 1`", [remarkYoutube]);
    expect(html).toBe("<p><code>const a = 1</code></p>");
  });

  it("leaves inline code with a non-YouTube url alone", async () => {
    const html = await toHtml("`youtube: https://example.com/video`", [remarkYoutube]);
    expect(html).toContain("<code>");
    expect(html).not.toContain("data-youtube");
  });

  it("does not transform inline code in the middle of a sentence", async () => {
    const html = await toHtml("watch `youtube: https://youtu.be/dQw4w9WgXcQ` now", [remarkYoutube]);
    expect(html).not.toContain("data-youtube");
  });
});
