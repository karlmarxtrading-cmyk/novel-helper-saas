import { uiText } from '../i18n/messages/document-mutations'
import {
  buildHeadingLine,
  inferHeadingStyle,
  replaceNumber,
  replaceTitle,
  type HeadingStyle,
} from './headings'
import { fromLF, toLF } from './lineEndings'
import { findInnerBoundaries, hasChapterHeading, parseMarkdown } from './parse'
import { firstLine, makeSegment, restAfterFirstLine, withRaw } from './segment'
import { isModified, serializeDocument } from './serialize'
import type { Eol, HeadingInfo, MarkdownDocument, Segment } from './types'

/**
 * Every structural edit is expressed as a small, reversible patch. Applying a
 * patch returns the new document *and* the patch that undoes it, which is all
 * the session undo/redo stack needs (see history.ts). Patches never carry
 * whole-document snapshots, so undoing "delete chapter 5" cannot clobber text
 * typed into chapter 8 afterwards.
 */
export type Patch =
  | { type: 'order'; ids: string[] }
  | { type: 'insert'; index: number; segment: Segment }
  | { type: 'remove'; id: string }
  /** Replace only the first (heading) line of the listed segments. */
  | { type: 'headings'; lines: [id: string, line: string][] }
  | { type: 'batch'; patches: Patch[] }

export interface Change {
  doc: MarkdownDocument
  /** Patch that reverts this change. */
  undo: Patch
  /** Past-tense description for the undo toast: "Chapter deleted". */
  label: string
  /** Segment that should become active, if the change implies one. */
  focusId?: string
}

function withSegments(doc: MarkdownDocument, segments: Segment[]): MarkdownDocument {
  return { ...doc, segments }
}

export function applyPatch(doc: MarkdownDocument, patch: Patch): { doc: MarkdownDocument; inverse: Patch } {
  switch (patch.type) {
    case 'order': {
      const current = doc.segments
      const byId = new Map(current.map((s) => [s.id, s]))
      const wanted = patch.ids.filter((id) => byId.has(id))
      const placed = new Set(wanted)
      // Segments the patch does not know about keep their place after whatever precedes them now.
      for (let i = 0; i < current.length; i++) {
        const seg = current[i]!
        if (placed.has(seg.id)) continue
        const prev = current[i - 1]
        const at = prev ? wanted.indexOf(prev.id) + 1 : 0
        wanted.splice(at, 0, seg.id)
        placed.add(seg.id)
      }
      return {
        doc: withSegments(doc, wanted.map((id) => byId.get(id)!)),
        inverse: { type: 'order', ids: current.map((s) => s.id) },
      }
    }
    case 'insert': {
      const segments = [...doc.segments]
      const min = segments[0]?.kind === 'preamble' ? 1 : 0
      const index = Math.min(segments.length, Math.max(min, patch.index))
      segments.splice(index, 0, patch.segment)
      return { doc: withSegments(doc, segments), inverse: { type: 'remove', id: patch.segment.id } }
    }
    case 'remove': {
      const index = doc.segments.findIndex((s) => s.id === patch.id)
      if (index === -1) return { doc, inverse: { type: 'batch', patches: [] } }
      const segments = [...doc.segments]
      const [segment] = segments.splice(index, 1)
      return { doc: withSegments(doc, segments), inverse: { type: 'insert', index, segment: segment! } }
    }
    case 'headings': {
      const lines = new Map(patch.lines)
      const previous: [string, string][] = []
      const segments = doc.segments.map((seg) => {
        const line = lines.get(seg.id)
        if (line === undefined) return seg
        previous.push([seg.id, firstLine(seg.raw)])
        return withRaw(seg, line + restAfterFirstLine(seg.raw))
      })
      return { doc: withSegments(doc, segments), inverse: { type: 'headings', lines: previous } }
    }
    case 'batch': {
      let next = doc
      const inverses: Patch[] = []
      for (const p of patch.patches) {
        const r = applyPatch(next, p)
        next = r.doc
        inverses.unshift(r.inverse)
      }
      return { doc: next, inverse: { type: 'batch', patches: inverses } }
    }
  }
}

// ─── Text ───────────────────────────────────────────────────────────────────

/**
 * Store edited text for one segment. `text` uses "\n" line breaks (as editors
 * do); it is converted to the document's convention. If the text equals what
 * was last saved, the exact saved bytes are restored — so typing something and
 * undoing it leaves no trace, even in a file with mixed line endings.
 */
export function setSegmentText(doc: MarkdownDocument, id: string, text: string): MarkdownDocument {
  const index = doc.segments.findIndex((s) => s.id === id)
  const seg = doc.segments[index]
  if (!seg) return doc
  const raw = seg.savedRaw !== null && toLF(seg.savedRaw) === text ? seg.savedRaw : fromLF(text, doc.meta.eol)
  if (raw === seg.raw) return doc
  const segments = [...doc.segments]
  segments[index] = withRaw(seg, raw)
  return withSegments(doc, segments)
}

/** A segment's text as an editor should show it ("\n" line breaks). */
export function segmentText(segment: Segment): string {
  return toLF(segment.raw)
}

// ─── Style inference ────────────────────────────────────────────────────────

export function headingStyleOf(doc: MarkdownDocument): HeadingStyle {
  const headings = doc.segments.map((s) => s.heading).filter((h): h is HeadingInfo => !!h)
  const style = inferHeadingStyle(headings)
  return doc.meta.chapterLevel && !headings.some((h) => h.keyword) ? { ...style, level: doc.meta.chapterLevel } : style
}

const TRAILING_BREAK = /(?:^|\n)[ \t]*((?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})(?:\r?\n[ \t]*)*$/

/**
 * If most chapters end with a thematic break ("---"), return that line so a
 * new chapter can end the same way. Null when the author does not do this.
 */
export function inferChapterTerminator(doc: MarkdownDocument): string | null {
  const chapters = doc.segments.filter((s, i) => s.kind === 'chapter' && i < doc.segments.length - 1)
  if (chapters.length < 2) return null
  const counts = new Map<string, number>()
  for (const c of chapters) {
    const m = TRAILING_BREAK.exec(c.raw.slice(-200))
    if (m) counts.set(m[1]!.trim(), (counts.get(m[1]!.trim()) ?? 0) + 1)
  }
  let best: string | null = null
  let bestCount = 0
  for (const [k, n] of counts) if (n > bestCount) [best, bestCount] = [k, n]
  return bestCount * 2 > chapters.length ? best : null
}

// ─── Numbering ──────────────────────────────────────────────────────────────

export interface NumberingReport {
  /** Chapters carry numbers that run in sequence without gaps or repeats. */
  consistent: boolean
  duplicates: number[]
  /** What a renumber would start from. */
  start: number
  numbered: number
}

export function analyzeNumbering(doc: MarkdownDocument): NumberingReport {
  const numbers = doc.segments
    .filter((s) => s.kind === 'chapter' && s.heading?.number != null)
    .map((s) => s.heading!.number!)
  if (!numbers.length) return { consistent: true, duplicates: [], start: 1, numbered: 0 }
  const start = Math.min(...numbers)
  const seen = new Set<number>()
  const duplicates = new Set<number>()
  for (const n of numbers) (seen.has(n) ? duplicates : seen).add(n)
  return {
    consistent: numbers.every((n, i) => n === start + i),
    duplicates: [...duplicates].sort((a, b) => a - b),
    start,
    numbered: numbers.length,
  }
}

function renumberPatch(doc: MarkdownDocument, start: number): Patch {
  const lines: [string, string][] = []
  let n = start
  for (const seg of doc.segments) {
    const h = seg.heading
    if (seg.kind !== 'chapter' || !h || h.number === null) continue
    if (h.number !== n) lines.push([seg.id, replaceNumber(firstLine(seg.raw), h, n)])
    n++
  }
  return { type: 'headings', lines }
}

/** Rewrite chapter numbers so they run in order. Only heading numbers change. */
export function renumberChapters(doc: MarkdownDocument): Change | null {
  const report = analyzeNumbering(doc)
  if (report.consistent) return null
  const patch = renumberPatch(doc, report.start)
  const { doc: next, inverse } = applyPatch(doc, patch)
  return { doc: next, undo: inverse, label: uiText("chaptersRenumbered") }
}

// ─── Structure ──────────────────────────────────────────────────────────────

/** Change only the title in a segment's heading line. */
export function renameSegment(doc: MarkdownDocument, id: string, title: string): Change | null {
  const seg = doc.segments.find((s) => s.id === id)
  if (!seg?.heading) return null
  const line = firstLine(seg.raw)
  const renamed = replaceTitle(line, seg.heading, title.replace(/[\r\n]+/g, ' '), headingStyleOf(doc).separator)
  if (renamed === line) return null
  const { doc: next, inverse } = applyPatch(doc, { type: 'headings', lines: [[id, renamed]] })
  return { doc: next, undo: inverse, label: seg.kind === 'chapter' ? uiText("chapterRenamed") : uiText("sectionRenamed") }
}

/** Move a segment so it ends up at `toIndex` in `doc.segments`. The preamble stays first. */
export function moveSegment(doc: MarkdownDocument, id: string, toIndex: number): Change | null {
  const from = doc.segments.findIndex((s) => s.id === id)
  const seg = doc.segments[from]
  if (!seg || seg.kind === 'preamble') return null
  const min = doc.segments[0]?.kind === 'preamble' ? 1 : 0
  const to = Math.min(doc.segments.length - 1, Math.max(min, toIndex))
  if (to === from) return null
  const ids = doc.segments.map((s) => s.id)
  ids.splice(from, 1)
  ids.splice(to, 0, id)
  const { doc: next, inverse } = applyPatch(doc, { type: 'order', ids })
  return { doc: next, undo: inverse, label: seg.kind === 'chapter' ? uiText("chapterMoved") : uiText("sectionMoved"), focusId: id }
}

export interface NewChapterOptions {
  title: string
  /** Index in `doc.segments` where the chapter is inserted. */
  index: number
  /** Chapter number to write, or null for an unnumbered heading. */
  number: number | null
  /** Also renumber the chapters so the sequence stays in order. */
  renumber?: boolean
}

/** The number a new chapter would get at `index` if numbering simply continues. */
export function suggestChapterNumber(doc: MarkdownDocument, index: number): number | null {
  if (doc.meta.structure !== 'chapters') return null
  const before = doc.segments.slice(0, index).filter((s) => s.kind === 'chapter' && s.heading?.number != null)
  const last = before.at(-1)?.heading?.number
  if (last != null) return last + 1
  const report = analyzeNumbering(doc)
  return report.numbered ? report.start : 1
}

export function insertChapter(doc: MarkdownDocument, options: NewChapterOptions): Change {
  const { eol } = doc.meta
  const style = headingStyleOf(doc)
  const explicit = doc.meta.structure === 'chapters'
  const heading = buildHeadingLine(style, explicit ? options.number : null, options.title)
  // If chapters are separated by "---", a chapter inserted *between* two others
  // ends with one as well. At the very end there is nothing to separate from.
  const hasFollower = options.index < doc.segments.length
  const terminator = explicit && hasFollower ? inferChapterTerminator(doc) : null
  // Line 3 is where the writing starts. A blank line is kept between it and the
  // terminator so the first paragraph is never read as a "Setext" heading.
  const raw = heading + eol + eol + (terminator ? eol + eol + terminator + eol + eol : '')
  const segment = makeSegment({ kind: explicit ? 'chapter' : 'section', raw, savedRaw: null })

  let { doc: next, inverse } = applyPatch(doc, { type: 'insert', index: options.index, segment })
  if (options.renumber && explicit) {
    const before = analyzeNumbering(doc)
    const patch = renumberPatch(next, before.numbered ? before.start : analyzeNumbering(next).start)
    if (patch.type === 'headings' && patch.lines.length) {
      const r = applyPatch(next, patch)
      next = r.doc
      inverse = { type: 'batch', patches: [r.inverse, inverse] }
    }
  }
  // A document that had no structure gains one as soon as it has two parts.
  if (next.meta.structure === 'single') {
    next = { ...next, meta: { ...next.meta, structure: 'inferred', chapterLevel: style.level } }
  }
  return { doc: next, undo: inverse, label: explicit ? uiText("chapterAdded") : uiText("sectionAdded"), focusId: segment.id }
}

/** Copy a whole segment and place the copy right after the original. */
export function duplicateSegment(doc: MarkdownDocument, id: string): Change | null {
  const index = doc.segments.findIndex((s) => s.id === id)
  const seg = doc.segments[index]
  if (!seg || seg.kind === 'preamble') return null
  let raw = seg.raw
  if (seg.heading) {
    const title = seg.heading.title
    const upper = title !== '' && title === title.toUpperCase()
    const suffix = upper ? ' (COPY)' : ' (copy)'
    const copyTitle = title ? title + suffix : upper ? 'COPY' : 'Copy'
    raw = replaceTitle(firstLine(raw), seg.heading, copyTitle, headingStyleOf(doc).separator) + restAfterFirstLine(raw)
  }
  const copy = makeSegment({ kind: seg.kind, raw, savedRaw: null })
  const { doc: next, inverse } = applyPatch(doc, { type: 'insert', index: index + 1, segment: copy })
  return {
    doc: next,
    undo: inverse,
    label: seg.kind === 'chapter' ? uiText("chapterDuplicated") : uiText("sectionDuplicated"),
    focusId: copy.id,
  }
}

export function deleteSegment(doc: MarkdownDocument, id: string): Change | null {
  const index = doc.segments.findIndex((s) => s.id === id)
  const seg = doc.segments[index]
  if (!seg || seg.kind === 'preamble') return null
  const { doc: next, inverse } = applyPatch(doc, { type: 'remove', id })
  const neighbour = next.segments[index] ?? next.segments[index - 1]
  return {
    doc: next,
    undo: inverse,
    label: seg.kind === 'chapter' ? uiText("chapterDeleted") : uiText("sectionDeleted"),
    ...(neighbour ? { focusId: neighbour.id } : {}),
  }
}

/**
 * After a chapter has been edited it may contain new chapter-level headings
 * (the author typed "## Chapter 11 — …" at the end of chapter 10), or its own
 * heading may have changed kind. Re-cut just that segment. The first piece
 * keeps the segment's identity; no text is altered.
 */
export function resegment(doc: MarkdownDocument, id: string): MarkdownDocument {
  const level = doc.meta.chapterLevel
  if (level === null) return doc
  const index = doc.segments.findIndex((s) => s.id === id)
  const seg = doc.segments[index]
  if (!seg) return doc
  const explicit = doc.meta.structure === 'chapters'
  const boundaries = findInnerBoundaries(seg.raw, level, explicit)
  // A heading on the first line names this segment itself — except in the
  // preamble, where any chapter-level heading starts a new segment.
  const head = seg.kind !== 'preamble' && boundaries[0]?.offset === 0 ? boundaries.shift()! : null
  const headKind = head?.kind ?? seg.kind
  if (!boundaries.length && headKind === seg.kind) return doc

  const cuts = [...boundaries.map((b) => b.offset), seg.raw.length]
  const first: Segment =
    boundaries.length || headKind !== seg.kind
      ? {
          ...makeSegment({ id: seg.id, kind: headKind, raw: seg.raw.slice(0, cuts[0]), savedRaw: seg.savedRaw }),
          origin: seg.origin,
          originalNextId: boundaries.length ? null : seg.originalNextId,
        }
      : seg
  const pieces = boundaries.map((b, i) =>
    makeSegment({ kind: b.kind, raw: seg.raw.slice(b.offset, cuts[i + 1]), savedRaw: null }),
  )
  // The last piece inherits the original neighbour so the join stays verbatim.
  const lastPiece = pieces.at(-1)
  if (lastPiece) pieces[pieces.length - 1] = { ...lastPiece, originalNextId: seg.originalNextId }
  const linked = [first, ...pieces].map((p, i, all) =>
    i < all.length - 1 ? { ...p, originalNextId: all[i + 1]!.id } : p,
  )
  const segments = [...doc.segments]
  segments.splice(index, 1, ...linked)
  return withSegments(doc, segments)
}

/** Chapter-level headings typed into a segment that the segment list does not reflect yet. */
export function structureIsStale(doc: MarkdownDocument, id: string | null): boolean {
  const seg = id ? doc.segments.find((s) => s.id === id) : undefined
  if (!seg) return false
  if (doc.meta.structure !== 'chapters') {
    // No explicit chapters so far: has the author just written the first "Chapter N" heading?
    if (hasChapterHeading(seg.raw)) return true
  }
  return resegment(doc, id!) !== doc
}

/**
 * Re-detect the whole structure from the current text (e.g. after chapter
 * headings were typed into a document that had none). The saved baseline is
 * kept honest: if the document had unsaved changes, it still has them.
 */
export function reparseDocument(doc: MarkdownDocument, structure: 'auto' | 'single' = 'auto'): MarkdownDocument {
  const fresh = parseMarkdown(serializeDocument(doc), {
    fileName: doc.meta.fileName,
    byteSize: doc.meta.byteSize,
    structure,
  })
  return isModified(doc) ? { ...fresh, savedOrder: [] } : fresh
}

/** Explicit, user-requested conversion of every line ending in the manuscript. */
export function convertLineEndings(doc: MarkdownDocument, eol: Eol): MarkdownDocument {
  return {
    ...doc,
    meta: { ...doc.meta, eol, mixedEol: false },
    segments: doc.segments.map((s) => withRaw(s, fromLF(toLF(s.raw), eol))),
  }
}

export function renameFile(doc: MarkdownDocument, fileName: string): MarkdownDocument {
  return fileName === doc.meta.fileName ? doc : { ...doc, meta: { ...doc.meta, fileName } }
}
