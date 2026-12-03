import { uiText } from '../i18n/messages/vault-idbVault'
import {
  checkRevision,
  toVaultError,
  VAULT_NAME,
  VAULT_VERSION,
  VaultError,
  type BindingRecord,
  type ManuscriptRecord,
  type NoteRecord,
  type ProjectBundle,
  type ProjectRecord,
  type ProjectSummary,
  type RecoveryRecord,
  type RevisionMeta,
  type RevisionRecord,
  type SegmentRecord,
  type StoredProject,
  type Vault,
  type VaultDelta,
} from './types'

const STORES = ['projects', 'manuscripts', 'segments', 'bindings', 'recovery', 'revisions', 'revisionBodies', 'notes'] as const
type StoreName = (typeof STORES)[number]

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Every segment of one project: keys are [projectId, segmentId]. */
const segmentsOf = (projectId: string) => IDBKeyRange.bound([projectId], [projectId, []])

/** A file handle the browser could not clone is dropped rather than failing the write. */
function storableBinding(binding: BindingRecord, withHandle: boolean): BindingRecord {
  return withHandle ? binding : { ...binding, handle: null }
}

/**
 * The durable vault: one IndexedDB database on this device.
 *
 * Writes that carry manuscript text use `strict` durability, so a committed
 * autosave has reached the disk, not just the browser's buffers.
 */
export class IdbVault implements Vault {
  readonly kind = 'indexeddb' as const
  readonly durable = true
  private closed = false

  private constructor(private db: IDBDatabase) {
    // Another tab upgrading the schema must never be blocked by this one.
    db.onversionchange = () => this.close()
  }

  static open(factory: IDBFactory = indexedDB, name = VAULT_NAME, timeoutMs = 5000): Promise<IdbVault> {
    return new Promise((resolve, reject) => {
      let settled = false
      const fail = (err: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(
          err instanceof VaultError
            ? err
            : new VaultError('unavailable', uiText("localStorageIsNotAvailable"), uiText("theBrowserSOnDeviceDatabaseCouldNot"), { cause: err }),
        )
      }
      // Some browsers leave the request pending forever when storage is blocked.
      const timer = setTimeout(() => fail(new VaultError('blocked', uiText("localStorageDidNotRespond"), uiText("theBrowserSOnDeviceDatabaseDidNot"))), timeoutMs)
      let req: IDBOpenDBRequest
      try {
        req = factory.open(name, VAULT_VERSION)
      } catch (err) {
        return fail(err)
      }
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('manuscripts')) db.createObjectStore('manuscripts', { keyPath: 'projectId' })
        if (!db.objectStoreNames.contains('segments')) db.createObjectStore('segments', { keyPath: ['projectId', 'id'] })
        if (!db.objectStoreNames.contains('bindings')) db.createObjectStore('bindings', { keyPath: 'projectId' })
        if (!db.objectStoreNames.contains('recovery')) db.createObjectStore('recovery', { keyPath: 'projectId' })
        if (!db.objectStoreNames.contains('revisions')) db.createObjectStore('revisions', { keyPath: 'id' }).createIndex('projectId', 'projectId')
        if (!db.objectStoreNames.contains('revisionBodies')) db.createObjectStore('revisionBodies', { keyPath: 'id' }).createIndex('projectId', 'projectId')
        if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'id' }).createIndex('projectId', 'projectId')
      }
      req.onblocked = () => fail(new VaultError('blocked', uiText("localStorageIsBusy"), uiText("anotherNovelHelperTabIsHoldingTheOn")))
      req.onerror = () => fail(req.error)
      req.onsuccess = () => {
        if (settled) return req.result.close()
        settled = true
        clearTimeout(timer)
        resolve(new IdbVault(req.result))
      }
    })
  }

  /**
   * Run `work` inside one transaction. Resolves only after the transaction has
   * committed; any failure aborts all of it and rejects with a VaultError.
   */
  private run<T>(stores: StoreName[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T> | T, strict = false): Promise<T> {
    if (this.closed) return Promise.reject(new VaultError('unavailable', uiText("localStorageWasClosed"), uiText("theOnDeviceDatabaseIsNoLongerOpen")))
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction
      try {
        tx = this.db.transaction(stores, mode, strict ? { durability: 'strict' } : undefined)
      } catch (err) {
        return reject(toVaultError(err))
      }
      let result: T
      let failure: unknown = null
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(toVaultError(failure ?? tx.error))
      tx.onerror = () => {
        failure ??= tx.error
      }
      const abort = (err: unknown) => {
        failure ??= err
        try {
          tx.abort()
        } catch {
          /* already finished */
        }
      }
      // `work` starts synchronously, while the new transaction is still active.
      let pending: Promise<T> | T
      try {
        pending = work(tx)
      } catch (err) {
        return abort(err)
      }
      Promise.resolve(pending).then((value) => {
        result = value
      }, abort)
    })
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return this.run(['projects', 'bindings', 'recovery'], 'readonly', async (tx) => {
      const [projects, bindings, recoveries] = await Promise.all([
        request(tx.objectStore('projects').getAll() as IDBRequest<ProjectRecord[]>),
        request(tx.objectStore('bindings').getAll() as IDBRequest<BindingRecord[]>),
        request(tx.objectStore('recovery').getAll() as IDBRequest<RecoveryRecord[]>),
      ])
      const bindingOf = new Map(bindings.map((b) => [b.projectId, b]))
      const recoveryOf = new Map(recoveries.map((r) => [r.projectId, r]))
      return projects
        .map((project) => ({ project, binding: bindingOf.get(project.id) ?? null, recovery: recoveryOf.get(project.id) ?? null }))
        .sort((a, b) => b.project.lastOpenedAt - a.project.lastOpenedAt)
    })
  }

  async loadProject(id: string): Promise<StoredProject | null> {
    return this.run(['projects', 'manuscripts', 'segments', 'bindings', 'recovery'], 'readonly', async (tx) => {
      const [project, manuscript, segments, binding, recovery] = await Promise.all([
        request(tx.objectStore('projects').get(id) as IDBRequest<ProjectRecord | undefined>),
        request(tx.objectStore('manuscripts').get(id) as IDBRequest<ManuscriptRecord | undefined>),
        request(tx.objectStore('segments').getAll(segmentsOf(id)) as IDBRequest<SegmentRecord[]>),
        request(tx.objectStore('bindings').get(id) as IDBRequest<BindingRecord | undefined>),
        request(tx.objectStore('recovery').get(id) as IDBRequest<RecoveryRecord | undefined>),
      ])
      if (!project || !manuscript) return null
      return { project, manuscript, segments, binding: binding ?? null, recovery: recovery ?? null }
    })
  }

  commit(delta: VaultDelta): Promise<void> {
    return this.run(
      ['projects', 'manuscripts', 'segments', 'recovery', 'notes'],
      'readwrite',
      async (tx) => {
        const prior = await request(tx.objectStore('manuscripts').get(delta.project.id) as IDBRequest<ManuscriptRecord | undefined>)
        checkRevision(prior, delta.expectedSeq ?? delta.manuscript.seq - 1)
        for (const { id, record } of delta.notes ?? []) {
          if (record) tx.objectStore('notes').put(record)
          else tx.objectStore('notes').delete(id)
        }
        const segments = tx.objectStore('segments')
        for (const id of delta.deleteSegmentIds) segments.delete([delta.project.id, id])
        for (const record of delta.putSegments) segments.put(record)
        tx.objectStore('manuscripts').put(delta.manuscript)
        tx.objectStore('projects').put(delta.project)
        tx.objectStore('recovery').put(delta.recovery)
      },
      true,
    )
  }

  putProject(project: ProjectRecord, expectedSeq?: number): Promise<void> {
    return this.run(['projects','manuscripts'], 'readwrite', async tx => {
      if (expectedSeq !== undefined) checkRevision(await request(tx.objectStore('manuscripts').get(project.id)), expectedSeq)
      tx.objectStore('projects').put(project)
    })
  }

  async putBinding(projectId: string, binding: BindingRecord | null): Promise<void> {
    if (!binding) return this.run(['bindings'], 'readwrite', (tx) => void tx.objectStore('bindings').delete(projectId))
    try {
      await this.run(['bindings'], 'readwrite', (tx) => void tx.objectStore('bindings').put(storableBinding(binding, true)), true)
    } catch (err) {
      // Not every browser can store a file handle (and test doubles never can).
      // The link is still recorded; the handle then lives for this session only.
      if (!binding.handle) throw err
      await this.run(['bindings'], 'readwrite', (tx) => void tx.objectStore('bindings').put(storableBinding(binding, false)), true)
    }
  }

  putRecovery(recovery: RecoveryRecord): Promise<void> {
    return this.run(['recovery'], 'readwrite', (tx) => void tx.objectStore('recovery').put(recovery), true)
  }

  writeProject(bundle: ProjectBundle, options: { replaceRevisions?: boolean; replaceNotes?: boolean } = {}): Promise<void> {
    const id = bundle.project.id
    return this.run(
      ['projects', 'manuscripts', 'segments', 'recovery', 'revisions', 'revisionBodies', 'notes'],
      'readwrite',
      async (tx) => {
        tx.objectStore('segments').delete(segmentsOf(id))
        if (options.replaceRevisions) {
          await this.deleteByProject(tx, 'revisions', id)
          await this.deleteByProject(tx, 'revisionBodies', id)
        }
        if (options.replaceNotes) await this.deleteByProject(tx, 'notes', id)
        for (const record of bundle.segments) tx.objectStore('segments').put(record)
        tx.objectStore('manuscripts').put(bundle.manuscript)
        tx.objectStore('projects').put(bundle.project)
        tx.objectStore('recovery').put(bundle.recovery)
        for (const { markdown, ...meta } of bundle.revisions) {
          tx.objectStore('revisions').put(meta)
          tx.objectStore('revisionBodies').put({ id: meta.id, projectId: meta.projectId, markdown })
        }
        for (const note of bundle.notes) tx.objectStore('notes').put(note)
      },
      true,
    )
  }

  private async deleteByProject(tx: IDBTransaction, store: 'revisions' | 'revisionBodies' | 'notes', projectId: string): Promise<void> {
    const keys = await request(tx.objectStore(store).index('projectId').getAllKeys(IDBKeyRange.only(projectId)))
    for (const key of keys) tx.objectStore(store).delete(key)
  }

  deleteProject(id: string, expectedSeq?: number): Promise<void> {
    return this.run([...STORES], 'readwrite', async (tx) => {
      if (expectedSeq !== undefined) checkRevision(await request(tx.objectStore('manuscripts').get(id)), expectedSeq)
      tx.objectStore('projects').delete(id)
      tx.objectStore('manuscripts').delete(id)
      tx.objectStore('bindings').delete(id)
      tx.objectStore('recovery').delete(id)
      tx.objectStore('segments').delete(segmentsOf(id))
      await this.deleteByProject(tx, 'revisions', id)
      await this.deleteByProject(tx, 'revisionBodies', id)
      await this.deleteByProject(tx, 'notes', id)
    })
  }

  addRevision(revision: RevisionRecord): Promise<void> {
    const { markdown, ...meta } = revision
    return this.run(
      ['revisions', 'revisionBodies'],
      'readwrite',
      (tx) => {
        tx.objectStore('revisions').put(meta)
        tx.objectStore('revisionBodies').put({ id: meta.id, projectId: meta.projectId, markdown })
      },
      true,
    )
  }

  async listRevisions(projectId: string): Promise<RevisionMeta[]> {
    const metas = await this.run(['revisions'], 'readonly', (tx) =>
      request(tx.objectStore('revisions').index('projectId').getAll(IDBKeyRange.only(projectId)) as IDBRequest<RevisionMeta[]>),
    )
    return metas.sort((a, b) => b.createdAt - a.createdAt)
  }

  readRevision(id: string): Promise<RevisionRecord | null> {
    return this.run(['revisions', 'revisionBodies'], 'readonly', async (tx) => {
      const [meta, body] = await Promise.all([
        request(tx.objectStore('revisions').get(id) as IDBRequest<RevisionMeta | undefined>),
        request(tx.objectStore('revisionBodies').get(id) as IDBRequest<{ markdown: string } | undefined>),
      ])
      return meta && body ? { ...meta, markdown: body.markdown } : null
    })
  }

  deleteRevisions(ids: string[]): Promise<void> {
    if (!ids.length) return Promise.resolve()
    return this.run(['revisions', 'revisionBodies'], 'readwrite', (tx) => {
      for (const id of ids) {
        tx.objectStore('revisions').delete(id)
        tx.objectStore('revisionBodies').delete(id)
      }
    })
  }

  countNotes(projectId: string): Promise<number> {
    return this.run(['notes'], 'readonly', tx => request(tx.objectStore('notes').index('projectId').count(IDBKeyRange.only(projectId))))
  }
  async listNotes(projectId: string): Promise<NoteRecord[]> {
    const notes = await this.run(['notes'], 'readonly', (tx) =>
      request(tx.objectStore('notes').index('projectId').getAll(IDBKeyRange.only(projectId)) as IDBRequest<NoteRecord[]>),
    )
    return notes.sort((a, b) => a.createdAt - b.createdAt)
  }

  putNote(note: NoteRecord): Promise<void> {
    return this.run(['notes'], 'readwrite', (tx) => void tx.objectStore('notes').put(note), true)
  }

  deleteNote(id: string): Promise<void> {
    return this.run(['notes'], 'readwrite', (tx) => void tx.objectStore('notes').delete(id))
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }
}
