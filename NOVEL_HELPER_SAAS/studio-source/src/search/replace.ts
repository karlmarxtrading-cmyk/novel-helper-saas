import { findSegment, segmentLabel, segmentText, setSegmentText, type MarkdownDocument } from '../document'
import type { ReplaceMatch, ReplacePlan } from '../workspace/types'
import { searchSegment, type SearchOptions } from './search'

export const replaceKey = (match: Pick<ReplaceMatch, 'segmentId' | 'from'>) => `${match.segmentId}:${match.from}`

/**
 * Every match of `query` in the manuscript, with the exact source text a
 * replacement would overwrite. Pure: nothing is changed.
 *
 * The search looks *through* Markdown markup ("Li*na*" matches "Lina"), so a
 * match whose source differs from the matched words is flagged as `risky` —
 * replacing it would silently delete the markup or join two lines.
 */
export function buildReplacePlan(doc: MarkdownDocument, query: string, options: SearchOptions, replacement: string): ReplacePlan | null {
  const trimmed = query.trim()
  if (!trimmed) return null
  const groups: ReplacePlan['groups'] = []
  let total = 0
  for (const segment of doc.segments) {
    const hits = searchSegment(segment, trimmed, options)
    if (!hits.length) continue
    const text = segmentText(segment)
    const matches = hits.map<ReplaceMatch>((h) => {
      const source = text.slice(h.from, h.to)
      return { segmentId: segment.id, from: h.from, to: h.to, line: h.line, before: h.before, source, after: h.after, risky: source !== h.match }
    })
    total += matches.length
    groups.push({ segmentId: segment.id, label: segmentLabel(segment, doc).full, matches })
  }
  if (!total) return null
  // A replacement is a single line of text; line breaks would restructure the manuscript.
  return { query: trimmed, replacement: replacement.replace(/[\r\n]+/g, ' '), options, groups, total }
}

/**
 * Apply the matches whose keys are in `selected`. Pure: returns a new document
 * in which only the affected chapters differ. `doc` must be the document the
 * plan was built from.
 */
export function applyReplacePlan(doc: MarkdownDocument, plan: ReplacePlan, selected: ReadonlySet<string>): { doc: MarkdownDocument; count: number } {
  let next = doc
  let count = 0
  for (const group of plan.groups) {
    // Last match first, so earlier offsets stay valid.
    const chosen = group.matches.filter((m) => selected.has(replaceKey(m))).sort((a, b) => b.from - a.from)
    const segment = findSegment(next, group.segmentId)
    if (!chosen.length || !segment) continue
    let text = segmentText(segment)
    for (const m of chosen) text = text.slice(0, m.from) + plan.replacement + text.slice(m.to)
    next = setSegmentText(next, group.segmentId, text)
    count += chosen.length
  }
  return { doc: next, count }
}
