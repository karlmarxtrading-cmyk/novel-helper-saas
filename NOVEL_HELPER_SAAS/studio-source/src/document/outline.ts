import { looksLikeAtxHeading, parseHeadingLine, plainTitle } from './headings'
import { iterateLines } from './scan'

export interface OutlineItem {
  level: number
  text: string
  /** 1-based line within the scanned text. */
  line: number
  /** Character offset of the heading line within the scanned text. */
  offset: number
}

/**
 * Headings inside one segment's text ("\n" line breaks), in order.
 * Headings inside code fences are ignored. Pass `skipFirstLine` for chapters,
 * whose first line is the chapter heading itself.
 */
export function extractOutline(text: string, skipFirstLine = false): OutlineItem[] {
  const items: OutlineItem[] = []
  for (const line of iterateLines(text)) {
    if (line.opaque || (skipFirstLine && line.index === 0) || !looksLikeAtxHeading(line.text)) continue
    const info = parseHeadingLine(line.text)
    if (!info) continue
    const title = plainTitle(info.text)
    if (title) items.push({ level: info.level, text: title, line: line.index + 1, offset: line.start })
  }
  return items
}
