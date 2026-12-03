/**
 * Acceptance tests against a full-size manuscript.
 *
 * Runs on a generated stand-in with the same structure as the real novel, and
 * — whenever the real file is present in tests/fixtures/ — on the real
 * manuscript too. The file on disk is only ever read.
 */
import { statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  applyPatch,
  chapterSegments,
  deleteSegment,
  duplicateSegment,
  extractOutline,
  firstLine,
  isModified,
  moveSegment,
  parseMarkdown,
  record,
  redo,
  renameSegment,
  restAfterFirstLine,
  segmentText,
  serializeDocument,
  setSegmentText,
  undo,
  EMPTY_HISTORY,
  type MarkdownDocument,
} from '../src/document'
import { searchDocument } from '../src/search/search'
import { manuscriptFixtures, realManuscriptPath } from './fixtures/manuscript'

const chapterRaws = (doc: MarkdownDocument) => chapterSegments(doc).map((s) => s.raw)

for (const fixture of manuscriptFixtures()) {
  describe(fixture.label, () => {
    const { source, fileName } = fixture
    const open = () => parseMarkdown(source, { fileName })

    it('1. opens successfully', () => {
      const doc = open()
      expect(doc.meta.fileName).toBe(fileName)
      expect(doc.meta.structure).toBe('chapters')
      expect(doc.segments.length).toBeGreaterThan(1)
    })

    it('2. detects exactly 10 chapters', () => {
      expect(chapterSegments(open())).toHaveLength(10)
    })

    it('3–6. reads the chapter titles', () => {
      const chapters = chapterSegments(open())
      expect(chapters.map((c) => c.heading?.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      expect(chapters[0]!.heading!.title).toBe('PERJALANAN SEBUAH TAKDIR')
      expect(chapters[1]!.heading!.title).toBe("GOD'S PLAN")
      expect(chapters[7]!.heading!.title).toBe('FORBIDDEN BOARD GAME')
      expect(chapters[9]!.heading!.title).toBe('SEJARAH BENAR-BENAR TERTULIS BUKAN METAFORA')
    })

    it('7. does not treat internal ### headings as chapters', () => {
      const doc = open()
      const h3 = (source.match(/^### /gm) ?? []).length
      expect(h3).toBeGreaterThan(10)
      // Every ### heading is inside a segment, never at the start of one.
      for (const seg of doc.segments) expect(seg.raw.startsWith('### ')).toBe(false)
      const outlined = doc.segments.reduce((n, s) => n + extractOutline(segmentText(s), s.kind !== 'preamble').filter((o) => o.level === 3).length, 0)
      expect(outlined).toBe(h3)
    })

    it('8. export(import(source)) === source', () => {
      const doc = open()
      expect(isModified(doc)).toBe(false)
      expect(serializeDocument(doc)).toBe(source)
    })

    it('keeps everything before chapter 1 as front matter', () => {
      const doc = open()
      const first = source.indexOf('## Chapter 1 ')
      expect(doc.segments[0]!.kind).toBe('preamble')
      expect(doc.segments[0]!.raw).toBe(source.slice(0, first))
    })

    it('9. editing a paragraph in chapter 8 leaves chapters 1–7 and 9–10 untouched', () => {
      const doc = open()
      const before = chapterRaws(doc)
      const ch8 = chapterSegments(doc)[7]!
      const text = segmentText(ch8)
      const at = text.indexOf('\n\n') + 2
      const edited = setSegmentText(doc, ch8.id, text.slice(0, at) + 'Kalimat baru — “diuji”. ' + text.slice(at))
      const after = chapterRaws(edited)
      expect(isModified(edited)).toBe(true)
      after.forEach((raw, i) => (i === 7 ? expect(raw).not.toBe(before[i]) : expect(raw).toBe(before[i])))
      // Other segments are literally the same objects — nothing was rebuilt.
      edited.segments.forEach((seg, i) => seg.id !== ch8.id && expect(seg).toBe(doc.segments[i]))
      // The exported file differs from the original only inside chapter 8.
      const out = serializeDocument(edited)
      const start = source.indexOf(before[7]!)
      expect(out.slice(0, start)).toBe(source.slice(0, start))
      expect(out.slice(start + after[7]!.length)).toBe(source.slice(start + before[7]!.length))
      // Typing the edit back out restores the exact original bytes.
      const reverted = setSegmentText(edited, ch8.id, text)
      expect(isModified(reverted)).toBe(false)
      expect(serializeDocument(reverted)).toBe(source)
    })

    it('10. reordering moves complete source segments without changing their content', () => {
      const doc = open()
      const chapters = chapterSegments(doc)
      const [c3, c5] = [chapters[2]!, chapters[4]!]
      const index5 = doc.segments.indexOf(c5)
      const change = moveSegment(doc, c3.id, index5)!
      const moved = chapterSegments(change.doc)
      expect(moved.map((c) => c.heading!.number)).toEqual([1, 2, 4, 5, 3, 6, 7, 8, 9, 10])
      // Same segment objects, same raw source — only their order changed.
      expect(new Set(moved)).toEqual(new Set(chapters))
      const out = serializeDocument(change.doc)
      for (const c of chapters) expect(out).toContain(c.raw)
      expect(out.length - source.length).toBeLessThanOrEqual(4) // at most a supplied blank line
      // Undo restores the file byte-for-byte.
      const undone = applyPatch(change.doc, change.undo).doc
      expect(serializeDocument(undone)).toBe(source)
      expect(isModified(undone)).toBe(false)
    })

    it('10b. the last chapter can move up; only line breaks are ever supplied', () => {
      const doc = open()
      const chapters = chapterSegments(doc)
      const last = chapters[9]!
      const change = moveSegment(doc, last.id, doc.segments.indexOf(chapters[1]!))!
      const out = serializeDocument(change.doc)
      expect(chapterSegments(change.doc).map((c) => c.heading!.number)).toEqual([1, 10, 2, 3, 4, 5, 6, 7, 8, 9])
      for (const c of chapters) expect(out).toContain(c.raw)
      const strip = (s: string) => s.replace(/[\r\n]/g, '')
      expect(strip(out).length).toBe(strip(source).length)
      expect(parseMarkdown(out).segments.filter((s) => s.kind === 'chapter')).toHaveLength(10)
    })

    it('11. renaming a chapter changes only that heading', () => {
      const doc = open()
      const ch8 = chapterSegments(doc)[7]!
      const change = renameSegment(doc, ch8.id, 'PERMAINAN TERLARANG')!
      const renamed = chapterSegments(change.doc)[7]!
      expect(firstLine(renamed.raw)).toBe('## Chapter 8 — PERMAINAN TERLARANG')
      expect(restAfterFirstLine(renamed.raw)).toBe(restAfterFirstLine(ch8.raw))
      change.doc.segments.forEach((seg, i) => seg.id !== ch8.id && expect(seg).toBe(doc.segments[i]))
      const out = serializeDocument(change.doc)
      expect(out).toBe(source.replace('## Chapter 8 — FORBIDDEN BOARD GAME', '## Chapter 8 — PERMAINAN TERLARANG'))
      expect(serializeDocument(applyPatch(change.doc, change.undo).doc)).toBe(source)
    })

    it('12. deleting a chapter and undoing restores the exact source', () => {
      const doc = open()
      const ch5 = chapterSegments(doc)[4]!
      const change = deleteSegment(doc, ch5.id)!
      expect(chapterSegments(change.doc)).toHaveLength(9)
      expect(serializeDocument(change.doc)).not.toContain(firstLine(ch5.raw))
      let history = record(EMPTY_HISTORY, change, ch5.id)
      const undone = undo(change.doc, history, null)!
      expect(serializeDocument(undone.doc)).toBe(source)
      expect(isModified(undone.doc)).toBe(false)
      expect(undone.focusId).toBe(ch5.id)
      history = undone.history
      const redone = redo(undone.doc, history, null)!
      expect(chapterSegments(redone.doc)).toHaveLength(9)
    })

    it('12b. undoing a delete keeps text typed elsewhere in the meantime', () => {
      const doc = open()
      const chapters = chapterSegments(doc)
      const change = deleteSegment(doc, chapters[4]!.id)!
      const typed = setSegmentText(change.doc, chapters[7]!.id, segmentText(chapters[7]!) + '\nDitambahkan setelah penghapusan.\n')
      const undone = undo(typed, record(EMPTY_HISTORY, change, null), null)!
      expect(chapterSegments(undone.doc)).toHaveLength(10)
      expect(chapterSegments(undone.doc)[4]!.raw).toBe(chapters[4]!.raw)
      expect(chapterSegments(undone.doc)[7]!.raw).toContain('Ditambahkan setelah penghapusan.')
    })

    it('13. duplicating a chapter preserves its complete Markdown body', () => {
      const doc = open()
      const ch2 = chapterSegments(doc)[1]!
      const change = duplicateSegment(doc, ch2.id)!
      const chapters = chapterSegments(change.doc)
      expect(chapters).toHaveLength(11)
      const copy = chapters[2]!
      expect(copy.id).not.toBe(ch2.id)
      expect(copy.heading!.title).toBe("GOD'S PLAN (COPY)")
      expect(restAfterFirstLine(copy.raw)).toBe(restAfterFirstLine(ch2.raw))
      expect(chapters[1]).toBe(ch2)
      // Nothing else was duplicated: the file grew by exactly the copy (plus glue).
      const out = serializeDocument(change.doc)
      expect(out.length - source.length - copy.raw.length).toBeLessThanOrEqual(2)
      expect(serializeDocument(applyPatch(change.doc, change.undo).doc)).toBe(source)
    })

    it('14. search finds terms across chapters', () => {
      const doc = open()
      const results = searchDocument(doc, 'ORIGIN CREATOR')
      expect(results.total).toBeGreaterThan(1)
      expect(results.groups.length).toBeGreaterThan(1)
      for (const hit of results.hits) {
        const seg = doc.segments.find((s) => s.id === hit.segmentId)!
        expect(segmentText(seg).slice(hit.from, hit.to).replace(/[*_\s]+/g, ' ').toLowerCase()).toContain('origin creator')
      }
      // Case-insensitive, and finds the chapter by its title too.
      expect(searchDocument(doc, 'origin creator').total).toBe(results.total)
      const byTitle = searchDocument(doc, 'forbidden board game')
      expect(byTitle.groups.some((g) => g.inTitle && g.label.startsWith('Chapter 8'))).toBe(true)
    })

    it('15. Unicode survives the round trip', () => {
      const doc = open()
      const nonAscii = source.match(/[^\x00-\x7f]/g) ?? []
      expect(nonAscii.length).toBeGreaterThan(0)
      const out = serializeDocument(doc)
      expect(out.match(/[^\x00-\x7f]/g)).toEqual(nonAscii)
      const bytes = new TextEncoder().encode(out)
      expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(source)
      expect(out).not.toContain('�')
    })

    it('16. the same manuscript with CRLF line endings round-trips and stays CRLF when edited', () => {
      const crlf = source.replace(/\r?\n/g, '\r\n')
      const doc = parseMarkdown(crlf, { fileName })
      expect(doc.meta.eol).toBe('\r\n')
      expect(chapterSegments(doc)).toHaveLength(10)
      expect(serializeDocument(doc)).toBe(crlf)
      const ch8 = chapterSegments(doc)[7]!
      const edited = setSegmentText(doc, ch8.id, segmentText(ch8) + 'Baris baru.\n')
      const out = serializeDocument(edited)
      expect(/[^\r]\n/.test(out)).toBe(false) // no bare LF was introduced
      expect(out.replace(/\r\n/g, '\n')).toContain('Baris baru.\n')
    })
  })
}

describe('real manuscript fixture', () => {
  it.skipIf(!realManuscriptPath)('is only ever read, never written', () => {
    const before = statSync(realManuscriptPath!)
    const text = manuscriptFixtures().find((f) => f.real)!.source
    parseMarkdown(text)
    const after = statSync(realManuscriptPath!)
    expect(after.mtimeMs).toBe(before.mtimeMs)
    expect(after.size).toBe(before.size)
  })

  it.skipIf(!!realManuscriptPath)('is not present — place it in tests/fixtures/ to run the suite on the real novel', () => {
    expect(realManuscriptPath).toBeNull()
  })
})
