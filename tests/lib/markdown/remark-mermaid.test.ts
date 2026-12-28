import { describe, expect, it } from "vitest";
import { remarkMermaid } from "@/lib/markdown/remark-mermaid";
import { toHtml } from "./pipeline";

describe("remarkMermaid", () => {
  it("turns a mermaid fence into a placeholder div holding the source", async () => {
    const html = await toHtml("```mermaid\nflowchart LR\n  A --> B\n```", [remarkMermaid]);
    expect(html).toBe('<div data-mermaid="flowchart LR\n  A --> B"></div>');
  });

  it("matches the language case-insensitively", async () => {
    const html = await toHtml("```Mermaid\ngraph TD\n```", [remarkMermaid]);
    expect(html).toBe('<div data-mermaid="graph TD"></div>');
  });

  it("leaves other fences alone", async () => {
    const html = await toHtml("```js\nconst a = 1;\n```\n\n```\nplain\n```", [remarkMermaid]);
    expect(html).not.toContain("data-mermaid");
    expect(html).toContain('<code class="language-js">');
  });

  it("handles several diagrams in one document", async () => {
    const html = await toHtml("```mermaid\nA\n```\n\ntext\n\n```mermaid\nB\n```", [remarkMermaid]);
    expect(html.match(/data-mermaid/g)).toHaveLength(2);
  });
});
