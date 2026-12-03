import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feedbackState, resolveChoice } from '../src/components/feedback'
import { chapterSegments, segmentText, serializeDocument } from '../src/document'
import { externalStatusOf, localStatusOf, WorkspaceStore } from '../src/workspace/store'

const SRC = '# T\n\n## Chapter 1 — ONE\n\none\n\n## Chapter 2 — TWO\n\ntwo\n\n## Chapter 3 — THREE\n\nthree\n'

function fakeHandle(name = 'novel.md', initial = SRC) {
  const disk = { text: initial, writes: [] as string[], fail: null as DOMException | null, mtime: 1 }
  const handle = {
    kind: 'file',
    name,
    getFile: async () => new File([disk.text], name, { lastModified: disk.mtime }),
    queryPermission: async () => 'granted' as PermissionState,
    requestPermission: async () => 'granted' as PermissionState,
    createWritable: async () => {
      if (disk.fail) throw disk.fail
      let staged = disk.text
      return {
        write: async (data: Blob | string) => {
          staged = typeof data === 'string' ? data : await data.text()
        },
        close: async () => {
          disk.text = staged
          disk.writes.push(disk.text)
          disk.mtime += 1
        },
      }
    },
  } as unknown as FileSystemFileHandle
  return { handle, disk }
}

async function opened(source = SRC, name = 'novel.md') {
  const store = new WorkspaceStore()
  const { handle, disk } = fakeHandle(name, source)
  await store.openPicked({ file: new File([source], name, { lastModified: 1 }), handle })
  return { store, disk }
}

/** Answer the next "choose an action" dialog. */
async function answer(id: string | null) {
  await vi.waitFor(() => expect(feedbackState.getChoice()).not.toBeNull())
  const labels = feedbackState.getChoice()!.actions.map((a) => a.label)
  resolveChoice(id)
  return labels
}

beforeEach(() => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0))
})
afterEach(() => {
  vi.unstubAllGlobals()
  resolveChoice(null)
})

/**
 * These run against the store's default: no on-device database (the in-memory
 * fallback). Everything about the durable vault is in persistence.test.ts.
 */
describe('workspace store', () => {
  it('opens on the first chapter in Read mode, synced and linked', async () => {
    const { store } = await opened()
    const s = store.getState()
    expect(s.doc!.meta.fileName).toBe('novel.md')
    expect(s.project!.title).toBe('novel')
    expect(s.mode).toBe('read')
    expect(s.activeId).toBe(chapterSegments(s.doc!)[0]!.id)
    expect(externalStatusOf(s)).toBe('synced')
    expect(s.external.linked).toBe(true)
    expect(localStatusOf(s)).toBe('volatile') // never "Safe locally" without a real vault
  })

  it('synced → unsynced → synced, writing the exact rebuilt source', async () => {
    const { store, disk } = await opened()
    const ch2 = chapterSegments(store.getState().doc!)[1]!
    store.editText(ch2.id, segmentText(ch2) + 'more\n')
    expect(externalStatusOf(store.getState())).toBe('unsynced')
    expect(store.hasUnsyncedChanges()).toBe(true)
    expect(await store.save()).toBe(true)
    expect(disk.writes).toEqual([SRC.replace('two\n\n', 'two\n\nmore\n')])
    expect(externalStatusOf(store.getState())).toBe('synced')
    expect(store.hasUnsyncedChanges()).toBe(false)
    // Reverting to the text as it was before the save differs from the file again.
    store.editText(ch2.id, segmentText(ch2))
    expect(externalStatusOf(store.getState())).toBe('unsynced')
  })

  it('a failed write is reported and loses nothing', async () => {
    const { store, disk } = await opened()
    const ch1 = chapterSegments(store.getState().doc!)[0]!
    store.editText(ch1.id, segmentText(ch1) + 'kept\n')
    disk.fail = new DOMException('denied', 'NotAllowedError')
    expect(await store.save()).toBe(false)
    expect(externalStatusOf(store.getState())).toBe('failed')
    expect(store.getState().external.error?.title).toMatch(/Permission/)
    expect(serializeDocument(store.getState().doc!)).toContain('kept\n')
    expect(feedbackState.getToasts().at(-1)?.kind).toBe('error')
    disk.fail = null
    expect(await store.save()).toBe(true)
    expect(externalStatusOf(store.getState())).toBe('synced')
  })

  it('never overwrites a file that changed on disk without asking', async () => {
    const { store, disk } = await opened()
    const ch1 = chapterSegments(store.getState().doc!)[0]!
    store.editText(ch1.id, segmentText(ch1) + 'mine\n')
    disk.text = SRC.replace('three', 'THEIRS') // another program saved the file
    disk.mtime = 99
    const saving = store.save()
    const labels = await answer(null)
    expect(labels).toEqual(['Load External', 'Save Local as New Copy', 'Compare', 'Keep Local'])
    expect(await saving).toBe(false)
    expect(disk.writes).toEqual([])
    expect(externalStatusOf(store.getState())).toBe('changed-outside')
    const again = store.save()
    await answer('keep')
    expect(await again).toBe(false) // volatile vault cannot secure the external version
    expect(disk.writes).toHaveLength(0)
    expect(disk.text).toContain('THEIRS')
  })

  it('without a vault, asks before replacing a modified manuscript, and honours each answer', async () => {
    const { store, disk } = await opened()
    const ch1 = chapterSegments(store.getState().doc!)[0]!
    store.editText(ch1.id, segmentText(ch1) + 'unsaved\n')
    const other = () => ({ file: new File(['## Chapter 1 — Other\n'], 'other.md'), handle: null })

    const cancelled = store.openPicked(other())
    expect(await answer('cancel')).toEqual(['Discard and Open', 'Cancel', 'Export and Open', 'Save and Open'])
    expect(await cancelled).toBe(false)
    expect(store.getState().doc!.meta.fileName).toBe('novel.md')

    const savedFirst = store.openPicked(other())
    await answer('save')
    expect(await savedFirst).toBe(true)
    expect(disk.writes).toHaveLength(1)
    expect(disk.writes[0]).toContain('unsaved\n')
    expect(store.getState().doc!.meta.fileName).toBe('other.md')
    expect(store.getState().external.linked).toBe(false)
  })

  it('an unreadable or unsupported file never replaces the open manuscript', async () => {
    const { store } = await opened()
    const bad = store.openPicked({ file: new File([new Uint8Array([0x89, 0, 1, 2])], 'image.md'), handle: null })
    await answer('ok')
    expect(await bad).toBe(false)
    expect(store.getState().doc!.meta.fileName).toBe('novel.md')

    const wrongType = store.openPicked({ file: new File(['plain words'], 'draft.rtf'), handle: null })
    expect(await answer('open')).toEqual(['Cancel', 'Open as text'])
    expect(await wrongType).toBe(true)
    expect(store.getState().doc!.meta.fileName).toBe('draft.rtf')
  })

  it('structural edits are undoable and switch the active chapter sensibly', async () => {
    const { store } = await opened()
    const [c1, c2, c3] = chapterSegments(store.getState().doc!)
    store.setActive(c2!.id)
    store.remove(c2!.id)
    expect(store.getState().activeId).toBe(c3!.id)
    expect(feedbackState.getToasts().at(-1)).toMatchObject({ message: 'Chapter deleted', action: { label: 'Undo' } })
    store.undo()
    expect(store.getState().activeId).toBe(c2!.id)
    expect(serializeDocument(store.getState().doc!)).toBe(SRC)
    expect(externalStatusOf(store.getState())).toBe('synced')
    store.redo()
    expect(chapterSegments(store.getState().doc!).map((c) => c.id)).toEqual([c1!.id, c3!.id])
  })

  it('search follows edits and steps through hits across chapters', async () => {
    const { store } = await opened()
    store.setSearch('t')
    const total = store.getState().search.results.total
    expect(total).toBeGreaterThan(3)
    store.stepHit(1)
    expect(store.getState().search.active).toBeGreaterThanOrEqual(0)
    const first = store.getState().search.active
    store.stepHit(-1)
    expect(store.getState().search.active).toBe((first - 1 + total) % total)
    const ch3 = chapterSegments(store.getState().doc!)[2]!
    store.setSearch('zzz')
    expect(store.getState().search.results.total).toBe(0)
    store.editText(ch3.id, segmentText(ch3) + 'zzz\n')
    expect(store.getState().search.results.total).toBe(1)
    store.gotoHit(0)
    expect(store.getState().activeId).toBe(ch3.id)
    expect(store.getState().reveal).toMatchObject({ kind: 'range', segmentId: ch3.id })
  })

  it('closing returns to the home screen', async () => {
    const { store } = await opened()
    await store.closeDocument()
    expect(store.getState().doc).toBeNull()
    expect(store.getState().activeId).toBeNull()
    expect(store.getState().external.linked).toBe(false)
  })
})
