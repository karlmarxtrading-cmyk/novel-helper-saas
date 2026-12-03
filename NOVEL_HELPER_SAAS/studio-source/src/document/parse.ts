import { uiText } from '../i18n/messages/document-parse'
import { looksLikeAtxHeading, parseHeadingLine } from './headings'
import { detectEol } from './lineEndings'
import { iterateLines, type ScanReport } from './scan'
import { makeSegment, newSegmentId } from './segment'
import type { HeadingInfo, MarkdownDocument, ParseOptions, Segment, SegmentKind, StructureMode } from './types'

interface HeadingHit {
  /** 0-based line index. */
  line: number
  /** Offset of the start of the heading line. */
  offset: number
  info: HeadingInfo
}

interface Boundary {
  offset: number
  line: number
  kind: Exclude<SegmentKind, 'preamble'>
}

/** Every real ATX heading in the source (never one inside code or front matter). */
function collectHeadings(source: string, report: ScanReport): { hits: HeadingHit[]; lineCount: number } {
  const hits: HeadingHit[] = []
  let lineCount = 0
  for (const line of iterateLines(source, { frontMatter: true, report })) {
    lineCount = line.index + 1
    if (line.opaque || !looksLikeAtxHeading(line.text)) continue
    const info = parseHeadingLine(line.text)
    if (info) hits.push({ line: line.index, offset: line.start, info })
  }
  return { hits, lineCount }
}

function chooseBoundaries(
  hits: HeadingHit[],
  forceSingle: boolean,
): { structure: StructureMode; level: number | null; boundaries: Boundary[] } {
  if (forceSingle) return { structure: 'single', level: null, boundaries: [] }

  // 1. Explicit "Chapter N" / "Bab N" headings.
  const explicit = hits.filter((h) => h.info.keyword)
  if (explicit.length) {
    const perLevel = new Map<number, number>()
    for (const h of explicit) perLevel.set(h.info.level, (perLevel.get(h.info.level) ?? 0) + 1)
    let level = 0
    let best = 0
    for (const [lvl, n] of perLevel) {
      if (n > best || (n === best && lvl < level)) {
        level = lvl
        best = n
      }
    }
    const first = hits.findIndex((h) => h.info.keyword && h.info.level === level)
    const boundaries: Boundary[] = []
    for (const h of hits.slice(first)) {
      // A heading at chapter level or above always ends the chapter before it.
      // Deeper headings (### sections inside a chapter) never do.
      if (h.info.level > level) continue
      boundaries.push({
        offset: h.offset,
        line: h.line,
        kind: h.info.keyword && h.info.level === level ? 'chapter' : 'section',
      })
    }
    return { structure: 'chapters', level, boundaries }
  }

  // 2. No chapter headings: infer sections from the H2, then H1, structure.
  for (const level of [2, 1]) {
    if (hits.filter((h) => h.info.level === level).length < 2) continue
    const first = hits.findIndex((h) => h.info.level === level)
    const boundaries = hits
      .slice(first)
      .filter((h) => h.info.level <= level)
      .map<Boundary>((h) => ({ offset: h.offset, line: h.line, kind: 'section' }))
    return { structure: 'inferred', level, boundaries }
  }

  // 3. Nothing to go on: the whole document is one section.
  return { structure: 'single', level: null, boundaries: [] }
}

/**
 * Split Markdown source into segments.
 *
 * This never throws on odd input and never rewrites anything: every character
 * of `source` ends up in exactly one segment's `raw`, in order.
 */
export function parseMarkdown(source: string, options: ParseOptions = {}): MarkdownDocument {
  const bom = source.charCodeAt(0) === 0xfeff
  const text = bom ? source.slice(1) : source
  const eol = detectEol(text)
  const report: ScanReport = {}
  const { hits, lineCount } = collectHeadings(text, report)
  const { structure, level, boundaries } = chooseBoundaries(hits, options.structure === 'single')

  const notices: string[] = []
  if (eol.mixed)
    notices.push(
      uiText("thisFileMixesLineEndingsLfCrlfUntouched", eol.lf, eol.crlf, eol.eol === '\n' ? 'LF' : 'CRLF'),
    )
  if (report.unclosedFenceLine)
    notices.push(
      uiText("aCodeFenceOpenedOnLineIsNever", report.unclosedFenceLine),
    )

  // Cut points: [0, b1, b2, …, end]. In "single" mode the preamble is empty
  // and the one section holds everything.
  const cuts: { offset: number; line: number; kind: SegmentKind }[] = []
  if (structure === 'single') {
    cuts.push({ offset: 0, line: 0, kind: 'preamble' }, { offset: 0, line: 0, kind: 'section' })
  } else {
    cuts.push({ offset: 0, line: 0, kind: 'preamble' }, ...boundaries)
  }

  const ids = cuts.map(() => newSegmentId())
  const segments: Segment[] = cuts.map((cut, i) => {
    const next = cuts[i + 1]
    const endOffset = next ? next.offset : text.length
    const endLine = next ? next.line : lineCount
    return makeSegment({
      id: ids[i]!,
      kind: cut.kind,
      raw: text.slice(cut.offset, endOffset),
      origin: {
        startOffset: cut.offset,
        endOffset,
        startLine: cut.line + 1,
        endLine: Math.max(cut.line + 1, endLine),
      },
      originalNextId: ids[i + 1] ?? null,
    })
  })

  return {
    meta: {
      fileName: options.fileName ?? 'Untitled.md',
      eol: eol.eol,
      mixedEol: eol.mixed,
      bom,
      structure,
      chapterLevel: level,
      byteSize: options.byteSize ?? new TextEncoder().encode(source).length,
      notices,
    },
    segments,
    savedOrder: ids,
  }
}

/** Boundaries inside one segment's text, used to re-split a chapter after editing. */
export function findInnerBoundaries(
  raw: string,
  level: number,
  explicitChapters: boolean,
): { offset: number; kind: Exclude<SegmentKind, 'preamble'> }[] {
  const out: { offset: number; kind: Exclude<SegmentKind, 'preamble'> }[] = []
  for (const line of iterateLines(raw)) {
    if (line.opaque || !looksLikeAtxHeading(line.text)) continue
    const info = parseHeadingLine(line.text)
    if (!info || info.level > level) continue
    out.push({
      offset: line.start,
      kind: explicitChapters && info.keyword && info.level === level ? 'chapter' : 'section',
    })
  }
  return out
}

/** True when the text contains at least one explicit "Chapter N" / "Bab N" heading. */
export function hasChapterHeading(raw: string): boolean {
  for (const line of iterateLines(raw, { frontMatter: true })) {
    if (!line.opaque && looksLikeAtxHeading(line.text) && parseHeadingLine(line.text)?.keyword) return true
  }
  return false
}
