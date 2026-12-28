import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadGameStrings } from "@/lib/strings";
import GamePage, { generateMetadata } from "@/app/[lang]/page";

// The canvas pulls in Phaser, which needs a real browser; the page only has to mount it.
vi.mock("@/components/GameCanvas", () => ({ default: ({ categories }: { categories: Record<string, string> }) => <div data-testid="canvas">{categories.coding}</div> }));

const props = (lang: string) => ({ params: Promise.resolve({ lang }) }) as never;

describe("/[lang]", () => {
  it("renders the game window in the page's language", async () => {
    const html = renderToStaticMarkup(await GamePage(props("pt-br")));
    expect(html).toContain("As Páginas Perdidas");
    expect(html).toContain("Voltar pro blog");
    expect(html).toContain('href="https://pablo.gg/pt-br/"');
    // What the blog calls its categories comes from the saved copy of its API.
    expect(html).toContain('<div data-testid="canvas">Programação</div>');
  });

  it("does not say that touch is missing (it is not), and leaves the controls hint to the canvas, from controls.json", async () => {
    const html = renderToStaticMarkup(await GamePage(props("en")));
    expect(html).not.toContain("needs a keyboard");
    // The keys are not written here: they cannot drift from the bindings if the page does not spell them out.
    expect(html).not.toContain("Attack: Z or X");
  });

  it("has a single h1, for screen readers", async () => {
    const html = renderToStaticMarkup(await GamePage(props("en")));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="sr-only">The Lost Pages</h1>');
  });

  it("has hreflang links and stays out of search results while it is being built", async () => {
    const metadata = await generateMetadata(props("en"));
    expect(metadata.title).toBe("The Lost Pages");
    expect(metadata.alternates?.canonical).toBe("en/");
    expect(metadata.alternates?.languages).toMatchObject({ en: "en/", "pt-BR": "pt-br/" });
    expect(metadata.robots).toEqual({ index: false });
  });

  it("rejects unknown languages", async () => {
    await expect(GamePage(props("xx"))).rejects.toThrow();
    await expect(generateMetadata(props("xx"))).rejects.toThrow();
  });
});

describe("game strings", () => {
  const en = loadGameStrings("en") as Record<string, string>;
  const pt = loadGameStrings("pt-br") as Record<string, string>;

  it("has the same keys in both languages, none empty", () => {
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
    for (const dict of [en, pt]) for (const [key, value] of Object.entries(dict)) expect(value.trim(), key).not.toBe("");
  });

  it("uses the same {holes} in both languages", () => {
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(en)) expect(holes(pt[key]), key).toEqual(holes(en[key]));
  });
});
