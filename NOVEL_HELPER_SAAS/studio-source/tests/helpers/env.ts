import { vi } from 'vitest'
import { feedbackState, resolveChoice, resolveComparison } from '../../src/components/feedback'
import { MemoryVault } from '../../src/vault/memoryVault'
import type { OpenedVault, VaultStatus } from '../../src/vault/openVault'
import type { Vault } from '../../src/vault/types'
import { WorkspaceStore } from '../../src/workspace/store'

/** A Map-backed stand-in for localStorage. It survives "reloads" within one test. */
export class FakeStorage implements Storage {
  private map = new Map<string, string>()
  /** Set to make every write fail, as a full or disabled storage would. */
  failWrites = false
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException('full', 'QuotaExceededError')
    this.map.set(key, String(value))
  }
  keys() {
    return [...this.map.keys()]
  }
}

/** Browser globals the store touches. Call in beforeEach; undo with vi.unstubAllGlobals(). */
export function stubBrowser(): FakeStorage {
  // Browser capabilities are explicit fixtures, independent of the Node host.
  vi.stubGlobal('navigator', {})
  const storage = new FakeStorage()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0))
  return storage
}

export const durableStatus = (vault: Vault): VaultStatus => ({ kind: vault.kind, durable: true, persistence: 'granted', reason: null })

/** A vault that behaves like the real on-device database, minus the disk. */
export function durableVault(): MemoryVault {
  return new MemoryVault(true)
}

export const openedWith = (vault: Vault): OpenedVault => ({ vault, status: durableStatus(vault) })

/** A store that has been through startup against `vault` — i.e. "the page was (re)loaded". */
export async function boot(vault: Vault): Promise<WorkspaceStore> {
  const store = new WorkspaceStore()
  await store.boot(openedWith(vault))
  return store
}

export interface FakeDisk {
  text: string
  writes: string[]
  mtime: number
  fail: DOMException | null
  permission: PermissionState
  asked: number
}

/** A stand-in for a FileSystemFileHandle: same interface, an in-memory "disk". */
export function fakeHandle(name: string, initial: string) {
  const disk: FakeDisk = { text: initial, writes: [], mtime: 1, fail: null, permission: 'granted', asked: 0 }
  const handle = {
    kind: 'file',
    name,
    getFile: async () => {
      if (disk.permission !== 'granted') throw new DOMException('no', 'NotAllowedError')
      return new File([disk.text], name, { lastModified: disk.mtime })
    },
    isSameEntry: async (other: unknown) => other === handle,
    queryPermission: async () => disk.permission,
    requestPermission: async () => {
      disk.asked += 1
      disk.permission = 'granted'
      return disk.permission
    },
    createWritable: async () => {
      if (disk.fail) throw disk.fail
      let pending = ''
      return {
        write: async (data: Blob | string) => {
          // Blob.text() would drop a byte-order mark; the real file system does not.
          pending = typeof data === 'string' ? data : new TextDecoder('utf-8', { ignoreBOM: true }).decode(await data.arrayBuffer())
        },
        close: async () => {
          disk.text = pending
          disk.writes.push(pending)
          disk.mtime += 1
        },
        abort: async () => undefined,
      }
    },
  } as unknown as FileSystemFileHandle
  return { handle, disk }
}

export const picked = (name: string, text: string, handle: FileSystemFileHandle | null = null) => ({
  file: new File([text], name, { lastModified: 1 }),
  handle,
})

/** Answer the next "choose an action" dialog; resolves with the labels it offered. */
export async function answer(id: string | null): Promise<string[]> {
  await vi.waitFor(() => {
    if (!feedbackState.getChoice()) throw new Error('no dialog yet')
  })
  const labels = feedbackState.getChoice()!.actions.map((a) => a.label)
  resolveChoice(id)
  return labels
}

export async function answerComparison(id: string | null): Promise<string[]> {
  await vi.waitFor(() => {
    if (!feedbackState.getComparison()) throw new Error('no comparison yet')
  })
  const labels = feedbackState.getComparison()!.actions.map((a) => a.label)
  resolveComparison(id)
  return labels
}

export function dismissDialogs() {
  resolveChoice(null)
  resolveComparison(null)
}

/** Let queued promise work (vault writes, snapshots) finish. */
export async function settle(store: WorkspaceStore) {
  await store.flushLocal()
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  await store.flushLocal()
}
