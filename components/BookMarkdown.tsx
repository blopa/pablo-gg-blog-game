"use client";

import type { ComponentProps } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkSmartypants from "remark-smartypants";
import PhotoCarousel from "@/components/PhotoCarousel";
import MermaidDiagram from "@/components/MermaidDiagram";
import YouTubeEmbed from "@/components/YouTubeEmbed";
import { remarkGameMedia } from "@/lib/markdown/remark-game-media";
import { remarkHighlight } from "@/lib/markdown/remark-highlight";
import { remarkMermaid } from "@/lib/markdown/remark-mermaid";
import { remarkYoutube } from "@/lib/markdown/remark-youtube";

type Props = {
  content: string;
  /** The post's real page: the "read on the blog" notes point here. */
  postUrl: string;
  labels: { unsupported: string; gallery: string; gallery_previous: string; gallery_next: string };
};

// The blog's own markdown pipeline without what needs a server: no Shiki (code is plain),
// no image sizes or blurred placeholders, no heading anchors. HTML in a post is never rendered: `skipHtml`
// drops inline HTML and the plugin turns a block of it into a note. Links open in a new tab, and
// react-markdown's own URL filter removes javascript: and the like.
const remarkPlugins = [remarkGfm, remarkMermaid, remarkYoutube, remarkGameMedia, remarkHighlight, remarkSmartypants];

type WithNode<T> = T & { node?: unknown };

export default function BookMarkdown({ content, postUrl, labels }: Props) {
  const components: Components = {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    a: ({ node: _node, ...props }: WithNode<ComponentProps<"a">>) => <a {...props} target="_blank" rel="noreferrer" />,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    pre: ({ node: _node, ...props }: WithNode<ComponentProps<"pre">>) => (
      <div className="code-block not-prose">
        <pre {...props} tabIndex={0} />
      </div>
    ),
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    table: ({ node: _node, ...props }: WithNode<ComponentProps<"table">>) => (
      <div className="overflow-x-auto">
        <table className="table table-sm" {...props} />
      </div>
    ),
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    div: ({ node: _node, ...props }: WithNode<ComponentProps<"div">>) => {
      const data = props as Record<string, string | undefined>;
      if (data["data-youtube"]) return <YouTubeEmbed id={data["data-youtube"]} />;
      if (data["data-mermaid"] !== undefined) return <MermaidDiagram chart={data["data-mermaid"]} />;
      if (data["data-unsupported"]) {
        return (
          <p role="note" className="border-l-4 border-[var(--game-focus)] bg-[var(--game-hover)] px-3 py-2 text-sm">
            <a href={postUrl} target="_blank" rel="noreferrer">
              {labels.unsupported}
            </a>
          </p>
        );
      }
      if (props.className === "post-gallery") return <PhotoCarousel labels={{ name: labels.gallery, previous: labels.gallery_previous, next: labels.gallery_next }}>{props.children}</PhotoCarousel>;
      return <div {...props} />;
    },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    img: ({ node: _node, alt, title, ...props }: WithNode<ComponentProps<"img">>) => (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt={alt ?? ""} {...props} />
        {title ? <span className="post-caption">{title}</span> : null}
      </>
    ),
  };

  return (
    <Markdown skipHtml remarkPlugins={remarkPlugins} components={components}>
      {content}
    </Markdown>
  );
}
