import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { describe, expect, it } from 'vitest'
import { documentBlocks } from '../src/reader/documentBlocks'
import { PreparedBlocks } from '../src/reader/DocumentPreview'
import { COMPONENTS } from '../src/reader/MarkdownView'
import { rehypeSourceLines, remarkBreakTags } from '../src/reader/markdownPlugins'
import { needsDocumentContext } from '../src/reader/chunks'

const spacer = ('Paragraf. '.repeat(175) + '\n\n').repeat(6)
const renderFull = (source: string) =>
  renderToStaticMarkup(
    createElement(Markdown, {
      components: COMPONENTS,
      skipHtml: true,
      remarkPlugins: [remarkGfm, remarkBreakTags],
      rehypePlugins: [rehypeSanitize, rehypeSourceLines],
      children: source,
    }),
  )

describe('global reference resolution with scheduled top-level blocks', () => {
  it.each([
    '[surat][arsip]\n\n' + spacer + '[arsip]:https://example.org "arsip"\n',
    '> [kota]: https://example.org\n\n' + spacer + 'Di [kota].\n',
    '[x]:\n  https://example.org\n\n' + spacer + '[x] lalu [x].\n',
    'A[^a] dahulu lalu B[^b].\n\n' + spacer + 'B[^b], A[^a].\n\n[^b]: kedua\n\n[^a]: pertama\n\n    Paragraf kedua.',
    '[x][s]\n\n' +
      spacer +
      '\n```md\n[x]: contoh\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![alt](https://example.org/img)\n\n<script>teks</script>\n\n[s]: https://example.org\n',
  ])('preserves final sanitized DOM including source line offsets and footnote order', (source) => {
    expect(needsDocumentContext(source)).toBe(true)
    const groups = documentBlocks(source)
    expect(groups.length).toBeGreaterThan(1)
    const progressive = renderToStaticMarkup(
      createElement(Fragment, null, ...groups.map((group, i) => createElement(PreparedBlocks, { key: i, group, components: COMPONENTS }))),
    )
    expect(progressive).toBe(renderFull(source))
  })
})
