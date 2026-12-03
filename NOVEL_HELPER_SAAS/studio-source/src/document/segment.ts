import { getLocale } from '../i18n'
import { uiText } from '../i18n/messages/document-segment'
import { countWords } from '../stats/textStats'
import { parseHeadingLine, plainTitle } from './headings'
import type { MarkdownDocument, Segment, SegmentKind, SourceRange } from './types'

// A fresh identity namespace for each editing session prevents a deleted chapter's
// ID from being reused after a restart. Legacy IDs are read verbatim.
const session = globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36) + Math.random().toString(36).slice(2))
const segmentPrefix = 'seg-' + session + '-'
let counter = 0
export function newSegmentId(): string {
  return segmentPrefix + (++counter).toString(36)
}
export function reserveSegmentIds(ids: Iterable<string>): void {
  for (const id of ids) {
    if (!id.startsWith(segmentPrefix)) continue
    const n = Number.parseInt(id.slice(segmentPrefix.length), 36)
    if (Number.isSafeInteger(n) && n > counter) counter = n
  }
}

export function firstLine(raw: string): string {
  const n = raw.search(/\r?\n/)
  return n === -1 ? raw : raw.slice(0, n)
}

/** Everything after the first line, including that line's own line break. */
export function restAfterFirstLine(raw: string): string {
  const n = raw.search(/\r?\n/)
  return n === -1 ? '' : raw.slice(n)
}

export function makeSegment(init: {
  id?: string
  kind: SegmentKind
  raw: string
  /** Omit for "same as raw"; pass null for a segment not yet in the saved file. */
  savedRaw?: string | null
  origin?: SourceRange | null
  originalNextId?: string | null
}): Segment {
  return {
    id: init.id ?? newSegmentId(),
    kind: init.kind,
    raw: init.raw,
    savedRaw: init.savedRaw === undefined ? init.raw : init.savedRaw,
    heading: init.kind === 'preamble' ? null : parseHeadingLine(firstLine(init.raw)),
    origin: init.origin ?? null,
    originalNextId: init.originalNextId ?? null,
    words: countWords(init.raw),
  }
}

/** A copy of `segment` with new source. Returns the same object when nothing changed. */
export function withRaw(segment: Segment, raw: string): Segment {
  if (raw === segment.raw) return segment
  return {
    ...segment,
    raw,
    heading: segment.kind === 'preamble' ? null : parseHeadingLine(firstLine(raw)),
    words: countWords(raw),
  }
}

export function isSegmentDirty(segment: Segment): boolean {
  return segment.raw !== segment.savedRaw
}

export function isBlank(segment: Segment): boolean {
  return segment.raw.trim() === ''
}

export interface SegmentLabel {
  /** "Chapter 8", "Bab 3", "Front Matter"… or '' when there is nothing to say. */
  eyebrow: string
  /** "FORBIDDEN BOARD GAME" */
  title: string
  /** One-line name, e.g. "Chapter 8 — FORBIDDEN BOARD GAME". */
  full: string
  /** Short marker for the navigator's number column ("8", "·"). */
  marker: string
}

/** Human-readable naming for a segment, derived from its heading. */
export function segmentLabel(segment: Segment, doc: MarkdownDocument): SegmentLabel {
  if (segment.kind === 'preamble') {
    return { eyebrow: '', title: uiText("frontMatter"), full: uiText("frontMatter"), marker: '' }
  }
  const h = segment.heading
  if (!h) {
    const fallback = doc.meta.structure === 'single' ? doc.meta.fileName : uiText("untitledSection")
    return { eyebrow: '', title: fallback, full: fallback, marker: '' }
  }
  if (h.keyword) {
    const eyebrow = h.numberText ? `${h.keyword} ${h.numberText}` : h.keyword
    const title = plainTitle(h.title)
    return {
      eyebrow,
      title: title || eyebrow,
      full: title ? `${eyebrow} — ${title}` : eyebrow,
      marker: h.numberText ?? '',
    }
  }
  const title = plainTitle(h.title) || uiText("untitledSection")
  return { eyebrow: '', title, full: title, marker: '' }
}

/** Segments worth listing: the preamble is hidden while it is empty. */
export function listedSegments(doc: MarkdownDocument): Segment[] {
  return doc.segments.filter((s) => s.kind !== 'preamble' || !isBlank(s))
}

export function chapterSegments(doc: MarkdownDocument): Segment[] {
  return doc.segments.filter((s) => s.kind === 'chapter')
}

/**
 * The units a reader would count: chapters when the manuscript has explicit
 * chapters, otherwise its sections.
 */
export function unitSegments(doc: MarkdownDocument): Segment[] {
  const chapters = chapterSegments(doc)
  return chapters.length ? chapters : doc.segments.filter((s) => s.kind === 'section')
}

export function unitNoun(doc: MarkdownDocument, count: number): string {
  const word = chapterSegments(doc).length ? uiText("chapter") : uiText("section")
  return count === 1 || getLocale() === 'id' ? word : `${word}s`
}

export function findSegment(doc: MarkdownDocument, id: string | null): Segment | undefined {
  return id ? doc.segments.find((s) => s.id === id) : undefined
}
