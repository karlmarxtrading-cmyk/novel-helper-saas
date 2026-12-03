/**
 * The storage contract, run against both implementations: the real IndexedDB
 * vault (on fake-indexeddb) and the in-memory fallback.
 */
import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeDocument, setSegmentText, chapterSegments, segmentText, moveSegment, deleteSegment } from '../src/document'
import { diffSegments, documentFromRecords, manuscriptRecord, segmentRecord, totalWordsOf, unitSummary } from '../src/vault/documentRecords'
import { checksum } from '../src/vault/hash'
import { IdbVault } from '../src/vault/idbVault'
import { MemoryVault } from '../src/vault/memoryVault'
import { EMPTY_WORKSPACE, VaultError, type ProjectRecord, type RevisionRecord, type Vault, type VaultDelta } from '../src/vault/types'
import type { MarkdownDocument } from '../src/document'

const SRC = '# T\r\n\r\n## Chapter 1 — ONE\r\n\r\none\r\n\r\n## Chapter 2 — TWO\n\ntwo\n\n## Chapter 3 — THREE\n\nthree'

function projectRecord(id: string, doc: MarkdownDocument, patch: Partial<ProjectRecord> = {}): ProjectRecord {
  return { id, title: 'Novel', createdAt: 1, updatedAt: 1, lastOpenedAt: 1, wordCount: totalWordsOf(doc), ...unitSummary(doc), unsynced: false, workspace: EMPTY_WORKSPACE, ...patch }
}

function delta(id: string, before: MarkdownDocument | null, doc: MarkdownDocument, seq: number): VaultDelta {
  const { changed, removedIds } = diffSegments(before, doc)
  return {
    project: projectRecord(id, doc),
    manuscript: manuscriptRecord(id, doc, seq, seq),
    recovery: { projectId: id, dirty: true, lastAutosaveAt: seq, recoveredAt: null },
    putSegments: changed.map((s) => segmentRecord(id, s)),
    deleteSegmentIds: removedIds,
  }
}

const revision = (id: string, projectId: string, markdown: string, createdAt: number): RevisionRecord => ({
  id, projectId, createdAt, reason: 'autosave', label: 'Autosave', checksum: checksum(markdown), wordCount: 1, unitCount: 1, size: markdown.length, markdown,
})

const implementations: [string, () => Promise<Vault>][] = [
  ['IndexedDB vault', () => IdbVault.open(new IDBFactory(), 'test')],
  ['memory vault', async () => new MemoryVault(true)],
]

describe.each(implementations)('%s', (_name, open) => {
  it('stores a manuscript and returns it exactly — mixed line endings, no final newline', async () => {
    const vault = await open()
    const doc = parseMarkdown(SRC, { fileName: 'novel.md' })
    await vault.commit(delta('p1', null, doc, 1))
    const stored = (await vault.loadProject('p1'))!
    const back = documentFromRecords(stored.manuscript, stored.segments)
    expect(serializeDocument(back)).toBe(SRC)
    expect(back.segments.map((s) => s.id)).toEqual(doc.segments.map((s) => s.id))
    expect(back.savedOrder).toEqual(doc.savedOrder)
    expect(back.meta).toMatchObject({ fileName: 'novel.md', eol: doc.meta.eol, mixedEol: true, structure: 'chapters' })
    expect(await vault.loadProject('nope')).toBeNull()
  })

  it('an autosave rewrites only the chapters that changed, and keeps the saved baseline', async () => {
    const vault = await open()
    const doc = parseMarkdown(SRC)
    await vault.commit(delta('p1', null, doc, 1))
    const ch2 = chapterSegments(doc)[1]!
    const edited = setSegmentText(doc, ch2.id, segmentText(ch2) + 'more\n')
    const d = delta('p1', doc, edited, 2)
    expect(d.putSegments.map((s) => s.id)).toEqual([ch2.id])
    expect(d.putSegments[0]!.savedRaw).toBe(ch2.raw) // the text as last synced travels with it
    await vault.commit(d)
    const stored = (await vault.loadProject('p1'))!
    expect(stored.manuscript.seq).toBe(2)
    const back = documentFromRecords(stored.manuscript, stored.segments)
    expect(serializeDocument(back)).toBe(serializeDocument(edited))
    expect(back.segments.find((s) => s.id === ch2.id)!.savedRaw).toBe(ch2.raw)
    expect(back.segments.filter((s) => s.raw !== s.savedRaw)).toHaveLength(1)
  })

  it('reordering and deleting persist, including the glue-free original adjacency', async () => {
    const vault = await open()
    const doc = parseMarkdown(SRC)
    await vault.commit(delta('p1', null, doc, 1))
    const [c1, c2, c3] = chapterSegments(doc)
    const moved = moveSegment(doc, c3!.id, 1)!.doc
    await vault.commit(delta('p1', doc, moved, 2))
    const afterMove = (await vault.loadProject('p1'))!
    expect(afterMove.manuscript.order).toEqual(moved.segments.map((s) => s.id))
    expect(serializeDocument(documentFromRecords(afterMove.manuscript, afterMove.segments))).toBe(serializeDocument(moved))
    // Moving it back restores the original bytes — the stored adjacency was kept.
    const restored = moveSegment(documentFromRecords(afterMove.manuscript, afterMove.segments), c3!.id, 3)!.doc
    expect(serializeDocument(restored)).toBe(SRC)

    const deleted = deleteSegment(moved, c2!.id)!.doc
    const d = delta('p1', moved, deleted, 3)
    expect(d.deleteSegmentIds).toEqual([c2!.id])
    await vault.commit(d)
    const afterDelete = (await vault.loadProject('p1'))!
    expect(afterDelete.segments.map((s) => s.id).sort()).toEqual(deleted.segments.map((s) => s.id).sort())
    expect(chapterSegments(documentFromRecords(afterDelete.manuscript, afterDelete.segments)).map((s) => s.id)).toEqual([c3!.id, c1!.id])
  })

  it('lists projects most recently opened first, with their file link and recovery state', async () => {
    const vault = await open()
    const doc = parseMarkdown(SRC)
    await vault.commit(delta('a', null, doc, 1))
    await vault.commit(delta('b', null, doc, 1))
    await vault.putProject(projectRecord('b', doc, { lastOpenedAt: 50, title: 'Second' }))
    await vault.putBinding('a', { projectId: 'a', kind: 'download', fileName: 'a.md', handle: null, lastKnownModified: 3, lastKnownHash: 'h', lastSyncedAt: 4, lastSyncAction: 'opened' })
    const list = await vault.listProjects()
    expect(list.map((p) => p.project.id)).toEqual(['b', 'a'])
    expect(list[0]!.binding).toBeNull()
    expect(list[1]!.binding).toMatchObject({ fileName: 'a.md', lastKnownHash: 'h' })
    expect(list[1]!.recovery).toMatchObject({ dirty: true })
    await vault.putBinding('a', null)
    expect((await vault.listProjects())[1]!.binding).toBeNull()
  })

  it('keeps revision bodies out of the listing and returns them on demand', async () => {
    const vault = await open()
    await vault.addRevision(revision('r1', 'p1', 'one', 10))
    await vault.addRevision(revision('r2', 'p1', 'two', 20))
    await vault.addRevision(revision('r3', 'other', 'three', 30))
    const list = await vault.listRevisions('p1')
    expect(list.map((r) => r.id)).toEqual(['r2', 'r1'])
    expect(list[0]).not.toHaveProperty('markdown')
    expect((await vault.readRevision('r1'))!.markdown).toBe('one')
    await vault.deleteRevisions(['r1'])
    expect(await vault.readRevision('r1')).toBeNull()
    expect((await vault.listRevisions('p1')).map((r) => r.id)).toEqual(['r2'])
  })

  it('stores notes beside the manuscript', async () => {
    const vault = await open()
    const note = { id: 'n1', projectId: 'p1', category: 'characters' as const, title: 'Lina', body: 'Guru TK.', done: false, chapter: null, createdAt: 1, updatedAt: 1 }
    await vault.putNote(note)
    await vault.putNote({ ...note, id: 'n2', category: 'todo', title: 'Fix ch. 3', createdAt: 2 })
    expect((await vault.listNotes('p1')).map((n) => n.title)).toEqual(['Lina', 'Fix ch. 3'])
    await vault.putNote({ ...note, body: 'Changed.' })
    expect((await vault.listNotes('p1'))[0]!.body).toBe('Changed.')
    await vault.deleteNote('n1')
    expect((await vault.listNotes('p1')).map((n) => n.id)).toEqual(['n2'])
  })

  it('removing a project removes its text, history and notes — and nothing else', async () => {
    const vault = await open()
    const doc = parseMarkdown(SRC)
    for (const id of ['a', 'b']) {
      await vault.commit(delta(id, null, doc, 1))
      await vault.addRevision(revision(`r-${id}`, id, id, 1))
      await vault.putNote({ id: `n-${id}`, projectId: id, category: 'todo', title: id, body: '', done: false, chapter: null, createdAt: 1, updatedAt: 1 })
    }
    await vault.deleteProject('a')
    expect(await vault.loadProject('a')).toBeNull()
    expect(await vault.listRevisions('a')).toEqual([])
    expect(await vault.listNotes('a')).toEqual([])
    expect((await vault.loadProject('b'))!.segments).toHaveLength(doc.segments.length)
    expect(await vault.listRevisions('b')).toHaveLength(1)
    expect(await vault.listNotes('b')).toHaveLength(1)
  })

  it('writeProject replaces the manuscript wholesale and can bring history and notes with it', async () => {
    const vault = await open()
    const first = parseMarkdown(SRC)
    await vault.commit(delta('p1', null, first, 1))
    const second = parseMarkdown('## Chapter 1 — Only\n\ntext\n')
    await vault.writeProject({
      project: projectRecord('p1', second),
      manuscript: manuscriptRecord('p1', second, 2, 2),
      segments: second.segments.map((s) => segmentRecord('p1', s)),
      recovery: { projectId: 'p1', dirty: false, lastAutosaveAt: 2, recoveredAt: null },
      revisions: [revision('r9', 'p1', 'old', 1)],
      notes: [{ id: 'n9', projectId: 'p1', category: 'research', title: 'R', body: '', done: false, chapter: null, createdAt: 1, updatedAt: 1 }],
    })
    const stored = (await vault.loadProject('p1'))!
    expect(stored.segments).toHaveLength(second.segments.length)
    expect(serializeDocument(documentFromRecords(stored.manuscript, stored.segments))).toBe('## Chapter 1 — Only\n\ntext\n')
    expect(await vault.listRevisions('p1')).toHaveLength(1)
    expect(await vault.listNotes('p1')).toHaveLength(1)
  })
})

describe('IndexedDB vault specifics', () => {
  afterEach(() => vi.restoreAllMocks())

  it('a failed autosave changes nothing at all (the transaction is atomic) and names the cause', async () => {
    const vault = await IdbVault.open(new IDBFactory(), 'atomic')
    const doc = parseMarkdown(SRC)
    await vault.commit(delta('p1', null, doc, 1))
    const ch1 = chapterSegments(doc)[0]!
    const edited = setSegmentText(doc, ch1.id, segmentText(ch1) + 'lost?\n')

    const realPut = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      // Segments go in first; the manifest write is where the disk "fills up".
      if (this.name === 'manuscripts') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      return realPut.call(this, value, key)
    })
    const failure = await vault.commit(delta('p1', doc, edited, 2)).then(
      () => null,
      (e: unknown) => e,
    )
    expect(failure).toBeInstanceOf(VaultError)
    expect((failure as VaultError).code).toBe('quota')
    expect((failure as VaultError).message).toMatch(/download a copy/)
    vi.restoreAllMocks()

    const stored = (await vault.loadProject('p1'))!
    expect(stored.manuscript.seq).toBe(1)
    expect(serializeDocument(documentFromRecords(stored.manuscript, stored.segments))).toBe(SRC) // the segment write was rolled back too
  })

  it('records a file link even when the browser cannot store the handle itself', async () => {
    const vault = await IdbVault.open(new IDBFactory(), 'handles')
    const unclonable = { kind: 'file', name: 'novel.md', getFile: async () => new File([''], 'novel.md') } as unknown as FileSystemFileHandle
    await vault.putBinding('p1', { projectId: 'p1', kind: 'handle', fileName: 'novel.md', handle: unclonable, lastKnownModified: 1, lastKnownHash: 'h', lastSyncedAt: 1, lastSyncAction: 'written' })
    const doc = parseMarkdown(SRC)
    await vault.commit(delta('p1', null, doc, 1))
    const { binding } = (await vault.loadProject('p1'))!
    expect(binding).toMatchObject({ kind: 'handle', fileName: 'novel.md', lastKnownHash: 'h', handle: null })
  })

  it('survives being closed and reopened (a page reload)', async () => {
    const factory = new IDBFactory()
    const first = await IdbVault.open(factory, 'reload')
    const doc = parseMarkdown(SRC)
    await first.commit(delta('p1', null, doc, 1))
    first.close()
    await expect(first.listProjects()).rejects.toBeInstanceOf(VaultError)
    const second = await IdbVault.open(factory, 'reload')
    const stored = (await second.loadProject('p1'))!
    expect(serializeDocument(documentFromRecords(stored.manuscript, stored.segments))).toBe(SRC)
  })

  it('reports an unusable database instead of hanging or throwing something cryptic', async () => {
    const broken = { open: () => { throw new DOMException('disabled', 'SecurityError') } } as unknown as IDBFactory
    await expect(IdbVault.open(broken)).rejects.toMatchObject({ code: 'unavailable' })
    const silent = { open: () => ({}) } as unknown as IDBFactory
    await expect(IdbVault.open(silent, 'x', 30)).rejects.toMatchObject({ code: 'blocked' })
  })
})

describe('checksum', () => {
  it('is stable, sensitive to any change, and includes the length', () => {
    expect(checksum('abc')).toBe(checksum('abc'))
    expect(checksum('abc')).not.toBe(checksum('abd'))
    expect(checksum('a\n')).not.toBe(checksum('a\r\n'))
    expect(checksum('')).toMatch(/^[0-9a-f]{16}-0$/)
    expect(checksum('x'.repeat(1000))).toMatch(/-rs$/)
  })
})
