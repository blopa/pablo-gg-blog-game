import { describe, expect, it } from "vitest";
import { remarkHighlight } from "@/lib/markdown/remark-highlight";
import { toHtml } from "./pipeline";

describe("remarkHighlight", () => {
  it("wraps -#text#- in a mark", async () => {
    expect(await toHtml("a -#Zelda POSSESSES a timeline#- b", [remarkHighlight])).toBe(
      '<p>a <mark class="highlighted-text">Zelda POSSESSES a timeline</mark> b</p>',
    );
  });

  it("handles several highlights in one paragraph", async () => {
    const html = await toHtml("-#one#- and -#two#-", [remarkHighlight]);
    expect(html).toBe(
      '<p><mark class="highlighted-text">one</mark> and <mark class="highlighted-text">two</mark></p>',
    );
  });

  it("leaves text without markers untouched", async () => {
    expect(await toHtml("plain -# text", [remarkHighlight])).toBe("<p>plain -# text</p>");
  });

  it("ignores unclosed markers", async () => {
    expect(await toHtml("-#unclosed", [remarkHighlight])).toBe("<p>-#unclosed</p>");
  });

  it("does not touch inline code", async () => {
    const html = await toHtml("`-#code#-`", [remarkHighlight]);
    expect(html).toBe("<p><code>-#code#-</code></p>");
  });
});
