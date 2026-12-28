import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
// Plugins are typed loosely on purpose: remark/rehype plugin generics do not compose in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PluginFn = (...args: any[]) => unknown;
type PluginEntry = PluginFn | [PluginFn, unknown];

/** Markdown -> HTML string through the given remark plugins and rehype plugins. */
export async function toHtml(
  markdown: string,
  remarkPlugins: PluginEntry[] = [],
  rehypePlugins: PluginEntry[] = [],
): Promise<string> {
  const processor = unified().use(remarkParse);
  for (const plugin of remarkPlugins) {
    if (Array.isArray(plugin)) processor.use(plugin[0] as never, plugin[1] as never);
    else processor.use(plugin as never);
  }
  processor.use(remarkRehype);
  for (const plugin of rehypePlugins) {
    if (Array.isArray(plugin)) processor.use(plugin[0] as never, plugin[1] as never);
    else processor.use(plugin as never);
  }
  processor.use(rehypeStringify);
  return String(await processor.process(markdown));
}
