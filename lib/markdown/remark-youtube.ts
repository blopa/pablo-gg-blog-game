import type { Paragraph, Root } from "mdast";
import { visit } from "unist-util-visit";

const YOUTUBE_RE = /^youtube:\s*(\S+)$/i;

export function parseYouTubeId(url: string): string | null {
  const match =
    url.match(/[?&]v=([\w-]{6,})/) ??
    url.match(/youtu\.be\/([\w-]{6,})/) ??
    url.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/);
  return match ? match[1] : null;
}

/** Turns a paragraph that only holds `youtube: URL` inline code into a div[data-youtube]. */
export function remarkYoutube() {
  return (tree: Root) => {
    visit(tree, "paragraph", (node: Paragraph) => {
      if (node.children.length !== 1 || node.children[0].type !== "inlineCode") return;
      const match = node.children[0].value.trim().match(YOUTUBE_RE);
      const id = match ? parseYouTubeId(match[1]) : null;
      if (!id) return;
      node.children = [];
      node.data = {
        hName: "div",
        hProperties: { "data-youtube": id },
      };
    });
  };
}
