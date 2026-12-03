import { getLocale, setLocale } from '../src/i18n'
/**
 * Things that happen at the same time.
 *
 * A writer double-clicks, presses a shortcut twice, or opens another
 * manuscript while the browser is still asking a question. None of that may
 * lose, mix up or overwrite anything.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feedbackState } from '../src/components/feedback'
import { chapterSegments, segmentText, serializeDocument } from '../src/document'
import { tailJournal } from '../src/vault/localPrefs'
import { localStatusOf, WorkspaceStore } from '../src/workspace/store'
import { answer, boot, dismissDialogs, durableVault, fakeHandle, picked, settle, stubBrowser } from './helpers/env'

const SRC = '# T\n\n## Chapter 1 — ONE\n\none\n\n## Chapter 2 — TWO\n\ntwo\n'

beforeEach(() => {
  stubBrowser()
})
afterEach(() => {
  dismissDialogs()
  vi.unstubAllGlobals()
})

const text = (store: WorkspaceStore) => serializeDocument(store.getState().doc!)
const chapter = (store: WorkspaceStore, n: number) => chapterSegments(store.getState().doc!)[n - 1]!
const append = (store: WorkspaceStore, n: number, extra: string) => store.editText(chapter(store, n).id, segmentText(chapter(store, n)) + extra)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function openLinked(vault = durableVault(), name = 'novel.md') {
  const store = await boot(vault)
  const { handle, disk } = fakeHandle(name, SRC)
  expect(await store.openPicked(picked(name, SRC, handle))).toBe(true)
  await settle(store)
  return { store, vault, handle, disk }
}

/** A Web Locks stand-in shared by every "tab" (store) in a test. */
function stubLocks() {
  const held = new Set<string>()
  vi.stubGlobal('navigator', {
    locks: {
      request: async (name: string, options: { ifAvailable?: boolean; signal?: AbortSignal }, cb: (lock: unknown) => unknown) => {
        if (held.has(name)) {
          if (options.ifAvailable) return cb(null)
          return new Promise((_resolve, reject) => options.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
        }
        held.add(name)
        try {
          return await cb({ name })
        } finally {
          held.delete(name)
        }
      },
    },
  })
  return held
}

describe('changing manuscripts twice at once', () => {
  it('two "new manuscript" requests while a long one is still being put away leave it intact, and make one new manuscript', async () => {
    const { store, vault } = await openLinked()
    const novel = store.getState().project!.id
    append(store, 1, 'kerja keras\n')
    // Putting a long manuscript away takes a while: its closing snapshot has to be written.
    const addRevision = vault.addRevision.bind(vault)
    vault.addRevision = async (revision) => {
      await pause(25)
      return addRevision(revision)
    }
    await Promise.all([store.newBlank(), store.newBlank()])
    await settle(store)

    const library = await vault.listProjects()
    expect(library.map((p) => p.project.title).sort()).toEqual(['Untitled Manuscript', 'novel'])
    expect(store.getState().project!.title).toBe('Untitled Manuscript')
    const kept = (await vault.loadProject(novel))!
    expect(kept.segments.some((s) => s.raw.includes('kerja keras'))).toBe(true)
    expect((await vault.listRevisions(novel)).some((r) => r.reason === 'session-end')).toBe(true)
    expect(feedbackState.getToasts().filter((t) => t.kind === 'error')).toEqual([])
  })

  it('opening a second manuscript while the first is still opening ends with the second open and both intact', async () => {
    const vault = durableVault()
    const { store } = await openLinked(vault, 'satu.md')
    const first = store.getState().project!.id
    await store.openPicked(picked('dua.md', SRC.replace('one', 'uno'), null))
    await settle(store)
    const second = store.getState().project!.id
    await store.closeDocument()

    await Promise.all([store.openProject(first), store.openProject(second)])
    await settle(store)
    expect(store.getState().project!.id).toBe(second)
    expect(text(store)).toContain('uno')
    expect(serializeDocument((await boot(vault)).getState().doc!)).toContain('uno')
    expect((await vault.loadProject(first))!.segments.some((s) => s.raw.includes('one'))).toBe(true)
  })

  it('asking twice for the same manuscript is one open — not "open in another tab"', async () => {
    stubLocks()
    const { store, vault } = await openLinked()
    const id = store.getState().project!.id
    await store.closeDocument()
    const fresh = await boot(vault)
    expect(fresh.getState().doc).toBeNull()

    const results = await Promise.all([fresh.openProject(id), fresh.openProject(id)])
    expect(results).toEqual([true, true])
    expect(feedbackState.getChoice()).toBeNull()
    expect(fresh.getState().project!.id).toBe(id)
  })

  it('a double click on "Resume recovered version" resumes once', async () => {
    const { store, vault } = await openLinked()
    append(store, 1, 'belum disimpan ke file\n')
    await settle(store) // stored locally, not in the file — and then the tab dies
    const again = await boot(vault)
    expect(again.getState().recovery).not.toBeNull()
    await Promise.all([again.resumeRecovery(), again.resumeRecovery()])
    expect(feedbackState.getToasts().filter((t) => t.message === 'Recovered version resumed')).toHaveLength(1)
    expect(text(again)).toContain('belum disimpan ke file')
  })
})

describe('the journal of the last keystrokes', () => {
  it('is applied when another tab that was already running opens the manuscript', async () => {
    const held = stubLocks()
    const vault = durableVault()
    const other = await boot(vault) // a second tab, sitting on the home screen
    const { store } = await openLinked(vault)
    const id = store.getState().project!.id
    vault.failWrites = new Error('page is gone')
    append(store, 2, 'detik terakhir\n')
    store.secure('pagehide')
    await pause(0)
    expect(tailJournal.all()).toHaveLength(1)
    vault.failWrites = null
    held.clear() // the first tab is gone, and its lock with it

    expect(await other.openProject(id)).toBe(true)
    expect(text(other)).toContain('detik terakhir\n')
    expect(tailJournal.all()).toEqual([])
  })

  it('never brings back text older than what the vault already holds', async () => {
    const { store, vault } = await openLinked()
    vault.failWrites = new Error('busy')
    append(store, 2, 'pertama\n')
    store.secure('hidden') // journalled; the vault write fails
    await settle(store)
    expect(tailJournal.all()).toHaveLength(1)
    // Back in front: storage works again and the writer carries on.
    vault.failWrites = null
    store.resumed()
    append(store, 2, 'kedua\n')
    store.typing() // more keystrokes are on their way when the write lands…
    await store.flushLocal()
    // …and then the tab dies. The vault's text is newer than the journal's.
    expect(tailJournal.all()).toEqual([])
    await boot(vault) // startup applies whatever the journal still holds
    const stored = (await vault.loadProject(store.getState().project!.id))!
    expect(stored.segments.some((s) => s.raw.includes('pertama\nkedua\n'))).toBe(true)
  })
})

describe('notes are part of what "Safe locally" means', () => {
  it('a note is "saving" until the vault has it, and a failed write is shown and retried', async () => {
    const { store, vault } = await openLinked()
    const id = store.getState().project!.id
    const note = store.addNote('todo', { title: 'Periksa bab 2' })!
    await settle(store)
    store.updateNote(note.id, { body: 'belum' })
    expect(localStatusOf(store.getState())).toBe('saving')
    await settle(store)
    expect(localStatusOf(store.getState())).toBe('safe')
    expect((await vault.listNotes(id)).map((n) => n.body)).toEqual(['belum'])

    vault.failWrites = new Error('full')
    vault.failOnly = new Set(['note'] as const)
    store.updateNote(note.id, { body: 'sudah' })
    await settle(store)
    expect(localStatusOf(store.getState())).toBe('failed')
    expect((await vault.listNotes(id)).map((n) => n.body)).toEqual(['belum'])

    vault.failWrites = null
    await settle(store) // the next autosave takes the note with it
    expect(localStatusOf(store.getState())).toBe('safe')
    expect((await vault.listNotes(id)).map((n) => n.body)).toEqual(['sudah'])
  })

  it('a deleted note is deleted in the vault too, and "Undo" brings it back there', async () => {
    const { store, vault } = await openLinked()
    const id = store.getState().project!.id
    const note = store.addNote('characters', { title: 'Lina' })!
    await settle(store)
    store.deleteNote(note.id)
    await settle(store)
    expect(await vault.listNotes(id)).toEqual([])
    feedbackState.getToasts().find((t) => t.message === 'Note deleted')!.action!.run()
    await settle(store)
    expect((await vault.listNotes(id)).map((n) => n.title)).toEqual(['Lina'])
  })

  it('discloses explicitly in Indonesian that closing will discard the unsaved note', async () => {
    const {store, vault} = await openLinked()
    const before = getLocale()
    try {
      setLocale('id')
      vault.failWrites = new Error('quota')
      vault.failOnly = new Set(['note'] as const)
      store.addNote('research', {title:'Catatan uji'})
      await settle(store)
      const closing = store.closeDocument()
      const choices = await answer('discard')
      expect(choices).toContain('Buang catatan dan tutup')
      expect(choices).toContain('Unduh cadangan dan tutup')
      await closing
      expect(store.getState().doc).toBeNull()
    } finally { setLocale(before) }
  })

  it('a manuscript whose note could not be stored is not put away', async () => {
    const { store, vault } = await openLinked()
    const title = store.getState().project!.title
    vault.failWrites = new Error('full')
    vault.failOnly = new Set(['note'] as const)
    store.addNote('research', { title: 'Sumber' })
    await settle(store)
    expect(store.wouldLoseWorkOnExit()).toBe(true) // the browser will ask before the tab closes
    // The text is safely in its file; the question is about the notes, and offers the one thing that keeps them.
    const closing = store.closeDocument()
    const offered = await answer('cancel')
    await closing
    expect(offered).toEqual(['Discard notes and Close', 'Cancel', 'Download backup and Close'])
    expect(store.getState().project?.title).toBe(title)
    expect(store.getState().notes.map((n) => n.title)).toEqual(['Sumber'])

    const changedDuringDialog = store.closeDocument()
    await vi.waitFor(() => expect(feedbackState.getChoice()).not.toBeNull())
    store.updateNote(store.getState().notes[0]!.id, { body: 'updated after the dialog opened' })
    await answer('discard')
    await changedDuringDialog
    expect(store.getState().notes[0]!.body).toBe('updated after the dialog opened')
    expect(store.getState().doc).not.toBeNull()

    const leaving = store.closeDocument()
    await answer('discard')
    await leaving
    expect(store.getState().doc).toBeNull()
  })
})

describe('a file is only ever written with its own manuscript', () => {
  it('Save does not write if another manuscript was opened while the browser was still reading the file', async () => {
    const { store, handle, disk } = await openLinked()
    append(store, 1, 'perubahan\n')
    await settle(store)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const getFile = handle.getFile.bind(handle)
    ;(handle as { getFile: () => Promise<File> }).getFile = async () => {
      await gate
      return getFile()
    }
    const saving = store.save()
    await pause(0)
    await store.newBlank() // the writer moves on while the save is still waiting
    expect(store.getState().project!.title).toBe('Untitled Manuscript')
    release()
    expect(await saving).toBe(false)
    expect(disk.writes).toEqual([])
    expect(disk.text).toBe(SRC)
    expect(store.getState().external.kind).toBe('none') // the new manuscript did not inherit the file
  })
})
