import { getLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-libraryStore'
import { stamp } from '../app/time'
import { choose, dismissAllToasts, reportError, toast } from '../components/feedback'
import {
  EMPTY_HISTORY,
  findSegment,
  isModified,
  listedSegments,
  markSaved,
  parseMarkdown,
  renameFile,
  serializeDocument,
  unitSegments,
  type MarkdownDocument,
} from '../document'
import { editorPositions } from '../editor/positions'
import { FileError, isCancelled } from '../file/errors'
import { pickBackupFile, pickFile, type PickedFile, type ReadOptions } from '../file/open'
import { downloadBlob, ensureMarkdownName, permissionState, requestPermission } from '../file/save'
import { readingProgress } from '../reader/progress'
import { formatNumber } from '../stats/textStats'
import { backupFileName, createBackup, describeSegments, readBackup, restoreManuscript } from '../vault/backup'
import { documentFromRecords, manuscriptRecord, segmentRecord, totalWordsOf, unitSummary } from '../vault/documentRecords'
import { checksum } from '../vault/hash'
import { localPrefs, sessionMarker, tailJournal, type StoredPrefs } from '../vault/localPrefs'
import { acquireProjectLock } from '../vault/locks'
import { openVault, type OpenedVault } from '../vault/openVault'
import {
  EMPTY_WORKSPACE,
  newId,
  toVaultError,
  type BindingRecord,
  type NoteRecord,
  type ProjectRecord,
  type ProjectSummary,
  type ProjectWorkspace,
  type RecoveryRecord,
  type RevisionReason,
  type RevisionRecord,
  type StoredProject,
} from '../vault/types'
import { VaultStore } from './vaultStore'
import { initialState, normalizeSettings, readStoredPrefs } from './prefs'
import { externalFromBinding } from './status'
import type { Mode, RecoveryOffer } from './types'

/** Lets a pending state ("Opening…") paint before heavy work starts. */
export const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
const SNAPSHOT_TICK = 30_000
const untitledTitle = () => uiText("untitledManuscript")

export type OpenOptions = ReadOptions & { skipUnsavedCheck?: boolean; prefer?: 'external'; intoProject?: string }
type OpenProjectOptions = { quiet?: boolean; workspace?: ProjectWorkspace | null; duringBoot?: boolean; lock?: () => void; skipExternalCheck?: boolean }

/**
 * LAYER 2 of the workspace store — the local library.
 *
 * Startup (resume, or offer recovery), the list of manuscripts on this device,
 * and the life of a project: created, opened, left in good order, renamed,
 * removed, exported to a backup and rebuilt from one.
 */
export abstract class LibraryStore extends VaultStore {
  // ─── Boot, library, lifecycle ───────────────────────────────────────────

  /**
   * Open the local vault and pick up where the last session stopped. Called
   * once at startup. Never throws: without a usable vault the app still runs,
   * and says that work is not being kept on this device.
   */
  boot(opened?: OpenedVault): Promise<void> {
    this.booting ??= this.start(opened)
    return this.booting
  }

  /** Resolves once startup has finished. Anything that opens or creates a manuscript waits for it. */
  protected booting: Promise<void> | null = null

  protected async start(opened?: OpenedVault): Promise<void> {
    const { vault, status } = opened ?? (await openVault())
    this.vault = vault
    this.set({ vault: status })
    let library: ProjectSummary[] = []
    let recovery: RecoveryOffer | null = null
    try {
      await this.applyTails()
      library = await vault.listProjects()
      this.set({ library })
      const marker = sessionMarker.read()
      let entry = marker ? library.find((p) => p.project.id === marker.projectId) : undefined
      let interrupted = !!marker && !marker.clean
      if (marker && !entry) sessionMarker.clear()
      if (!entry) {
        // The marker lives in storage that a dying browser may never have
        // flushed. The vault records durably which manuscript was open.
        entry = library.find((p) => p.recovery?.sessionOpen)
        interrupted = !!entry && sessionMarker.available()
      }
      // Open in another tab right now? Then it is neither interrupted nor ours to resume.
      const free = entry ? await acquireProjectLock(entry.project.id, 600) : false
      if (entry && free) {
        // A decision is only worth asking for when there is one to make:
        // the session ended abruptly AND holds work the external file lacks.
        if (interrupted && entry.project.unsynced && entry.binding) {
          free()
          recovery = await this.recoveryOfferFor(entry)
        } else {
          const resumed = await this.openProject(entry.project.id, { quiet: true, workspace: marker?.projectId === entry.project.id ? (marker.workspace ?? null) : null, duringBoot: true, lock: free })
          if (resumed && interrupted) {
            const at = entry.recovery?.lastAutosaveAt
            toast(() => ({ message: uiText("restoredAfterAnUnexpectedClose"), detail: at ? uiText("recoveredFrom", stamp(at)) : undefined, duration: 9000 }))
          }
        }
      }
    } catch (err) {
      reportError(uiText("theLocalLibraryCouldNotBeRead"), toVaultError(err))
    }
    this.set({ boot: 'ready', recovery, library: this.state.doc ? this.state.library : library })
  }

  protected async recoveryOfferFor(entry: ProjectSummary): Promise<RecoveryOffer> {
    const baseline = entry.binding?.lastKnownHash
    let canDiscard = false
    try {
      canDiscard = !!baseline && (await this.vault.listRevisions(entry.project.id)).some((r) => r.checksum === baseline)
    } catch {
      /* the offer simply has one option fewer */
    }
    return {
      projectId: entry.project.id,
      title: entry.project.title,
      fileName: entry.binding?.fileName ?? `${entry.project.title}.md`,
      at: entry.recovery?.lastAutosaveAt ?? entry.project.updatedAt,
      wordCount: entry.project.wordCount,
      hasFile: !!entry.binding,
      canDiscard,
    }
  }

  async refreshLibrary(): Promise<void> {
    try {
      this.set({ library: await this.vault.listProjects() })
    } catch (err) {
      reportError(uiText("theLocalLibraryCouldNotBeRead"), toVaultError(err))
    }
  }

  // ─── What the layer above provides ──────────────────────────────────────

  /** Whether the open manuscript may be replaced right now (asks only when work would really be lost). */
  protected abstract resolveUnsaved(verb: 'Open' | 'Close' | 'Continue'): Promise<boolean>
  /** Open a Markdown file from disk (layer 3). */
  abstract openPicked(picked: PickedFile, options?: OpenOptions): Promise<boolean>

  // ─── Projects ───────────────────────────────────────────────────────────

  /**
   * Changes of the open manuscript happen one at a time. Two of them
   * interleaved (a double click, a second shortcut while a long manuscript is
   * still being put away) would each act on a project the other had replaced.
   */
  protected switchChain: Promise<unknown> = Promise.resolve()

  protected exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.switchChain.then(work)
    this.switchChain = run.catch(() => undefined)
    return run
  }

  /** Put the open manuscript away, then — only if that worked — run `then`, with nothing in between. */
  protected switchProject(then: () => void): Promise<boolean> {
    return this.exclusive(async () => {
      if (!(await this.leaveProject())) return false
      then()
      return true
    })
  }

  /** Put a loaded or newly created project on screen as the open manuscript. */
  protected install(input: {
    project: ProjectRecord
    doc: MarkdownDocument
    binding: BindingRecord | null
    recovery: RecoveryRecord | null
    seq: number
    /** The document object the vault holds; null when it holds nothing usable yet. */
    persisted: MarkdownDocument | null
    release: () => void
    live: boolean
    workspace?: ProjectWorkspace | null
    mode?: Mode
  }) {
    const now = Date.now()
    const workspace = input.workspace ?? input.project.workspace ?? EMPTY_WORKSPACE
    const { doc } = input
    this.projectRecord = { ...input.project, lastOpenedAt: now }
    this.binding = input.binding
    this.recoveryRecord = input.recovery
    this.persistedDoc = input.persisted
    this.seq = input.seq
    this.releaseLock = input.release
    this.lastSnapshotDoc = null
    this.lastSnapshotAt = now
    this.lastReorderSnapshotAt = 0
    this.lastExternalCheck = 0
    this.outsideChangeAnnounced = false
    this.failureAnnounced = false
    this.typingAhead = false
    this.flusher = null
    this.replaceDoc = null
    readingProgress.restore(workspace.reading ?? {})
    editorPositions.restore(workspace.editing ?? {})
    const first = findSegment(doc, workspace.activeSegmentId) ?? unitSegments(doc)[0] ?? listedSegments(doc)[0] ?? doc.segments.at(-1)
    const fresh = initialState()
    this.set({
      doc,
      docKey: this.state.docKey + 1,
      opening: null,
      project: { id: input.project.id, title: input.project.title, createdAt: input.project.createdAt },
      activeId: first?.id ?? null,
      mode: input.mode ?? workspace.mode ?? this.state.mode,
      history: EMPTY_HISTORY,
      local: { pending: doc !== input.persisted, error: null, lastSavedAt: input.recovery?.lastAutosaveAt ?? null },
      external: externalFromBinding(input.binding, input.live),
      revisions: null,
      notesStatus: 'idle',
    notes: [],
      replace: null,
      recovery: null,
      search: fresh.search,
      reveal: null,
      ui: { ...this.state.ui, drawer: 'none', dialog: null, renamingId: null, findOpen: false },
    })
    sessionMarker.write({ projectId: input.project.id, clean: false, at: now })
    this.recoveryRecord = {
      projectId: input.project.id,
      dirty: input.recovery?.dirty ?? input.binding === null,
      lastAutosaveAt: input.recovery?.lastAutosaveAt ?? null,
      recoveredAt: input.recovery?.recoveredAt ?? null,
      sessionOpen: true,
    }
    if (!input.recovery?.sessionOpen) void this.vault.putRecovery(this.recoveryRecord).catch(() => undefined)
    clearInterval(this.snapshotTimer)
    this.snapshotTimer = setInterval(() => this.snapshotIfDue(), SNAPSHOT_TICK)
    ;(this.snapshotTimer as { unref?: () => void }).unref?.()
    this.revisionsReady = this.loadRevisions()
    this.notesReady = Promise.resolve()
    if (!this.state.vault.durable) void this.ensureNotes()
    if (doc === input.persisted) this.scheduleWorkspaceSave()
    else this.scheduleAutosave()
    void this.askForPersistence()
  }

  /**
   * Leave the open project in good order: everything stored, a closing
   * snapshot taken, the lock released. Nothing is lost by leaving.
   */
  protected async leaveProject(): Promise<boolean> {
    const project = this.projectRecord
    if (!project || !this.state.doc) return true
    await this.flushLocal()
    await Promise.all([this.revisionsReady, this.notesReady])
    const text = serializeDocument(this.state.doc)
    const untouched = this.binding === null && text.trim() === '' && this.state.notes.length === 0 && (this.state.revisions?.length ?? 0) === 0
    if (!untouched && this.state.doc !== this.lastSnapshotDoc && text.trim() !== '') await this.snapshot('session-end', () => uiText("closed"))
    await this.snapshotChain
    const emptyNotebook = untouched && await this.vault.countNotes(project.id).catch(() => -1) === 0
    this.flush()
    // Anything typed while the lines above were waiting is written too; after
    // the last write there is no further pause before the project is let go.
    for (let i = 0; i < 5 && this.state.doc && this.unstored(); i++) await this.flushLocal()
    const mayLeave = this.discardOnLeave?.() ?? false
    this.discardOnLeave = null
    if (this.unstored() && !mayLeave) {
      // The vault would not take the latest changes. Leaving now would lose them, so we stay.
      toast(() => ({
        kind: 'error',
        message: uiText("thisManuscriptCouldNotBePutAwaySafely"),
        detail: uiText("itsLatestChangesCouldNotBeStoredOn"),
      }))
      return false
    }
    // A blank manuscript nobody wrote in is not worth a place in the library.
    const seq = this.seq
    const drop = emptyNotebook && !this.state.notes.length && !this.state.local.error && serializeDocument(this.state.doc ?? parseMarkdown('')).trim() === ''
    const closed = this.recoveryRecord ? { ...this.recoveryRecord, sessionOpen: false } : null
    this.detach()
    if (drop) await this.vault.deleteProject(project.id, seq).catch(() => undefined)
    // A deliberate close: next time, the app starts on the home screen.
    else if (closed) await this.vault.putRecovery(closed).catch(() => undefined)
    return true
  }

  /** The writer chose "Discard and …" while local storage was failing: leaving may drop what could not be stored. */
  protected discardOnLeave: (() => boolean) | null = null

  /** Forget the open project in memory (timers, lock, vault bookkeeping). Writes nothing. */
  protected detach() {
    const id = this.projectRecord?.id
    // "Undo" on a toast must never act on a different manuscript than the one it was about.
    dismissAllToasts()
    clearTimeout(this.autosaveTimer)
    clearTimeout(this.workspaceTimer)
    clearTimeout(this.retryTimer)
    clearInterval(this.snapshotTimer)
    clearTimeout(this.noteTimer)
    this.dirtyNotes.clear()
    this.autosaveDeadline = null
    if (id) tailJournal.clear(id, this.writerId)
    sessionMarker.clear()
    this.releaseLock?.()
    this.releaseLock = null
    this.projectRecord = null
    this.binding = null
    this.recoveryRecord = null
    this.persistedDoc = null
    this.lastSnapshotDoc = null
    this.replaceDoc = null
    this.orphanIds = []
    this.seq = 0
  }

  /** Opens in progress, by project: asking twice for the same manuscript is one open, not a conflict with ourselves. */
  protected opens = new Map<string, Promise<boolean>>()

  /** Open a manuscript from the local library. */
  openProject(id: string, options: OpenProjectOptions = {}): Promise<boolean> {
    const inFlight = this.opens.get(id)
    if (inFlight) return inFlight
    // Startup finishes first (it may itself be resuming a manuscript); then opens run in the order they were asked for.
    const ready = options.duringBoot ? Promise.resolve() : Promise.resolve(this.booting)
    const run = ready
      .then(() => {
        const turn = this.openChain.then(() => this.openProjectNow(id, options))
        this.openChain = turn.catch(() => undefined)
        return turn
      })
      .finally(() => this.opens.delete(id))
    this.opens.set(id, run)
    return run
  }

  protected openChain: Promise<unknown> = Promise.resolve()

  protected async openProjectNow(id: string, options: OpenProjectOptions): Promise<boolean> {
    if (this.projectRecord?.id === id) return true
    const release = options.lock ?? (await acquireProjectLock(id))
    if (!release) {
      if (!options.quiet)
        await choose(() => ({
          title: uiText("thisManuscriptIsOpenInAnotherTab"),
          body: uiText("novelHelperKeepsAManuscriptOpenInOne"),
          actions: [{ id: 'ok', label: uiText("ok"), kind: 'primary', autoFocus: true }],
        }))
      return false
    }
    let installed = false
    try {
      await this.applyTails(id, true)
      const stored = await this.vault.loadProject(id)
      if (!stored) {
        if (!options.quiet) toast(() => ({ kind: 'error', message: uiText("thisManuscriptIsNoLongerInTheLibrary") }))
        void this.refreshLibrary()
        return false
      }
      const loaded = await this.documentOf(stored, options.quiet === true)
      if (!loaded) return false
      let { doc } = loaded
      // A file write that finished just before the page closed: the file already holds this text.
      if (stored.binding?.lastKnownHash && isModified(doc) && checksum(serializeDocument(doc)) === stored.binding.lastKnownHash) doc = markSaved(doc)
      const live = stored.binding?.handle ? (await permissionState(stored.binding.handle)) === 'granted' : false
      const known = new Set((loaded.persisted ?? doc).segments.map((s) => s.id))
      const orphans = stored.segments.filter((s) => !known.has(s.id)).map((s) => s.id)
      installed = await this.switchProject(() => {
        this.orphanIds = orphans
        this.install({
          project: stored.project,
          doc,
          binding: stored.binding,
          recovery: stored.recovery,
          seq: stored.manuscript.seq,
          persisted: loaded.persisted,
          release,
          live,
          workspace: options.workspace,
        })
      })
      if (!installed) return false
      void this.refreshLibrary()
      if (!options.skipExternalCheck) void this.checkExternal()
      return true
    } catch (err) {
      if (!options.quiet) reportError(uiText("theManuscriptCouldNotBeOpened"), toVaultError(err))
      return false
    } finally {
      if (!installed) release()
    }
  }

  /**
   * Rebuild the document from the vault. `persisted` is the document object
   * the vault holds (null when it holds nothing usable). If the stored copy is
   * damaged, the newest snapshot is offered instead.
   */
  protected async documentOf(stored: StoredProject, quiet: boolean): Promise<{ doc: MarkdownDocument; persisted: MarkdownDocument | null } | null> {
    try {
      const doc = documentFromRecords(stored.manuscript, stored.segments)
      return { doc, persisted: doc }
    } catch (err) {
      const newest = (await this.vault.listRevisions(stored.project.id))[0]
      const revision = newest ? await this.vault.readRevision(newest.id) : null
      if (!revision) throw err
      if (!quiet) {
        const answer = await choose(() => ({
          title: uiText("theLocalCopyIsDamaged"),
          icon: 'alert',
          body: uiText("partOfCouldNotBeReadFromOn", stored.project.title, stamp(revision.createdAt), formatNumber(revision.wordCount)),
          actions: [
            { id: 'cancel', label: uiText("cancel") },
            { id: 'restore', label: uiText("openTheSnapshot"), kind: 'primary', autoFocus: true },
          ],
        }))
        if (answer !== 'restore') return null
      }
      return { doc: { ...parseMarkdown(revision.markdown, { fileName: stored.manuscript.meta.fileName }), savedOrder: [] }, persisted: null }
    }
  }

  /** Create a project in the vault and open it. Opening never fails because storing did. */
  protected async createProject(input: {
    title: string
    doc: MarkdownDocument
    binding: Omit<BindingRecord, 'projectId'> | null
    mode?: Mode
    importedPreferences?: Record<string, unknown> | null
    importedWorkspace?: ProjectWorkspace | null
    requireComplete?: boolean
    firstSnapshot?: { reason: RevisionReason; label: string }
    revisions?: RevisionRecord[]
    notes?: NoteRecord[]
    createdAt?: number
  }): Promise<boolean> {
    const now = Date.now()
    const id = newId('prj')
    const release = (await acquireProjectLock(id)) || (() => undefined)
    const { doc } = input
    const binding: BindingRecord | null = input.binding ? { ...input.binding, projectId: id } : null
    const project: ProjectRecord = {
      id,
      title: input.title,
      ...(input.importedPreferences ? {importedPreferences:input.importedPreferences} : {}),
      createdAt: input.createdAt ?? now,
      updatedAt: now,
      lastOpenedAt: now,
      wordCount: totalWordsOf(doc),
      ...unitSummary(doc),
      unsynced: false,
      // A manuscript opened for the first time starts in the mode the writer was last using.
      workspace: input.importedWorkspace ?? { ...EMPTY_WORKSPACE, mode: input.mode ?? this.state.mode },
    }
    const recovery: RecoveryRecord = { projectId: id, dirty: binding === null, lastAutosaveAt: now, recoveredAt: null, sessionOpen: true }
    let failure: unknown = null
    try {
      await this.vault.writeProject({
        project,
        manuscript: manuscriptRecord(id, doc, 1, now),
        segments: doc.segments.map((s) => segmentRecord(id, s)),
        recovery,
        revisions: (input.revisions ?? []).map((r) => ({ ...r, projectId: id })),
        notes: (input.notes ?? []).map((n) => ({ ...n, projectId: id })),
      })
      if (binding) await this.vault.putBinding(id, binding)
    } catch (err) {
      if (input.requireComplete) { release(); throw err }
      failure = err
    }
    // The new project is stored before the old one is let go; nothing happens between leaving and installing.
    const installed = await this.switchProject(() => this.install({ project, doc, binding, recovery, seq: failure ? 0 : 1, persisted: failure ? null : doc, release, live: !!binding?.handle }))
    if (!installed) {
      release()
      // The new manuscript is in the library (if it could be stored); the current one stays open.
      void this.refreshLibrary()
      return false
    }
    if (failure) this.localFailed(failure)
    if (input.firstSnapshot) void this.snapshot(input.firstSnapshot.reason, input.firstSnapshot.label)
    void this.refreshLibrary()
    return true
  }

  protected async uniqueTitle(wanted: string): Promise<string> {
    const taken = new Set((await this.vault.listProjects().catch(() => [])).map((p) => p.project.title.toLowerCase()))
    if (!taken.has(wanted.toLowerCase())) return wanted
    for (let n = 2; ; n++) if (!taken.has(`${wanted} ${n}`.toLowerCase())) return `${wanted} ${n}`
  }

  /**
   * Start an empty manuscript. It exists in the local library from this moment
   * — before the first character is typed — and is autosaved like any other.
   */
  private creatingBlank = false

  async newBlank(): Promise<void> {
    if (this.creatingBlank) return
    this.creatingBlank = true
    try {
      await this.booting
      if (!(await this.resolveUnsaved('Continue'))) return
      const title = await this.uniqueTitle(untitledTitle())
      const doc = parseMarkdown('', { fileName: `${title}.md`, byteSize: 0 })
      await this.createProject({ title, doc, binding: null, mode: 'edit' })
    } catch (err) {
      reportError(uiText("aNewManuscriptCouldNotBeStarted"), err)
    } finally {
      this.creatingBlank = false
    }
  }

  async closeDocument(): Promise<void> {
    if (!this.state.doc || !(await this.resolveUnsaved('Close'))) return
    if (!(await this.switchProject(() => this.showLibrary()))) return
    await this.refreshLibrary()
  }

  /** Back to the home screen, with nothing open. */
  protected showLibrary() {
    this.flusher = null
    readingProgress.forgetAll()
    editorPositions.forgetAll()
    const fresh = initialState()
    this.set({
      ...fresh,
      boot: 'ready',
      vault: this.state.vault,
      library: this.state.library,
      docKey: this.state.docKey + 1,
      // The mode last used carries over to the next manuscript opened for the first time.
      mode: this.state.mode,
      settings: this.state.settings,
      ui: { ...this.state.ui, drawer: 'none', dialog: null, findOpen: false, renamingId: null },
    })
  }

  /** Remove a manuscript and its history from this device. Callers confirm first. */
  async removeProject(id: string): Promise<void> {
    try {
      if (this.projectRecord?.id === id) {
        await this.exclusive(async () => {
          if (this.projectRecord?.id !== id) return
          // Nothing of it may be written back while it is being removed.
          clearTimeout(this.autosaveTimer)
          clearTimeout(this.workspaceTimer)
          clearTimeout(this.noteTimer)
          await this.writeChain
          await this.snapshotChain
          this.detach()
          this.showLibrary()
        })
        await this.vault.deleteProject(id)
      } else if (!(await this.whileNotOpenElsewhere(id, () => this.vault.deleteProject(id)))) {
        return
      }
      tailJournal.clear(id)
      if (this.state.recovery?.projectId === id) this.set({ recovery: null })
      await this.refreshLibrary()
    } catch (err) {
      reportError(uiText("theManuscriptCouldNotBeRemoved"), toVaultError(err))
    }
  }

  /**
   * Change a library entry that is not open in this tab — but only if no other
   * tab has it open, where its next autosave would write half of it back.
   */
  protected async whileNotOpenElsewhere(id: string, work: () => Promise<void>): Promise<boolean> {
    const release = await acquireProjectLock(id, 0)
    if (!release) {
      await choose(() => ({
        title: uiText("thisManuscriptIsOpenInAnotherTab"),
        body: uiText("closeItThereFirstThenTryAgain"),
        actions: [{ id: 'ok', label: uiText("ok"), kind: 'primary', autoFocus: true }],
      }))
      return false
    }
    try {
      await work()
      return true
    } finally {
      release()
    }
  }

  async confirmRemoveProject(id: string): Promise<void> {
    const entry = this.state.library.find((p) => p.project.id === id)
    if (!entry) return
    const { project, binding } = entry
    const exposure = !binding
      ? uiText("itHasNeverBeenSavedToAFile")
      : project.unsynced
        ? uiText("itHasChangesThatAreNotIn", binding.fileName)
        : uiText("onYourDiskIsNotTouched", binding.fileName)
    const answer = await choose(() => ({
      title: uiText("removeFromThisDevice"),
      icon: 'alert',
      body: uiText("wordsWillBeRemovedFromNovelHelperS", project.title, formatNumber(project.wordCount), exposure),
      actions: [
        { id: 'remove', label: uiText("remove"), kind: 'danger-quiet' },
        { id: 'cancel', label: uiText("cancel"), autoFocus: true },
        { id: 'backup', label: uiText("downloadBackupThenRemove"), kind: 'primary' },
      ],
    }))
    if (answer === 'backup' && !(await this.exportBackup(id))) return
    if (answer === 'remove' || answer === 'backup') await this.removeProject(id)
  }

  async renameProject(id: string, title: string): Promise<void> {
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!clean) return
    try {
      if (this.projectRecord?.id === id) {
        this.projectRecord = { ...this.projectRecord, title: clean }
        this.set({ project: { ...this.state.project!, title: clean } })
        // A manuscript that has no file yet takes its future file name from its title.
        if (!this.binding && this.state.doc) this.setDoc(renameFile(this.state.doc, ensureMarkdownName(clean)))
        await this.flushLocal()
      } else {
        const renamed = await this.whileNotOpenElsewhere(id, async () => {
          const stored = await this.vault.loadProject(id)
          if (stored) await this.vault.putProject({ ...stored.project, title: clean })
        })
        if (!renamed) return
      }
      await this.refreshLibrary()
    } catch (err) {
      reportError(uiText("theManuscriptCouldNotBeRenamed"), toVaultError(err))
    }
  }

  // ─── Recovery ───────────────────────────────────────────────────────────

  /** One answer to a recovery offer at a time: a second click while the first is being carried out does nothing. */
  protected answeringRecovery = false

  protected async answerRecovery(work: (offer: RecoveryOffer) => Promise<void>): Promise<void> {
    const offer = this.state.recovery
    if (!offer || this.answeringRecovery) return
    this.answeringRecovery = true
    try {
      await work(offer)
    } finally {
      this.answeringRecovery = false
    }
  }

  /** Continue with the recovered working copy. */
  resumeRecovery(): Promise<void> {
    return this.answerRecovery(async (offer) => {
      if (!(await this.openProject(offer.projectId))) return
      if (this.recoveryRecord) {
        this.recoveryRecord = { ...this.recoveryRecord, recoveredAt: Date.now() }
        void this.vault.putRecovery(this.recoveryRecord).catch(() => undefined)
      }
      toast(() => ({ kind: 'success', message: uiText("recoveredVersionResumed"), detail: uiText("theExternalFileHasNotBeenChangedSave"), duration: 8000 }))
    })
  }

  /** Set the recovered copy aside (it stays in Revision History) and open the file as it is on disk. */
  openOriginalForRecovery(): Promise<void> {
    return this.answerRecovery(async (offer) => {
      try {
        const entry = this.state.library.find((p) => p.project.id === offer.projectId)
        const handle = entry?.binding?.handle
        // Asking for file access needs the click that brought us here.
        if (handle && (await requestPermission(handle, 'read').catch(() => false))) {
          const file = await handle.getFile()
          await this.openPicked({ file, handle }, { skipUnsavedCheck: true, prefer: 'external', intoProject: offer.projectId })
          return
        }
        const picked = await pickFile()
        if (picked) await this.openPicked(picked, { skipUnsavedCheck: true, prefer: 'external', intoProject: offer.projectId })
      } catch (err) {
        if (!isCancelled(err)) reportError(uiText("theOriginalFileCouldNotBeOpened"), err)
      }
    })
  }

  /** Go back to the text as of the last sync. The recovered version is kept as a snapshot first. */
  discardRecovery(): Promise<void> {
    return this.answerRecovery(async (offer) => {
      if (!(await this.openProject(offer.projectId))) return
      await this.revisionsReady
      const baseline = this.state.revisions?.find((r) => r.checksum === this.binding?.lastKnownHash)
      if (!baseline) return void toast(() => ({ kind: 'error', message: uiText("theLastSyncedVersionIsNoLongerIn"), detail: uiText("theRecoveredVersionWasKeptOpenInstead") }))
      const revision = await this.vault.readRevision(baseline.id)
      if (!revision || this.projectRecord?.id !== offer.projectId) return
      if (!(await this.guard('before-discard', () => uiText("recoveryDiscardedHistory"))) || this.projectRecord?.id !== offer.projectId) return void this.notKept()
      this.replaceDocument(revision.markdown)
      toast(() => ({ message: uiText("recoveryDiscarded"), detail: uiText("theRecoveredVersionIsStillInRevisionHistory"), action: { label: uiText("history"), run: () => this.setUi({ dialog: 'history' }) }, duration: 9000 }))
    })
  }

  // ─── Backup ─────────────────────────────────────────────────────────────

  /** Export one manuscript — text, history, notes, workspace — as a single portable file. */
  async exportBackup(id: string | undefined = this.projectRecord?.id): Promise<boolean> {
    if (!id) return false
    try {
      if (id === this.projectRecord?.id) {
        await this.flushLocal()
        await this.snapshotChain
      }
      const stored = await this.vault.loadProject(id)
      if (!stored) throw new FileError('unreadable', uiText("theManuscriptIsNotInTheLibrary"), uiText("nothingWasExported"))
      const doc = id === this.projectRecord?.id && this.state.doc ? this.state.doc : documentFromRecords(stored.manuscript, stored.segments)
      const currentId = this.projectRecord?.id
      const visibleNotes = this.state.notes
      const workspaceSnapshot = id === currentId ? this.currentProjectRecord(doc, stored.project.updatedAt).workspace : stored.project.workspace
      const metas = await this.vault.listRevisions(id)
      const revisions: RevisionRecord[] = []
      for (const meta of metas) {
        const revision = await this.vault.readRevision(meta.id)
        if (!revision) throw new FileError('unreadable',uiText("backupCouldNotBeCompleted"),uiText("aRevisionWasUnavailableRetryTheExportBefore"))
        revisions.push(revision)
      }
      // For the open manuscript the notes on screen are the truth, stored yet or not.
      const persistedNotes = await this.vault.listNotes(id)
      const merged = new Map(persistedNotes.map(n => [n.id, n]))
      if (id === this.projectRecord?.id) {
        for (const key of this.dirtyNotes) {
          const pending = this.state.notes.find(n => n.id === key)
          if (pending) merged.set(key, pending)
          else merged.delete(key)
        }
      }
      const atEnd = await this.vault.loadProject(id)
      if (!atEnd || atEnd.manuscript.seq !== stored.manuscript.seq ||
          (id === currentId && (this.projectRecord?.id !== id || this.state.notes !== visibleNotes || this.state.doc !== doc))) {
        throw new Error(getLocale() === 'id' ? 'Proyek berubah saat diekspor. Ulangi ekspor untuk menyertakan perubahan terakhir.' : 'The project changed during export. Retry to include the latest changes.')
      }
      const notes = [...merged.values()]
      const blob = await createBackup({
        app: `Novel Helper ${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''}`.trim(),
        title: stored.project.title,
        fileName: doc.meta.fileName,
        createdAt: stored.project.createdAt,
        updatedAt: stored.project.updatedAt,
        wordCount: totalWordsOf(doc),
        markdown: serializeDocument(doc),
        segments: describeSegments(doc),
        workspace: workspaceSnapshot,
        preferences: stored.project.importedPreferences ?? localPrefs.load() as Record<string, unknown> | null,
        revisions: revisions.map(({ projectId: _p, ...r }) => r),
        notes: notes.map(({ projectId: _p, ...n }) => n),
      })
      const name = backupFileName(stored.project.title)
      downloadBlob(name, blob)
      toast(() => ({ kind: 'success', message: uiText("backupDownloaded", name), detail: uiText("manuscriptSnapshotAndNoteKeepItSomewhereOther", formatNumber(revisions.length), revisions.length === 1 ? '' : 's', formatNumber(notes.length), notes.length === 1 ? '' : 's'), duration: 9000 }))
      return true
    } catch (err) {
      reportError(uiText("theBackupCouldNotBeCreated"), err)
      return false
    }
  }

  async importBackupWithPicker(): Promise<void> {
    try {
      const file = await pickBackupFile()
      if (file) await this.importBackup(file)
    } catch (err) {
      if (!isCancelled(err)) reportError(uiText("theBackupCouldNotBeOpened"), err)
    }
  }

  /** Rebuild a project from a backup file. Always a new library entry — nothing existing is replaced. */
  async importBackup(file: Blob & { name?: string }): Promise<boolean> {
    await this.booting
    if (!(await this.resolveUnsaved('Open'))) return false
    this.set({ opening: file.name ?? 'backup' })
    try {
      await nextFrame()
      const backup = await readBackup(file)
      const doc = restoreManuscript(backup)
      const title = await this.uniqueTitle(backup.manifest.project.title)
      const stampedAt = Date.now()
      const sum = checksum(backup.markdown)
      const revisions: RevisionRecord[] = backup.revisions.map((r) => ({ ...r, id: newId('rev'), projectId: '' }))
      if (!revisions.some((r) => r.checksum === sum))
        revisions.push({
          id: newId('rev'),
          projectId: '',
          createdAt: stampedAt,
          reason: 'before-import',
          label: uiText("importedFromBackup"),
          checksum: sum,
          wordCount: totalWordsOf(doc),
          unitCount: unitSummary(doc).unitCount,
          size: backup.markdown.length,
          markdown: backup.markdown,
        })
      const noteIds = new Map(backup.notes.map(n => [n.id, newId('note')]))
      const notes = backup.notes.map(n => {
        let chapter = n.chapter
        if (chapter && backup.manifest.version === 1) {
          // V1 did not export a chapter identity map. Keep its label for explicit relinking.
          chapter = { ...chapter, segmentId: '' }
        }
        return { ...n, id: noteIds.get(n.id)!, chapter, projectId: '',
          ...(n.links ? { links: n.links.map(id => noteIds.get(id) ?? id) } : {}) }
      })
      const created = await this.createProject({
        title,
        doc,
        binding: null,
        mode: backup.workspace?.mode,
        createdAt: backup.manifest.project.createdAt,
        revisions,
        notes,
        importedPreferences: backup.preferences,
        importedWorkspace: backup.workspace,
        requireComplete: true,
      })
      this.set({ opening: null })
      if (!created) return false
      toast(() => ({
        kind: 'success',
        message: uiText("backupImported", title),
        action: backup.preferences?.v === 1 ? {
          label: getLocale() === 'id' ? 'Gunakan pengaturan cadangan' : 'Apply backup preferences',
          run: () => {
            const prefs = readStoredPrefs(backup.preferences as unknown as StoredPrefs)
            this.set({settings: normalizeSettings({...this.state.settings,...prefs.settings}), ui:{...this.state.ui,...prefs.ui}})
            this.savePrefs()
          }
        } : undefined,
        detail: uiText("wordsSnapshotNoteItIsNotLinkedTo", formatNumber(totalWordsOf(doc)), formatNumber(backup.revisions.length), backup.revisions.length === 1 ? '' : 's', formatNumber(backup.notes.length), backup.notes.length === 1 ? '' : 's'),
        duration: 9000,
      }))
      return true
    } catch (err) {
      this.set({ opening: null })
      const error = err instanceof FileError ? err : new FileError('invalid-backup', uiText("theBackupCouldNotBeImported"), err instanceof Error ? err.message : uiText("unknownError"))
      await choose(() => ({ title: error.title, body: error.message, actions: [{ id: 'ok', label: uiText("ok"), kind: 'primary', autoFocus: true }] }))
      return false
    }
  }
}
