import { footnoteOptions } from './footnotes'
import type { Root } from 'hast'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { rehypeSourceLines, remarkBreakTags } from './markdownPlugins'

// Match the main reader's plugins and order. Definitions and the footnote
// counter see the entire document, including uses in earlier blocks.
const parser = (id: boolean) => unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkBreakTags)
  .use(remarkRehype, { allowDangerousHtml: true, ...(id ? footnoteOptions : {}) })
  .use(rehypeSanitize)
  .use(rehypeSourceLines)

const processors = { en: parser(false), id: parser(true) }
export function documentBlocks(text: string, locale: 'en' | 'id' = 'en'): Root[] {
  const processor = processors[locale]
  const tree = processor.runSync(processor.parse(text))
  const groups: Root[] = []
  let children: Root['children'] = []
  let groupStart = 0
  for (const node of tree.children) {
    const start = node.position?.start.offset
    if (children.length && typeof start === 'number' && start - groupStart >= 7000) {
      groups.push({ type: 'root', children })
      children = []
      groupStart = start
    }
    children.push(node)
  }
  if (children.length) groups.push({ type: 'root', children })
  return groups
}
