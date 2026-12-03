import { captureLocales, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-vaultStore'
import { stamp } from '../app/time'
import { reportError, toast } from '../components/feedback'
import { EMPTY_HISTORY, isModified, listedSegments, parseMarkdown, serializeDocument, setSegmentText, type MarkdownDocument } from '../document'
import { editorPositions } from '../editor/positions'
import { downloadMarkdown } from '../file/save'
import { readingProgress } from '../reader/progress'
import { EMPTY_RESULTS } from '../search/search'
import { SearchClient } from '../search/workerClient'
import { formatNumber } from '../stats/textStats'
import { diffSegments, manuscriptRecord, segmentRecord, totalWordsOf, unitSummary } from '../vault/documentRecords'
import { checksum } from '../vault/hash'
import { localPrefs, sessionMarker, tailJournal } from '../vault/localPrefs'
import { whenUnlocked } from '../vault/locks'
import { MemoryVault } from '../vault/memoryVault'
import { requestPersistence, type VaultStatus } from '../vault/openVault'
import { revisionsToPrune } from '../vault/retention'
import {
  isAutomaticReason,
  newId,
  toVaultError,
  type BindingRecord,
  type NoteCategory,
  type NoteRecord,
  type ProjectRecord,
  type ProjectWorkspace,
  type RecoveryRecord,
  type RevisionMeta,
  type RevisionReason,
  type RevisionRecord,
  type Vault,
  type VaultDelta,
} from '../vault/types'
import { initialState } from './prefs'
import { titleFromFileName } from './status'
import type { ExternalInfo, SearchState, UiState, WorkspaceState } from './types'

/** How long typing may run ahead of the local vault. */
const AUTOSAVE_DELAY = 700
/** Continuous typing is still written at least this often. */
const AUTOSAVE_MAX_WAIT = 4000
const WORKSPACE_DELAY = 1200
const PREFS_DELAY = 250
const NOTE_DELAY = 500
/** A periodic snapshot is taken when the text changed and the last one is older than this. */
const SNAPSHOT_INTERVAL = 5 * 60_000

export interface StoreOptions {
  vault?: Vault
  status?: VaultStatus
}

/**
 * LAYER 1 of the workspace store — the working copy and its home on this device.
 *
 * Holds the state every other layer reads, and keeps it in the LOCAL VAULT:
 * autosave (debounced, incremental, serialized), the journal for the last
 * keystrokes before a page disappears, SNAPSHOTS (revision history), and the
 * writer's notes. Nothing here knows about files on disk — that is layer 3.
 *
 *   VaultStore → LibraryStore → FileStore → WorkspaceStore
 *   (this file)   (projects)     (Markdown   (editing commands,
 *                                 file)       what the UI calls)
 */
export abstract class VaultStore {
  private searchClient = new SearchClient()
  protected state = initialState()
  protected listeners = new Set<() => void>()
  protected flusher: (() => void) | null = null
  protected revealNonce = 0

  // ─── Local vault ────────────────────────────────────────────────────────
  protected vault: Vault
  /** The open project's full record, as last written (or about to be). */
  protected projectRecord: ProjectRecord | null = null
  protected binding: BindingRecord | null = null
  protected recoveryRecord: RecoveryRecord | null = null
  /** The document object the vault currently holds. `state.doc !== persistedDoc` means "not safe yet". */
  protected persistedDoc: MarkdownDocument | null = null
  protected readonly writerId = newId('writer')
  protected seq = 0
  /** Segment records left behind by an interrupted write; removed with the next autosave. */
  protected orphanIds: string[] = []
  /** Vault writes run one at a time, in order. */
  protected writeChain: Promise<unknown> = Promise.resolve()
  protected autosaveTimer: ReturnType<typeof setTimeout> | undefined
  protected autosaveDeadline: number | null = null
  protected workspaceTimer: ReturnType<typeof setTimeout> | undefined
  protected prefsTimer: ReturnType<typeof setTimeout> | undefined
  protected retryTimer: ReturnType<typeof setTimeout> | undefined
  protected snapshotTimer: ReturnType<typeof setInterval> | undefined
  protected failureAnnounced = false
  /** The editor holds keystrokes it has not reported to the store yet. */
  protected typingAhead = false
  /** `pagehide` has fired: the page is on its way out (until `resumed` says otherwise). */
  protected leaving = false
  protected releaseLock: (() => void) | null = null
  protected themeExplicit = !!localPrefs.load()?.settings?.theme
  protected persistenceAsked = false
  /** Orders "the journal was written" against "a write read the document" within this page. */
  protected tick = 0
  protected tailTick = 0

  // ─── Snapshots ──────────────────────────────────────────────────────────
  protected lastSnapshotDoc: MarkdownDocument | null = null
  protected lastSnapshotAt = 0
  protected lastReorderSnapshotAt = 0
  protected revisionsReady: Promise<void> = Promise.resolve()
  protected snapshotChain: Promise<unknown> = Promise.resolve()

  // ─── External file ──────────────────────────────────────────────────────
  protected lastExternalCheck = 0
  protected outsideChangeAnnounced = false

  // ─── Notes / replace ────────────────────────────────────────────────────
  /** Notes changed (or deleted) in memory and not yet in the vault. They are written with the manuscript. */
  protected dirtyNotes = new Set<string>()
  protected noteTimer: ReturnType<typeof setTimeout> | undefined
  protected replaceDoc: MarkdownDocument | null = null

  constructor(options: StoreOptions = {}) {
    this.vault = options.vault ?? new MemoryVault()
    const status = options.status ?? { kind: this.vault.kind, durable: this.vault.durable, persistence: 'unsupported' as const, reason: null }
    this.state = { ...this.state, vault: status, boot: options.vault ? 'ready' : this.state.boot }
    readingProgress.onChange(() => this.scheduleWorkspaceSave())
    editorPositions.onChange(() => this.scheduleWorkspaceSave())
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getState = () => this.state

  protected set(patch: Partial<WorkspaceState>) {
    const prev = this.state
    let next = { ...prev, ...patch }
    if (prev.search.query && (!next.doc || !next.search.query.trim())) this.searchClient.stop()
    if (next.doc && this.projectRecord) {
      const pending = next.doc !== this.persistedDoc || this.typingAhead || this.dirtyNotes.size > 0
      if (pending !== next.local.pending) next = { ...next, local: { ...next.local, pending } }
      if (pending && next.doc !== prev.doc) this.scheduleAutosave()
      else if (next.activeId !== prev.activeId || next.mode !== prev.mode) this.scheduleWorkspaceSave()
    }
    if (next.settings !== prev.settings || next.ui !== prev.ui || next.mode !== prev.mode) this.schedulePrefsSave()
    this.state = next
    this.listeners.forEach((l) => l())
  }

  protected setUi(patch: Partial<UiState>) {
    this.set({ ui: { ...this.state.ui, ...patch } })
  }

  protected setExternal(patch: Partial<ExternalInfo>) {
    this.set({ external: { ...this.state.external, ...patch } })
  }

  protected searchState(doc: MarkdownDocument, search: SearchState): SearchState {
    const {query, options} = search
    const results = this.searchClient.search(doc, query, options, found => {
      const current = this.state.search
      if (this.state.doc !== doc || current.query !== query || current.options !== options) return
      this.set({ search: {...current, pending:false, results:found, active:Math.min(current.active,found.total-1)} })
    })
    return { ...search, pending:results === null, results:results ?? EMPTY_RESULTS,
      active:results ? Math.min(search.active, results.total-1) : -1 }
  }

  /** Replace the document and keep everything derived from it in step. */
  protected setDoc(doc: MarkdownDocument, extra: Partial<WorkspaceState> = {}) {
    const { search } = this.state
    const next: Partial<WorkspaceState> = { doc, ...extra }
    if (search.query.trim()) next.search = this.searchState(doc, search)
    this.set(next)
  }

  // ─── Editor bridge ──────────────────────────────────────────────────────

  /** The editor registers a function that pushes any not-yet-synced typing into the store. */
  registerFlusher(fn: (() => void) | null) {
    this.flusher = fn
  }

  /** Make sure the store holds the very latest text before reading or restructuring it. */
  flush() {
    this.flusher?.()
  }

  /**
   * Called by the editor on the first keystroke of a burst, before the text
   * itself arrives: from this instant the status must not claim "Safe locally".
   */
  typing() {
    if (this.typingAhead || !this.state.doc || !this.projectRecord) return
    this.typingAhead = true
    this.set({})
  }

  /** Called by the editor (debounced while typing). */
  editText(id: string, text: string) {
    const { doc } = this.state
    if (!doc) return
    this.typingAhead = false
    const next = setSegmentText(doc, id, text)
    // Even when the burst left the text as it was, the status has to be recomputed.
    if (next !== doc) this.setDoc(next)
    else if (this.state.local.pending !== this.unstored()) this.set({})
  }

  /** Something in memory — manuscript text or a note — is not in the vault yet. */
  protected unstored(): boolean {
    return this.state.doc !== this.persistedDoc || this.dirtyNotes.size > 0
  }

  // ─── Derived ────────────────────────────────────────────────────────────

  /** True when the working copy holds changes that are not in the external file. */
  hasUnsyncedChanges(): boolean {
    this.flush()
    return !!this.state.doc && isModified(this.state.doc)
  }

  /**
   * Whether leaving the page right now could lose work. With a healthy vault
   * the answer is no — that is the point of it. It is yes only when the vault
   * cannot be relied on and the text exists in no file either.
   */
  wouldLoseWorkOnExit(): boolean {
    return this.textAtRisk() || this.notesAtRisk()
  }

  /** The vault cannot be relied on right now: it does not exist, or its last write failed and something is still waiting. */
  protected vaultAtRisk(): boolean {
    const { doc, vault, local } = this.state
    return !!doc && (!vault.durable || (local.error !== null && local.pending))
  }

  /** Manuscript text that is in no file and not safely in the vault either. */
  protected textAtRisk(): boolean {
    this.flush()
    const { doc, external } = this.state
    if (!doc || !this.vaultAtRisk()) return false
    return external.kind === 'none' ? serializeDocument(doc).trim() !== '' : isModified(doc)
  }

  /** Notes never go into the Markdown file, so the vault is their only home. */
  protected notesAtRisk(): boolean {
    if (!this.vaultAtRisk()) return false
    return this.state.vault.durable ? this.dirtyNotes.size > 0 : this.state.notes.length > 0
  }

  // ─── What the layers above provide ──────────────────────────────────────

  /** Bring the external Markdown file up to date (layer 3). */
  abstract exportBackup(id?: string): Promise<boolean>
  abstract save(): Promise<boolean>
  abstract saveAs(options?: { download?: boolean }): Promise<boolean>
  /** Look at the linked file for changes made by other programs (layer 3). */
  abstract checkExternal(force?: boolean): Promise<void>

  // ─── Lifecycle ──────────────────────────────────────────────────────────

  /**
   * The page is being hidden or closed. Everything not yet in the vault is
   * (1) written synchronously to a small journal, in case the page dies before
   * the database answers, and (2) sent to the vault right away.
   */
  secure(reason: 'hidden' | 'pagehide'): void {
    // On the way out a page gets both events, in either order; once it has
    // said goodbye, a later "hidden" must not take that back.
    if (reason === 'pagehide') this.leaving = true
    const project = this.projectRecord
    if (!project || !this.state.doc) return
    this.flush()
    const doc = this.state.doc
    const now = Date.now()
    const snapshot = this.currentProjectRecord(doc, doc !== this.persistedDoc ? now : project.updatedAt)
    if (doc !== this.persistedDoc || this.dirtyNotes.size) {
      // seq + 2: this delta must outrank a commit that may still be in flight.
      tailJournal.write({ baseSeq: this.seq, delta: this.deltaFor(doc, snapshot, this.seq + 2, now) })
      this.tailTick = ++this.tick
    }
    sessionMarker.write({ projectId: project.id, clean: this.leaving, at: now, workspace: snapshot.workspace })
    void this.flushLocal().then((ok) => {
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      if (ok && hidden && this.projectRecord?.id === project.id) sessionMarker.write({ projectId: project.id, clean: true, at: Date.now(), workspace: snapshot.workspace })
    })
  }

  /** The page is in front again: the session is live, and the file may have changed meanwhile. */
  resumed(): void {
    this.leaving = false
    const project = this.projectRecord
    if (!project) return
    sessionMarker.write({ projectId: project.id, clean: false, at: Date.now() })
    void this.checkExternal()
  }

  /** Apply autosaves that were journalled while a page was closing but never reached the vault. */
  protected async applyTails(onlyProjectId?: string, lockHeld = false): Promise<void> {
    for (const tail of tailJournal.all()) {
      const id = tail.delta.project.id
      if (onlyProjectId && id !== onlyProjectId) continue
      // `lockHeld`: the caller already holds this manuscript's lock, so no other tab can have it open.
      await whenUnlocked(id, lockHeld && id === onlyProjectId, async () => {
        try {
          const stored = await this.vault.loadProject(id)
          if (!stored) return
          const { seq, writerId } = stored.manuscript
          const sameWriter = !!writerId && writerId === tail.delta.manuscript.writerId
          if (seq === tail.baseSeq || (sameWriter && seq > tail.baseSeq && seq < tail.delta.manuscript.seq)) {
            await this.vault.commit({ ...tail.delta, expectedSeq: seq })
          } else if (!sameWriter || seq < tail.delta.manuscript.seq) {
            // A different writer owns the latest revision. Retain the journal without replaying it over that revision.
            return
          }
          tailJournal.clear(id, tail.delta.manuscript.writerId)
        } catch {
          /* keep the journal; it is tried again next time */
        }
      })
    }
  }

  // ─── Local autosave ─────────────────────────────────────────────────────

  protected scheduleAutosave() {
    const now = Date.now()
    this.autosaveDeadline ??= now + AUTOSAVE_MAX_WAIT
    clearTimeout(this.autosaveTimer)
    this.autosaveTimer = setTimeout(() => void this.flushLocal(), Math.max(0, Math.min(AUTOSAVE_DELAY, this.autosaveDeadline - now)))
  }

  protected scheduleWorkspaceSave() {
    if (!this.projectRecord) return
    clearTimeout(this.workspaceTimer)
    this.workspaceTimer = setTimeout(() => void this.flushLocal(), WORKSPACE_DELAY)
  }

  protected schedulePrefsSave() {
    clearTimeout(this.prefsTimer)
    this.prefsTimer = setTimeout(() => this.savePrefs(), PREFS_DELAY)
  }

  protected savePrefs() {
    clearTimeout(this.prefsTimer)
    const { settings, ui } = this.state
    const { theme, ...rest } = settings
    const { sidebarOpen, inspectorOpen, inspectorTab, focusMode, sidebarWidth, inspectorWidth, splitRatio } = ui
    localPrefs.save({
      v: 1,
      // The theme follows the system until the writer picks one.
      settings: this.themeExplicit ? { theme, ...rest } : rest,
      ui: { sidebarOpen, inspectorOpen, inspectorTab, focusMode, sidebarWidth, inspectorWidth, splitRatio, mode: this.state.mode },
    })
  }

  protected currentWorkspace(): ProjectWorkspace {
    return {
      activeSegmentId: this.state.activeId,
      mode: this.state.mode,
      reading: readingProgress.snapshot(),
      editing: editorPositions.snapshot(),
    }
  }

  protected currentProjectRecord(doc: MarkdownDocument, updatedAt: number): ProjectRecord {
    const project = this.projectRecord!
    return {
      ...project,
      updatedAt,
      wordCount: totalWordsOf(doc),
      ...unitSummary(doc),
      unsynced: this.binding !== null && isModified(doc),
      workspace: this.currentWorkspace(),
    }
  }

  protected deltaFor(doc: MarkdownDocument, project: ProjectRecord, seq: number, now: number): VaultDelta {
    const { changed, removedIds } = diffSegments(this.persistedDoc, doc)
    return {
      project,
      expectedSeq: this.seq,
      manuscript: { ...manuscriptRecord(project.id, doc, seq, now), writerId: this.writerId },
      notes: [...this.dirtyNotes].map(id => ({ id, record: this.state.notes.find(n => n.id === id) ?? null })),
      recovery: { projectId: project.id, dirty: project.unsynced || this.binding === null, lastAutosaveAt: now, recoveredAt: this.recoveryRecord?.recoveredAt ?? null, sessionOpen: true },
      putSegments: changed.map((s) => segmentRecord(project.id, s)),
      deleteSegmentIds: [...removedIds, ...this.orphanIds],
    }
  }

  /**
   * Write everything that is not in the vault yet, now. Resolves to true when
   * the vault holds the current state. Safe to call at any time, from anywhere.
   */
  flushLocal(): Promise<boolean> {
    clearTimeout(this.autosaveTimer)
    clearTimeout(this.workspaceTimer)
    clearTimeout(this.noteTimer)
    this.autosaveDeadline = null
    this.flush()
    const run = this.writeChain.then(() => this.persist())
    this.writeChain = run.catch(() => undefined)
    return run
  }

  protected async persist(): Promise<boolean> {
    const project = this.projectRecord
    const doc = this.state.doc
    if (!project || !doc) return true
    const now = Date.now()
    const readAt = ++this.tick
    const docChanged = doc !== this.persistedDoc
    const next = this.currentProjectRecord(doc, docChanged ? now : project.updatedAt)
    try {
      // Notes go out alongside the manuscript; either failing is a failed local save.
      if (docChanged || this.dirtyNotes.size) {
        const delta = this.deltaFor(doc, next, this.seq + 1, now)
        await this.vault.commit(delta)
        if (this.projectRecord?.id !== project.id) return true
        for (const { id, record } of delta.notes ?? []) {
          if ((this.state.notes.find(n => n.id === id) ?? null) === record) this.dirtyNotes.delete(id)
        }
        this.persistedDoc = doc
        this.seq += 1
        this.orphanIds = []
        this.recoveryRecord = delta.recovery
      } else {
        await this.vault.putProject(next, this.seq)
        if (this.projectRecord?.id !== project.id) return true
      }
      this.projectRecord = { ...next, title: this.projectRecord.title }
      // The journal is spent once the vault holds text at least as new as it.
      if (this.state.doc === this.persistedDoc || readAt > this.tailTick) tailJournal.clear(project.id, this.writerId)
      clearTimeout(this.retryTimer)
      this.failureAnnounced = false
      // Typing may have continued while the write was in flight.
      const pending = this.unstored() || this.typingAhead
      if (docChanged || this.state.local.error || this.state.local.pending !== pending)
        this.set({ local: { pending, error: null, lastSavedAt: docChanged ? now : this.state.local.lastSavedAt } })
      if (this.dirtyNotes.size) this.scheduleNoteSave()
      return true
    } catch (err) {
      if (this.projectRecord?.id === project.id) this.localFailed(err)
      return false
    }
  }

  /** The vault refused a write: say so, keep saying so, and keep trying. */
  protected localFailed(err: unknown) {
    const error = toVaultError(err)
    this.set({ local: { ...this.state.local, pending: this.unstored(), error: { title: error.title, message: error.message } } })
    if (!this.failureAnnounced) {
      this.failureAnnounced = true
      toast(() => ({
        kind: 'error',
        message: error.title,
        detail: error.message,
        action: error.code === 'conflict' ? { label: getLocale() === 'id' ? 'Ekspor cadangan proyek' : 'Export project backup', run: () => void this.exportBackup() } : { label: this.binding?.handle ? uiText("saveToFile") : uiText("downloadACopy"), run: () => void (this.binding?.handle ? this.save() : this.saveAs({ download: true })) },
      }))
    }
    clearTimeout(this.retryTimer)
    if (error.code === 'conflict') return
    this.retryTimer = setTimeout(() => void this.flushLocal(), 15_000)
  }

  /** Ask for storage that the browser will not evict under pressure — once there is something to protect. */
  protected async askForPersistence() {
    if (this.persistenceAsked || !this.state.vault.durable || this.state.vault.persistence === 'granted') return
    this.persistenceAsked = true
    const persistence = await requestPersistence()
    this.set({ vault: { ...this.state.vault, persistence } })
  }

  /** "Ask the browser to protect it" — an explicit request from the Storage dialog. */
  async requestStorageProtection(): Promise<void> {
    const persistence = await requestPersistence()
    this.set({ vault: { ...this.state.vault, persistence } })
    toast(
      persistence === 'granted'
        ? { kind: 'success', message: uiText("localStorageIsNowProtected"), detail: uiText("theBrowserWillNotClearItToFree") }
        : { message: uiText("theBrowserDidNotGrantProtection"), detail: uiText("everythingWorksTheSameKeepAMarkdownFile") },
    )
  }

  // ─── Snapshots (revision history) ───────────────────────────────────────

  protected async loadRevisions(): Promise<void> {
    const id = this.projectRecord?.id
    if (!id) return
    try {
      const revisions = await this.vault.listRevisions(id)
      if (this.projectRecord?.id === id) this.set({ revisions })
    } catch {
      if (this.projectRecord?.id === id) this.set({ revisions: [] })
    }
  }

  protected snapshotIfDue() {
    const doc = this.state.doc
    if (!doc || !this.projectRecord || doc === this.lastSnapshotDoc) return
    if (Date.now() - this.lastSnapshotAt < SNAPSHOT_INTERVAL) return
    void this.snapshot('autosave', () => uiText("autosave"))
  }

  /**
   * Keep the manuscript as it is right now in revision history.
   *
   * The text is captured synchronously, so calling this immediately before a
   * destructive change records the state *before* it. Identical text is never
   * stored twice: a checkpoint that matches the newest snapshot only renames it.
   */
  snapshot(reason: RevisionReason, inputLabel: string | (() => string), options: { text?: string; coalesceMs?: number } = {}): Promise<RevisionMeta | null> {
    const labels = typeof inputLabel === 'function' ? captureLocales(inputLabel) : undefined
    const label = labels ? labels[getLocale()] : inputLabel as string
    const project = this.projectRecord
    if (!project) return Promise.resolve(null)
    const now = Date.now()
    if (options.coalesceMs && now - this.lastReorderSnapshotAt < options.coalesceMs) return Promise.resolve(null)
    if (options.coalesceMs) this.lastReorderSnapshotAt = now
    let text = options.text
    let wordCount: number
    let unitCount: number
    if (text === undefined) {
      this.flush()
      const doc = this.state.doc
      if (!doc) return Promise.resolve(null)
      text = serializeDocument(doc)
      wordCount = totalWordsOf(doc)
      unitCount = unitSummary(doc).unitCount
      this.lastSnapshotDoc = doc
      this.lastSnapshotAt = now
    } else {
      const parsed = parseMarkdown(text)
      wordCount = totalWordsOf(parsed)
      unitCount = unitSummary(parsed).unitCount
    }
    const body = text
    const sum = checksum(body)
    const run = this.snapshotChain.then(async (): Promise<RevisionMeta | null> => {
      await this.revisionsReady
      if (this.projectRecord?.id !== project.id) return null
      const existing = this.state.revisions ?? []
      const newest = existing[0]
      let id = newId('rev')
      if (newest?.checksum === sum) {
        // Same text as the newest snapshot: nothing new to keep. A named
        // checkpoint still gets its name — on that same snapshot.
        if (isAutomaticReason(reason)) return newest
        id = newest.id
      }
      const revision: RevisionRecord = { id, projectId: project.id, createdAt: now, reason, label, ...(labels ? { labels } : {}), checksum: sum, wordCount, unitCount, size: body.length, markdown: body }
      try {
        await this.vault.addRevision(revision)
      } catch (err) {
        if (this.projectRecord?.id === project.id) this.localFailed(err)
        return null
      }
      const { markdown: _markdown, ...meta } = revision
      const merged = [meta, ...existing.filter((r) => r.id !== id)].sort((a, b) => b.createdAt - a.createdAt)
      const protect = new Set(this.binding?.lastKnownHash ? [this.binding.lastKnownHash] : [])
      const prune = new Set(revisionsToPrune(merged, now, protect))
      if (prune.size) void this.vault.deleteRevisions([...prune]).catch(() => undefined)
      if (this.projectRecord?.id === project.id) this.set({ revisions: merged.filter((r) => !prune.has(r.id)) })
      return meta
    })
    this.snapshotChain = run.catch(() => undefined)
    return run
  }

  /**
   * A snapshot taken before the working copy is about to be replaced. Storing
   * it takes a moment; anything typed in that moment is snapshotted too, so the
   * text that gets replaced is always exactly a text that was kept.
   */
  protected async guard(reason: RevisionReason, label: string | (() => string)): Promise<RevisionMeta | null> {
    let meta: RevisionMeta | null = null
    for (let i = 0; i < 4; i++) {
      meta = await this.snapshot(reason, label)
      this.flush()
      if (this.state.doc === this.lastSnapshotDoc) return meta
    }
    return null
  }

  /** A snapshot that must precede a replacement could not be stored: the replacement does not happen. */
  protected notKept(): false {
    toast(() => ({
      kind: 'error',
      message: uiText("nothingWasReplaced"),
      detail: uiText("theCurrentVersionCouldNotBeStoredIn"),
    }))
    return false
  }

  /** "Snapshot now" — a checkpoint the writer asked for. */
  async snapshotNow(): Promise<void> {
    const before = this.state.revisions?.[0]
    const meta = await this.snapshot('manual', () => uiText("manualSnapshot"))
    if (meta && meta.id === before?.id && meta.createdAt === before.createdAt) toast(() => (uiText("nothingHasChangedSinceTheLastSnapshot")))
    else if (meta) toast(() => ({ kind: 'success', message: uiText("snapshotSaved"), detail: uiText("words", stamp(meta.createdAt), formatNumber(meta.wordCount)) }))
  }

  readRevision(id: string): Promise<RevisionRecord | null> {
    return this.vault.readRevision(id).catch(() => null)
  }

  /** The manuscript as it would be written to a file right now. */
  currentMarkdown(): string {
    this.flush()
    return this.state.doc ? serializeDocument(this.state.doc) : ''
  }

  /** Bring back an earlier version. The current one is kept as a snapshot first, so this can be undone. */
  async restoreRevision(id: string): Promise<boolean> {
    const revision = await this.readRevision(id)
    if (!revision || !this.state.doc) {
      toast(() => ({ kind: 'error', message: uiText("thatSnapshotIsNoLongerAvailable") }))
      return false
    }
    const guard = await this.guard('before-restore', () => uiText("beforeRestoring", stamp(revision.createdAt)))
    if (!this.state.doc) return false
    if (!guard) return this.notKept()
    this.replaceDocument(revision.markdown)
    if (this.state.ui.dialog === 'history') this.setUi({ dialog: null })
    toast(() => ({
      kind: 'success',
      message: uiText("restoredTheVersionFrom", stamp(revision.createdAt)),
      detail: uiText("theVersionYouHadIsKeptInRevision"),
      action: guard ? { label: uiText("undo"), run: () => void this.restoreRevision(guard.id) } : undefined,
      duration: 10000,
    }))
    return true
  }

  downloadRevision(revision: RevisionRecord): void {
    const base = titleFromFileName(this.state.doc?.meta.fileName ?? uiText("manuscript"))
    const d = new Date(revision.createdAt)
    const tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
    try {
      downloadMarkdown(`${base} (${tag}).md`, revision.markdown)
      toast(() => ({ kind: 'success', message: uiText("copyDownloaded"), detail: uiText("lookInYourBrowserSDownloadsFolder") }))
    } catch (err) {
      reportError(uiText("theDownloadCouldNotBeStarted"), err)
    }
  }

  /**
   * Swap in different manuscript text (a restored snapshot, the external
   * file). The result is "synced" only if it is exactly the text last synced.
   */
  protected replaceDocument(text: string, baseline: 'compare' | 'synced' = 'compare') {
    const prev = this.state.doc
    if (!prev) return
    this.flush()
    const fresh = parseMarkdown(text, { fileName: prev.meta.fileName, byteSize: prev.meta.byteSize })
    const synced = baseline === 'synced' || (this.binding !== null && checksum(text) === this.binding.lastKnownHash)
    const doc: MarkdownDocument = synced ? fresh : { ...fresh, savedOrder: [] }
    const index = Math.max(0, prev.segments.findIndex((s) => s.id === this.state.activeId))
    const wanted = doc.segments[Math.min(index, doc.segments.length - 1)]
    const active = wanted && (wanted.kind !== 'preamble' || wanted.raw.trim()) ? wanted : (listedSegments(doc)[0] ?? doc.segments[0])
    readingProgress.forgetAll()
    editorPositions.forgetAll()
    this.setDoc(doc, { docKey: this.state.docKey + 1, history: EMPTY_HISTORY, activeId: active?.id ?? null, reveal: null, replace: null })
  }

  // ─── Notes (the writer's own, never inside the Markdown) ────────────────

  ensureNotes(): Promise<void> {
    if (this.state.notesStatus === 'idle' || this.state.notesStatus === 'error') this.notesReady = this.loadNotes()
    return this.notesReady
  }
  protected notesReady: Promise<void> = Promise.resolve()
  protected async loadNotes(): Promise<void> {
    const id = this.projectRecord?.id
    if (!id) return
    this.set({notesStatus: 'loading'})
    try {
      const notes = await this.vault.listNotes(id)
      if (this.projectRecord?.id === id) {
        const merged = new Map(notes.map(n => [n.id, n]))
        for (const key of this.dirtyNotes) merged.delete(key)
        for (const n of this.state.notes) merged.set(n.id, n)
        this.set({ notes: [...merged.values()], notesStatus: 'ready' })
      }
    } catch {
      if (this.projectRecord?.id === id) this.set({notesStatus: 'error'})
    }
  }

  protected scheduleNoteSave() {
    clearTimeout(this.noteTimer)
    this.noteTimer = setTimeout(() => void this.flushLocal(), NOTE_DELAY)
  }

  /** A note changed in memory: the status says so until the vault has it. */
  protected noteChanged(id: string, now = false) {
    this.dirtyNotes.add(id)
    this.set({})
    if (now) void this.flushLocal()
    else this.scheduleNoteSave()
  }

  addNote(category: NoteCategory, init: Partial<Pick<NoteRecord, 'title' | 'body' | 'chapter'>> = {}): NoteRecord | null {
    const project = this.projectRecord
    if (!project) return null
    const now = Date.now()
    const note: NoteRecord = { id: newId('note'), projectId: project.id, category, title: '', body: '', done: false, chapter: null, createdAt: now, updatedAt: now, ...init }
    this.set({ notes: [...this.state.notes, note] })
    this.noteChanged(note.id, true)
    return note
  }

  updateNote(id: string, patch: Partial<Pick<NoteRecord, 'title' | 'body' | 'done' | 'category' | 'chapter' | 'links'>>) {
    const now = Date.now()
    this.set({ notes: this.state.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: now } : n)) })
    this.noteChanged(id)
  }

  deleteNote(id: string) {
    const note = this.state.notes.find((n) => n.id === id)
    if (!note) return
    this.set({ notes: this.state.notes.filter((n) => n.id !== id) })
    this.noteChanged(id, true)
    toast(() => ({
      message: uiText("noteDeleted"),
      action: {
        label: uiText("undo"),
        run: () => {
          if (this.projectRecord?.id !== note.projectId || this.state.notes.some((n) => n.id === note.id)) return
          this.set({ notes: [...this.state.notes, note].sort((a, b) => a.createdAt - b.createdAt) })
          this.noteChanged(note.id, true)
        },
      },
    }))
  }
}
