import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fonts", () => ({ fontVariables: "font-vars" }));

import Layout, { dynamicParams, generateStaticParams, metadata } from "@/app/[lang]/layout";
import { CSS_IMAGES, cssImageVar } from "@/lib/asset-base";

const props = (lang: string) => ({ params: Promise.resolve({ lang }), children: <p>child</p> }) as never;

describe("[lang] root layout", () => {
  it("builds one page per language and nothing else", () => {
    expect(generateStaticParams()).toEqual([{ lang: "en" }, { lang: "pt-br" }]);
    expect(dynamicParams).toBe(false);
  });

  it("sets the html language, the fonts and the content", async () => {
    const en = renderToStaticMarkup(await Layout(props("en")));
    expect(en).toContain('<html lang="en" class="font-vars"');
    expect(en).toContain("<p>child</p>");
    expect(renderToStaticMarkup(await Layout(props("pt-br")))).toContain('<html lang="pt-BR"');
  });

  it("sets every picture of the stylesheet on <html>, so the boxes are there before any JavaScript", async () => {
    const html = renderToStaticMarkup(await Layout(props("en")));
    for (const file of CSS_IMAGES) expect(html, file).toContain(`${cssImageVar(file)}:url(&quot;/game/${file}&quot;)`);
  });

  it("rejects an unknown language", async () => {
    await expect(Layout(props("xx"))).rejects.toThrow();
  });

  it("resolves its metadata against where the game is published", () => {
    expect(String(metadata.metadataBase)).toBe("https://blopa.github.io/pablo-gg-blog-game/");
  });
});
