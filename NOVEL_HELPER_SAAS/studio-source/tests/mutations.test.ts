import { describe, expect, it } from 'vitest'
import {
  analyzeNumbering,
  applyPatch,
  chapterSegments,
  deleteSegment,
  duplicateSegment,
  EMPTY_HISTORY,
  firstLine,
  headingStyleOf,
  inferChapterTerminator,
  insertChapter,
  isModified,
  isSegmentDirty,
  markSaved,
  moveSegment,
  parseMarkdown,
  record,
  redo,
  renameSegment,
  renumberChapters,
  reparseDocument,
  resegment,
  segmentText,
  serializeDocument,
  setSegmentText,
  structureIsStale,
  suggestChapterNumber,
  undo,
  type MarkdownDocument,
} from '../src/document'

const SRC = [
  '# Title',
  '',
  '## Chapter 1 — ONE',
  '',
  'one',
  '',
  '---',
  '',
  '## Chapter 2 — TWO',
  '',
  'two',
  '',
  '---',
  '',
  '## Chapter 3 — THREE',
  '',
  'three',
  '',
].join('\n')

const open = (src = SRC) => parseMarkdown(src, { fileName: 't.md' })
const numbers = (doc: MarkdownDocument) => chapterSegments(doc).map((c) => c.heading?.number ?? null)
const titles = (doc: MarkdownDocument) => chapterSegments(doc).map((c) => c.heading?.title)

describe('dirty tracking', () => {
  it('is clean after open, modified after an edit, clean again after save', () => {
    const doc = open()
    expect(isModified(doc)).toBe(false)
    const ch = chapterSegments(doc)[1]!
    const edited = setSegmentText(doc, ch.id, segmentText(ch) + 'more\n')
    expect(isModified(edited)).toBe(true)
    expect(edited.segments.filter(isSegmentDirty).map((s) => s.id)).toEqual([ch.id])
    const saved = markSaved(edited)
    expect(isModified(saved)).toBe(false)
    expect(serializeDocument(saved)).toBe(serializeDocument(edited))
  })

  it('setting identical text is a no-op (same document object)', () => {
    const doc = open()
    const ch = chapterSegments(doc)[0]!
    expect(setSegmentText(doc, ch.id, segmentText(ch))).toBe(doc)
  })
})

describe('reordering', () => {
  it('moves whole segments and reports inconsistent numbering without fixing it', () => {
    const doc = open()
    const ch3 = chapterSegments(doc)[2]!
    const change = moveSegment(doc, ch3.id, 1)!
    expect(numbers(change.doc)).toEqual([3, 1, 2])
    expect(analyzeNumbering(change.doc).consistent).toBe(false)
    // Chapter 3 had no trailing blank line: one line break is supplied, nothing else changes.
    expect(serializeDocument(change.doc)).toBe(
      '# Title\n\n## Chapter 3 — THREE\n\nthree\n\n## Chapter 1 — ONE\n\none\n\n---\n\n## Chapter 2 — TWO\n\ntwo\n\n---\n\n',
    )
    for (const seg of doc.segments) expect(change.doc.segments).toContain(seg)
  })

  it('renumbers only on request, and only heading numbers', () => {
    const doc = open()
    const moved = moveSegment(doc, chapterSegments(doc)[2]!.id, 1)!.doc
    const change = renumberChapters(moved)!
    expect(numbers(change.doc)).toEqual([1, 2, 3])
    expect(titles(change.doc)).toEqual(['THREE', 'ONE', 'TWO'])
    expect(serializeDocument(change.doc)).toBe(
      '# Title\n\n## Chapter 1 — THREE\n\nthree\n\n## Chapter 2 — ONE\n\none\n\n---\n\n## Chapter 3 — TWO\n\ntwo\n\n---\n\n',
    )
    expect(renumberChapters(change.doc)).toBeNull()
    expect(numbers(applyPatch(change.doc, change.undo).doc)).toEqual([3, 1, 2])
  })

  it('keeps Roman numerals Roman and continues from the first number', () => {
    const doc = open('## Bab XI: A\n\na\n\n## Bab XII: B\n\nb\n\n## Bab XIII: C\n\nc\n')
    const moved = moveSegment(doc, chapterSegments(doc)[0]!.id, 3)!.doc
    const renumbered = renumberChapters(moved)!.doc
    expect(chapterSegments(renumbered).map((c) => firstLine(c.raw))).toEqual(['## Bab XI: B', '## Bab XII: C', '## Bab XIII: A'])
  })

  it('never moves the front matter and clamps the target', () => {
    const doc = open()
    expect(moveSegment(doc, doc.segments[0]!.id, 2)).toBeNull()
    const change = moveSegment(doc, chapterSegments(doc)[1]!.id, 0)!
    expect(change.doc.segments[0]!.kind).toBe('preamble')
    expect(numbers(change.doc)).toEqual([2, 1, 3])
  })

  it('flags duplicate chapter numbers', () => {
    const doc = open('## Chapter 1 — A\n\n## Chapter 1 — B\n\n## Chapter 2 — C\n')
    expect(analyzeNumbering(doc)).toMatchObject({ consistent: false, duplicates: [1] })
  })
})

describe('new chapter', () => {
  it('follows the manuscript’s own heading style and numbering', () => {
    const doc = open()
    expect(headingStyleOf(doc)).toMatchObject({ level: 2, keyword: 'Chapter', separator: ' — ', upperCaseTitles: true })
    expect(suggestChapterNumber(doc, doc.segments.length)).toBe(4)
    const change = insertChapter(doc, { title: 'FOUR', index: doc.segments.length, number: 4 })
    expect(serializeDocument(change.doc)).toBe(SRC + '\n## Chapter 4 — FOUR\n\n')
    expect(change.focusId).toBe(chapterSegments(change.doc)[3]!.id)
    expect(serializeDocument(applyPatch(change.doc, change.undo).doc)).toBe(SRC)
  })

  it('uses "Bab" when the document does', () => {
    const doc = open('## BAB 1: Satu\n\na\n\n## BAB 2: Dua\n\nb\n')
    const change = insertChapter(doc, { title: 'Tiga', index: doc.segments.length, number: 3 })
    expect(firstLine(chapterSegments(change.doc)[2]!.raw)).toBe('## BAB 3: Tiga')
  })

  it('inserted between chapters it ends with the same separator and can renumber what follows', () => {
    const doc = open()
    expect(inferChapterTerminator(doc)).toBe('---')
    const index = doc.segments.indexOf(chapterSegments(doc)[1]!)
    expect(suggestChapterNumber(doc, index)).toBe(2)
    const change = insertChapter(doc, { title: 'NEW', index, number: 2, renumber: true })
    expect(numbers(change.doc)).toEqual([1, 2, 3, 4])
    expect(titles(change.doc)).toEqual(['ONE', 'NEW', 'TWO', 'THREE'])
    expect(serializeDocument(change.doc)).toContain('---\n\n## Chapter 2 — NEW\n\n\n\n---\n\n## Chapter 3 — TWO')
    // One undo reverts both the insertion and the renumbering.
    expect(serializeDocument(applyPatch(change.doc, change.undo).doc)).toBe(SRC)
  })

  it('adds an unnumbered section to a document without chapters', () => {
    const doc = open('Just prose.\n')
    const change = insertChapter(doc, { title: 'Part two', index: doc.segments.length, number: null })
    expect(serializeDocument(change.doc)).toBe('Just prose.\n\n## Part two\n\n')
    expect(change.doc.meta.structure).toBe('inferred')
  })
})

describe('rename', () => {
  it('adds a separator when the heading had no title, and removes it again', () => {
    const doc = open('## Chapter 1\n\na\n')
    const named = renameSegment(doc, chapterSegments(doc)[0]!.id, 'Dawn')!.doc
    expect(firstLine(chapterSegments(named)[0]!.raw)).toBe('## Chapter 1 — Dawn')
    const cleared = renameSegment(named, chapterSegments(named)[0]!.id, '')!.doc
    expect(firstLine(chapterSegments(cleared)[0]!.raw)).toBe('## Chapter 1')
  })

  it('keeps emphasis wrappers and closing hashes in place', () => {
    const doc = open('## **Chapter 1 — Old** ##\n\na\n')
    const renamed = renameSegment(doc, chapterSegments(doc)[0]!.id, 'New')!.doc
    expect(firstLine(chapterSegments(renamed)[0]!.raw)).toBe('## **Chapter 1 — New** ##')
  })

  it('returns null when nothing would change', () => {
    const doc = open()
    expect(renameSegment(doc, chapterSegments(doc)[0]!.id, 'ONE')).toBeNull()
  })
})

describe('session undo / redo', () => {
  it('walks back and forward through several structural edits', () => {
    let doc = open()
    let history = EMPTY_HISTORY
    const run = (change: ReturnType<typeof deleteSegment>) => {
      history = record(history, change!, null)
      doc = change!.doc
    }
    run(renameSegment(doc, chapterSegments(doc)[0]!.id, 'UNO'))
    run(duplicateSegment(doc, chapterSegments(doc)[1]!.id))
    run(moveSegment(doc, chapterSegments(doc)[3]!.id, 1))
    run(deleteSegment(doc, chapterSegments(doc)[1]!.id))
    const final = serializeDocument(doc)
    expect(final).not.toBe(SRC)

    const labels: string[] = []
    for (let step = undo(doc, history, null); step; step = undo(doc, history, null)) {
      doc = step.doc
      history = step.history
      labels.push(step.label)
    }
    expect(labels).toEqual(['Chapter deleted', 'Chapter moved', 'Chapter duplicated', 'Chapter renamed'])
    expect(serializeDocument(doc)).toBe(SRC)
    expect(isModified(doc)).toBe(false)

    for (let step = redo(doc, history, null); step; step = redo(doc, history, null)) {
      doc = step.doc
      history = step.history
    }
    expect(serializeDocument(doc)).toBe(final)
  })

  it('undoing a rename keeps body text typed afterwards', () => {
    const doc = open()
    const ch = chapterSegments(doc)[0]!
    const change = renameSegment(doc, ch.id, 'UNO')!
    const typed = setSegmentText(change.doc, ch.id, segmentText(chapterSegments(change.doc)[0]!) + 'typed later\n')
    const undone = undo(typed, record(EMPTY_HISTORY, change, null), null)!
    expect(firstLine(chapterSegments(undone.doc)[0]!.raw)).toBe('## Chapter 1 — ONE')
    expect(chapterSegments(undone.doc)[0]!.raw).toContain('typed later')
  })
})

describe('re-detecting structure after typing headings', () => {
  it('splits a chapter that gained a new chapter heading, without changing any text', () => {
    const doc = open()
    const ch3 = chapterSegments(doc)[2]!
    const typed = setSegmentText(doc, ch3.id, segmentText(ch3) + '\n## Chapter 4 — FOUR\n\nfour\n')
    const before = serializeDocument(typed)
    const split = resegment(typed, ch3.id)
    expect(numbers(split)).toEqual([1, 2, 3, 4])
    expect(serializeDocument(split)).toBe(before)
    expect(chapterSegments(split)[2]!.id).toBe(ch3.id)
    expect(resegment(split, ch3.id)).toBe(split)
  })

  it('a chapter whose heading stops being a chapter heading becomes a section', () => {
    const doc = open()
    const ch2 = chapterSegments(doc)[1]!
    const typed = setSegmentText(doc, ch2.id, segmentText(ch2).replace('## Chapter 2 — TWO', '## Interlude'))
    const next = resegment(typed, ch2.id)
    expect(next.segments.map((s) => s.kind)).toEqual(['preamble', 'chapter', 'section', 'chapter'])
  })

  it('notices headings that the chapter list does not reflect yet', () => {
    const doc = open()
    const ch3 = chapterSegments(doc)[2]!
    expect(structureIsStale(doc, ch3.id)).toBe(false)
    const typed = setSegmentText(doc, ch3.id, segmentText(ch3) + '\n## Chapter 4 — FOUR\n')
    expect(structureIsStale(typed, ch3.id)).toBe(true)
    expect(structureIsStale(resegment(typed, ch3.id), ch3.id)).toBe(false)
    const plain = open('Prose only.\n')
    const only = plain.segments[1]!
    expect(structureIsStale(plain, only.id)).toBe(false)
    expect(structureIsStale(setSegmentText(plain, only.id, '## Bab 1 — Satu\n\nisi\n'), only.id)).toBe(true)
  })

  it('reparse keeps the modified state honest', () => {
    const doc = open('Prose only.\n')
    const section = doc.segments[1]!
    const typed = setSegmentText(doc, section.id, '## Chapter 1 — A\n\na\n\n## Chapter 2 — B\n\nb\n')
    const reparsed = reparseDocument(typed)
    expect(numbers(reparsed)).toEqual([1, 2])
    expect(isModified(reparsed)).toBe(true)
    expect(isModified(reparseDocument(doc))).toBe(false)
  })
})
