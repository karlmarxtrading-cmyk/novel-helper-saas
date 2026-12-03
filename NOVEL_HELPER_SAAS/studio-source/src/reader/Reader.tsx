import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/reader-Reader'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Icon } from '../components/Icon'
import { listedSegments, segmentLabel, segmentText, type MarkdownDocument, type Segment } from '../document'
import type { SearchHit, SearchOptions } from '../search/search'
import { workspace } from '../workspace/store'
import type { Reveal } from '../workspace/types'
import { clearMatches, findInDom, paintMatches, scrollRangeIntoView } from './domFind'
import { blockIndexForLine, collectBlocks, topWithin } from './domLines'
import { FindBar } from './FindBar'
import { lazyPanel } from '../components/LazyPanel'
import { readingProgress } from './progress'

const MarkdownView = lazyPanel<React.ComponentProps<typeof import('./MarkdownView').MarkdownView>>(() => import('./MarkdownView').then(module => ({ default: module.MarkdownView })))

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

interface Props {
  doc: MarkdownDocument
  segment: Segment
  /** "read" is the full reading surface; "preview" is the right half of Split. */
  variant: 'read' | 'preview'
  /** Text to render; defaults to the segment's own (Split passes a deferred copy). */
  text?: string
  scrollerRef?: Ref<HTMLDivElement>
  onScroll?: (scroller: HTMLDivElement) => void
  reveal: Reveal | null
  /** Manuscript-wide search state, used to highlight and locate hits. */
  searchQuery: string
  searchOptions: SearchOptions
  searchHits: readonly SearchHit[]
  activeHit: SearchHit | null
  findOpen: boolean
  /** Called when the chapter's text is fully rendered (and again when it changes). */
  onRendered?: () => void
}

/** The chapter opener: a designed heading instead of a rendered "## …" line. */
function ChapterOpener({ doc, segment }: { doc: MarkdownDocument; segment: Segment }) {
  useLocale()
  if (segment.kind === 'preamble' || !segment.heading) return null
  const label = segmentLabel(segment, doc)
  const upper = label.title === label.title.toUpperCase()
  return (
    <header className="opener">
      {label.eyebrow && label.eyebrow !== label.title && <p className="opener-eyebrow">{label.eyebrow}</p>}
      <h1 className={`opener-title${upper ? ' is-caps' : ''}`}>{label.title}</h1>
      <div className="opener-rule" aria-hidden="true" />
    </header>
  )
}

export function Reader({
  doc,
  segment,
  variant,
  text: textProp,
  scrollerRef,
  onScroll,
  reveal,
  searchQuery,
  searchOptions,
  searchHits,
  activeHit,
  findOpen,
  onRendered,
}: Props) {
  useLocale()
  const scroller = useRef<HTMLDivElement | null>(null)
  const article = useRef<HTMLElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  const [section, setSection] = useState('')
  const [find, setFind] = useState({ query: '', count: 0, current: -1 })
  const ranges = useRef<Range[]>([])
  const lastFindQuery = useRef('')
  // The chapter whose text is fully rendered (long chapters finish just after first paint).
  const text = textProp ?? segmentText(segment)
  const [rendered, setRendered] = useState<{id:string; text:string} | null>(null)
  const complete = rendered?.id === segment.id && rendered.text === text
  const completeRef = useRef(complete)
  completeRef.current = complete
  const onComplete = useCallback(() => setRendered({id:segment.id,text}), [segment.id,text])
  const isRead = variant === 'read'

  const hasOpener = segment.kind !== 'preamble' && !!segment.heading
  useEffect(() => {
    if (complete) onRendered?.()
  }, [complete, text, onRendered])
  const label = useMemo(() => segmentLabel(segment, doc), [segment, doc])
  const neighbours = useMemo(() => {
    const list = listedSegments(doc)
    const i = list.findIndex((s) => s.id === segment.id)
    return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null }
  }, [doc, segment.id])

  const setScroller = useCallback(
    (el: HTMLDivElement | null) => {
      scroller.current = el
      if (typeof scrollerRef === 'function') scrollerRef(el)
      else if (scrollerRef) scrollerRef.current = el
    },
    [scrollerRef],
  )

  // ── Scroll position, progress and the sticky chapter bar ───────────────
  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    const ratio = max > 4 ? el.scrollTop / max : 1
    if (bar.current) bar.current.style.transform = `scaleX(${ratio})`
    if (isRead) {
      readingProgress.set(ratio * 100)
      // Positions are only meaningful once the whole chapter has its real height.
      if (completeRef.current) readingProgress.remember(segment.id, el.scrollTop, max > 4 ? el.scrollTop / max : 0)
      setStuck(el.scrollTop > 150)
      let current = ''
      for (const h of article.current?.querySelectorAll<HTMLElement>('.md-chunk h2, .md-chunk h3, .md-chunk h4') ?? []) {
        if (topWithin(h, el) > el.scrollTop + 96) break
        current = h.textContent ?? ''
      }
      setSection(current)
    }
  }, [isRead, segment.id])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !isRead) return
    el.scrollTop = readingProgress.recall(segment.id)
    measure()
    // Reading starts with the keyboard on the text: Space and arrows scroll.
    if (document.activeElement === document.body || el.contains(document.activeElement)) el.focus({ preventScroll: true })
  }, [segment.id, isRead, measure])

  // Once the whole chapter is rendered, finish restoring a position that lay beyond the first screens.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !isRead || !complete) return
    // A position from an earlier session is a share of the chapter's height, so it
    // lands in the same place even if the window or the text size has changed.
    const restored = readingProgress.restoredRatio(segment.id)
    const wanted = restored !== undefined ? restored * Math.max(0, el.scrollHeight - el.clientHeight) : readingProgress.recall(segment.id)
    if (restored !== undefined || wanted > el.scrollTop + 1) el.scrollTop = wanted
    measure()
  }, [complete, isRead, segment.id, measure])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let frame = 0
    const handler = () => {
      onScroll?.(el)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    el.addEventListener('scroll', handler, { passive: true })
    const resize = new ResizeObserver(() => measure())
    resize.observe(el)
    return () => {
      el.removeEventListener('scroll', handler)
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [measure, onScroll])

  // ── Highlighting: the find bar wins while it has a query; otherwise the manuscript search ──
  const findQuery = isRead && findOpen ? find.query : ''
  const query = findQuery || searchQuery
  const options = findQuery ? { matchCase: false, wholeWord: false } : searchOptions

  /** DOM range for a manuscript-search hit: same block, same rank within the block. */
  const rangeForHit = useCallback(
    (hit: SearchHit, found: Range[]): number => {
      const root = article.current
      if (!root || !found.length) return -1
      const blocks = collectBlocks(root)
      if (!blocks.length) return 0
      const bi = blockIndexForLine(blocks, hit.line)
      const block = blocks[bi]!.el
      const inBlock = found.map((r, i) => ({ r, i })).filter(({ r }) => block.contains(r.startContainer))
      if (inBlock.length) {
        const rank = searchHits.filter(
          (h) => h.segmentId === hit.segmentId && h.ordinal < hit.ordinal && blockIndexForLine(blocks, h.line) === bi,
        ).length
        return inBlock[Math.min(rank, inBlock.length - 1)]!.i
      }
      // The hit is in the chapter heading, or the rendered text differs: take the nearest match after the block.
      const after = found.findIndex((r) => block.compareDocumentPosition(r.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)
      return hit.line <= 1 ? 0 : after === -1 ? found.length - 1 : after
    },
    [searchHits],
  )

  useEffect(() => {
    const root = article.current
    if (!root || !query.trim()) {
      ranges.current = []
      clearMatches()
      if (findQuery === '' && find.count) setFind((f) => ({ ...f, count: 0, current: -1 }))
      return
    }
    const found = findInDom(root, query, options)
    ranges.current = found
    let current = -1
    if (findQuery) {
      current = found.length ? Math.max(0, Math.min(find.current, found.length - 1)) : -1
      if (find.count !== found.length || find.current !== current) setFind((f) => ({ ...f, count: found.length, current }))
    } else if (activeHit && activeHit.segmentId === segment.id) {
      current = rangeForHit(activeHit, found)
    }
    paintMatches(found, current)
    // A new find query jumps to its first match straight away.
    if (findQuery && findQuery !== lastFindQuery.current && current >= 0 && scroller.current)
      scrollRangeIntoView(found[current]!, scroller.current, false)
    lastFindQuery.current = findQuery
    return clearMatches
    // `text` is a dependency because the rendered DOM changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, complete, query, options.matchCase, options.wholeWord, findQuery, find.current, activeHit, segment.id, rangeForHit])

  // ── Reveal requests (search hits, outline clicks) ───────────────────────
  const lastReveal = useRef(0)
  useEffect(() => {
    const el = scroller.current
    const root = article.current
    if (!reveal || !complete || !el || !root || reveal.segmentId !== segment.id || reveal.nonce === lastReveal.current) return
    lastReveal.current = reveal.nonce
    const smooth = !reducedMotion()
    const blocks = collectBlocks(root)
    if (reveal.kind === 'range' && activeHit) {
      const found = ranges.current.length ? ranges.current : findInDom(root, searchQuery, searchOptions)
      const index = rangeForHit(activeHit, found)
      if (index >= 0) {
        scrollRangeIntoView(found[index]!, el, smooth)
        return
      }
    }
    const line = reveal.line
    const target = line <= 1 ? null : blocks[blockIndexForLine(blocks, line)]?.el
    el.scrollTo({ top: target ? Math.max(0, topWithin(target, el) - 76) : 0, behavior: smooth ? 'smooth' : 'auto' })
    if (target) {
      target.classList.remove('is-flash')
      void target.offsetWidth
      target.classList.add('is-flash')
    }
  }, [reveal, complete, segment.id, activeHit, searchQuery, searchOptions, rangeForHit, text])

  const stepFind = (delta: number) => {
    const total = ranges.current.length
    if (!total || !scroller.current) return
    const next = (find.current + delta + total) % total
    setFind((f) => ({ ...f, current: next }))
    scrollRangeIntoView(ranges.current[next]!, scroller.current, !reducedMotion())
  }

  return (
    <div className={`reader reader-${variant}`}>
      {isRead && <div className="reader-progress" aria-hidden="true"><div ref={bar} /></div>}
      {isRead && (
        <div className={`reader-sticky${stuck && !findOpen ? ' is-visible' : ''}`} aria-hidden="true">
          <span className="reader-sticky-title">{label.full}</span>
          {section && section !== label.title && <span className="reader-sticky-section">{section}</span>}
        </div>
      )}
      {isRead && findOpen && (
        <FindBar
          query={find.query}
          count={find.count}
          current={find.current}
          onQuery={(q) => setFind({ query: q, count: 0, current: 0 })}
          onStep={stepFind}
          onClose={() => {
            workspace.setFindOpen(false)
            scroller.current?.focus({ preventScroll: true })
          }}
        />
      )}
      <div
        ref={setScroller}
        className="reader-scroll"
        tabIndex={0}
        role="region"
        aria-label={isRead ? uiText("reading", label.full) : uiText("preview", label.full)}
      >
        <article
          ref={article}
          key={segment.id}
          className="prose"
        >
          {hasOpener && <ChapterOpener doc={doc} segment={segment} />}
          <MarkdownView text={text} skipFirstLine={hasOpener} onComplete={onComplete} />
          {text.trim() === '' && (
            <p className="prose-empty">{segment.kind === 'preamble' ? uiText("noFrontMatter") : uiText("thisPartIsEmptySwitchToEditTo")}</p>
          )}
          {isRead && (neighbours.prev || neighbours.next) && (
            <nav className="chapter-end" aria-label={uiText("previousAndNextChapter")}>
              {neighbours.prev ? (
                <button type="button" className="chapter-end-link" onClick={() => workspace.setActive(neighbours.prev!.id)}>
                  <span className="chapter-end-dir"><Icon name="arrowLeft" size={14} /> {uiText("previous")}</span>
                  <span className="chapter-end-name">{segmentLabel(neighbours.prev, doc).full}</span>
                </button>
              ) : <span />}
              {neighbours.next ? (
                <button type="button" className="chapter-end-link is-next" onClick={() => workspace.setActive(neighbours.next!.id)}>
                  <span className="chapter-end-dir">{uiText("next")} <Icon name="arrowRight" size={14} /></span>
                  <span className="chapter-end-name">{segmentLabel(neighbours.next, doc).full}</span>
                </button>
              ) : <span />}
            </nav>
          )}
        </article>
      </div>
    </div>
  )
}
