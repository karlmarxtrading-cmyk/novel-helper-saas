import { segmentLabel, toLF, type MarkdownDocument, type Segment } from '../document'
import { fold } from './fold'
import { project, projectQuery, type Projection } from './projection'

export interface SearchOptions {
  matchCase: boolean
  wholeWord: boolean
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = { matchCase: false, wholeWord: false }

export interface SearchHit {
  segmentId: string
  /** Position of this hit among the hits in its segment. */
  ordinal: number
  /** Offsets into the segment's text with "\n" line breaks (editor coordinates). */
  from: number
  to: number
  /** 1-based line within the segment. */
  line: number
  before: string
  match: string
  after: string
}

export interface SearchGroup {
  segmentId: string
  label: string
  /** The query also occurs in this chapter's heading. */
  inTitle: boolean
  hits: SearchHit[]
}

export interface SearchResults {
  query: string
  total: number
  groups: SearchGroup[]
  /** All hits in document order. */
  hits: SearchHit[]
  /** True when the hit limit was reached and later matches were left out. */
  truncated: boolean
}

export const EMPTY_RESULTS: SearchResults = { query: '', total: 0, groups: [], hits: [], truncated: false }

// One projection per segment *object*. Segments are immutable, so an edited
// chapter is a new object and is re-indexed on its own; everything else is
// reused. Entries vanish with their segments.
const index = new WeakMap<Segment, { text: string; projection: Projection }>()

// Whitespace normalization cannot introduce a single-word match in plain prose.
// Skip the more expensive source-offset map when the folded word is already absent.
const plainText = new WeakMap<Segment, string | null>()
function excludesWord(segment: Segment, needle: string, matchCase: boolean): boolean {
  if (/\s/.test(needle) || index.has(segment)) return false
  let text = plainText.get(segment)
  if (text === undefined) {
    text = /[\\*`_~]/.test(segment.raw) ? null : fold(segment.raw)
    plainText.set(segment, text)
  }
  if (text === null) return false
  return matchCase ? !segment.raw.includes(needle) : !text.includes(fold(needle))
}
function indexed(segment: Segment) {
  let entry = index.get(segment)
  if (!entry) {
    const text = toLF(segment.raw)
    entry = { text, projection: project(text) }
    index.set(segment, entry)
  }
  return entry
}

const WORD = /[\p{L}\p{N}_]/u
const SNIPPET_BEFORE = 44
const SNIPPET_AFTER = 84

function snippet(plain: string, at: number, length: number) {
  let start = Math.max(0, at - SNIPPET_BEFORE)
  let end = Math.min(plain.length, at + length + SNIPPET_AFTER)
  // Prefer to cut on a word boundary so snippets do not begin mid-word.
  if (start > 0) {
    const space = plain.indexOf(' ', start)
    if (space !== -1 && space < at) start = space + 1
  }
  if (end < plain.length) {
    const space = plain.lastIndexOf(' ', end)
    if (space > at + length) end = space
  }
  return {
    before: (start > 0 ? '… ' : '') + plain.slice(start, at),
    match: plain.slice(at, at + length),
    after: plain.slice(at + length, end) + (end < plain.length ? ' …' : ''),
  }
}

/** All matches of `query` inside one segment. */
export function searchSegment(segment: Segment, query: string, options: SearchOptions, limit = Infinity): SearchHit[] {
  const needleSource = projectQuery(query)
  if (!needleSource || excludesWord(segment, needleSource, options.matchCase)) return []
  const { text, projection } = indexed(segment)
  const haystack = options.matchCase ? projection.plain : projection.folded
  const needle = options.matchCase ? needleSource : fold(needleSource)
  const hits: SearchHit[] = []
  let line = 1
  let lineScan = 0
  for (let at = haystack.indexOf(needle); at !== -1 && hits.length < limit; at = haystack.indexOf(needle, at + needle.length)) {
    if (options.wholeWord) {
      const prev = projection.plain[at - 1]
      const next = projection.plain[at + needle.length]
      if ((prev && WORD.test(prev)) || (next && WORD.test(next))) continue
    }
    const from = projection.map[at]!
    const to = projection.map[at + needle.length - 1]! + 1
    for (let i = text.indexOf('\n', lineScan); i !== -1 && i < from; i = text.indexOf('\n', i + 1)) {
      line++
      lineScan = i + 1
    }
    hits.push({ segmentId: segment.id, ordinal: hits.length, from, to, line, ...snippet(projection.plain, at, needle.length) })
  }
  return hits
}

// Retain only the last query for each immutable segment. A new segment object
// invalidates the entry. A capped answer can serve a smaller request, while
// an exhausted answer can serve any later limit.
const matched = new WeakMap<Segment, {
  query: string
  matchCase: boolean
  wholeWord: boolean
  limit: number
  hits: SearchHit[]
}>()

function cachedHits(segment: Segment, query: string, options: SearchOptions, limit: number) {
  const entry = matched.get(segment)
  if (entry && entry.query === query && entry.matchCase === options.matchCase && entry.wholeWord === options.wholeWord
      && (entry.limit >= limit || entry.hits.length < entry.limit)) {
    return entry.hits.length <= limit ? entry.hits : entry.hits.slice(0, limit)
  }
  const hits = searchSegment(segment, query, options, limit)
  matched.set(segment, { query, ...options, limit, hits })
  return hits
}

/** Search the whole manuscript, grouped by chapter, in reading order. */
export function searchDocument(
  doc: MarkdownDocument,
  query: string,
  options: SearchOptions = DEFAULT_SEARCH_OPTIONS,
  limit = 2000,
): SearchResults {
  const trimmed = query.trim()
  if (!trimmed) return EMPTY_RESULTS
  const groups: SearchGroup[] = []
  const hits: SearchHit[] = []
  let truncated = false
  for (const segment of doc.segments) {
    const remaining = limit - hits.length
    const matches = cachedHits(segment, trimmed, options, remaining + 1)
    if (!matches.length) continue
    truncated = matches.length > remaining
    if (remaining <= 0) break
    const found = truncated ? matches.slice(0, remaining) : matches
    const headingEnd = segment.kind === 'preamble' ? 0 : toLF(segment.raw).indexOf('\n')
    groups.push({
      segmentId: segment.id,
      label: segmentLabel(segment, doc).full,
      inTitle: found[0]!.from < (headingEnd === -1 ? segment.raw.length : headingEnd),
      hits: found,
    })
    for (const h of found) hits.push(h)
    if (truncated) break
  }
  return { query: trimmed, total: hits.length, groups, hits, truncated }
}
