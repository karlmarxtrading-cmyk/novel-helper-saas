import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '../src/document'
import { documentStats } from '../src/stats/documentStats'
import { countCharacters, countParagraphs, countWords, formatDuration, readingMinutes } from '../src/stats/textStats'

describe('text statistics', () => {
  it('counts words without Markdown punctuation', () => {
    expect(countWords('')).toBe(0)
    expect(countWords('## Chapter 1 — Halo dunia')).toBe(4)
    expect(countWords("don't stop — anak-anak **berlari**")).toBe(4)
    expect(countWords('> *kutipan* ---\n\n***')).toBe(1)
  })

  it('counts characters as code points and ignores carriage returns', () => {
    expect(countCharacters('a😀b')).toBe(3)
    expect(countCharacters('a\r\nb')).toBe(3)
  })

  it('counts paragraphs, not headings or rules', () => {
    expect(countParagraphs('## Chapter 1\n\nOne.\n\n---\n\nTwo\nstill two.\n\n### Section\n\nThree.\n')).toBe(3)
  })

  it('formats reading time', () => {
    expect(formatDuration(readingMinutes(87_452))).toBe('6h 4m')
    expect(formatDuration(12)).toBe('12 min')
    expect(formatDuration(0)).toBe('under a minute')
    expect(formatDuration(120)).toBe('2h')
  })
})

describe('document statistics', () => {
  it('summarises chapters derived from the in-memory file', () => {
    const doc = parseMarkdown('# T\n\n## Chapter 1 — A\n\none two three\n\n### S\n\nfour\n\n## Chapter 2 — B\n\nfive\n')
    const stats = documentStats(doc)
    expect(stats.unitCount).toBe(2)
    expect(stats.longest?.title).toBe('A')
    expect(stats.shortest?.title).toBe('B')
    expect(stats.sections).toBe(2) // "# T" in the front matter and "### S"
    expect(stats.words).toBe(1 + 8 + 4)
    expect(stats.averageWords).toBe(6)
  })
})
