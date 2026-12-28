import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { remarkHighlight } from "@/lib/markdown/remark-highlight";
import { remarkMermaid } from "@/lib/markdown/remark-mermaid";
import { remarkYoutube } from "@/lib/markdown/remark-youtube";
import { remarkGameMedia, resolveUrl } from "@/lib/markdown/remark-game-media";

// The same plugins, in the same order, as the book reader, rendered with react-markdown's defaults.
const html = async (markdown: string) =>
  renderToStaticMarkup(
    <Markdown skipHtml remarkPlugins={[remarkGfm, remarkMermaid, remarkYoutube, remarkGameMedia, remarkHighlight]}>
      {markdown}
    </Markdown>,
  );

describe("resolveUrl", () => {
  it("points the relative upload paths of a post at the blog's /uploads/", () => {
    expect(resolveUrl("../../uploads/blog/2020/05/a.jpg")).toBe("https://pablo.gg/uploads/blog/2020/05/a.jpg");
    expect(resolveUrl("../uploads/x.png")).toBe("https://pablo.gg/uploads/x.png");
    expect(resolveUrl("./uploads/x.png")).toBe("https://pablo.gg/uploads/x.png");
  });

  it("points a path of the site at the blog: a post that links to another one", () => {
    expect(resolveUrl("/en/blog/coding/my-post/")).toBe("https://pablo.gg/en/blog/coding/my-post/");
    expect(resolveUrl("/uploads/a.jpg")).toBe("https://pablo.gg/uploads/a.jpg");
  });

  it("leaves other origins, protocol, anchor and unknown relative URLs alone", () => {
    for (const url of ["https://example.com/a.jpg", "//cdn.example.com/a.jpg", "#top", "mailto:a@b.c", "other/a.jpg", "../../covers/a.png"]) {
      expect(resolveUrl(url)).toBe(url);
    }
  });
});

describe("remarkGameMedia", () => {
  it("serves post images from the blog, lazily", async () => {
    const out = await html("![Saci](../../uploads/blog/2008/09/saci.gif)");
    expect(out).toContain('src="https://pablo.gg/uploads/blog/2008/09/saci.gif"');
    expect(out).toContain('loading="lazy"');
    expect(out).toContain('alt="Saci"');
  });

  it("unwraps an image that links to its full-size file, and fixes other links", async () => {
    const out = await html("[![](../../uploads/a/thumb.jpg)](../../uploads/a/full.jpg)\n\n[a post](../../uploads/doc.pdf) and [out](https://example.com)");
    expect(out).toContain('<img src="https://pablo.gg/uploads/a/thumb.jpg"');
    expect(out).not.toContain("<a href=\"https://pablo.gg/uploads/a/full.jpg\"");
    expect(out).toContain('href="https://pablo.gg/uploads/doc.pdf"');
    expect(out).toContain('href="https://example.com"');
  });

  it("turns a video file into a <video> with controls", async () => {
    const out = await html("![](../../uploads/clip.mp4)");
    expect(out).toMatch(/<video[^>]*src="https:\/\/pablo.gg\/uploads\/clip.mp4"/);
    expect(out).toContain("controls");
  });

  it("marks an Instagram embed as unsupported, with no iframe", async () => {
    const out = await html("Before\n\n![instagram](C1OpOUzsfwd)\n\nAfter");
    expect(out).toContain('data-unsupported="instagram"');
    expect(out).not.toContain("iframe");
    expect(out).not.toContain("C1OpOUzsfwd");
    expect(out).toContain("Before");
    expect(out).toContain("After");
  });

  it("marks a block of raw HTML as unsupported and never passes it through", async () => {
    const out = await html('Intro\n\n<div onclick="alert(1)"><script>alert(2)</script></div>\n\nOutro');
    expect(out).toContain('data-unsupported="html"');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("onclick");
    expect(out).toContain("Outro");
  });

  it("drops inline HTML quietly, like the site", async () => {
    const out = await html("one<br>two <kbd>k</kbd>");
    expect(out).not.toContain("data-unsupported");
    expect(out).not.toContain("<br");
  });

  it("makes a carousel of images on adjacent lines (the shared gallery plugin)", async () => {
    const out = await html("![a](../../uploads/a.jpg)\n![b](../../uploads/b.jpg)");
    expect(out).toContain('class="post-gallery"');
    expect(out.match(/<figure/g)).toHaveLength(2);
  });

  it("keeps the shared plugins working in the same pipeline: YouTube, mermaid, highlight", async () => {
    const out = await html("`youtube: https://www.youtube.com/watch?v=abcdefghijk`\n\n```mermaid\ngraph TD; A-->B\n```\n\n-#marked#-");
    expect(out).toContain('data-youtube="abcdefghijk"');
    expect(out).toContain("data-mermaid");
    expect(out).toContain('class="highlighted-text"');
    expect(out).toContain(">marked</mark>");
  });
});
