"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export default function PhotoCarousel({ children, labels }: { children: ReactNode; labels: { name: string; previous: string; next: string } }) {
  const track = useRef<HTMLDivElement>(null);
  // The server HTML keeps the arrows; they hide once the browser measures that every photo fits.
  const [overflowing, setOverflowing] = useState(true);

  useEffect(() => {
    const element = track.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => setOverflowing(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    measure();
    return () => observer.disconnect();
  }, []);

  function scroll(direction: number) {
    const element = track.current;
    if (!element) return;
    element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  return (
    <section className="post-carousel" aria-label={labels.name}>
      <div className="mb-2 flex justify-end gap-2" hidden={!overflowing}>
        <button type="button" className="btn btn-sm btn-circle btn-ghost" aria-label={labels.previous} onClick={() => scroll(-1)}>←</button>
        <button type="button" className="btn btn-sm btn-circle btn-ghost" aria-label={labels.next} onClick={() => scroll(1)}>→</button>
      </div>
      <div ref={track} className="post-gallery carousel carousel-start" tabIndex={0} aria-label={labels.name}>
        {children}
      </div>
    </section>
  );
}
