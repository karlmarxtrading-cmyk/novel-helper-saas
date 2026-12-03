/**
 * The persistence acceptance tests, at the level of the workspace store.
 *
 * "Reload" here means: throw the store away and boot a new one against the
 * same vault and the same localStorage — exactly what a page reload does.
 * A "crash" is the same without the goodbye (no pagehide), so nothing that
 * was still only in memory gets a last chance to be written.
 *
 * The same scenarios run in a real browser in e2e/persistence.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feedbackState } from '../src/components/feedback'
import { chapterSegments, segmentText, serializeDocument } from '../src/document'
import { readingProgress } from '../src/reader/progress'
import { tailJournal } from '../src/vault/localPrefs'
import { MemoryVault } from '../src/vault/memoryVault'
import { externalStatusOf, localStatusOf, WorkspaceStore } from '../src/workspace/store'
import { answer, answerComparison, boot, dismissDialogs, durableVault, fakeHandle, FakeStorage, openedWith, picked, settle, stubBrowser } from './helpers/env'

const SRC = '# T\n\n## Chapter 1 — ONE\n\none\n\n## Chapter 2 — TWO\n\ntwo\n\n## Chapter 3 — THREE\n\nthree\n'

let storage: FakeStorage
beforeEach(() => {
  storage = stubBrowser()
})
afterEach(() => {
  dismissDialogs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const text = (store: WorkspaceStore) => serializeDocument(store.getState().doc!)
const chapter = (store: WorkspaceStore, n: number) => chapterSegments(store.getState().doc!)[n - 1]!
const append = (store: WorkspaceStore, n: number, extra: string) => store.editText(chapter(store, n).id, segmentText(chapter(store, n)) + extra)
const toasts = () => feedbackState.getToasts().map((t) => t.message)

/** Open a file through a (fake) file handle in a freshly booted store. */
async function openLinked(vault = durableVault(), source = SRC, name = 'novel.md') {
  const store = await boot(vault)
  const { handle, disk } = fakeHandle(name, source)
  expect(await store.openPicked(picked(name, source, handle))).toBe(true)
  await settle(store)
  return { store, vault, handle, disk }
}

describe('TEST 1 · blank manuscript → type → reload', () => {
  it('exists in the library from the moment it is created, and returns exactly', async () => {
    const vault = durableVault()
    const first = await boot(vault)
    await first.newBlank()
    expect(first.getState().project?.title).toBe('Untitled Manuscript')
    expect((await vault.listProjects()).map((p) => p.project.title)).toEqual(['Untitled Manuscript']) // before a single character
    const only = first.getState().doc!.segments.at(-1)!
    first.editText(only.id, 'Kalimat pertama — “uji”.\n\nParagraf kedua.\n')
    expect(localStatusOf(first.getState())).toBe('saving')
    await settle(first)
    expect(localStatusOf(first.getState())).toBe('safe')
    expect(externalStatusOf(first.getState())).toBe('local-only')
    first.secure('pagehide')

    const second = await boot(vault)
    expect(second.getState().project?.title).toBe('Untitled Manuscript')
    expect(text(second)).toBe('Kalimat pertama — “uji”.\n\nParagraf kedua.\n')
    expect(second.getState().mode).toBe('edit')
  })

  it('a blank manuscript nobody wrote in does not linger in the library', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    await store.newBlank()
    await store.closeDocument()
    expect(await vault.listProjects()).toEqual([])
    expect(store.getState().library).toEqual([])
  })
})

describe('TEST 2 · open → edit → no external save → reload', () => {
  it('the local version is there, the file is untouched, and the difference is stated', async () => {
    const { store, vault, disk } = await openLinked()
    append(store, 2, 'belum disimpan\n')
    await settle(store)
    expect(localStatusOf(store.getState())).toBe('safe')
    expect(externalStatusOf(store.getState())).toBe('unsynced')
    store.secure('pagehide')

    const again = await boot(vault)
    expect(text(again)).toBe(SRC.replace('two\n\n', 'two\n\nbelum disimpan\n'))
    expect(externalStatusOf(again.getState())).not.toBe('synced')
    expect(chapterSegments(again.getState().doc!).filter((s) => s.raw !== s.savedRaw)).toHaveLength(1) // still knows *which* chapter differs
    expect(disk.writes).toEqual([]) // never written without being asked
  })
})

describe('TEST 3 · open → edit → external save → reload', () => {
  it('local and external are considered synced', async () => {
    const { store, vault, disk } = await openLinked()
    append(store, 1, 'tersimpan\n')
    expect(await store.save()).toBe(true)
    expect(externalStatusOf(store.getState())).toBe('synced')
    await settle(store)
    store.secure('pagehide')

    const again = await boot(vault)
    expect(text(again)).toBe(disk.text)
    expect(again.hasUnsyncedChanges()).toBe(false)
    expect(again.getState().external).toMatchObject({ kind: 'handle', lastSyncAction: 'written', changedOutside: false })
    expect((await vault.listProjects())[0]!.project.unsynced).toBe(false)
  })
})

describe('TEST 4 · edit → force close → reopen', () => {
  it('the latest autosaved content is restored after a crash', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    await store.newBlank()
    const id = store.getState().doc!.segments.at(-1)!.id
    store.editText(id, '## Chapter 1 — A\n\nsatu\n')
    await settle(store)
    store.editText(id, '## Chapter 1 — A\n\nsatu dua\n')
    await settle(store)
    // No pagehide, no close: the tab is simply gone.

    const again = await boot(vault)
    expect(text(again)).toBe('## Chapter 1 — A\n\nsatu dua\n')
    expect(toasts()).toContain('Restored after an unexpected close')
  })

  it('a crash with work that is not in the external file asks, and every answer is safe', async () => {
    const { store, vault, disk } = await openLinked()
    append(store, 3, 'hanya lokal\n')
    await settle(store)
    const recovered = text(store)

    // Resume
    let again = await boot(vault)
    expect(again.getState().doc).toBeNull() // not opened behind the writer's back
    expect(again.getState().recovery).toMatchObject({ fileName: 'novel.md', hasFile: true, canDiscard: true })
    expect(again.getState().recovery!.at).toBeGreaterThan(0)
    await again.resumeRecovery()
    expect(text(again)).toBe(recovered)
    expect(disk.writes).toEqual([])
    await settle(again)

    // Discard: back to the synced text, with the recovered version kept in history
    again = await boot(vault)
    await again.discardRecovery()
    await settle(again)
    expect(text(again)).toBe(SRC)
    expect(again.hasUnsyncedChanges()).toBe(false)
    const kept = again.getState().revisions!.find((r) => r.reason === 'before-discard')!
    expect((await again.readRevision(kept.id))!.markdown).toBe(recovered)
    expect(disk.writes).toEqual([])
  })

  it('"Open original file" loads the file and keeps the recovered version in history', async () => {
    const vault = new MemoryVault(true)
    const { store, disk } = await openLinked(vault)
    append(store, 1, 'lokal\n')
    await settle(store)
    const recovered = text(store)
    disk.text = SRC.replace('three', 'tiga')
    disk.mtime = 9

    const again = await boot(vault)
    expect(again.getState().recovery).not.toBeNull()
    await again.openOriginalForRecovery()
    await settle(again)
    expect(text(again)).toBe(disk.text)
    expect(externalStatusOf(again.getState())).toBe('synced')
    const kept = again.getState().revisions!.find((r) => r.reason === 'before-external-load')!
    expect((await again.readRevision(kept.id))!.markdown).toBe(recovered)
    expect(disk.writes).toEqual([])
  })

  it('typing in the last instant before the tab closes is not lost (the tail journal)', async () => {
    const { store, vault } = await openLinked()
    // The vault stops answering — as when the page is torn down mid-write.
    vault.failWrites = new Error('page is gone')
    append(store, 2, 'detik terakhir\n')
    store.secure('pagehide')
    await new Promise((r) => setTimeout(r, 0))
    expect(tailJournal.all()).toHaveLength(1)
    expect((await vault.loadProject(store.getState().project!.id))!.segments.some((s) => s.raw.includes('detik terakhir'))).toBe(false)

    vault.failWrites = null
    const again = await boot(vault)
    expect(text(again)).toContain('detik terakhir\n')
    expect(tailJournal.all()).toEqual([])
  })

  it('a stale tail is never applied on top of newer work', async () => {
    const { store, vault } = await openLinked()
    append(store, 2, 'lama\n')
    store.secure('pagehide') // journal written, and the vault write succeeds as well
    await settle(store)
    const tail = storage.keys().find((k) => k.includes(':tail:'))
    const keptTail = tail ? storage.getItem(tail) : null
    append(store, 2, 'baru\n')
    await settle(store)
    append(store, 2, 'lebih baru\n')
    await settle(store)
    store.secure('pagehide')
    await settle(store)
    if (tail && keptTail) storage.setItem(tail, keptTail) // an old journal resurfaces
    const again = await boot(vault)
    expect(text(again)).toContain('lebih baru\n')
  })
})

describe('how a session ends decides how the next one begins', () => {
  it('a normal reload is a clean exit, whichever order the browser fires its goodbye events in', async () => {
    for (const order of [['pagehide', 'hidden'], ['hidden', 'pagehide']] as const) {
      storage.clear()
      const { store, vault } = await openLinked()
      append(store, 1, 'belum disinkron\n')
      await settle(store)
      for (const event of order) store.secure(event)
      const again = await boot(vault)
      expect(again.getState().recovery).toBeNull() // no "recovered" drama for an ordinary reload
      expect(text(again)).toContain('belum disinkron\n')
    }
  })

  it('a tab that was merely hidden, then killed, still counts as interrupted until its work is stored', async () => {
    const { store, vault } = await openLinked()
    append(store, 1, 'x\n')
    await settle(store)
    vault.failWrites = new Error('killed before the write finished')
    append(store, 1, 'y\n')
    store.secure('hidden')
    await new Promise((r) => setTimeout(r, 0))
    vault.failWrites = null
    const again = await boot(vault)
    expect(again.getState().recovery).not.toBeNull()
    await again.resumeRecovery()
    expect(text(again)).toContain('y\n') // the journal carried the last keystrokes over
  })

  it('after a browser crash that also lost the session marker, the vault still knows what was open', async () => {
    const { store, vault } = await openLinked()
    append(store, 2, 'sebelum mati listrik\n')
    await settle(store)
    storage.clear() // a dying browser never flushed its localStorage

    const again = await boot(vault)
    expect(again.getState().recovery).toMatchObject({ fileName: 'novel.md' })
    await again.resumeRecovery()
    expect(text(again)).toContain('sebelum mati listrik\n')
  })

  it('a deliberate close means the next start is the home screen', async () => {
    const { store, vault } = await openLinked()
    append(store, 2, 'x\n')
    await settle(store)
    await store.closeDocument()
    storage.clear()
    const again = await boot(vault)
    expect(again.getState().doc).toBeNull()
    expect(again.getState().recovery).toBeNull()
    expect(again.getState().library).toHaveLength(1)
  })
})

describe('TEST 5 · delete chapter → revision → restore', () => {
  it('the deleted chapter returns exactly', async () => {
    const { store } = await openLinked()
    append(store, 1, 'edit dulu\n')
    await settle(store)
    const before = text(store)
    store.remove(chapter(store, 2).id)
    await settle(store)
    expect(text(store)).not.toContain('Chapter 2')

    const guard = store.getState().revisions!.find((r) => r.reason === 'before-delete')!
    expect(guard.label).toBe('Before deleting Chapter 2')
    expect(await store.restoreRevision(guard.id)).toBe(true)
    await settle(store)
    expect(text(store)).toBe(before)
    expect(chapterSegments(store.getState().doc!)).toHaveLength(3)
    // Restoring is itself reversible.
    expect(store.getState().revisions!.some((r) => r.reason === 'before-restore')).toBe(true)
  })

  it('snapshots are taken before every destructive operation, and identical text is stored once', async () => {
    const { store } = await openLinked()
    await settle(store)
    expect(store.getState().revisions!.map((r) => r.reason)).toEqual(['opened'])
    await store.snapshot('autosave', 'Autosave') // nothing changed since "opened"
    expect(store.getState().revisions).toHaveLength(1)

    const [c1, , c3] = chapterSegments(store.getState().doc!)
    store.move(c3!.id, 1)
    store.move(c1!.id, 3) // part of the same burst: one snapshot guards the order before it
    await settle(store)
    store.renumber()
    await settle(store)
    store.setSearch('one')
    expect(store.planReplace('satu')).toBe(true)
    const plan = store.getState().replace!
    await store.applyReplace(new Set(plan.groups.flatMap((g) => g.matches.map((m) => `${m.segmentId}:${m.from}`))))
    await settle(store)
    const reasons = store.getState().revisions!.map((r) => r.reason)
    expect(reasons).toContain('before-reorder')
    expect(reasons.filter((r) => r === 'before-reorder')).toHaveLength(1)
    expect(reasons).toContain('before-renumber')
    expect(reasons).toContain('before-replace')
    // The first reorder guard holds the same text as "opened", so it took over that snapshot.
    expect(reasons).not.toContain('opened')
    const checksums = store.getState().revisions!.map((r) => r.checksum)
    expect(new Set(checksums).size).toBe(checksums.length)
  })

  it('periodic snapshots appear while writing, and history survives a reload', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const { store, vault } = await openLinked()
    append(store, 1, 'a\n')
    await settle(store)
    vi.advanceTimersByTime(6 * 60_000)
    await settle(store)
    append(store, 1, 'b\n')
    await settle(store)
    vi.advanceTimersByTime(6 * 60_000)
    await settle(store)
    expect(store.getState().revisions!.filter((r) => r.reason === 'autosave')).toHaveLength(2)
    store.secure('pagehide')
    vi.useRealTimers()

    const again = await boot(vault)
    await settle(again)
    expect(again.getState().revisions!.filter((r) => r.reason === 'autosave')).toHaveLength(2)
  })
})

describe('TEST 6 · reorder chapters → reload', () => {
  it('the order persists, and so does the exact text', async () => {
    const { store, vault } = await openLinked()
    const c3 = chapter(store, 3)
    store.move(c3.id, 1)
    await settle(store)
    const moved = text(store)
    store.secure('pagehide')

    const again = await boot(vault)
    expect(chapterSegments(again.getState().doc!).map((s) => s.heading!.title)).toEqual(['THREE', 'ONE', 'TWO'])
    expect(text(again)).toBe(moved)
    // The original adjacency survived too: moving it back restores the original bytes.
    again.move(chapter(again, 1).id, 3)
    expect(text(again)).toBe(SRC)
    expect(again.hasUnsyncedChanges()).toBe(false)
  })
})

describe('TEST 7 · preferences → reload', () => {
  it('theme, typography, layout and per-manuscript mode all come back', async () => {
    const { store, vault } = await openLinked()
    store.updateSettings({ theme: 'dark', readerFont: 'sans', readerSize: 22, readerLeading: 1.9, editorFont: 'serif', editorSize: 17, lineWrap: false, lineNumbers: true })
    store.resize({ sidebarWidth: 333, inspectorWidth: 401, splitRatio: 0.4 })
    store.toggleSidebar()
    store.setInspectorTab('info')
    store.setFocusMode(true)
    store.setMode('split')
    store.setActive(chapter(store, 3).id)
    await settle(store)
    store.securePrefs()
    store.secure('pagehide')

    const again = await boot(vault)
    expect(again.getState().settings).toMatchObject({ theme: 'dark', readerFont: 'sans', readerSize: 22, readerLeading: 1.9, editorFont: 'serif', editorSize: 17, lineWrap: false, lineNumbers: true })
    expect(again.getState().ui).toMatchObject({ sidebarWidth: 333, inspectorWidth: 401, splitRatio: 0.4, sidebarOpen: false, inspectorTab: 'info', focusMode: true })
    expect(again.getState().mode).toBe('split')
    expect(again.getState().doc!.segments.find((s) => s.id === again.getState().activeId)!.heading!.title).toBe('THREE')
  })

  it('stored preferences are validated, not trusted', async () => {
    storage.setItem('novel-helper:prefs', JSON.stringify({ v: 1, settings: { theme: 'neon', readerSize: 9000, editorFont: '<script>' }, ui: { sidebarWidth: -5, inspectorTab: 'nope' } }))
    const store = new WorkspaceStore()
    expect(store.getState().settings.readerSize).toBe(30)
    expect(['light', 'dark']).toContain(store.getState().settings.theme)
    expect(store.getState().settings.editorFont).toBe('mono')
    expect(store.getState().ui.sidebarWidth).toBe(208)
    expect(store.getState().ui.inspectorTab).toBe('outline')
    storage.setItem('novel-helper:prefs', '{not json')
    expect(() => new WorkspaceStore()).not.toThrow()
  })
})

describe('TEST 8 · reading position → reload', () => {
  it('each chapter resumes where it was left', async () => {
    const { store, vault } = await openLinked()
    const [c1, c2] = chapterSegments(store.getState().doc!)
    readingProgress.remember(c1!.id, 480, 0.4)
    readingProgress.remember(c2!.id, 900, 0.75)
    await settle(store)
    store.secure('pagehide')

    await boot(vault)
    expect(readingProgress.restoredRatio(c1!.id)).toBe(0.4)
    expect(readingProgress.restoredRatio(c2!.id)).toBe(0.75)
  })
})

describe('TEST 9 · the external file changes outside the app', () => {
  it('is detected, reported, and never overwritten silently', async () => {
    const { store, disk } = await openLinked()
    append(store, 1, 'punyaku\n')
    await settle(store)
    const mine = text(store)
    const theirs = SRC.replace('three', 'THEIR EDIT')
    disk.text = theirs
    disk.mtime = 50

    await store.checkExternal(true)
    expect(externalStatusOf(store.getState())).toBe('changed-outside')
    expect(toasts().some((m) => m.includes('changed outside Novel Helper'))).toBe(true)

    // Save does not write; it asks.
    let saving = store.save()
    expect(await answer(null)).toEqual(['Load External', 'Save Local as New Copy', 'Compare', 'Keep Local'])
    expect(await saving).toBe(false)
    expect(disk.writes).toEqual([])
    expect(disk.text).toBe(theirs)

    // Compare shows both, then offers the same decisions.
    saving = store.save()
    await answer('compare')
    expect(await answerComparison(null)).toEqual(['Load External', 'Save Local as New Copy', 'Keep Local'])
    await answer(null)
    expect(await saving).toBe(false)
    expect(disk.writes).toEqual([])

    // Keep Local: the file's version is preserved in history before it is replaced.
    saving = store.save()
    await answer('keep')
    expect(await saving).toBe(true)
    expect(disk.text).toBe(mine)
    await settle(store)
    const kept = store.getState().revisions!.find((r) => r.reason === 'external-version')!
    expect((await store.readRevision(kept.id))!.markdown).toBe(theirs)
    expect(externalStatusOf(store.getState())).toBe('synced')
  })

  it('Load External replaces the working copy only after snapshotting it', async () => {
    const { store, disk } = await openLinked()
    append(store, 1, 'punyaku\n')
    await settle(store)
    const mine = text(store)
    disk.text = SRC.replace('two', 'DUA')
    disk.mtime = 50
    const saving = store.save()
    await answer('load')
    expect(await saving).toBe(false)
    await settle(store)
    expect(text(store)).toBe(disk.text)
    expect(disk.writes).toEqual([])
    expect(externalStatusOf(store.getState())).toBe('synced')
    const guard = store.getState().revisions!.find((r) => r.reason === 'before-external-load')!
    expect((await store.readRevision(guard.id))!.markdown).toBe(mine)
  })

  it('a file that was only touched (same contents, new timestamp) is not a conflict', async () => {
    const { store, disk } = await openLinked()
    append(store, 1, 'x\n')
    disk.mtime = 99
    await store.checkExternal(true)
    expect(externalStatusOf(store.getState())).toBe('unsynced')
    expect(await store.save()).toBe(true)
    expect(disk.writes).toHaveLength(1)
  })

  it('when only the file changed, its version is taken — and the old local text kept in history', async () => {
    const { store, disk } = await openLinked()
    disk.text = SRC.replace('one', 'SATU')
    disk.mtime = 7
    await store.checkExternal(true)
    expect(externalStatusOf(store.getState())).toBe('changed-outside')
    expect(text(store)).toBe(SRC) // reported, not applied
    await store.resolveExternalChange()
    await settle(store)
    expect(text(store)).toBe(disk.text)
    expect(externalStatusOf(store.getState())).toBe('synced')
  })

  it('reopening the same file with newer local work asks which to use', async () => {
    const vault = durableVault()
    const { store, handle, disk } = await openLinked(vault)
    append(store, 2, 'lokal\n')
    await settle(store)
    const mine = text(store)
    await store.closeDocument()
    expect(store.getState().library[0]!.project.unsynced).toBe(true)

    const opening = store.openPicked(picked('novel.md', disk.text, handle))
    expect(await answer('keep')).toEqual(['Load External', 'Save Local as New Copy', 'Compare', 'Keep Local'])
    expect(await opening).toBe(true)
    expect(text(store)).toBe(mine)
    expect(await vault.listProjects()).toHaveLength(1) // the same library entry, not a duplicate
  })

  it('needs permission again after a restart, and says so instead of guessing', async () => {
    const { store, vault, disk } = await openLinked()
    append(store, 1, 'x\n')
    await settle(store)
    store.secure('pagehide')
    disk.permission = 'prompt' // what a browser restart does to a stored handle

    const again = await boot(vault)
    expect(externalStatusOf(again.getState())).toBe('permission')
    expect(again.getState().external.linked).toBe(false)
    expect(await again.save()).toBe(true) // Save asks the browser, then writes
    expect(disk.asked).toBe(1)
    expect(externalStatusOf(again.getState())).toBe('synced')
  })
})

describe('TEST 11 · untouched Markdown stays byte-identical through the vault', () => {
  const tricky = '\uFEFF# Title\r\n\r\n## Chapter 1 — A\r\n\r\ntext  \r\n\r\n\r\n## Chapter 2 — B\n\nmixed\tendings \n\n---\n\n## Chapter 3 — C\n\nno final newline'

  it('open → reload → save writes exactly the original bytes', async () => {
    const { store, vault, disk } = await openLinked(durableVault(), tricky)
    expect(text(store)).toBe(tricky)
    store.secure('pagehide')
    const again = await boot(vault)
    expect(text(again)).toBe(tricky)
    expect(again.hasUnsyncedChanges()).toBe(false)
    append(again, 2, '')
    expect(await again.save()).toBe(true)
    expect(disk.writes).toEqual([tricky])
  })

  it('an edit followed by a reload still changes only the edited chapter', async () => {
    const { store, vault, disk } = await openLinked(durableVault(), tricky)
    append(store, 2, 'more\n')
    await settle(store)
    store.secure('pagehide')
    const again = await boot(vault)
    expect(await again.save()).toBe(true)
    expect(disk.writes[0]).toBe(tricky.replace('mixed\tendings \n\n---\n\n', 'mixed\tendings \n\n---\n\nmore\n'))
  })
})

describe('TEST 12 · the download fallback is never called a sync', () => {
  it('says "Copy downloaded" and keeps saying what is true afterwards', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    const downloads: string[] = []
    vi.stubGlobal('document', {
      createElement: () => ({ click: () => downloads.push('click'), remove: () => undefined, style: {} }),
      body: { appendChild: () => undefined },
      documentElement: { dataset: {} },
    })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
    vi.stubGlobal('window', {}) // no showSaveFilePicker: Firefox, Safari

    expect(await store.openPicked(picked('novel.md', SRC))).toBe(true)
    await settle(store)
    expect(store.getState().external).toMatchObject({ kind: 'download', lastSyncAction: 'opened', linked: false })
    expect(externalStatusOf(store.getState())).toBe('downloaded')
    append(store, 1, 'x\n')
    expect(externalStatusOf(store.getState())).toBe('download-stale')

    expect(await store.save()).toBe(true)
    expect(downloads).toEqual(['click'])
    expect(externalStatusOf(store.getState())).toBe('downloaded')
    expect(store.getState().external).toMatchObject({ kind: 'download', lastSyncAction: 'downloaded', linked: false })
    const messages = toasts().join(' | ')
    expect(messages).toContain('Copy downloaded')
    expect(messages).not.toMatch(/synced|Saved to/i)
    await settle(store)
    expect(store.getState().revisions!.some((r) => r.reason === 'copy-downloaded')).toBe(true)
  })
})

describe('TEST 13 · local storage quota or write error', () => {
  it('is shown, not hidden — and autosave recovers by itself once storage works again', async () => {
    const { store, vault } = await openLinked()
    vault.failWrites = new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    append(store, 1, 'tidak muat\n')
    expect(await store.flushLocal()).toBe(false)
    expect(localStatusOf(store.getState())).toBe('failed')
    expect(store.getState().local.error?.title).toBe('This device is out of storage space')
    expect(store.getState().local.pending).toBe(true)
    const warning = feedbackState.getToasts().find((t) => t.kind === 'error')!
    expect(warning.message).toBe('This device is out of storage space')
    expect(warning.action?.label).toBe('Save to file')
    expect(store.wouldLoseWorkOnExit()).toBe(true) // the browser's own "leave page?" warning is armed

    // The text is still there and can still reach the external file.
    expect(text(store)).toContain('tidak muat\n')
    expect(await store.save()).toBe(true)

    vault.failWrites = null
    expect(await store.flushLocal()).toBe(true)
    expect(localStatusOf(store.getState())).toBe('safe')
    expect(store.wouldLoseWorkOnExit()).toBe(false)
  })
})

describe('when the vault refuses a write, nothing is replaced, overwritten or left behind', () => {
  const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError')

  it('a manuscript whose last changes cannot be stored is not put away', async () => {
    const { store, vault } = await openLinked()
    append(store, 1, 'belum tersimpan\n')
    vault.failWrites = full() // fails for the first time exactly as the writer opens another file
    expect(await store.openPicked(picked('other.md', '## Chapter 1 — Other\n\nText.\n'))).toBe(false)
    expect(store.getState().doc!.meta.fileName).toBe('novel.md') // still open, with the text
    expect(text(store)).toContain('belum tersimpan\n')
    expect(localStatusOf(store.getState())).toBe('failed')
    expect(toasts()).toContain('This manuscript could not be put away safely')

    // Asked again, the writer is told what is at stake and may decide.
    const again = store.openPicked(picked('other.md', '## Chapter 1 — Other\n\nText.\n'))
    const labels = await answer('cancel')
    expect(labels).toContain('Discard and Open')
    expect(feedbackState.getChoice()).toBeNull()
    expect(await again).toBe(false)
    expect(text(store)).toContain('belum tersimpan\n')

    vault.failWrites = null
    expect(await store.openPicked(picked('other.md', '## Chapter 1 — Other\n\nText.\n'))).toBe(true)
    const first = (await vault.listProjects()).find((p) => p.project.title === 'novel')!
    expect((await vault.loadProject(first.project.id))!.segments.some((s) => s.raw.includes('belum tersimpan'))).toBe(true)
  })

  it('restoring a snapshot does not happen if the current text cannot be kept first', async () => {
    const { store, vault } = await openLinked()
    append(store, 1, 'versi sekarang\n')
    await settle(store)
    const opened = store.getState().revisions!.find((r) => r.reason === 'opened')!
    vault.failWrites = full()
    vault.failOnly = new Set(['revision'])
    expect(await store.restoreRevision(opened.id)).toBe(false)
    expect(text(store)).toContain('versi sekarang\n')
    expect(toasts()).toContain('Nothing was replaced')
  })

  it('"Load External" does not happen if the working copy cannot be kept first', async () => {
    const { store, vault, disk } = await openLinked()
    disk.text = SRC.replace('one', 'SATU')
    disk.mtime = 7
    await store.checkExternal(true)
    vault.failWrites = full()
    vault.failOnly = new Set(['revision'])
    await store.resolveExternalChange()
    expect(text(store)).toBe(SRC)
    expect(externalStatusOf(store.getState())).toBe('changed-outside') // still flagged, still unresolved
  })

  it('"Keep Local" does not overwrite the file if the file\'s version cannot be kept first', async () => {
    const { store, vault, disk } = await openLinked()
    append(store, 1, 'punyaku\n')
    await settle(store)
    const theirs = SRC.replace('three', 'THEIRS')
    disk.text = theirs
    disk.mtime = 50
    vault.failWrites = full()
    vault.failOnly = new Set(['revision'])
    const saving = store.save()
    await answer('keep')
    expect(await saving).toBe(false)
    expect(disk.text).toBe(theirs)
    expect(disk.writes).toEqual([])
    expect(toasts()).toContain('Nothing was overwritten')
  })

  it('replace-all does not happen if the snapshot before it cannot be stored', async () => {
    const { store, vault } = await openLinked()
    store.setSearch('one')
    store.planReplace('satu')
    const plan = store.getState().replace!
    vault.failWrites = full()
    vault.failOnly = new Set(['revision'])
    expect(await store.applyReplace(new Set(plan.groups.flatMap((g) => g.matches.map((m) => `${m.segmentId}:${m.from}`))))).toBe(0)
    expect(text(store)).toBe(SRC)
  })
})

describe('a file matched only by its name', () => {
  it('is not assumed to be newer: an older copy of the same name asks before replacing anything', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    expect(await store.openPicked(picked('novel.md', SRC))).toBe(true) // no handle: Firefox, Safari, a plain drop
    append(store, 1, 'bab baru\n')
    vi.stubGlobal('document', { createElement: () => ({ click: () => undefined, remove: () => undefined, style: {} }), body: { appendChild: () => undefined }, documentElement: { dataset: {} } })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
    vi.stubGlobal('window', {})
    expect(await store.save()).toBe(true) // downloads v2; the working copy matches that download
    await settle(store)
    const v2 = text(store)

    // The writer drops the ORIGINAL file again (last modified long ago).
    const opening = store.openPicked(picked('novel.md', SRC))
    await answer('update')
    const labels = await answer('keep')
    expect(labels).toEqual(['Load External', 'Open as Separate Manuscript', 'Compare', 'Keep Local'])
    expect(await opening).toBe(true)
    expect(text(store)).toBe(v2)
    expect(await vault.listProjects()).toHaveLength(1)

    // A genuinely newer file of that name is taken without a question, and the old text kept in history.
    const newer = { file: new File([SRC.replace('three', 'tiga')], 'novel.md', { lastModified: Date.now() + 60_000 }), handle: null }
    const openingNewer = store.openPicked(newer)
    await answer('update')
    expect(await openingNewer).toBe(true)
    await settle(store)
    expect(text(store)).toBe(SRC.replace('three', 'tiga'))
    const kept = store.getState().revisions!.find((r) => r.reason === 'before-external-load')!
    expect((await store.readRevision(kept.id))!.markdown).toBe(v2)
  })
})

describe('TEST 14 · no on-device database', () => {
  it('falls back to memory, says so, and guards the work the old way', async () => {
    const store = new WorkspaceStore()
    await store.boot({ vault: new MemoryVault(), status: { kind: 'memory', durable: false, persistence: 'unsupported', reason: 'The on-device database could not be opened.' } })
    expect(store.getState().boot).toBe('ready')
    const { handle } = fakeHandle('novel.md', SRC)
    expect(await store.openPicked(picked('novel.md', SRC, handle))).toBe(true)
    expect(localStatusOf(store.getState())).toBe('volatile')
    expect(store.wouldLoseWorkOnExit()).toBe(false) // nothing changed yet
    append(store, 1, 'x\n')
    await settle(store)
    expect(localStatusOf(store.getState())).toBe('volatile') // never "Safe locally"
    expect(store.wouldLoseWorkOnExit()).toBe(true)

    // Replacing the manuscript asks first — here, leaving really would lose work.
    const closing = store.closeDocument()
    expect(await answer('cancel')).toEqual(['Discard and Close', 'Cancel', 'Export and Close', 'Save and Close'])
    await closing
    expect(store.getState().doc).not.toBeNull()
  })
})

describe('the library', () => {
  it('lists manuscripts with what a writer needs to pick one', async () => {
    const vault = durableVault()
    const { store } = await openLinked(vault)
    append(store, 1, 'x\n')
    await settle(store)
    await store.closeDocument()
    await store.newBlank()
    store.editText(store.getState().doc!.segments.at(-1)!.id, 'satu dua tiga\n')
    await settle(store)
    await store.closeDocument()

    const library = store.getState().library
    expect(library.map((p) => p.project.title)).toEqual(['Untitled Manuscript', 'novel'])
    expect(library[0]).toMatchObject({ project: { wordCount: 3, unsynced: false }, binding: null })
    expect(library[1]).toMatchObject({ project: { unsynced: true, unitCount: 3, unitNoun: 'chapter' }, binding: { fileName: 'novel.md', kind: 'handle' } })
    expect(library[1]!.project.updatedAt).toBeGreaterThan(0)
    expect(store.getState().doc).toBeNull()

    expect(await store.openProject(library[1]!.project.id)).toBe(true)
    expect(text(store)).toBe(SRC.replace('one\n\n', 'one\n\nx\n'))
  })

  it('switching manuscripts never asks and never loses anything', async () => {
    const vault = durableVault()
    const { store } = await openLinked(vault)
    append(store, 1, 'jangan hilang\n')
    // No settle: the edit has not been written yet when the next file arrives.
    expect(await store.openPicked(picked('other.md', '## Chapter 1 — Other\n\nText.\n'))).toBe(true)
    expect(feedbackState.getChoice()).toBeNull()
    expect(store.getState().doc!.meta.fileName).toBe('other.md')
    const first = (await vault.listProjects()).find((p) => p.project.title === 'novel')!
    expect((await vault.loadProject(first.project.id))!.segments.some((s) => s.raw.includes('jangan hilang'))).toBe(true)
  })

  it('renames and removes manuscripts', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    await store.newBlank()
    const id = store.getState().project!.id
    store.editText(store.getState().doc!.segments.at(-1)!.id, 'isi\n')
    await store.renameProject(id, '  BLACKOUT  ')
    expect(store.getState().project!.title).toBe('BLACKOUT')
    expect(store.getState().doc!.meta.fileName).toBe('BLACKOUT.md')
    await settle(store)
    expect((await vault.listProjects())[0]!.project.title).toBe('BLACKOUT')

    await store.removeProject(id)
    expect(store.getState().doc).toBeNull()
    expect(await vault.listProjects()).toEqual([])
    expect(await vault.listRevisions(id)).toEqual([])
  })

  it('a second blank manuscript gets its own name', async () => {
    const vault = durableVault()
    const store = await boot(vault)
    await store.newBlank()
    store.editText(store.getState().doc!.segments.at(-1)!.id, 'a\n')
    await store.newBlank()
    expect(store.getState().project!.title).toBe('Untitled Manuscript 2')
  })
})

describe('notes live beside the manuscript, never in it', () => {
  it('are stored locally, survive a reload, and do not touch the Markdown', async () => {
    const { store, vault, disk } = await openLinked()
    const note = store.addNote('characters', { title: 'Lina' })!
    store.updateNote(note.id, { body: 'Guru TK iblis.' })
    const todo = store.addNote('todo', { title: 'Periksa bab 3' })!
    store.updateNote(todo.id, { done: true })
    store.secure('pagehide')
    await settle(store)
    expect(text(store)).toBe(SRC)
    expect(store.hasUnsyncedChanges()).toBe(false)

    const again = await boot(vault)
    await settle(again)
    await again.ensureNotes()
    expect(again.getState().notes.map((n) => [n.category, n.title, n.body, n.done])).toEqual([
      ['characters', 'Lina', 'Guru TK iblis.', false],
      ['todo', 'Periksa bab 3', '', true],
    ])
    expect(await again.save()).toBe(true)
    expect(disk.text).toBe(SRC)
  })
})

describe('manuscript-wide replace with preview', () => {
  it('replaces only the approved matches and flags the ones that span markup', async () => {
    const source = '## Chapter 1 — A\n\nLina tiba. **Lina** pergi. Li*na* ragu.\n\n## Chapter 2 — B\n\nLina lagi.\n'
    const { store } = await openLinked(durableVault(), source)
    store.setSearch('Lina')
    expect(store.planReplace('Rani')).toBe(true)
    const plan = store.getState().replace!
    expect(plan.total).toBe(4)
    const all = plan.groups.flatMap((g) => g.matches)
    expect(all.filter((m) => m.risky).map((m) => m.source)).toEqual(['Li*na'])
    const approved = new Set(all.filter((m) => !m.risky).slice(0, 2).map((m) => `${m.segmentId}:${m.from}`))
    expect(await store.applyReplace(approved)).toBe(2)
    expect(text(store)).toBe('## Chapter 1 — A\n\nRani tiba. **Rani** pergi. Li*na* ragu.\n\n## Chapter 2 — B\n\nLina lagi.\n')
    await settle(store)
    expect(store.getState().revisions![0]).toMatchObject({ reason: 'before-replace', label: 'Before replacing “Lina” with “Rani”' })
    // Undo from the toast brings the previous text back.
    feedbackState.getToasts().find((t) => t.action?.label === 'Undo')!.action!.run()
    expect(text(store)).toBe(source)
  })
})

describe('backup', () => {
  it('exports a project and rebuilds it — text, history and notes', async () => {
    const downloads: { name: string; blob: Blob }[] = []
    vi.stubGlobal('document', {
      createElement: () => {
        const a = { href: '', download: '', click: () => downloads.push({ name: a.download, blob: blobs.get(a.href)! }), remove: () => undefined, style: {} }
        return a
      },
      body: { appendChild: () => undefined },
      documentElement: { dataset: {} },
    })
    const blobs = new Map<string, Blob>()
    vi.stubGlobal('URL', { createObjectURL: (b: Blob) => (blobs.set(`blob:${blobs.size}`, b), `blob:${blobs.size - 1}`), revokeObjectURL: () => undefined })

    const { store, vault } = await openLinked()
    append(store, 1, 'isi\n')
    await settle(store)
    store.remove(chapter(store, 3).id)
    store.addNote('timeline', { title: '1998', body: 'Awal.' })
    await settle(store)
    const exported = text(store)
    const history = store.getState().revisions!.length
    // Reopen without opening the inspector. Export must read dormant notes and
    // merge the in-memory edits that could not be written to the vault.
    const projectId = store.getState().project!.id
    await store.closeDocument()
    const noteReads = vi.spyOn(vault, 'listNotes')
    await store.openProject(projectId)
    expect(noteReads).not.toHaveBeenCalled()
    expect(store.getState().notes).toEqual([])
    vault.failWrites = new Error('simulated quota pressure')
    vault.failOnly = new Set(['note'] as const)
    store.addNote('research', { title: 'Pending detail', body: 'Still in memory.' })
    await settle(store)
    expect(await store.exportBackup()).toBe(true)
    expect(downloads[0]!.name).toMatch(/^novel \d{4}-\d{2}-\d{2}\.novelproject$/)

    const fresh = await boot(durableVault()) // another device
    const file = new File([downloads[0]!.blob], downloads[0]!.name)
    expect(await fresh.openPicked({ file, handle: null })).toBe(true)
    await settle(fresh)
    expect(text(fresh)).toBe(exported)
    expect(fresh.getState().project!.title).toBe('novel')
    expect(externalStatusOf(fresh.getState())).toBe('local-only')
    await fresh.ensureNotes()
    expect(fresh.getState().notes.map((n) => n.title).sort()).toEqual(['1998', 'Pending detail'])
    expect(fresh.getState().notes.find(n => n.category === 'research')?.body).toBe('Still in memory.')
    expect(fresh.getState().revisions!.length).toBeGreaterThanOrEqual(history)
    const guard = fresh.getState().revisions!.find((r) => r.reason === 'before-delete')!
    expect((await fresh.readRevision(guard.id))!.markdown).toContain('## Chapter 3 — THREE')
  })
})

describe('one manuscript, one tab', () => {
  it('refuses to open a manuscript another tab holds', async () => {
    const held = new Set<string>()
    vi.stubGlobal('navigator', {
      locks: {
        request: async (name: string, _o: unknown, cb: (lock: unknown) => unknown) => {
          if (held.has(name)) return cb(null)
          held.add(name)
          try {
            return await cb({ name })
          } finally {
            held.delete(name)
          }
        },
      },
    })
    const vault = durableVault()
    const { store: tabA } = await openLinked(vault)
    const id = tabA.getState().project!.id
    const tabB = new WorkspaceStore()
    await tabB.boot(openedWith(vault)) // would normally resume: silently declines
    expect(tabB.getState().doc).toBeNull()
    const opening = tabB.openProject(id)
    await answer('ok')
    expect(await opening).toBe(false)
    // Nor can it be removed from under the tab that has it open.
    await tabB.refreshLibrary()
    const removing = tabB.removeProject(id)
    await answer('ok')
    await removing
    expect(await vault.loadProject(id)).not.toBeNull()

    await tabA.closeDocument()
    expect(await tabB.openProject(id)).toBe(true)
  })
})

describe('3.1 · external content and same-name identity', () => {
  it('detects a changed file at an identical timestamp and aborts if changed again during the dialog', async () => {
    const {store, disk} = await openLinked()
    append(store, 1, 'my draft')
    disk.text = 'external first'
    const job = store.save()
    await vi.waitFor(() => expect(feedbackState.getChoice()).not.toBeNull())
    disk.text = 'external second'
    await answer('keep')
    expect(await job).toBe(false)
    expect(disk.text).toBe('external second')
    expect(disk.writes).toEqual([])
    expect(text(store)).toContain('my draft')
  })
  it.each(['NotFoundError','NotAllowedError','EncodingError'])('does not open a writer when reading fails with %s', async name => {
    const {store,handle,disk} = await openLinked()
    append(store, 1, 'my draft')
    const writer = vi.spyOn(handle, 'createWritable')
    if (name === 'EncodingError') vi.spyOn(handle,'getFile').mockResolvedValue(new File([new Uint8Array([0xc0,0xaa])],'bad.md'))
    else vi.spyOn(handle,'getFile').mockRejectedValue(new DOMException('fixture',name))
    expect(await store.save()).toBe(false)
    expect(writer).not.toHaveBeenCalled()
    expect(disk.text).toBe(SRC)
    expect(text(store)).toContain('my draft')
    expect(store.getState().external.error).not.toBeNull()
  })
  it('same-name cancellation leaves notes attached to the original and separate creates an empty notebook', async () => {
    const store = await boot(durableVault())
    await store.openPicked(picked('same.md',SRC))
    store.addNote('world',{title:'Old world'})
    await settle(store)
    const original = store.getState().project!.id
    const cancel = store.openPicked(picked('same.md','Other'))
    await answer('cancel')
    expect(await cancel).toBe(false)
    expect(store.getState().project!.id).toBe(original)
    const separate = store.openPicked(picked('same.md','Other'))
    await answer('new')
    expect(await separate).toBe(true)
    expect(store.getState().project!.id).not.toBe(original)
    expect(store.getState().notes).toEqual([])
  })
  it('keeps a stale writer’s draft and protects both durable text and notes', async () => {
    const { store:first,vault } = await openLinked()
    const second = await boot(vault)
    append(first,1,'from first')
    first.addNote('glossary',{title:'first'})
    await settle(first)
    append(second,1,'from second')
    second.addNote('world',{title:'second'})
    expect(await second.flushLocal()).toBe(false)
    expect(second.getState().local.error).not.toBeNull()
    const id = first.getState().project!.id
    expect((await vault.loadProject(id))!.segments.some(s => s.raw.includes('from first'))).toBe(true)
    expect((await vault.listNotes(id)).map(n=>n.title)).toEqual(['first'])
    expect(text(second)).toContain('from second')
  })
})
