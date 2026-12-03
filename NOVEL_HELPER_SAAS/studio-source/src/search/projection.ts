import { fold } from './fold'

/**
 * A searchable "prose view" of Markdown source: inline markers (* _ ` ~) and
 * blockquote prefixes are dropped and every run of whitespace — including the
 * line breaks of hard-wrapped paragraphs — becomes one space. `map[i]` is the
 * source offset of plain character `i`, so a match in the prose view can be
 * selected in the source. The source itself is never modified.
 */
export interface Projection {
  /** Prose view, original case. */
  plain: string
  /** Prose view folded for case/accent-insensitive matching (same length). */
  folded: string
  /** plain index → source offset; has plain.length + 1 entries. */
  map: Uint32Array
}

const isWord = (code: number) =>
  (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code > 127

export function project(source: string): Projection {
  const n = source.length
  const codes = new Uint16Array(n)
  const map = new Uint32Array(n + 1)
  let len = 0
  let lineStart = true
  let pendingSpace = false

  for (let i = 0; i < n; i++) {
    const c = source.charCodeAt(i)
    // Whitespace (and "> " quote prefixes at the start of a line) collapse.
    if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xa0) {
      pendingSpace = len > 0
      if (c === 10) lineStart = true
      continue
    }
    if (lineStart && c === 62) {
      pendingSpace = len > 0
      continue
    }
    lineStart = false
    if (c === 42 || c === 96) continue // * and `
    if (c === 126 && (source.charCodeAt(i + 1) === 126 || source.charCodeAt(i - 1) === 126)) continue // ~~
    if (c === 95 && !(isWord(source.charCodeAt(i - 1)) && isWord(source.charCodeAt(i + 1)))) continue // _emphasis_
    if (c === 92 && i + 1 < n && /[\\`*_{}[\]()#+\-.!|~>]/.test(source[i + 1]!)) continue // \* escapes
    if (pendingSpace) {
      codes[len] = 32
      map[len] = i
      len++
      pendingSpace = false
    }
    codes[len] = c
    map[len] = i
    len++
  }
  map[len] = n

  let plain = ''
  for (let i = 0; i < len; i += 8192) plain += String.fromCharCode(...codes.subarray(i, Math.min(len, i + 8192)))
  return { plain, folded: fold(plain), map: map.subarray(0, len + 1) }
}

/** Normalise a query the same way the projection normalises text. */
export function projectQuery(query: string): string {
  const collapsed = query.replace(/\s+/g, ' ').trim()
  const stripped = collapsed.replace(/[*`]|~~/g, '').replace(/\s+/g, ' ').trim()
  return stripped || collapsed
}
