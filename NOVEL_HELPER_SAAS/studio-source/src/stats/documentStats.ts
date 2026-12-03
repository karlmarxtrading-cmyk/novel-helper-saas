import { extractOutline, segmentLabel, toLF, unitSegments, type MarkdownDocument, type Segment } from '../document'
import { countCharacters, countParagraphs, readingMinutes } from './textStats'

export interface SegmentStats {
  id: string
  label: string
  eyebrow: string
  title: string
  words: number
  characters: number
  paragraphs: number
  sections: number
  minutes: number
}

export interface DocumentStats {
  /** Chapters, or sections when the manuscript has no explicit chapters. */
  units: SegmentStats[]
  unitCount: number
  words: number
  characters: number
  paragraphs: number
  sections: number
  minutes: number
  longest: SegmentStats | null
  shortest: SegmentStats | null
  averageWords: number
}

const cache = new WeakMap<Segment, Omit<SegmentStats, 'label' | 'eyebrow' | 'title'>>()

export function segmentStats(segment: Segment, doc: MarkdownDocument): SegmentStats {
  let s = cache.get(segment)
  if (!s) {
    s = {
      id: segment.id,
      words: segment.words,
      characters: countCharacters(segment.raw),
      paragraphs: countParagraphs(segment.raw),
      sections: extractOutline(toLF(segment.raw), segment.kind !== 'preamble').length,
      minutes: readingMinutes(segment.words),
    }
    cache.set(segment, s)
  }
  const label = segmentLabel(segment, doc)
  return { ...s, label: label.full, eyebrow: label.eyebrow, title: label.title }
}

/** Total words across the whole file — cheap, uses cached per-segment counts. */
export function totalWords(doc: MarkdownDocument): number {
  let n = 0
  for (const s of doc.segments) n += s.words
  return n
}

/** Full statistics. Computed on demand (statistics dialog), never per keystroke. */
export function documentStats(doc: MarkdownDocument): DocumentStats {
  const all = doc.segments.map((s) => segmentStats(s, doc))
  const unitIds = new Set(unitSegments(doc).map((s) => s.id))
  const units = all.filter((s) => unitIds.has(s.id))
  const sum = (pick: (s: SegmentStats) => number) => all.reduce((n, s) => n + pick(s), 0)
  const words = sum((s) => s.words)
  const ranked = [...units].sort((a, b) => b.words - a.words)
  return {
    units,
    unitCount: units.length,
    words,
    characters: sum((s) => s.characters),
    paragraphs: sum((s) => s.paragraphs),
    sections: sum((s) => s.sections),
    minutes: readingMinutes(words),
    longest: ranked[0] ?? null,
    shortest: ranked.at(-1) ?? null,
    averageWords: units.length ? Math.round(units.reduce((n, s) => n + s.words, 0) / units.length) : 0,
  }
}
