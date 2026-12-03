import { uiText } from '../i18n/messages/workspace-fileStore'
import { stamp } from '../app/time'
import { choose, compare, reportError, toast, type ChoiceAction } from '../components/feedback'
import { isModified, markSavedAs, parseMarkdown, renameFile, serializeDocument, type MarkdownDocument } from '../document'
import { canPickSaveLocation } from '../file/capabilities'
import { FileError, isCancelled } from '../file/errors'
import { pickFile, readPickedFile, type OpenedFile, type PickedFile, type ReadOptions } from '../file/open'
import {
  diskModifiedAt,
  downloadMarkdown,
  ensureMarkdownName,
  permissionState,
  pickSaveLocation,
  readHandle,
  requestPermission,
  writeToHandle,
  type DiskFile,
} from '../file/save'
import { formatNumber } from '../stats/textStats'
import { isBackupFileName } from '../vault/backup'
import { checksum } from '../vault/hash'
import type { BindingRecord, ProjectSummary } from '../vault/types'
import { LibraryStore, nextFrame, type OpenOptions } from './libraryStore'
import { titleFromFileName } from './status'

const EXTERNAL_CHECK_GAP = 4000

interface FileVersion extends DiskFile {
  hash: string
  /** Whether we know this file is the project's file, or only that it has the same name. */
  identity: 'certain' | 'by-name'
  /** Why the comparison is happening; it decides the wording and which answer proceeds. */
  context: 'open' | 'save' | 'watch'
  opened?: OpenedFile
}

type Reconciled = 'identical' | 'kept-local' | 'loaded-external' | 'saved-copy' | 'separate' | 'cancelled'

/**
 * LAYER 3 of the workspace store — the Markdown file outside the vault.
 *
 * Opening a file (and deciding which library project it belongs to), Save and
 * Save As, noticing that another program changed the file, and settling the
 * difference between the working copy and the file without ever overwriting
 * either side silently.
 */
export abstract class FileStore extends LibraryStore {
  // ─── Open ───────────────────────────────────────────────────────────────

  /** Show the file picker, then open what was chosen. */
  async openWithPicker() {
    try {
      // The question (if any) comes first, while the user's click still counts
      // as the gesture that allows the picker to open.
      if (!(await this.resolveUnsaved('Open'))) return
      const picked = await pickFile()
      if (picked) await this.openPicked(picked, { skipUnsavedCheck: true })
    } catch (err) {
      if (!isCancelled(err)) reportError(uiText("theFileCouldNotBeOpened"), err)
    }
  }

  /** Open a file that was dropped, picked or handed over by the OS. */
  async openPicked(
    picked: PickedFile,
    options: OpenOptions = {},
  ): Promise<boolean> {
    await this.booting
    if (isBackupFileName(picked.file.name)) return this.importBackup(picked.file)
    if (!options.skipUnsavedCheck && !(await this.resolveUnsaved('Open'))) return false
    this.set({ opening: picked.file.name })
    try {
      await nextFrame() // let the "Opening…" state paint before a large file is parsed
      const opened = await readPickedFile(picked, options)
      const identified = await this.projectFor(opened)
      const match = options.intoProject ? { id: options.intoProject, certain: identified?.id === options.intoProject && identified.certain } : identified
      const ok = match ? await this.openIntoProject(match.id, match.certain, opened, options.prefer) : await this.openAsNewProject(opened)
      this.set({ opening: null })
      if (!ok) return false
      if (opened.text.replace(/^\uFEFF/, '').trim() === '') toast(() => ({ message: uiText("thisFileIsEmpty"), detail: uiText("switchToEditAndStartWriting") }))
      if (opened.encoding !== 'utf-8') toast(() => ({ message: uiText("openedAsWindows1252"), detail: uiText("savingWillWriteTheFileAsUtf8"), duration: 9000 }))
      if (opened.replacementChars > 0)
        toast(() => ({
          kind: 'error',
          message: uiText("thisFileAlreadyContainsDamagedCharacter", formatNumber(opened.replacementChars), opened.replacementChars === 1 ? '' : 's'),
          detail: uiText("theyWereInTheFileBeforeItWas"),
        }))
      return true
    } catch (err) {
      this.set({ opening: null })
      return this.recoverOpen(picked, options, err)
    }
  }

  /**
   * Which library project is this file? The same file on disk when the browser
   * can tell (file handles); otherwise the most recent project linked to a
   * file of the same name.
   */
  protected async projectFor(opened: OpenedFile): Promise<{ id: string; certain: boolean } | null> {
    const library = await this.vault.listProjects().catch(() => [] as ProjectSummary[])
    // The open project's live handle may be newer than what the vault could store.
    const candidates = library.map((p) => (p.project.id === this.projectRecord?.id ? { ...p, binding: this.binding } : p)).filter((p) => p.binding)
    if (opened.handle) {
      for (const { project, binding } of candidates) {
        try {
          if (binding!.handle && (binding!.handle === opened.handle || (await binding!.handle.isSameEntry(opened.handle)))) return { id: project.id, certain: true }
        } catch {
          /* a stale handle cannot vouch for anything */
        }
      }
    }
    // Name alone identifies a file only when at least one side has no handle to compare.
    const byName = candidates.find((p) => p.binding!.fileName === opened.name && !(opened.handle && p.binding!.handle))
    return byName ? { id: byName.project.id, certain: false } : null
  }

  protected async openAsNewProject(opened: OpenedFile): Promise<boolean> {
    const doc = parseMarkdown(opened.text, { fileName: opened.name, byteSize: opened.byteSize })
    const now = Date.now()
    const created = await this.createProject({
      title: titleFromFileName(opened.name),
      doc,
      binding: {
        kind: opened.handle ? 'handle' : 'download',
        fileName: opened.name,
        handle: opened.handle,
        lastKnownModified: opened.lastModified,
        lastKnownHash: checksum(opened.text),
        lastSyncedAt: now,
        lastSyncAction: 'opened',
      },
      firstSnapshot: { reason: 'opened', label: uiText("openedFromFile") },
    })
    if (!created) return false
    for (const notice of doc.meta.notices) toast(() => ({ message: notice, duration: 11000 }))
    return true
  }

  /** The file belongs to a project already in the library: open that project, then settle any difference. */
  protected async openIntoProject(id: string, certain: boolean, opened: OpenedFile, prefer?: 'external'): Promise<boolean> {
    if (!certain) {
      const answer = await choose(() => ({
        title: uiText("anotherFileHasThisName"),
        body: uiText("matchesAProjectByNameOnlyChooseWhich", opened.name),
        actions: [
          { id: 'cancel', label: uiText("cancel") },
          { id: 'update', label: uiText("updateThisProject") },
          { id: 'new', label: uiText("openAsSeparateManuscript"), kind: 'primary', autoFocus: true },
        ],
      }))
      if (answer === 'new') return this.openAsNewProject(opened)
      if (answer !== 'update') return false
    }
    // The file is in hand already; it is compared right below, not by the usual background check.
    if (!(await this.openProject(id, { skipExternalCheck: true }))) return false
    if (!this.binding) return true
    const oldBinding = this.binding
    const oldStatus = this.state.external
    if (!certain && !opened.handle && this.binding.handle) {
      this.binding = { ...this.binding, handle: null, kind: 'download' }
      this.setExternal({ linked: false, kind: 'download' })
    }
    if (opened.handle && this.binding.handle !== opened.handle) {
      // A fresh handle from the picker carries the permission the stored one may have lost.
      this.binding = { ...this.binding, kind: 'handle', handle: opened.handle }
      this.setExternal({ kind: 'handle', linked: true, needsPermission: false })
    }
    const outcome = await this.reconcile({
      text: opened.text,
      lastModified: opened.lastModified,
      hash: checksum(opened.text),
      identity: certain ? 'certain' : 'by-name',
      context: 'open',
      opened,
    }, prefer)
    if (outcome === 'cancelled' || outcome === 'separate') {
      if (this.projectRecord?.id === id) {
        this.binding = oldBinding
        this.setExternal({ linked: oldStatus.linked, kind: oldStatus.kind, needsPermission: oldStatus.needsPermission })
      }
      return outcome === 'separate'
    }
    if (this.binding !== oldBinding && this.projectRecord?.id === id) await this.vault.putBinding(id, this.binding)
    return true
  }

  /** Explain why a file could not be opened and offer the recovery that fits. */
  protected async recoverOpen(picked: PickedFile, options: ReadOptions, err: unknown): Promise<boolean> {
    if (isCancelled(err)) return false
    const error = err instanceof FileError ? err : new FileError('unreadable', uiText("theFileCouldNotBeOpened"), err instanceof Error ? err.message : uiText("unknownError"))
    const keep = this.state.doc ? uiText("theManuscriptYouHaveOpenIsUnchanged") : ''
    if (error.code === 'unsupported-type') {
      const answer = await choose(() => ({
        title: error.title,
        body: uiText("ifItIsPlainTextYouCanOpen", error.message, keep),
        actions: [
          { id: 'cancel', label: uiText("cancel") },
          { id: 'open', label: uiText("openAsText"), kind: 'primary', autoFocus: true },
        ],
      }))
      return answer === 'open' ? this.openPicked(picked, { ...options, anyExtension: true, skipUnsavedCheck: true }) : false
    }
    if (error.code === 'encoding' && options.encoding !== 'windows-1252' && error.canRetryLegacy) {
      const answer = await choose(() => ({
        title: error.title,
        body: `${error.message}${keep}`,
        actions: [
          { id: 'cancel', label: uiText("cancel"), autoFocus: true },
          { id: 'legacy', label: uiText("openAsWindows1252"), kind: 'primary' },
        ],
      }))
      return answer === 'legacy' ? this.openPicked(picked, { ...options, encoding: 'windows-1252', skipUnsavedCheck: true }) : false
    }
    await choose(() => ({
      title: error.title,
      body: `${error.message}${keep}`,
      actions: [{ id: 'ok', label: uiText("ok"), kind: 'primary', autoFocus: true }],
    }))
    return false
  }

  /**
   * With a working vault there is nothing to ask before replacing the open
   * manuscript: it stays in the library, complete. The question only exists
   * for the fallback mode, where leaving really would discard work.
   */
  protected async resolveUnsaved(verb: 'Open' | 'Close' | 'Continue'): Promise<boolean> {
    this.discardOnLeave = null
    // Storage that failed a moment ago may be working again: try before asking anything.
    if (this.state.local.error) await this.flushLocal()
    if (!this.wouldLoseWorkOnExit()) return true
    const { doc, vault, notes, project } = this.state
    const sameDraft = () => this.state.project?.id === project?.id && this.state.doc === doc && this.state.notes === notes
    const allowDiscard = () => {
      this.flush()
      if (!sameDraft()) return false
      this.discardOnLeave = sameDraft
      return true
    }
    const direct = !!this.binding?.handle || canPickSaveLocation()
    const actionName = () => uiText(({ Open: "verbOpen", Close: "verbClose", Continue: "verbContinue" } as const)[verb])
    const why = () => vault.durable ? uiText("theLastAttemptToStoreThemOnThis") : uiText("thisBrowserIsNotStoringWorkOnThis")
    if (!this.textAtRisk()) {
      // The text is safe (in its file or in the vault); the notes are not, and no Markdown file can hold them.
      const answer = await choose(() => ({
        title: uiText("notesAreNotStoredOnThisDevice"),
        icon: 'alert',
        body: uiText("theNotesForExistOnlyInThisWindow", this.state.project?.title ?? doc!.meta.fileName, why(), actionName().toLowerCase()),
        actions: [
          { id: 'discard', label: uiText("discardNotesAnd", actionName()), kind: 'danger-quiet' },
          { id: 'cancel', label: uiText("cancel") },
          { id: 'backup', label: uiText("downloadBackupAnd", actionName()), kind: 'primary', autoFocus: true },
        ],
      }))
      if (answer === 'discard') return allowDiscard()
      if (answer === 'backup') return await this.exportBackup() && allowDiscard()
      return false
    }
    const answer = await choose(() => ({
      title: uiText("unsavedChanges"),
      icon: 'alert',
      body: uiText("hasChangesThatExistOnlyInThisWindow", doc!.meta.fileName, why(), actionName().toLowerCase()),
      actions: this.notesAtRisk() ? [
        { id: 'discard', label: uiText("discardAnd", actionName()), kind: 'danger-quiet' },
        { id: 'cancel', label: uiText("cancel") },
        { id: 'backup', label: uiText("downloadBackupAnd", actionName()), kind: 'primary', autoFocus: true },
      ] : direct
        ? [
            { id: 'discard', label: uiText("discardAnd", actionName()), kind: 'danger-quiet' },
            { id: 'cancel', label: uiText("cancel") },
            { id: 'export', label: uiText("exportAnd", actionName()) },
            { id: 'save', label: uiText("saveAnd", actionName()), kind: 'primary', autoFocus: true },
          ]
        : [
            { id: 'discard', label: uiText("discardAnd", actionName()), kind: 'danger-quiet' },
            { id: 'cancel', label: uiText("cancel") },
            { id: 'export', label: uiText("downloadAnd", actionName()), kind: 'primary', autoFocus: true },
          ],
    }))
    // Once the text is in a file, or the writer has said to let it go, leaving is allowed even if the vault still refuses it.
    if (answer === 'discard') return allowDiscard()
    if (answer === 'backup') return await this.exportBackup() && allowDiscard()
    if (answer === 'save' || answer === 'export') {
      const saved = answer === 'save' ? await this.save() : await this.saveAs({ download: !direct })
      if (!saved || this.wouldLoseWorkOnExit()) return false
      this.discardOnLeave = () => !this.wouldLoseWorkOnExit()
      return true
    }
    return false
  }

  // ─── External file: save ────────────────────────────────────────────────

  protected failSave(err: unknown) {
    if (isCancelled(err)) return void this.setExternal({ saving: false })
    const error = err instanceof FileError ? err : new FileError('write-failed', uiText("savingFailed"), err instanceof Error ? err.message : uiText("unknownError"))
    this.setExternal({ saving: false, error: { title: error.title, message: error.message } })
    toast(() => ({
      kind: 'error',
      message: error.title,
      detail: uiText("theWorkingCopyIs", error.message, this.state.vault.durable && !this.state.local.error ? uiText("safeOnThisDevice") : uiText("stillOpenInThisWindow")),
      action: { label: uiText("saveAs"), run: () => void this.saveAs() },
    }))
  }

  /** The file now holds `text`: adopt it as the synced baseline. */
  protected adoptFile(written: MarkdownDocument, text: string, link: Pick<BindingRecord, 'kind' | 'handle' | 'fileName' | 'lastKnownModified' | 'lastSyncAction'>) {
    const project = this.projectRecord
    const current = this.state.doc
    if (!project || !current) return
    const now = Date.now()
    this.binding = { projectId: project.id, ...link, lastKnownHash: checksum(text), lastSyncedAt: now }
    void this.vault.putBinding(project.id, this.binding).catch((err: unknown) => this.localFailed(err))
    let doc = markSavedAs(current, written)
    if (link.fileName !== doc.meta.fileName) {
      doc = renameFile(doc, link.fileName)
      // The project is named after its file unless the writer chose another name.
      if (project.title === titleFromFileName(current.meta.fileName)) {
        this.projectRecord = { ...project, title: titleFromFileName(link.fileName) }
        this.set({ project: { ...this.state.project!, title: this.projectRecord.title } })
      }
    }
    this.outsideChangeAnnounced = false
    this.setDoc(doc, {
      external: { kind: link.kind, saving: false, error: null, lastSyncedAt: now, lastSyncAction: link.lastSyncAction, linked: !!link.handle, needsPermission: false, changedOutside: false },
    })
  }

  /**
   * Save = bring the external Markdown file up to date. (The working copy is
   * already safe locally; this is about the file.) Writes in place when the
   * browser granted a handle; otherwise asks where, or downloads a copy.
   */
  private writerActive = false

  async save(): Promise<boolean> {
    if (this.writerActive) return false
    this.writerActive = true
    try { return await this.saveLinked() }
    finally { this.writerActive = false }
  }

  private async saveLinked(): Promise<boolean> {
    this.flush()
    const { doc } = this.state
    const project = this.projectRecord
    if (!doc || !project || this.state.external.saving) return false
    const handle = this.binding?.handle
    if (!handle) return this.saveCopy()
    // A file is only ever written with the manuscript it belongs to: if another
    // one was opened while the browser was asking or reading, nothing is written.
    const still = () => this.projectRecord?.id === project.id && this.binding?.handle === handle

    this.setExternal({ saving: true, error: null })
    try {
      // First, with the user's key press still fresh: permission.
      if (!(await requestPermission(handle)))
        throw new FileError('permission-denied', uiText("permissionToSaveWasNotGranted"), uiText("theBrowserWasNotAllowedToWriteTo"))
      if (!still()) return false
      this.setExternal({ needsPermission: false, linked: true })
      // Then: is the file still what it was at the last sync?
      const disk = await readHandle(handle)
      if (!still()) return false
      if (checksum(disk.text) !== this.binding?.lastKnownHash) {
        this.setExternal({ saving: false, changedOutside: true })
        const outcome = await this.reconcile({ ...disk, hash: checksum(disk.text), identity: 'certain', context: 'save' })
        if (outcome !== 'kept-local' || !still()) return outcome === 'saved-copy' || outcome === 'identical'
        this.setExternal({ saving: true, error: null })
      }
      this.flush()
      const written = this.state.doc ?? doc
      const text = serializeDocument(written)
      const stampOnDisk = await this.writeChecked(handle, text, disk, still)
      if (!still()) return true
      this.adoptFile(written, text, { kind: 'handle', handle, fileName: handle.name, lastKnownModified: stampOnDisk, lastSyncAction: 'written' })
      void this.snapshot('file-saved', () => uiText("fileSaved"), { text })
      return true
    } catch (err) {
      if (this.projectRecord?.id === project.id) this.failSave(err)
      return false
    }
  }

  private async writeChecked(handle: FileSystemFileHandle, text: string, disk: DiskFile, still: () => boolean) {
    const verify = async () => {
      if (!still()) throw new FileError('cancelled', uiText("cancelled"), uiText("cancelled2"))
      const current = await readHandle(handle)
      if (!still()) throw new FileError('cancelled', uiText("cancelled"), uiText("cancelled2"))
      if (current.text !== disk.text) throw new FileError('write-failed', uiText("fileChangedAgain"), uiText("theFileChangedDuringSaveReviewItAnd"))
    }
    return writeToHandle(handle, text, verify)
  }

  /** Save As / Export: choose a location (Chromium) or download a fresh copy. */
  async saveAs(options: { download?: boolean } = {}): Promise<boolean> {
    if (this.writerActive) return false
    this.writerActive = true
    try { return await this.saveCopy(options) }
    finally { this.writerActive = false }
  }

  private async saveCopy(options: { download?: boolean } = {}): Promise<boolean> {
    this.flush()
    const { doc } = this.state
    const project = this.projectRecord
    if (!doc || !project || this.state.external.saving) return false
    const name = ensureMarkdownName(doc.meta.fileName)
    const text = serializeDocument(doc)
    const still = () => this.projectRecord?.id === project.id
    try {
      const handle = options.download ? null : await pickSaveLocation(name)
      // The text was taken before the picker opened; it is written only for the manuscript it came from.
      if (!still()) return false
      if (handle) {
        this.setExternal({ saving: true, error: null })
        const disk = await readHandle(handle)
        if (!still()) return false
        if (disk.text && disk.text !== text) {
          const replace = await choose(() => ({
            title: uiText("replaceTheExistingFile"),
            body: uiText("alreadyContainsTextACopyOfItsContents", handle.name),
            actions: [{ id: 'cancel', label: uiText("cancel"), autoFocus: true }, { id: 'replace', label: uiText("replaceFile") }],
          }))
          if (replace !== 'replace' || !still() || !this.state.vault.durable || !(await this.snapshot('external-version', () => uiText("externalFileVersion"), { text: disk.text }))) {
            if (still()) this.setExternal({ saving: false })
            return false
          }
        }
        const stampOnDisk = await this.writeChecked(handle, text, disk, still)
        if (!still()) return true
        this.adoptFile(doc, text, { kind: 'handle', handle, fileName: handle.name, lastKnownModified: stampOnDisk, lastSyncAction: 'written' })
        void this.snapshot('file-saved', () => uiText("fileSaved"), { text })
        toast(() => ({ kind: 'success', message: uiText("fileSynced", handle.name), detail: uiText("saveNowWritesToThisFile") }))
        return true
      }
      downloadMarkdown(name, text)
      // A download is a copy, not a link. It becomes the reference point only
      // when there is no linked file — and it is never called "synced".
      if (!this.binding?.handle) {
        this.adoptFile(doc, text, { kind: 'download', handle: null, fileName: name, lastKnownModified: null, lastSyncAction: 'downloaded' })
        void this.snapshot('copy-downloaded', () => uiText("copyDownloaded"), { text })
      }
      toast(() => ({
        kind: 'success',
        message: uiText("copyDownloaded2", name),
        detail: this.binding?.handle ? uiText("lookInYourBrowserSDownloadsFolderThe") : uiText("lookInYourBrowserSDownloadsFolderThis"),
      }))
      return true
    } catch (err) {
      if (still()) this.failSave(err)
      return false
    }
  }

  // ─── External file: changes from outside ────────────────────────────────

  /** Clicking "Permission required": ask the browser (or, without a stored handle, for the file itself), then look at it. */
  async requestFileAccess(): Promise<boolean> {
    const project = this.projectRecord
    if (!project || !this.binding) return false
    const handle = this.binding.handle
    if (!handle) {
      // The link is known but this browser could not keep the handle: pick the file once more.
      try {
        const picked = await pickFile()
        return picked ? this.openPicked(picked, { skipUnsavedCheck: true, intoProject: project.id }) : false
      } catch (err) {
        if (!isCancelled(err)) reportError(uiText("theFileCouldNotBeOpened"), err)
        return false
      }
    }
    const granted = await requestPermission(handle)
    this.setExternal({ needsPermission: !granted, linked: granted })
    if (!granted) toast(() => ({ message: uiText("permissionWasNotGranted"), detail: uiText("theWorkingCopyIsUnaffectedSaveAsCan") }))
    else await this.checkExternal(true)
    return granted
  }

  /**
   * Has the linked file been changed by another program? Checked when the
   * manuscript is opened and whenever the window comes back to the front.
   * A change is only ever reported — never acted on by itself.
   */
  async checkExternal(force = false): Promise<void> {
    const project = this.projectRecord
    const handle = this.binding?.handle
    if (!project || !handle || this.state.external.saving) return
    const now = Date.now()
    if (!force && now - this.lastExternalCheck < EXTERNAL_CHECK_GAP) return
    this.lastExternalCheck = now
    const current = () => this.projectRecord?.id === project.id && this.binding?.handle === handle
    if ((await permissionState(handle, 'read')) !== 'granted') {
      if (current() && !this.state.external.needsPermission) this.setExternal({ needsPermission: true, linked: false })
      return
    }
    if (!force && await diskModifiedAt(handle) === this.binding?.lastKnownModified) return
    const disk = await readHandle(handle).catch((err: FileError) => {
      if (current()) this.setExternal({ error: { title: err.title, message: err.message } })
      return null
    })
    // The project, or its file link, may have changed while the file was being read.
    if (!current() || !this.binding || !disk || this.state.external.saving) return
    if (this.state.external.needsPermission) this.setExternal({ needsPermission: false, linked: (await permissionState(handle)) === 'granted' })
    const hash = checksum(disk.text)
    if (hash === this.binding.lastKnownHash) {
      // Touched, not changed.
      this.binding = { ...this.binding, lastKnownModified: disk.lastModified }
      void this.vault.putBinding(project.id, this.binding).catch(() => undefined)
      if (this.state.external.changedOutside) this.setExternal({ changedOutside: false })
      return
    }
    if (!this.state.external.changedOutside) this.setExternal({ changedOutside: true })
    if (!this.outsideChangeAnnounced) {
      this.outsideChangeAnnounced = true
      const fileName = this.binding.fileName
      toast(() => ({
        message: uiText("changedOutsideNovelHelper", fileName),
        detail: uiText("nothingHasBeenOverwrittenReviewTheChangeTo"),
        action: { label: uiText("review"), run: () => void this.resolveExternalChange() },
        duration: 0,
      }))
    }
  }

  /** Clicking "File changed outside": read the file and settle it. */
  async resolveExternalChange(): Promise<void> {
    const handle = this.binding?.handle
    if (!handle) return
    if (!(await requestPermission(handle, 'read'))) return void this.setExternal({ needsPermission: true, linked: false })
    const projectId = this.projectRecord?.id
    const disk = await readHandle(handle).catch((err: unknown) => { this.failSave(err); return null })
    if (!disk || this.binding?.handle !== handle || this.projectRecord?.id !== projectId) return
    await this.reconcile({ ...disk, hash: checksum(disk.text), identity: 'certain', context: 'watch' })
  }

  /**
   * The working copy and a version of its file are both in hand. Decide what
   * the difference means and, where both sides have changed, let the writer
   * decide. No branch of this ever overwrites anything silently, and every
   * branch that replaces text snapshots the replaced text first.
   *
   *   A  only the working copy changed  → nothing to do (on open: confirm which to use)
   *   B  only the file changed          → take the file's version
   *   C  both changed                   → ask
   */
  protected async reconcile(file: FileVersion, prefer?: 'external'): Promise<Reconciled> {
    const project = this.projectRecord
    const doc = this.state.doc
    if (!project || !doc || !this.binding) return 'cancelled'
    this.flush()
    const local = serializeDocument(this.state.doc!)
    const localHash = checksum(local)
    const name = this.binding.fileName

    if (file.hash === localHash) {
      // Same text on both sides: simply synced.
      this.adoptFile(this.state.doc!, local, { kind: this.binding.kind, handle: this.binding.handle, fileName: name, lastKnownModified: file.lastModified, lastSyncAction: this.binding.kind === 'handle' ? 'written' : 'opened' })
      return 'identical'
    }
    const localChanged = isModified(this.state.doc!)
    const fileChanged = file.hash !== this.binding.lastKnownHash
    // Matched by name only, different from what we last saw, and no newer than
    // our last sync: this may well be an older copy, not a newer version.
    const maybeOlder = !localChanged && fileChanged && file.identity === 'by-name' && file.lastModified <= (this.binding.lastSyncedAt ?? 0)

    if (prefer === 'external' || (!localChanged && !maybeOlder)) {
      const loaded = await this.loadExternal(file, prefer === 'external' && localChanged ? uiText("recoveredVersionBeforeOpeningTheOriginalFile") : uiText("beforeLoadingTheExternalFile"))
      if (loaded && !prefer)
        toast(() => ({
          message: uiText("updatedFrom", name),
          detail: uiText("theFileHadChangedSinceTheLastSync"),
          action: { label: uiText("history"), run: () => this.setUi({ dialog: 'history' }) },
          duration: 8000,
        }))
      return loaded ? 'loaded-external' : 'cancelled'
    }

    if (!fileChanged && file.context !== 'open') {
      // State A away from an explicit open: the file is merely behind. Nothing to settle.
      if (this.state.external.changedOutside) this.setExternal({ changedOutside: false })
      return 'kept-local'
    }

    type Answer = 'keep' | 'load' | 'copy' | 'separate' | 'compare'
    const separate = file.identity === 'by-name' && !!file.opened
    const both = localChanged && fileChanged
    const actions: ChoiceAction<Answer>[] = [
      { id: 'load', label: uiText("loadExternal"), kind: 'danger-quiet' },
      separate ? { id: 'separate', label: uiText("openAsSeparateManuscript") } : { id: 'copy', label: uiText("saveLocalAsNewCopy") },
      { id: 'compare', label: uiText("compare") },
      { id: 'keep', label: uiText("keepLocal"), kind: 'primary', autoFocus: true },
    ]
    const edited = this.projectRecord?.updatedAt ? stamp(this.projectRecord.updatedAt) : 'earlier'
    const loadNote = uiText("loadExternalReplacesTheWorkingCopyWhichIs")
    const { title, body } = both
      ? {
          title: uiText("bothVersionsChanged"),
          body: [
            uiText("theLocalWorkingCopyAndTheExternalFile", name, edited),
            file.context === 'save'
              ? uiText("keepLocalWritesYourWorkingCopyToThe")
              : uiText("keepLocalLeavesTheFileAsItIs"),
            loadNote,
          ],
        }
      : maybeOlder
        ? {
            title: uiText("thisFileMayBeAnOlderCopy"),
            body: [
              uiText("lastModifiedDiffersFromTheLocalCopyWhich", name, stamp(file.lastModified), this.binding.lastSyncedAt ? stamp(this.binding.lastSyncedAt) : uiText("later")),
              uiText("keepLocalContinuesFromTheLocalCopy", loadNote),
            ],
          }
        : {
            title: uiText("theLocalCopyIsNewerThanThisFile"),
            body: [
              uiText("yourLocalWorkingCopyOfEditedHasChanges", name, edited),
              uiText("keepLocalContinuesFromTheWorkingCopyAnd", loadNote),
            ],
          }

    let answer: Answer | null
    for (;;) {
      answer = await choose<Answer>(() => ({ title, icon: 'alert', body: body.join('\n\n'), actions }))
      if (answer !== 'compare') break
      answer = await compare<Answer>(() => ({
        title: uiText("compare2", name),
        beforeLabel: uiText("externalFile"),
        afterLabel: uiText("localWorkingCopy"),
        before: file.text,
        after: local,
        actions: actions.filter((a) => a.id !== 'compare'),
      }))
      if (answer) break
    }
    if (this.projectRecord?.id !== project.id) return 'cancelled'

    switch (answer) {
      case 'keep': {
        if (both) {
          // The file's version must be retrievable before anything is allowed to replace it.
          if (!this.state.vault.durable || !(await this.snapshot('external-version', () => uiText("externalFileVersion"), { text: file.text }))) {
            toast(() => ({ kind: 'error', message: uiText("nothingWasOverwritten"), detail: uiText("theFileSVersionCouldNotBeStored") }))
            return 'cancelled'
          }
          this.binding = { ...this.binding!, lastKnownModified: file.lastModified, lastKnownHash: file.hash }
          void this.vault.putBinding(project.id, this.binding).catch(() => undefined)
          // The baseline moved: everything in the working copy now differs from the acknowledged file.
          if (this.state.doc) this.setDoc({ ...this.state.doc, savedOrder: [] })
        } else if (!maybeOlder && this.binding!.lastKnownModified !== file.lastModified) {
          this.binding = { ...this.binding!, lastKnownModified: file.lastModified }
          void this.vault.putBinding(project.id, this.binding).catch(() => undefined)
        }
        this.setExternal({ changedOutside: false })
        return 'kept-local'
      }
      case 'load':
        return (await this.loadExternal(file, uiText("beforeLoadingTheExternalFile"))) ? 'loaded-external' : 'cancelled'
      case 'copy':
        return (await (this.writerActive ? this.saveCopy() : this.saveAs())) ? 'saved-copy' : 'cancelled'
      case 'separate':
        return (await this.openAsNewProject(file.opened!)) ? 'separate' : 'cancelled'
      default:
        // Undecided: keep working locally; a changed file stays flagged until it is settled.
        if (both && !this.state.external.changedOutside) this.setExternal({ changedOutside: true })
        return 'cancelled'
    }
  }

  /** Replace the working copy with the file's text. The working copy is snapshotted first. */
  protected async loadExternal(file: FileVersion, guardLabel: string): Promise<boolean> {
    const project = this.projectRecord
    if (!project || !this.binding) return false
    this.flush()
    const guardedDoc = this.state.doc
    if (!(await this.guard('before-external-load', guardLabel)) || this.projectRecord?.id !== project.id) return this.notKept()
    this.flush()
    if (this.state.doc !== guardedDoc) return false
    this.binding = { ...this.binding, lastKnownModified: file.lastModified, lastKnownHash: file.hash, lastSyncedAt: Date.now(), lastSyncAction: 'opened' }
    void this.vault.putBinding(project.id, this.binding).catch(() => undefined)
    this.outsideChangeAnnounced = false
    this.replaceDocument(file.text, 'synced')
    this.setExternal({ changedOutside: false, error: null, lastSyncedAt: this.binding.lastSyncedAt, lastSyncAction: 'opened' })
    void this.snapshot('opened', () => uiText("loadedFromFile"))
    return true
  }
}
