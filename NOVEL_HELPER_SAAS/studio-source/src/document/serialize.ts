import { countLines } from './scan'
import type { Eol, MarkdownDocument, Segment } from './types'

/**
 * SOURCE PRESERVATION — how export stays byte-exact
 * ──────────────────────────────────────────────────
 * A document is serialized by concatenating each segment's `raw` string.
 * Parsing only ever *slices* the opened file, so for an unedited manuscript
 *
 *     serialize(parse(source)) === source
 *
 * holds by construction: no AST, no normalisation, no re-generation. Editing
 * one chapter replaces one segment's `raw`; every other segment is still the
 * exact slice of the original file.
 *
 * The only characters serialization may ever add are line breaks *between*
 * segments ("glue"), and only where the author's own adjacency no longer
 * exists:
 *
 *  - Two segments that were neighbours in the opened file, and still are, are
 *    joined verbatim — whatever spacing the author used is kept.
 *  - When a segment is followed by a different neighbour (after a reorder,
 *    insert, duplicate or delete) and it does not already end with a blank
 *    line, the missing line break(s) are supplied so the next heading starts
 *    on its own line after a blank line. Nothing is ever removed.
 *  - A segment whose text does not end in a line break (the last chapter of a
 *    file with no final newline, moved up) gets one, for the same reason.
 *
 * Glue is computed here, at serialization time, and is never written back into
 * a segment. Undoing a reorder therefore restores the original bytes exactly.
 */
export function glueBetween(a: Segment, b: Segment, eol: Eol): string {
  const raw = a.raw
  if (raw === '') return ''
  if (!raw.endsWith('\n')) return eol + eol
  if (a.originalNextId === b.id) return ''
  return /\n[ \t]*\r?\n$/.test(raw) || /^[ \t]*\r?\n$/.test(raw) ? '' : eol
}

/** Rebuild the complete Markdown file from the in-memory document. */
export function serializeDocument(doc: MarkdownDocument): string {
  const { segments, meta } = doc
  const parts: string[] = meta.bom ? ['\uFEFF'] : []
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!
    parts.push(seg.raw)
    const next = segments[i + 1]
    if (next) {
      const glue = glueBetween(seg, next, meta.eol)
      if (glue) parts.push(glue)
    }
  }
  return parts.join('')
}

/**
 * True when the document no longer matches what was last opened or saved.
 * Compares segment identity and order — no serialization needed.
 */
export function isModified(doc: MarkdownDocument): boolean {
  const { segments, savedOrder } = doc
  if (segments.length !== savedOrder.length) return true
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!
    if (seg.id !== savedOrder[i] || seg.raw !== seg.savedRaw) return true
  }
  return false
}

/** Adopt the current state as the new saved baseline (after a successful write/export). */
export function markSaved(doc: MarkdownDocument): MarkdownDocument {
  return {
    ...doc,
    segments: doc.segments.map((s) => (s.raw === s.savedRaw ? s : { ...s, savedRaw: s.raw })),
    savedOrder: doc.segments.map((s) => s.id),
  }
}

/**
 * Like markSaved, but for a save that completed while the user kept typing:
 * `snapshot` is the document that was actually written. Segments edited since
 * then stay dirty relative to what is on disk.
 */
export function markSavedAs(current: MarkdownDocument, snapshot: MarkdownDocument): MarkdownDocument {
  if (current === snapshot) return markSaved(current)
  const written = new Map(snapshot.segments.map((s) => [s.id, s.raw]))
  return {
    ...current,
    segments: current.segments.map((s) => {
      const raw = written.get(s.id)
      return raw === undefined || raw === s.savedRaw ? s : { ...s, savedRaw: raw }
    }),
    savedOrder: snapshot.segments.map((s) => s.id),
  }
}

const lineCache = new WeakMap<Segment, number>()
function segmentLineCount(seg: Segment): number {
  let n = lineCache.get(seg)
  if (n === undefined) {
    n = countLines(seg.raw)
    lineCache.set(seg, n)
  }
  return n
}

/** Current 1-based line range of a segment within the whole (rebuilt) file. */
export function currentLineRange(doc: MarkdownDocument, id: string): { start: number; end: number } | null {
  let line = 1
  for (let i = 0; i < doc.segments.length; i++) {
    const seg = doc.segments[i]!
    const lines = segmentLineCount(seg)
    if (seg.id === id) return { start: line, end: line + Math.max(0, lines - 1) }
    line += lines
    const next = doc.segments[i + 1]
    // Glue always amounts to exactly one extra (blank) line.
    if (next && glueBetween(seg, next, doc.meta.eol)) line += 1
  }
  return null
}
