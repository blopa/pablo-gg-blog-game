import type { Code, Paragraph, Root } from "mdast";
import { visit } from "unist-util-visit";

/**
 * Turns a ```mermaid fence into a div[data-mermaid] holding the diagram source, which
 * MermaidDiagram draws in the browser. Runs before Shiki, so these blocks never get highlighted.
 */
export function remarkMermaid() {
  return (tree: Root) => {
    visit(tree, "code", (node: Code, index, parent) => {
      if (node.lang?.toLowerCase() !== "mermaid" || !parent || index === undefined) return;
      const placeholder: Paragraph = {
        type: "paragraph",
        children: [],
        data: { hName: "div", hProperties: { "data-mermaid": node.value } },
      };
      parent.children.splice(index, 1, placeholder);
    });
  };
}
