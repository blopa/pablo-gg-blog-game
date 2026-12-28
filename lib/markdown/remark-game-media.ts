import type { Image, Link, Paragraph, Parent, Root } from "mdast";
import { SKIP, visit } from "unist-util-visit";
import { onBlog } from "../site";
import { remarkGallery } from "./remark-gallery";

// The blog's markdown, in the browser, for the book reader. The blog renders its posts on a server, which knows the
// size of every image; none of that can come along. Its pure plugins (gallery, YouTube, mermaid, highlight) are here
// as they are there, and this file is the browser's version of its media plugin: it points images at the blog, turns videos into <video>, and marks what cannot be shown here (an Instagram
// embed, a block of raw HTML) so the reader can say "read this part on the blog".

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|svg)$/i;
const VIDEO_EXT = /\.(mp4|webm)$/i;

/** Posts point at their pictures like ../../uploads/blog/2020/05/a.jpg, which the blog serves from /uploads/, and at each other with paths like /en/blog/... Both are the blog's, so they become full urls. */
export function resolveUrl(url: string): string {
  if (/^\/(?!\/)/.test(url)) return onBlog(url);
  const match = /^(?:\.{1,2}\/)+(uploads\/.*)$/.exec(url);
  return match ? onBlog(`/${match[1]}`) : url;
}

/** What the reader shows instead of something it cannot render. */
export type Unsupported = "instagram" | "html";

const note = (kind: Unsupported): Paragraph => ({
  type: "paragraph",
  children: [],
  data: { hName: "div", hProperties: { "data-unsupported": kind } },
});

function transformImage(node: Image): Image | Paragraph {
  if (node.alt === "instagram") return note("instagram");
  const src = resolveUrl(node.url);
  if (VIDEO_EXT.test(src)) {
    Object.assign(node, {
      data: {
        hName: "video",
        hProperties: { src, alt: undefined, controls: true, loop: true, playsInline: true, preload: "metadata", controlsList: "nodownload", title: node.title ?? undefined },
      },
    });
    return node;
  }
  node.url = src;
  node.data = { hProperties: { loading: "lazy", decoding: "async" } };
  return node;
}

export function remarkGameMedia() {
  return (tree: Root) => {
    // Links: point relative hrefs at the blog, and unwrap WordPress-style [![](thumb)](full.jpg).
    visit(tree, "link", (node: Link, index, parent) => {
      node.url = resolveUrl(node.url);
      const [child] = node.children;
      if (parent && index !== undefined && node.children.length === 1 && child.type === "image" && IMAGE_EXT.test(node.url)) {
        parent.children.splice(index, 1, child);
        return [SKIP, index];
      }
    });

    visit(tree, "image", (node: Image, index, parent) => {
      if (node.data?.hProperties || node.data?.hName) return;
      const result = transformImage(node);
      if (result !== node && parent && index !== undefined) {
        // An embed is a block, but the image sits in a paragraph: the paragraph becomes the note.
        parent.children.splice(index, 1, ...(parent.type === "paragraph" ? [] : [result]));
        if (parent.type === "paragraph") Object.assign(parent, result);
      }
    });

    // Raw HTML in a block position cannot be rendered (it is not trusted markup). Inline HTML is
    // dropped, as on the blog.
    visit(tree, "html", (node, index, parent: Parent | undefined) => {
      if (!parent || index === undefined || parent.type === "paragraph" || parent.type === "heading") return;
      parent.children.splice(index, 1, note("html"));
      return [SKIP, index + 1];
    });

    remarkGallery()(tree);
  };
}
