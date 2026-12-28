import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PhotoCarousel from "@/components/PhotoCarousel";
import { loadGameStrings } from "@/lib/strings";

const gallery = (lang: "en" | "pt-br") => {
  const t = loadGameStrings(lang);
  return { name: t.gallery, previous: t.gallery_previous, next: t.gallery_next };
};

describe("PhotoCarousel", () => {
  it("scrolls in both directions and keeps the track keyboard accessible", () => {
    render(<PhotoCarousel labels={gallery("en")}><figure>Photo and caption</figure></PhotoCarousel>);
    const track = document.querySelector<HTMLElement>(".post-gallery")!;
    const scrollBy = vi.fn();
    track.scrollBy = scrollBy;
    Object.defineProperty(track, "clientWidth", { value: 500 });
    fireEvent.click(screen.getByRole("button", { name: "Scroll to next photos" }));
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 400, behavior: "smooth" });
    fireEvent.click(screen.getByRole("button", { name: "Scroll to previous photos" }));
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -400, behavior: "smooth" });
    expect(track).toHaveAttribute("tabindex", "0");
    expect(track.querySelector("figure")).toHaveTextContent("Photo and caption");
  });

  it("uses translated labels and respects reduced motion", () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    try {
      render(<PhotoCarousel labels={gallery("pt-br")}>Photos</PhotoCarousel>);
      const track = document.querySelector<HTMLElement>(".post-gallery")!;
      track.scrollBy = vi.fn();
      fireEvent.click(screen.getByRole("button", { name: "Ver próximas fotos" }));
      expect(track.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
    } finally {
      window.matchMedia = original;
    }
  });

  it("hides the arrows when every photo fits, and brings them back once the photos overflow", () => {
    let notify = () => {};
    const observed: Element[] = [];
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) { notify = callback; }
      observe(element: Element) { observed.push(element); }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const widths = { scrollWidth: 600, clientWidth: 800 };
    const descriptors = Object.fromEntries(Object.keys(widths).map((key) => [key, { configurable: true, get: () => widths[key as keyof typeof widths] }]));
    Object.defineProperties(HTMLElement.prototype, descriptors);
    try {
      render(<PhotoCarousel labels={gallery("en")}><figure>One</figure><figure>Two</figure></PhotoCarousel>);
      const track = document.querySelector<HTMLElement>(".post-gallery")!;
      // The track and each photo are watched, so a photo changing size re-measures too.
      expect(observed).toEqual([track, ...track.children]);
      expect(screen.queryByRole("button", { name: "Scroll to next photos" })).toBeNull();

      widths.scrollWidth = 1200;
      act(() => notify());
      expect(screen.getByRole("button", { name: "Scroll to next photos" })).toBeVisible();
    } finally {
      for (const key of Object.keys(widths)) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
      globalThis.ResizeObserver = original;
    }
  });
});
