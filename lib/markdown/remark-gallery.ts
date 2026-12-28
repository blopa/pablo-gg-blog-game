import type { Paragraph, Root } from "mdast";
import { visit } from "unist-util-visit";

/** Images on adjacent lines form a carousel; blank lines keep images separate. */
export function remarkGallery() {
  return (tree: Root) => {
    visit(tree, "paragraph", (node: Paragraph) => {
      const children = node.children.filter((child) => !(child.type === "text" && !child.value.trim()));
      if (children.length < 2 || !children.every((child) =>
        child.type === "image" && !child.data?.hName && child.alt !== "instagram" &&
        !/\.(mp4|webm)$/i.test(child.url),
      )) return;
      node.children = children.map((child) => ({
        type: "paragraph",
        children: [child],
        data: { hName: "figure", hProperties: { className: ["carousel-item", "post-gallery-item"] } },
      })) as unknown as Paragraph["children"];
      node.data = { hName: "div", hProperties: { className: ["post-gallery"] } };
    });
  };
}
