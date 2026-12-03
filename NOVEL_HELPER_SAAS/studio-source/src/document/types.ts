/**
 * The in-memory manuscript model.
 *
 * A manuscript is an ordered list of *segments*, each holding a verbatim slice
 * of the Markdown source. Concatenating the segments' `raw` strings reproduces
 * the file byte-for-byte (see serialize.ts). Nothing here is an AST: parsing
 * only decides where one segment ends and the next begins.
 */

export type Eol = '\n' | '\r\n'

/**
 * - `preamble` — everything before the first chapter heading (title, front
 *   matter, dedication…). Always present as the first segment; may be empty.
 * - `chapter`  — starts at a recognised chapter heading.
 * - `section`  — a non-chapter part at chapter level (e.g. "Epilogue",
 *   "# Part Two", or the whole document when no structure can be inferred).
 */
export type SegmentKind = 'preamble' | 'chapter' | 'section'

export type NumeralStyle = 'arabic' | 'roman-upper' | 'roman-lower' | 'word'

/** A parsed view of a segment's heading line. Derived; never the source of truth. */
export interface HeadingInfo {
  /** ATX level, 1–6. */
  level: number
  /** Heading text without the leading #s, closing #s or wrapping emphasis. */
  text: string
  /** "Chapter", "BAB"… exactly as authored, or null for non-chapter headings. */
  keyword: string | null
  /** "8", "VIII", "Eight"… exactly as authored. */
  numberText: string | null
  number: number | null
  numeralStyle: NumeralStyle | null
  /** The authored separator between number and title, e.g. " — " or ": ". */
  separator: string | null
  /** The human title ("FORBIDDEN BOARD GAME"). May be empty. */
  title: string
  /** Character spans inside the heading line, used for surgical edits. */
  spans: {
    /** [start, end) of the number text, if any. */
    number: [number, number] | null
    /** [start, end) of the title text (may be an empty span at insertion point). */
    title: [number, number]
  }
}

export interface SourceRange {
  /** 0-based character offset in the original file (BOM excluded). */
  startOffset: number
  endOffset: number
  /** 1-based line numbers in the original file. */
  startLine: number
  endLine: number
}

export interface Segment {
  /** Stable for as long as the segment exists — the local vault keeps it across sessions. Never written to the file. */
  readonly id: string
  readonly kind: SegmentKind
  /** Exact current Markdown for this segment, original line endings included. */
  readonly raw: string
  /**
   * The segment's source as of the last sync with the external file (open or
   * save). `raw === savedRaw` means "untouched", which is what guarantees
   * byte-exact export. Null for a segment that is not in the external file yet
   * (new, duplicated or split off). Kept by the local vault, so "what differs
   * from the file" survives a restart.
   */
  readonly savedRaw: string | null
  /** Parsed heading (first line), or null when the segment has none. */
  readonly heading: HeadingInfo | null
  /** Where this segment came from in the opened file; null for new segments. */
  readonly origin: SourceRange | null
  /**
   * Id of the segment that followed this one in the opened file. While that
   * neighbour is still next, the two are joined verbatim (see serialize.ts).
   */
  readonly originalNextId: string | null
  /** Cached word count for `raw`. */
  readonly words: number
}

/** How the segment list was derived. */
export type StructureMode =
  /** Explicit "Chapter N" / "Bab N" headings were found. */
  | 'chapters'
  /** No chapter headings; sections inferred from H1/H2 structure. */
  | 'inferred'
  /** Opened as one undivided document. */
  | 'single'

export interface DocumentMeta {
  /** Display/file name, e.g. "novel.md". Never injected into content. */
  fileName: string
  /** Dominant line ending of the opened file; used for edited/new text. */
  eol: Eol
  /** True when the file mixes LF and CRLF. Untouched segments keep theirs. */
  mixedEol: boolean
  /** True when the file started with a UTF-8 byte-order mark (re-emitted on save). */
  bom: boolean
  structure: StructureMode
  /** Heading level used by chapters/sections (2 for "## Chapter 1"). */
  chapterLevel: number | null
  /** Size of the opened file in bytes. */
  byteSize: number
  /** Non-fatal observations made while opening. */
  notices: string[]
}

export interface MarkdownDocument {
  readonly meta: DocumentMeta
  readonly segments: readonly Segment[]
  /** Segment id order as of the last sync with the external file. */
  readonly savedOrder: readonly string[]
}

export interface ParseOptions {
  fileName?: string
  byteSize?: number
  /** Force a structure instead of auto-detecting. */
  structure?: 'auto' | 'single'
}
