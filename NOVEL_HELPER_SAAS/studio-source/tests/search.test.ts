import { describe, expect, it } from 'vitest'
import { chapterSegments, parseMarkdown, segmentText, setSegmentText } from '../src/document'
import { fold, fuzzyScore } from '../src/search/fold'
import { project } from '../src/search/projection'
import { searchDocument } from '../src/search/search'

const SRC = [
  '# Buku',
  '',
  '## Chapter 1 — GOD’S PLAN',
  '',
  'Mereka menyebutnya **ORIGIN** *CREATOR* dengan suara pelan.',
  '',
  '> Kutipan yang panjang tentang origin',
  '> creator di baris berikutnya.',
  '',
  '## Chapter 2 — Café Déjà Vu',
  '',
  'Tidak ada originality di sini. Origin creator muncul lagi — “déjà vu”.',
  '',
].join('\n')

const doc = parseMarkdown(SRC)

describe('fold', () => {
  it('is case- and accent-insensitive with a 1:1 length', () => {
    expect(fold('Café DÉJÀ Vu')).toBe('cafe deja vu')
    expect(fold('“GOD’S” — plan')).toBe('"god\'s" - plan')
    for (const s of ['Ünïcödé — “ok”', 'plain ascii', 'ǅ ß İ']) expect(fold(s)).toHaveLength(s.length)
  })
})

describe('projection', () => {
  it('drops inline markers and collapses whitespace while mapping back to the source', () => {
    const src = 'a **bold**  word\n> quoted *text*\n'
    const p = project(src)
    expect(p.plain).toBe('a bold word quoted text')
    const at = p.plain.indexOf('quoted')
    expect(src.slice(p.map[at]!, p.map[at]! + 6)).toBe('quoted')
    expect(project('snake_case and _emphasis_').plain).toBe('snake_case and emphasis')
  })
})

describe('manuscript search', () => {
  it('finds a phrase split by emphasis markers and by a line break in a blockquote', () => {
    const r = searchDocument(doc, 'ORIGIN CREATOR')
    expect(r.total).toBe(3)
    expect(r.groups.map((g) => [g.label, g.hits.length])).toEqual([
      ['Chapter 1 — GOD’S PLAN', 2],
      ['Chapter 2 — Café Déjà Vu', 1],
    ])
    const first = r.hits[0]!
    const ch1 = segmentText(chapterSegments(doc)[0]!)
    expect(ch1.slice(first.from, first.to)).toBe('ORIGIN** *CREATOR')
    expect(first.line).toBe(3)
    expect(r.hits[1]!.line).toBe(5)
    expect(first.match).toBe('ORIGIN CREATOR')
    expect(first.before).toContain('menyebutnya')
  })

  it('matches straight quotes against typographic ones, and titles', () => {
    const r = searchDocument(doc, "god's plan")
    expect(r.total).toBe(1)
    expect(r.groups[0]!.inTitle).toBe(true)
    expect(searchDocument(doc, 'cafe deja vu').groups[0]!.inTitle).toBe(true)
  })

  it('supports match case and whole word', () => {
    expect(searchDocument(doc, 'origin').total).toBe(4)
    expect(searchDocument(doc, 'origin', { matchCase: false, wholeWord: true }).total).toBe(3)
    expect(searchDocument(doc, 'Origin', { matchCase: true, wholeWord: false }).total).toBe(1)
  })

  it('returns nothing for an empty query and reports truncation', () => {
    expect(searchDocument(doc, '   ').total).toBe(0)
    const r = searchDocument(doc, 'a', undefined, 3)
    expect(r.total).toBe(3)
    expect(r.truncated).toBe(true)
  })

  it('sees edits immediately (only the edited chapter is re-indexed)', () => {
    const ch2 = chapterSegments(doc)[1]!
    const edited = setSegmentText(doc, ch2.id, segmentText(ch2) + 'Kata kunci zyzzyva.\n')
    expect(searchDocument(doc, 'zyzzyva').total).toBe(0)
    expect(searchDocument(edited, 'zyzzyva').total).toBe(1)
  })
})

describe('fuzzy chapter matching', () => {
  it('ranks direct and subsequence matches, rejects non-matches', () => {
    expect(fuzzyScore('board', 'Chapter 8 — FORBIDDEN BOARD GAME')).toBeGreaterThan(0)
    expect(fuzzyScore('fbg', 'Chapter 8 — FORBIDDEN BOARD GAME')).toBeGreaterThan(0)
    expect(fuzzyScore('ch8', 'Chapter 8 — FORBIDDEN BOARD GAME')).toBeGreaterThan(fuzzyScore('ch8', 'Chapter 18 — OTHER'))
    expect(fuzzyScore('xyz', 'Chapter 8 — FORBIDDEN BOARD GAME')).toBe(-1)
  })
})
