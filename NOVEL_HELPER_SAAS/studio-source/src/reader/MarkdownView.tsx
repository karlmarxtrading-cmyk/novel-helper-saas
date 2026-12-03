import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/reader-MarkdownView'
import { memo, startTransition, useEffect, useMemo, useState, type ComponentProps } from 'react'
import Markdown, { type Components } from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { chunkMarkdown, needsDocumentContext } from './chunks'
import { DocumentPreview } from './DocumentPreview'
import { rehypeSourceLines, remarkBreakTags } from './markdownPlugins'

/**
 * The rendering pipeline: CommonMark + GFM → sanitised HTML → React elements.
 * Raw HTML from the manuscript is skipped entirely and the sanitiser removes
 * anything unsafe, so a manuscript can never run script in the page.
 *
 * To add math later: `remark-math` goes in REMARK_PLUGINS and `rehype-katex`
 * after the sanitiser — chunk boundaries already keep `$$` blocks intact
 * because they never fall inside a paragraph.
 */
const REMARK_PLUGINS = [remarkGfm, remarkBreakTags]
const REHYPE_PLUGINS = [rehypeSanitize, rehypeSourceLines]

import { footnoteOptions } from './footnotes'

export const COMPONENTS: Components = {
  // Links open in a new tab and never leak the referrer; in-page anchors are inert.
  a({ node: _node, href, children, ...rest }) {
    const external = !!href && /^(https?:|mailto:)/i.test(href)
    return external ? (
      <a {...rest} href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <span className="md-inert-link">{children}</span>
    )
  },
  // Images would be network requests; the reader shows a quiet placeholder instead.
  img({ alt, src }) {
    const name = typeof src === 'string' ? src.split(/[\\/]/).pop()?.split(/[?#]/)[0] : ''
    return (
      <span className="md-image" role="img" aria-label={alt || uiText("image")}>
        {alt || name || uiText("image")}
      </span>
    )
  },
  table({ node: _node, ...rest }) {
    return (
      <div className="md-table-wrap" data-l={(rest as Record<string, unknown>)['data-l'] as number | undefined}>
        <table {...(rest as ComponentProps<'table'>)} />
      </div>
    )
  },
}

const MarkdownChunk = memo(function MarkdownChunk({ text }: { text: string }) {
  useLocale()
  return (
    <Markdown remarkRehypeOptions={getLocale() === 'id' ? footnoteOptions : undefined} remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={COMPONENTS} skipHtml>
      {text}
    </Markdown>
  )
})

/** Roughly two screens of text: what is rendered before the first paint. */
const FIRST_PAINT_CHARS = 7000

/**
 * Renders one chapter's Markdown as prose. `skipFirstLine` leaves out the
 * chapter heading, which the caller presents as a designed chapter opener.
 *
 * A freshly opened chapter paints its first screens immediately; the rest is
 * rendered right after as an interruptible transition, so even a very long
 * chapter opens without a pause. `onComplete` fires once everything is in
 * the DOM (scroll restoration and jump-to-match wait for it).
 */
export const MarkdownView = memo(function MarkdownView({
  text,
  skipFirstLine,
  onComplete,
}: {
  text: string
  skipFirstLine: boolean
  onComplete?: () => void
}) {
  useLocale()
  const chunks = useMemo(() => chunkMarkdown(text, skipFirstLine), [text, skipFirstLine])
  const [all, setAll] = useState(false)
  useEffect(() => startTransition(() => setAll(true)), [])

  let visible = chunks
  if (!all) {
    let budget = FIRST_PAINT_CHARS
    const count = chunks.findIndex((c) => (budget -= c.text.length) < 0)
    if (count !== -1) visible = chunks.slice(0, count + 1)
  }
  const documentChunk = text.length >= 32_000 && needsDocumentContext(text) ? chunks[0] : null
  const complete = !documentChunk && visible.length === chunks.length
  useEffect(() => {
    if (complete) onComplete?.()
  }, [complete, onComplete])

  if (documentChunk) return (
    <DocumentPreview text={documentChunk.text} startLine={documentChunk.startLine} components={COMPONENTS}
      onComplete={onComplete} fallback={<div className="md-chunk" data-start={documentChunk.startLine}><MarkdownChunk text={documentChunk.text} /></div>} />
  )
  return (
    <>
      {visible.map((chunk, i) => (
        <div key={i} className="md-chunk" data-start={chunk.startLine}>
          <MarkdownChunk text={chunk.text} />
        </div>
      ))}
    </>
  )
})
