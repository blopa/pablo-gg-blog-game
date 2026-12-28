import { describe, expect, it } from "vitest";
import { remarkGallery } from "@/lib/markdown/remark-gallery";
import { toHtml } from "./pipeline";

const render = (markdown: string) => toHtml(markdown, [remarkGallery]);

describe("remarkGallery", () => {
  it("keeps each photo inside its own carousel item", async () => {
    const html = await render('![a](a.jpg "First")\n![b](b.jpg "Second")');
    expect(html).toContain('class="post-gallery"');
    expect(html.match(/<figure /g)).toHaveLength(2);
    expect(html).toMatch(/<figure[^>]*><img[^>]*title="First"[^>]*><\/figure>/);
  });
  it.each([
    '![a](a.jpg)\n\n![b](b.jpg)',
    'Text ![a](a.jpg) ![b](b.jpg)',
    '![a](a.jpg)\n![](clip.mp4)',
    '![a](a.jpg)\n![instagram](code)',
  ])("leaves separate photos, prose and embeds alone: %s", async (markdown) => {
    expect(await render(markdown)).not.toContain("post-gallery");
  });
});
