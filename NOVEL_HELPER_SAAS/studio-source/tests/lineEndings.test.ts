import { describe, expect, it } from 'vitest'
import {
  chapterSegments,
  convertLineEndings,
  detectEol,
  insertChapter,
  isModified,
  moveSegment,
  parseMarkdown,
  segmentText,
  serializeDocument,
  setSegmentText,
} from '../src/document'

const LF = '# T\n\n## Chapter 1 — A\n\none\n\n## Chapter 2 — B\n\ntwo\n'
const CRLF = LF.replace(/\n/g, '\r\n')

describe('line endings', () => {
  it('detects LF, CRLF and mixed files', () => {
    expect(detectEol(LF)).toMatchObject({ eol: '\n', mixed: false })
    expect(detectEol(CRLF)).toMatchObject({ eol: '\r\n', mixed: false })
    expect(detectEol('a\r\nb\r\nc\nd')).toMatchObject({ eol: '\r\n', mixed: true })
    expect(detectEol('no breaks')).toMatchObject({ eol: '\n', mixed: false })
  })

  it('16. round-trips CRLF unchanged', () => {
    const doc = parseMarkdown(CRLF)
    expect(doc.meta.eol).toBe('\r\n')
    expect(serializeDocument(doc)).toBe(CRLF)
  })

  it('shows "\\n" to the editor and writes the file convention back', () => {
    const doc = parseMarkdown(CRLF)
    const ch1 = chapterSegments(doc)[0]!
    expect(segmentText(ch1)).toBe('## Chapter 1 — A\n\none\n\n')
    const edited = setSegmentText(doc, ch1.id, '## Chapter 1 — A\n\none\ntwo lines\n\n')
    expect(chapterSegments(edited)[0]!.raw).toBe('## Chapter 1 — A\r\n\r\none\r\ntwo lines\r\n\r\n')
    expect(serializeDocument(edited)).toBe(CRLF.replace('one\r\n', 'one\r\ntwo lines\r\n'))
  })

  it('new chapters and glue use the file convention', () => {
    const doc = parseMarkdown(CRLF)
    const added = insertChapter(doc, { title: 'C', index: doc.segments.length, number: 3 }).doc
    expect(serializeDocument(added)).toBe(CRLF + '\r\n## Chapter 3 — C\r\n\r\n')
    const moved = moveSegment(doc, chapterSegments(doc)[1]!.id, 1)!.doc
    expect(/[^\r]\n/.test(serializeDocument(moved))).toBe(false)
  })

  it('mixed endings: untouched segments keep their bytes, edited ones use the dominant ending', () => {
    const mixed = '## Chapter 1 — A\r\n\r\none\r\n\r\n## Chapter 2 — B\n\ntwo\n\n## Chapter 3 — C\r\n\r\nthree\r\n'
    const doc = parseMarkdown(mixed)
    expect(doc.meta.mixedEol).toBe(true)
    expect(doc.meta.notices.join(' ')).toMatch(/mixes line endings/)
    expect(serializeDocument(doc)).toBe(mixed)
    const ch2 = chapterSegments(doc)[1]!
    // Typing and then restoring the text gives back the exact original bytes (LF), not a re-encoded copy.
    const typed = setSegmentText(doc, ch2.id, segmentText(ch2) + 'x')
    expect(chapterSegments(typed)[1]!.raw).toBe('## Chapter 2 — B\r\n\r\ntwo\r\n\r\nx')
    const restored = setSegmentText(typed, ch2.id, segmentText(ch2))
    expect(isModified(restored)).toBe(false)
    expect(serializeDocument(restored)).toBe(mixed)
  })

  it('converts line endings only when asked to', () => {
    const doc = parseMarkdown(CRLF)
    const converted = convertLineEndings(doc, '\n')
    expect(serializeDocument(converted)).toBe(LF)
    expect(isModified(converted)).toBe(true)
    expect(converted.meta.eol).toBe('\n')
  })

  it('preserves a UTF-8 byte-order mark', () => {
    const withBom = '\uFEFF' + LF
    const doc = parseMarkdown(withBom)
    expect(doc.meta.bom).toBe(true)
    expect(chapterSegments(doc)).toHaveLength(2)
    expect(doc.segments[0]!.raw.startsWith('\uFEFF')).toBe(false)
    expect(serializeDocument(doc)).toBe(withBom)
  })
})
