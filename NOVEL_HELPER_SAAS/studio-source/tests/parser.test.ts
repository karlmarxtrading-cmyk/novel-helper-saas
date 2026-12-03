import { describe, expect, it } from 'vitest'
import {
  chapterSegments,
  parseHeadingLine,
  parseMarkdown,
  segmentLabel,
  serializeDocument,
  setSegmentText,
  unitSegments,
} from '../src/document'

const chaptersOf = (src: string) => chapterSegments(parseMarkdown(src))

describe('chapter heading variants', () => {
  it.each([
    ['## Chapter 1 — Title', 1, 'Title', 'Chapter'],
    ['## Chapter 1 - Title', 1, 'Title', 'Chapter'],
    ['## Chapter 1: Title', 1, 'Title', 'Chapter'],
    ['## CHAPTER 1 — TITLE', 1, 'TITLE', 'CHAPTER'],
    ['## Bab 1 — Judul', 1, 'Judul', 'Bab'],
    ['## BAB 1: Judul', 1, 'Judul', 'BAB'],
    ['# Chapter 12 – The Long Night', 12, 'The Long Night', 'Chapter'],
    ['## chapter 3. lower', 3, 'lower', 'chapter'],
    ['## Chapter 7 Title Without Separator', 7, 'Title Without Separator', 'Chapter'],
    ['## Chapter IV — Roman', 4, 'Roman', 'Chapter'],
    ['## BAB XII: Romawi', 12, 'Romawi', 'BAB'],
    ['## Chapter Twenty-One — Words', 21, 'Words', 'Chapter'],
    ['## Bab Dua Belas — Kata', 12, 'Kata', 'Bab'],
    ['## **Chapter 5 — Bold**', 5, 'Bold', 'Chapter'],
    ['## Chapter 9 — Closed ##', 9, 'Closed', 'Chapter'],
    ['## Chapter 2', 2, '', 'Chapter'],
  ])('%s', (line, number, title, keyword) => {
    const h = parseHeadingLine(line)!
    expect(h.keyword).toBe(keyword)
    expect(h.number).toBe(number)
    expect(h.title).toBe(title)
    const [s, e] = h.spans.title
    expect(line.slice(s, e)).toBe(title)
  })

  it.each([
    '## Chapter recap and notes',
    '## Chapterhouse',
    '## Bab di mana semuanya dimulai',
    '## Babak Pertama',
    '### TAKDIR BUKAN PENYEBAB',
    '## Chapter 8a draft',
  ])('does not read "%s" as a chapter heading', (line) => {
    expect(parseHeadingLine(line)?.keyword ?? null).toBeNull()
  })

  it('is not fooled by non-headings', () => {
    expect(parseHeadingLine('#hashtag')).toBeNull()
    expect(parseHeadingLine('    ## indented code')).toBeNull()
    expect(parseHeadingLine('Chapter 1 — no hashes')).toBeNull()
  })
})

describe('chapter boundaries', () => {
  const src = [
    '# My Novel',
    '',
    'By Someone',
    '',
    '## Chapter 1 — One',
    '',
    'Text one.',
    '',
    '### A section',
    '',
    'More.',
    '',
    '---',
    '',
    '## Chapter 2 — Two',
    '',
    'Text two.',
    '',
    '## Epilog',
    '',
    'The end.',
    '',
  ].join('\n')

  it('keeps the preamble, chapters and trailing sections, in order, verbatim', () => {
    const doc = parseMarkdown(src)
    expect(doc.segments.map((s) => s.kind)).toEqual(['preamble', 'chapter', 'chapter', 'section'])
    expect(doc.segments[0]!.raw).toBe('# My Novel\n\nBy Someone\n\n')
    expect(doc.segments[1]!.raw).toBe('## Chapter 1 — One\n\nText one.\n\n### A section\n\nMore.\n\n---\n\n')
    expect(doc.segments[3]!.raw).toBe('## Epilog\n\nThe end.\n')
    expect(segmentLabel(doc.segments[3]!, doc).full).toBe('Epilog')
    expect(doc.segments.map((s) => s.raw).join('')).toBe(src)
    expect(doc.meta.chapterLevel).toBe(2)
  })

  it('records where each segment came from', () => {
    const doc = parseMarkdown(src)
    expect(doc.segments[1]!.origin).toMatchObject({ startLine: 5, endLine: 14 })
    expect(doc.segments[2]!.origin).toMatchObject({ startLine: 15, endLine: 18 })
  })

  it('17. ignores a chapter heading inside a fenced code block', () => {
    const fenced = [
      '## Chapter 1 — Real',
      '',
      '```md',
      '## Chapter 99 — Not a chapter',
      '```',
      '',
      '~~~~',
      '## Chapter 98 — Also not',
      '```',
      '## Chapter 97 — Still inside the tilde fence',
      '~~~~',
      '',
      '## Chapter 2 — Real too',
      '',
    ].join('\n')
    const chapters = chaptersOf(fenced)
    expect(chapters.map((c) => c.heading!.number)).toEqual([1, 2])
    expect(serializeDocument(parseMarkdown(fenced))).toBe(fenced)
  })

  it('ignores "#" lines inside YAML front matter and HTML comments', () => {
    const fm = ['---', 'title: Test', '# Chapter 1 — a YAML comment', '---', '', '<!--', '## Chapter 7 — hidden', '-->', '', '## Chapter 1 — Real', 'x', ''].join('\n')
    const doc = parseMarkdown(fm)
    expect(chapterSegments(doc)).toHaveLength(1)
    expect(doc.segments[0]!.raw).toContain('title: Test')
  })

  it('picks the level most chapter headings use', () => {
    const doc = parseMarkdown('# Chapter 1 — A\n\n## Chapter 1 recap\n\ntext\n\n# Chapter 2 — B\n\ntext\n')
    expect(doc.meta.chapterLevel).toBe(1)
    expect(chapterSegments(doc)).toHaveLength(2)
  })

  it('a heading above chapter level ends the chapter before it', () => {
    const doc = parseMarkdown('## Chapter 1 — A\n\na\n\n# PART TWO\n\n## Chapter 2 — B\n\nb\n')
    expect(doc.segments.map((s) => s.kind)).toEqual(['preamble', 'chapter', 'section', 'chapter'])
  })
})

describe('fallbacks', () => {
  it('18. a file without chapter headings opens with sections inferred from H2', () => {
    const src = '# Title\n\nIntro.\n\n## Morning\n\na\n\n## Evening\n\nb\n'
    const doc = parseMarkdown(src)
    expect(doc.meta.structure).toBe('inferred')
    expect(unitSegments(doc).map((s) => segmentLabel(s, doc).title)).toEqual(['Morning', 'Evening'])
    expect(doc.segments[0]!.raw).toBe('# Title\n\nIntro.\n\n')
    expect(serializeDocument(doc)).toBe(src)
  })

  it('18b. falls back to H1 sections, then to a single document', () => {
    const h1 = parseMarkdown('# One\n\na\n\n# Two\n\nb\n')
    expect(h1.meta.structure).toBe('inferred')
    expect(unitSegments(h1)).toHaveLength(2)

    const plain = 'Just prose.\n\nNo headings at all.\n'
    const single = parseMarkdown(plain, { fileName: 'notes.txt' })
    expect(single.meta.structure).toBe('single')
    expect(unitSegments(single)).toHaveLength(1)
    expect(unitSegments(single)[0]!.raw).toBe(plain)
    expect(segmentLabel(unitSegments(single)[0]!, single).title).toBe('notes.txt')
    expect(serializeDocument(single)).toBe(plain)
  })

  it('can be forced to open as one document', () => {
    const src = '## Chapter 1 — A\n\na\n\n## Chapter 2 — B\n\nb\n'
    const doc = parseMarkdown(src, { structure: 'single' })
    expect(unitSegments(doc)).toHaveLength(1)
    expect(serializeDocument(doc)).toBe(src)
  })

  it.each([
    ['empty file', ''],
    ['whitespace only', '\n\n  \n'],
    ['no final newline', '## Chapter 1 — A\n\nlast line'],
    ['unclosed fence', '## Chapter 1 — A\n\n```\n## Chapter 2 — swallowed\n'],
    ['unclosed emphasis and stray markup', '## Chapter 1 — A\n\n**bold never closes\n\n> quote\n- list\n[link](\n\n<div>\n'],
    ['only hashes', '#\n##\n###\n'],
    ['lone carriage returns', 'a\rb\rc'],
    ['binary-ish control characters', 'a\u0001b\u0002\n## Chapter 1 — A\n'],
  ])('19. malformed input stays openable, editable and lossless: %s', (_name, src) => {
    const doc = parseMarkdown(src)
    expect(serializeDocument(doc)).toBe(src)
    const target = doc.segments.at(-1)!
    const edited = setSegmentText(doc, target.id, 'replaced\n')
    expect(serializeDocument(edited).endsWith('replaced\n')).toBe(true)
  })

  it('reports an unclosed code fence', () => {
    const doc = parseMarkdown('## Chapter 1 — A\n\n```\ncode\n')
    expect(doc.meta.notices.join(' ')).toMatch(/code fence opened on line 3/)
  })
})
