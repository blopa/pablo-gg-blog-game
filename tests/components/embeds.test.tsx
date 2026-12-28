import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MermaidDiagram from "@/components/MermaidDiagram";
import YouTubeEmbed from "@/components/YouTubeEmbed";

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }));
vi.mock("mermaid", () => ({ default: mermaid }));

describe("YouTubeEmbed", () => {
  it("shows a thumbnail without loading the player, and swaps in the privacy-enhanced one on click", async () => {
    const { container } = render(<YouTubeEmbed id="dQw4w9WgXcQ" />);
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    await userEvent.click(screen.getByRole("button", { name: "Play video" }));
    expect(container.querySelector("iframe")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
  });
});

describe("MermaidDiagram", () => {
  beforeEach(() => {
    mermaid.initialize.mockReset();
    mermaid.render.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the diagram source until the SVG is ready, then swaps it in", async () => {
    mermaid.render.mockResolvedValue({ svg: '<svg data-testid="drawn"></svg>' });
    const { container } = render(<MermaidDiagram chart={"flowchart LR\n  A --> B"} />);
    expect(container.querySelector("pre")).toHaveTextContent("flowchart LR");
    expect(await screen.findByTestId("drawn")).toBeInTheDocument();
    expect(container.querySelector("pre")).toBeNull();
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ startOnLoad: false, securityLevel: "strict", theme: "default" }));
  });

  it("follows the dark mode of the system, and redraws when it changes", async () => {
    mermaid.render.mockResolvedValue({ svg: "<svg></svg>" });
    const media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal("matchMedia", () => media);
    render(<MermaidDiagram chart="flowchart LR" />);
    await waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "dark" })));
    act(() => {
      media.matches = false;
      media.dispatchEvent(new Event("change"));
    });
    await waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "default" })));
  });

  it("keeps the source visible when Mermaid cannot render the diagram", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mermaid.render.mockRejectedValue(new Error("Parse error"));
    const { container } = render(<MermaidDiagram chart="not a diagram" />);
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(container.querySelector("pre")).toHaveTextContent("not a diagram");
  });
});
