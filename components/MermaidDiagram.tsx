"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";

const query = () => window.matchMedia?.("(prefers-color-scheme: dark)");

function subscribe(callback: () => void) {
  const media = query();
  media?.addEventListener("change", callback);
  return () => media?.removeEventListener("change", callback);
}

const getSnapshot = () => query()?.matches ?? false;
const getServerSnapshot = () => false;

/**
 * Draws a Mermaid diagram in the browser. The library is imported on demand, so only posts
 * with a diagram download it. Until it is ready (or if it fails, or JS is off) the diagram
 * source shows as plain text.
 */
export default function MermaidDiagram({ chart }: { chart: string }) {
  const id = `mermaid-${useId().replace(/:/g, "")}`;
  const dark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        // securityLevel "strict" keeps scripts and click handlers out of the SVG.
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
        const { svg } = await mermaid.render(id, chart);
        if (!cancelled) setSvg(svg);
      } catch (error) {
        console.error("Mermaid could not render this diagram", error);
        if (!cancelled) setSvg(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, dark, id]);

  if (svg) {
    return <div className="mermaid-diagram not-prose" dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  return (
    <pre className="mermaid-diagram mermaid-diagram-pending not-prose">
      <code>{chart}</code>
    </pre>
  );
}
