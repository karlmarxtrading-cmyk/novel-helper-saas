/**
 * A single, shared line scanner. It knows just enough Markdown to answer one
 * question reliably: "is this line ordinary top-level text, or is it inside a
 * region where a `#` is not a heading?" — fenced code, YAML front matter and
 * block HTML comments are reported as `opaque`.
 *
 * Works on any line-ending convention and never copies or alters the source.
 */

export interface LineInfo {
  /** 0-based line index. */
  index: number
  /** Offset of the first character of the line. */
  start: number
  /** Offset just past the last character, excluding the line break. */
  end: number
  /** Offset of the next line (just past the line break). */
  next: number
  text: string
  /** True inside (or on the delimiters of) a region that must not be parsed. */
  opaque: boolean
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const COMMENT_OPEN = /^ {0,3}<!--/

function frontMatterEnd(source: string): number {
  // Returns the 0-based index of the closing line, or -1 when there is none.
  const first = /^---[ \t]*(?:\r?\n|$)/.exec(source)
  if (!first) return -1
  let index = 1
  let pos = first[0].length
  while (pos < source.length) {
    let end = source.indexOf('\n', pos)
    if (end === -1) end = source.length
    const lineEnd = end > pos && source.charCodeAt(end - 1) === 13 ? end - 1 : end
    const text = source.slice(pos, lineEnd)
    if (/^(?:---|\.\.\.)[ \t]*$/.test(text)) return index
    // Front matter is short; a huge "front matter" is really a thematic break.
    if (index > 200) return -1
    pos = end + 1
    index++
  }
  return -1
}

export interface ScanReport {
  /** 1-based line of a code fence that is never closed, if any. */
  unclosedFenceLine?: number
}

export function* iterateLines(
  source: string,
  opts: { frontMatter?: boolean; report?: ScanReport } = {},
): Generator<LineInfo> {
  const fmEnd = opts.frontMatter ? frontMatterEnd(source) : -1
  let fenceChar = ''
  let fenceLen = 0
  let inComment = false
  let fenceLine = 0
  let pos = 0
  let index = 0
  const len = source.length

  while (pos <= len) {
    let nl = source.indexOf('\n', pos)
    const last = nl === -1
    if (last) nl = len
    const end = nl > pos && source.charCodeAt(nl - 1) === 13 ? nl - 1 : nl
    const next = last ? len : nl + 1
    if (last && pos === len && index > 0) break // no phantom line after a final newline
    const text = source.slice(pos, end)
    let opaque = false

    if (index <= fmEnd) {
      opaque = true
    } else if (fenceChar) {
      opaque = true
      const t = text.trimEnd()
      const m = /^ {0,3}(`+|~+)$/.exec(t)
      if (m && m[1]![0] === fenceChar && m[1]!.length >= fenceLen) fenceChar = ''
    } else if (inComment) {
      opaque = true
      if (text.includes('-->')) inComment = false
    } else {
      const c = text.charCodeAt(text.length - text.trimStart().length)
      // Fast reject: only `, ~ and < can open an opaque region.
      if (c === 96 || c === 126) {
        const m = FENCE_OPEN.exec(text)
        if (m && !(m[1]![0] === '`' && m[2]!.includes('`'))) {
          fenceChar = m[1]![0]!
          fenceLen = m[1]!.length
          fenceLine = index + 1
          opaque = true
        }
      } else if (c === 60) {
        if (COMMENT_OPEN.test(text)) {
          opaque = true
          if (!text.includes('-->')) inComment = true
        }
      }
    }

    yield { index, start: pos, end, next, text, opaque }
    if (last) break
    pos = next
    index++
  }
  if (fenceChar && opts.report) opts.report.unclosedFenceLine = fenceLine
}

/** Number of lines in a text (a trailing line break does not start a new line). */
export function countLines(text: string): number {
  if (!text) return 0
  let n = 1
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++
  return text.endsWith('\n') ? n - 1 : n
}
