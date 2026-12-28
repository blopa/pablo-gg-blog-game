import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BookReader from "@/components/BookReader";
import { postApi } from "@/lib/api";
import { loadGameStrings } from "@/lib/strings";
import { mockGamepad } from "./helpers";

const labels = loadGameStrings("en");

const summary = (over: Record<string, unknown> = {}) => ({
  url: "/en/blog/coding/my-post/",
  api: "/en/blog/coding/my-post.json",
  title: "My post",
  subtitle: "A subtitle",
  date: "2024-05-01",
  category: "coding",
  tags: [],
  readingTime: 7,
  excerpt: "",
  translation: { locale: "pt-br", url: "/pt-br/blog/coding/meu-post/", api: "/pt-br/blog/coding/meu-post.json" },
  ...over,
});

const CONTENT = [
  "Opening paragraph with **bold** and [a link](https://example.com).",
  "",
  "## Why",
  "",
  "- one",
  "- two",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
  "",
  "```js",
  "const answer = 42;",
  "```",
  "",
  "![A saci](../../uploads/blog/2008/09/saci.gif)",
].join("\n");

type Body = unknown;
/** Answers fetches from a table of path to body (or a status number / an Error). */
function serve(routes: Record<string, Body | number | Error>) {
  const fetch = vi.fn(async (path: string) => {
    const route = routes[path];
    if (route instanceof Error) throw route;
    if (typeof route === "number") return { ok: false, status: route, json: async () => ({}) };
    if (route === undefined) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => route };
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const okRoutes = (content = CONTENT) => ({
  "/game/blog/en/blog.json": [summary()],
  "/game/blog/en/blog/coding/my-post.json": { ...summary(), content, comments: [], related: [] },
});

const open = (props: Partial<Parameters<typeof BookReader>[0]> = {}) => {
  const onClose = vi.fn();
  const view = render(<BookReader postId="coding/my-post" lang="en" labels={labels} onClose={onClose} {...props} />);
  return { onClose, ...view };
};
const loaded = () => screen.findByRole("heading", { name: "My post", level: 3 });

const scrollBy = vi.fn();
const scrollTo = vi.fn();

beforeEach(() => {
  postApi.clear();
  scrollBy.mockReset();
  scrollTo.mockReset();
  HTMLElement.prototype.scrollBy = scrollBy as never;
  HTMLElement.prototype.scrollTo = scrollTo as never;
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 500 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  postApi.clear();
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
});

describe("BookReader loading", () => {
  it("shows that it is opening the book, then the post", async () => {
    serve(okRoutes());
    open();
    expect(screen.getByRole("status")).toHaveTextContent("Opening the book...");
    expect(screen.getByRole("dialog", { name: "Reading" })).toBeInTheDocument();
    await loaded();
    expect(screen.queryByText("Opening the book...")).toBeNull();
    expect(screen.getByRole("dialog", { name: "My post" })).toBeInTheDocument();
  });

  it("pads the text away from the pixel frame", async () => {
    serve(okRoutes());
    open();
    await loaded();
    const dialog = screen.getByRole("dialog", { name: "My post" });
    expect(dialog).toHaveClass("pixel-frame", "px-4", "py-3");
  });

  it("fetches the list to find the post's file, then the post: two requests, the same origin", async () => {
    const fetch = serve(okRoutes());
    open();
    await loaded();
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/game/blog/en/blog.json", "/game/blog/en/blog/coding/my-post.json"]);
  });

  it("shows the title, subtitle, date and reading time", async () => {
    serve(okRoutes());
    open();
    const article = (await loaded()).closest("article")!;
    expect(article).toHaveTextContent("A subtitle");
    expect(article).toHaveTextContent("May 1, 2024 · 7 min read");
  });

  it("shows the Portuguese post on the Portuguese page, found by the English id", async () => {
    serve({
      "/game/blog/pt-br/blog.json": [summary({ url: "/pt-br/blog/coding/meu-post/", api: "/pt-br/blog/coding/meu-post.json", title: "Meu post", translation: { locale: "en", url: "/en/blog/coding/my-post/", api: "" } })],
      "/game/blog/pt-br/blog/coding/meu-post.json": { ...summary({ url: "/pt-br/blog/coding/meu-post/", title: "Meu post" }), content: "Olá" },
    });
    open({ lang: "pt-br", labels: loadGameStrings("pt-br") });
    expect(await screen.findByRole("heading", { name: "Meu post", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ler no blog/ })).toHaveAttribute("href", "https://pablo.gg/pt-br/blog/coding/meu-post/");
  });
});

describe("BookReader markdown", () => {
  it("renders the post's markdown: paragraphs, bold, headings, lists, tables and code", async () => {
    serve(okRoutes());
    const { container } = open();
    await loaded();
    const body = container.querySelector(".post-content")!;
    expect(within(body as HTMLElement).getByRole("heading", { name: "Why", level: 2 })).toBeInTheDocument();
    expect(body.querySelector("strong")).toHaveTextContent("bold");
    expect(within(body as HTMLElement).getAllByRole("listitem")).toHaveLength(2);
    expect(within(body as HTMLElement).getByRole("table")).toBeInTheDocument();
    expect(body.querySelector("pre code")).toHaveTextContent("const answer = 42;");
  });

  it("points images at the blog's uploads", async () => {
    serve(okRoutes());
    open();
    await loaded();
    expect(screen.getByRole("img", { name: "A saci" })).toHaveAttribute("src", "https://pablo.gg/uploads/blog/2008/09/saci.gif");
  });

  it("opens links in a new tab, without a referrer", async () => {
    serve(okRoutes());
    open();
    await loaded();
    const link = screen.getByRole("link", { name: "a link" });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  it("does not let a javascript: link through", async () => {
    serve(okRoutes("[click me](javascript:alert(1))"));
    open();
    await loaded();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it("shows an image gallery as a carousel", async () => {
    serve(okRoutes("![a](../../uploads/a.jpg)\n![b](../../uploads/b.jpg)"));
    open();
    await loaded();
    const carousel = screen.getByRole("region", { name: "Photo gallery", hidden: false });
    expect(carousel.querySelectorAll("img")).toHaveLength(2);
  });

  it("shows a YouTube embed as a play button, with no iframe until it is pressed", async () => {
    serve(okRoutes("`youtube: https://www.youtube.com/watch?v=abcdefghijk`"));
    const { container } = open();
    await loaded();
    expect(screen.getByRole("button", { name: "Play video" })).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("highlights -#text#- like the blog", async () => {
    serve(okRoutes("This is -#important#- stuff"));
    const { container } = open();
    await loaded();
    expect(container.querySelector("mark.highlighted-text")).toHaveTextContent("important");
  });

  it("falls back to 'read this part on the blog', linking to the post, for an Instagram embed", async () => {
    serve(okRoutes("Before\n\n![instagram](C1OpOUzsfwd)\n\nAfter"));
    const { container } = open();
    await loaded();
    const note = screen.getByRole("note");
    const link = within(note).getByRole("link", { name: "Read this part on the blog" });
    expect(link).toHaveAttribute("href", "https://pablo.gg/en/blog/coding/my-post/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container).toHaveTextContent("After");
  });

  it("falls back the same way for a block of raw HTML, and never renders it", async () => {
    serve(okRoutes('Intro\n\n<div onclick="alert(1)"><script>window.hacked = true</script><b>raw</b></div>\n\nOutro'));
    const { container } = open();
    await loaded();
    expect(screen.getByRole("note")).toHaveTextContent("Read this part on the blog");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
    expect(container).not.toHaveTextContent("raw");
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });
});

describe("BookReader: the link to the blog", () => {
  it("shows 'Read on the blog' with the real URL, opening in a new tab, as soon as the post is known", async () => {
    serve(okRoutes());
    open();
    const link = await screen.findByRole("link", { name: /Read on the blog/ });
    expect(link).toHaveAttribute("href", "https://pablo.gg/en/blog/coding/my-post/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  it("is still there when the post itself fails to load", async () => {
    serve({ "/game/blog/en/blog.json": [summary()], "/game/blog/en/blog/coding/my-post.json": 500 });
    open();
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: /Read on the blog/ })).toHaveAttribute("href", "https://pablo.gg/en/blog/coding/my-post/");
  });
});

describe("BookReader errors", () => {
  it("says there is no connection, and tries again", async () => {
    const fetch = serve({ "/game/blog/en/blog.json": new TypeError("Failed to fetch") });
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection");
    expect(screen.queryByText("Opening the book...")).toBeNull();

    fetch.mockImplementation(async (path: string) => ({ ok: true, status: 200, json: async () => (path === "/game/blog/en/blog.json" ? [summary()] : { ...summary(), content: "Back online" }) }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await loaded()).toBeInTheDocument();
    expect(screen.getByText("Back online")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains a missing API (the posts are written at build time, so `next dev` has none)", async () => {
    serve({});
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("The post files are written when the site is built");
  });

  it("shows a generic error for any other failure, and for a post the blog does not have", async () => {
    serve({ "/game/blog/en/blog.json": [summary()], "/game/blog/en/blog/coding/my-post.json": 500 });
    const first = open();
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be opened");
    first.unmount();

    postApi.clear();
    serve({ "/game/blog/en/blog.json": [summary()] });
    open({ postId: "coding/not-a-post" });
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be opened");
  });

  it("still closes from an error", async () => {
    serve({});
    const { onClose } = open();
    await screen.findByRole("alert");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("BookReader keys", () => {
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, ...init });
    act(() => void window.dispatchEvent(event));
    return event;
  };

  it("closes on Escape and with the button, and not on a held Escape", async () => {
    serve(okRoutes());
    const { onClose } = open();
    await loaded();
    press("Escape", { repeat: true });
    expect(onClose).not.toHaveBeenCalled();
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("scrolls a line with the arrows and W and S", async () => {
    serve(okRoutes());
    open();
    await loaded();
    expect(press("ArrowDown").defaultPrevented).toBe(true);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 56, behavior: "auto" });
    press("ArrowUp");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -56, behavior: "auto" });
    press("s");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 56, behavior: "auto" });
    press("W");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -56, behavior: "auto" });
  });

  it("scrolls a page with Page Up, Page Down and Space (Shift+Space goes up)", async () => {
    serve(okRoutes());
    open();
    await loaded();
    press("PageDown");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 450, behavior: "auto" });
    press("PageUp");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -450, behavior: "auto" });
    press(" ");
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 450, behavior: "auto" });
    press(" ", { shiftKey: true });
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -450, behavior: "auto" });
  });

  it("jumps to the start and the end with Home and End", async () => {
    serve(okRoutes());
    open();
    await loaded();
    press("Home");
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "auto" });
    press("End");
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("leaves other keys, and keys with a modifier, to the browser", async () => {
    serve(okRoutes());
    open();
    await loaded();
    expect(press("x").defaultPrevented).toBe(false);
    expect(press("ArrowDown", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("takes the focus when it opens and gives it back when it closes", async () => {
    serve(okRoutes());
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const { unmount } = open();
    expect(screen.getByRole("dialog", { name: "Reading" })).toHaveFocus();
    await loaded();
    unmount();
    expect(outside).toHaveFocus();
    outside.remove();
  });
});

describe("BookReader with a gamepad", () => {
  const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  it("scrolls with the stick, by how far it is pushed", async () => {
    const pad = mockGamepad();
    serve(okRoutes());
    open();
    await loaded();
    pad.stick(0, 1);
    await wait(120);
    const down = scrollBy.mock.calls.map(([arg]) => (arg as { top: number }).top);
    expect(down.length).toBeGreaterThan(0);
    expect(down.every((top) => top > 0)).toBe(true);

    scrollBy.mockReset();
    pad.stick(0, -1);
    await wait(120);
    expect(scrollBy.mock.calls.length).toBeGreaterThan(0);
    expect(scrollBy.mock.calls.every(([arg]) => (arg as { top: number }).top < 0)).toBe(true);

    scrollBy.mockReset();
    pad.stick(0, 0.1);
    await wait(60);
    expect(scrollBy).not.toHaveBeenCalled();
    pad.restore();
  });

  it("scrolls with the d-pad", async () => {
    const pad = mockGamepad();
    serve(okRoutes());
    open();
    await loaded();
    pad.hold({ down: true });
    await wait(80);
    expect(scrollBy).toHaveBeenCalled();
    pad.restore();
  });

  it("closes with B", async () => {
    const pad = mockGamepad();
    serve(okRoutes());
    const { onClose } = open();
    await loaded();
    pad.hold({ b: true });
    await wait(60);
    expect(onClose).toHaveBeenCalledTimes(1);
    pad.restore();
  });

  it("does not scroll while another overlay is on top of it", async () => {
    const pad = mockGamepad();
    serve(okRoutes());
    const { rerender } = open();
    await loaded();
    const { OnTop } = await import("./OnTop");
    rerender(
      <>
        <BookReader postId="coding/my-post" lang="en" labels={labels} onClose={vi.fn()} />
        <OnTop />
      </>,
    );
    scrollBy.mockReset();
    pad.stick(0, 1);
    await wait(80);
    expect(scrollBy).not.toHaveBeenCalled();
    pad.restore();
  });
});

describe("BookReader leafing through the posts found", () => {
  const found = [
    { id: "tips/new", title: "The newest" },
    { id: "coding/my-post", title: "My post" },
    { id: "games/old", title: "The oldest" },
  ];

  it("turns to the newer and the older one, with the buttons and with left and right", async () => {
    serve(okRoutes());
    const onTurn = vi.fn();
    open({ found, onTurn });
    await loaded();
    expect(screen.getByText("2/3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Newer:\s*The newest/ }));
    fireEvent.click(screen.getByRole("button", { name: /Older:\s*The oldest/ }));
    fireEvent.keyDown(window, { key: "ArrowLeft", code: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight", repeat: true });
    expect(onTurn.mock.calls.map(([id]) => id)).toEqual(["tips/new", "games/old", "tips/new", "games/old"]);
  });

  it("has nowhere to turn at the ends, or with one post", async () => {
    serve(okRoutes());
    const onTurn = vi.fn();
    const { unmount } = open({ found: found.slice(1), onTurn });
    await loaded();
    expect(screen.queryByRole("button", { name: /Newer/ })).toBeNull();
    fireEvent.keyDown(window, { key: "ArrowLeft", code: "ArrowLeft" });
    expect(onTurn).not.toHaveBeenCalled();
    unmount();
    open({ found: [found[1]], onTurn });
    await loaded();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("BookReader keeping your place", () => {
  let scrollHeight = 2500;
  beforeEach(() => {
    scrollHeight = 2500;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => scrollHeight });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    vi.useRealTimers();
  });
  const scrollTo = (top: number) => {
    const page = screen.getByRole("region", { name: "My post" });
    page.scrollTop = top;
    fireEvent.scroll(page);
    return page;
  };
  const bar = () => document.querySelector("[data-progress]")!.getAttribute("data-progress");

  it("shows how far down the post is, and says once that its end was reached", async () => {
    serve(okRoutes());
    const onRead = vi.fn();
    open({ onRead });
    await loaded();
    expect(bar()).toBe("0");
    scrollTo(1000);
    expect(bar()).toBe("50");
    expect(onRead).not.toHaveBeenCalled();
    scrollTo(1990);
    scrollTo(2000);
    expect(bar()).toBe("100");
    expect(onRead.mock.calls).toEqual([["coding/my-post"]]);
  });

  it("opens again where it was left", async () => {
    serve(okRoutes());
    const bookmarks = new Map<string, number>();
    const { unmount } = open({ bookmarks });
    await loaded();
    scrollTo(700);
    unmount();
    open({ bookmarks });
    await loaded();
    expect(screen.getByRole("region", { name: "My post" }).scrollTop).toBe(700);
  });

  it("counts a post too short to scroll as read, after a moment", async () => {
    scrollHeight = 500;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(okRoutes("One line."));
    const onRead = vi.fn();
    open({ onRead });
    await loaded();
    expect(onRead).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(3000));
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(bar()).toBe("100");
  });
});
