import { looksLikeAtxHeading } from '../document/headings'
import { iterateLines } from '../document/scan'

/**
 * A slice of one chapter that can be rendered on its own.
 *
 * Rendering a 10,000-word chapter as a single Markdown tree means re-parsing
 * and re-diffing all of it for every edit. Instead the chapter is cut at
 * places where Markdown guarantees a clean block boundary, and each slice is
 * rendered by a memoised component — typing re-renders one slice.
 */
export interface Chunk {
  text: string
  /** 1-based line of the chunk's first line within the chapter text. */
  startLine: number
}

/** Above this size a chunk is closed at the next safe paragraph boundary. */
const TARGET_SIZE = 3500

/** Reference definitions and footnotes are document-wide; chunking would break them. */
export function needsDocumentContext(text: string): boolean {
  // Also covers definitions without a space, multiline definitions, and
  // definitions nested in a quote or list. A false positive costs a full
  // parse, whereas a false negative can break reference resolution.
  return text.includes(']:')
}

/** A line that certainly starts a plain top-level paragraph. */
function startsPlainParagraph(line: string): boolean {
  if (!line) return false
  const c = line.charCodeAt(0)
  if (c === 32 || c === 9 || c === 62 || c === 124 || c === 60 || c === 35) return false // space, tab, > | < #
  if (/^(?:[-+*][ \t]|\d{1,9}[.)][ \t]|[-*_=]{3,}[ \t]*$|\[|`{3}|~{3}|:)/.test(line)) return false
  return true
}

/**
 * Cut `text` ("\n" line breaks) into independently renderable chunks.
 * Boundaries are (a) every top-level ATX heading and (b), in long stretches,
 * a blank line followed by a plain paragraph — both always close any open
 * list, quote or paragraph, so rendering chunks separately gives the same
 * result as rendering the whole text.
 *
 * `skipFirstLine` omits the chapter heading (rendered separately as the opener).
 */
export function chunkMarkdown(text: string, skipFirstLine = false): Chunk[] {
  let bodyStart = 0
  let firstLine = 1
  if (skipFirstLine) {
    const nl = text.indexOf('\n')
    bodyStart = nl === -1 ? text.length : nl + 1
    firstLine = 2
  }
  if (needsDocumentContext(text)) {
    return bodyStart < text.length ? [{ text: text.slice(bodyStart), startLine: firstLine }] : []
  }

  const chunks: Chunk[] = []
  let chunkStart = bodyStart
  let chunkLine = firstLine
  let previousBlank = true
  const cut = (offset: number, line: number) => {
    if (offset > chunkStart) {
      const slice = text.slice(chunkStart, offset)
      if (slice.trim()) chunks.push({ text: slice, startLine: chunkLine })
      else if (chunks.length) chunks[chunks.length - 1]!.text += slice
    }
    chunkStart = offset
    chunkLine = line
  }

  for (const line of iterateLines(text)) {
    if (line.start < bodyStart) continue
    if (!line.opaque && line.start > chunkStart) {
      const heading = looksLikeAtxHeading(line.text) && line.text.charCodeAt(0) === 35
      if (heading || (previousBlank && line.start - chunkStart >= TARGET_SIZE && startsPlainParagraph(line.text))) {
        cut(line.start, line.index + 1)
      }
    }
    previousBlank = !line.opaque && line.text.trim() === ''
  }
  cut(text.length, 0)
  return chunks
}
