import type { PhrasingContent, Root } from "mdast";
import { SKIP, visit } from "unist-util-visit";

const HIGHLIGHT_RE = /-#(.+?)#-/g;

/** `-#text#-` becomes <mark class="highlighted-text">. */
export function remarkHighlight() {
  return (tree: Root) => {
    visit(tree, "text", (node, index, parent) => {
      if (!parent || index === undefined || !node.value.includes("-#")) return;
      const parts: PhrasingContent[] = [];
      let last = 0;
      for (const match of node.value.matchAll(HIGHLIGHT_RE)) {
        const start = match.index ?? 0;
        if (start > last) parts.push({ type: "text", value: node.value.slice(last, start) });
        parts.push({
          type: "emphasis",
          children: [{ type: "text", value: match[1] }],
          data: { hName: "mark", hProperties: { className: ["highlighted-text"] } },
        });
        last = start + match[0].length;
      }
      if (parts.length === 0) return;
      if (last < node.value.length) parts.push({ type: "text", value: node.value.slice(last) });
      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}
