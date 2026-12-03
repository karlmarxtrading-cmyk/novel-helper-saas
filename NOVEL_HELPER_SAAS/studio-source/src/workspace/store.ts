import { COMPACT_QUERY, MEDIUM_QUERY } from '../hooks/useMediaQuery'
import { uiText } from '../i18n/messages/workspace-store'
import { flushSync } from 'react-dom'
import { choose, toast } from '../components/feedback'
import {
  convertLineEndings,
  deleteSegment,
  duplicateSegment,
  EMPTY_HISTORY,
  findSegment,
  insertChapter,
  listedSegments,
  moveSegment,
  record,
  redo as redoStep,
  renameSegment,
  renumberChapters,
  reparseDocument,
  resegment,
  segmentLabel,
  structureIsStale,
  undo as undoStep,
  unitSegments,
  type Change,
  type Eol,
  type NewChapterOptions,
} from '../document'
import { editorPositions } from '../editor/positions'
import { readingProgress } from '../reader/progress'
import { applyReplacePlan, buildReplacePlan } from '../search/replace'
import { EMPTY_RESULTS, type SearchHit, type SearchOptions } from '../search/search'
import { formatNumber } from '../stats/textStats'
import { FileStore } from './fileStore'
import { clamp, normalizeSettings, WIDTH_LIMITS } from './prefs'
import type { DialogName, InspectorTab, Mode, Settings, UiState } from './types'

// Status derivation lives in status.ts; re-exported here because the store is where callers look for it.
export { externalStatusOf, localStatusOf, recoveredLabel } from './status'
export type { StoreOptions } from './vaultStore'

/** A burst of reordering is protected by one snapshot of the order before the burst. */
const REORDER_COALESCE = 90_000

/**
 * The single source of UI truth for the open manuscript — and the conductor of
 * its three homes:
 *
 *   MARKDOWN FILE   the portable master copy. Written only on Save.
 *   LOCAL VAULT     the on-device working copy. Written continuously.
 *   SNAPSHOTS       earlier versions, kept in the vault.
 *
 * Typing never waits for any of them. The manuscript is never sent anywhere.
 *
 * The store is built in four layers, one file each:
 *
 *   vaultStore.ts     state · local autosave · snapshots · notes
 *   libraryStore.ts   startup · library · projects · recovery · backup
 *   fileStore.ts      open · save · external changes · conflicts
 *   store.ts          navigation · chapter structure · search & replace · UI   (this file)
 */
export class WorkspaceStore extends FileStore {
  // ─── Navigation ─────────────────────────────────────────────────────────

  setActive(id: string, options: { keepDrawer?: boolean } = {}) {
    const { doc, activeId, ui } = this.state
    if (!doc || !findSegment(doc, id)) return
    if (id === activeId) {
      if (ui.drawer !== 'none' && !options.keepDrawer) this.setUi({ drawer: 'none' })
      return
    }
    this.flush()
    // Leaving a chapter is the moment to notice headings typed into it.
    const current = this.state.doc!
    const tidied = activeId ? resegment(current, activeId) : current
    this.setDoc(tidied, {
      activeId: id,
      reveal: null,
      ui: { ...this.state.ui, drawer: options.keepDrawer ? ui.drawer : 'none', findOpen: false },
    })
  }

  /** Move to the previous/next listed segment. Returns false at either end. */
  step(delta: -1 | 1): boolean {
    const { doc, activeId } = this.state
    if (!doc) return false
    const list = listedSegments(doc)
    const target = list[list.findIndex((s) => s.id === activeId) + delta]
    if (!target) return false
    this.setActive(target.id)
    return true
  }

  setMode(mode: Mode) {
    if (mode === this.state.mode) return
    this.flush()
    this.set({ mode, ui: { ...this.state.ui, findOpen: false } })
  }

  revealLine(line: number, segmentId = this.state.activeId) {
    if (!segmentId) return
    if (segmentId !== this.state.activeId) this.setActive(segmentId)
    this.set({ reveal: { kind: 'line', segmentId, line, nonce: ++this.revealNonce } })
    if (this.state.ui.drawer === 'inspector') this.setUi({ drawer: 'none' })
  }

  // ─── Structure ──────────────────────────────────────────────────────────

  private apply(change: Change | null, options: { toast?: boolean } = {}): boolean {
    if (!change) return false
    const { activeId, history } = this.state
    const nextActive = change.focusId ?? (findSegment(change.doc, activeId) ? activeId : (listedSegments(change.doc)[0]?.id ?? null))
    this.setDoc(change.doc, { history: record(history, change, activeId), activeId: nextActive, ui: { ...this.state.ui, renamingId: null } })
    if (options.toast !== false) toast(() => ({ message: change.label, action: { label: uiText("undo"), run: () => this.undo() } }))
    return true
  }

  rename(id: string, title: string) {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    if (!this.apply(renameSegment(doc, id, title), { toast: false })) this.setUi({ renamingId: null })
  }

  /** Move a segment so it lands at `toIndex` of the full segment list. */
  move(id: string, toIndex: number) {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    const change = moveSegment(doc, id, toIndex)
    if (!change) return
    // One snapshot protects the order as it was before a burst of reordering.
    void this.snapshot('before-reorder', () => uiText("beforeReorderingChapters"), { coalesceMs: REORDER_COALESCE })
    this.apply(change)
  }

  moveBy(id: string, delta: -1 | 1) {
    const { doc } = this.state
    if (!doc) return
    const index = doc.segments.findIndex((s) => s.id === id)
    if (index !== -1) this.move(id, index + delta)
  }

  duplicate(id: string) {
    this.flush()
    const { doc } = this.state
    if (doc) this.apply(duplicateSegment(doc, id))
  }

  /** Delete without asking; callers confirm first (see confirmDelete). */
  remove(id: string) {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    const seg = findSegment(doc, id)
    const change = deleteSegment(doc, id)
    if (!change || !seg) return
    void this.snapshot('before-delete', () => uiText("beforeDeleting", segmentLabel(seg, doc).eyebrow || segmentLabel(seg, doc).full))
    this.apply(change)
  }

  async confirmDelete(id: string) {
    this.flush()
    const { doc } = this.state
    const seg = doc && findSegment(doc, id)
    if (!doc || !seg || seg.kind === 'preamble') return
    const label = segmentLabel(seg, doc)
    const kind = seg.kind
    const answer = await choose(() => ({
      title: uiText("deleteThis", uiText(kind)),
      icon: 'alert',
      body: uiText("wordsWillBeRemovedFromTheManuscriptA", label.full, formatNumber(seg.words)),
      actions: [
        { id: 'cancel', label: uiText("cancel"), autoFocus: true },
        { id: 'delete', label: uiText("delete", uiText(kind)), kind: 'danger' },
      ],
    }))
    if (answer === 'delete') this.remove(id)
  }

  insert(options: NewChapterOptions) {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    const change = insertChapter(doc, options)
    if (!this.apply(change)) return
    // Go straight to writing: source view, cursor on the first body line.
    this.set({
      mode: this.state.mode === 'read' ? 'edit' : this.state.mode,
      reveal: { kind: 'line', segmentId: change.focusId!, line: 3, focusEditor: true, nonce: ++this.revealNonce },
    })
  }

  renumber() {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    const change = renumberChapters(doc)
    if (!change) return void toast(() => (uiText("chapterNumbersAreAlreadyInOrder")))
    void this.snapshot('before-renumber', () => uiText("beforeRenumberingChapters"))
    this.apply(change)
  }

  undo() {
    this.flush()
    const { doc, history, activeId } = this.state
    if (!doc) return
    const step = undoStep(doc, history, activeId)
    if (!step) return void toast(() => (uiText("nothingToUndo")))
    this.finishStep(step, uiText("undone"))
  }

  redo() {
    this.flush()
    const { doc, history, activeId } = this.state
    if (!doc) return
    const step = redoStep(doc, history, activeId)
    if (!step) return void toast(() => (uiText("nothingToRedo")))
    this.finishStep(step, uiText("redone"))
  }

  private finishStep(step: NonNullable<ReturnType<typeof undoStep>>, verb: string) {
    const { activeId } = this.state
    const wanted = step.focusId && findSegment(step.doc, step.focusId) ? step.focusId : activeId
    const nextActive = findSegment(step.doc, wanted) ? wanted : (listedSegments(step.doc)[0]?.id ?? null)
    this.setDoc(step.doc, { history: step.history, activeId: nextActive })
    toast(() => ({ message: `${verb}: ${step.label.toLowerCase()}`, duration: 2600 }))
  }

  /** True when headings typed into the open chapter are not yet reflected in the chapter list. */
  structureIsStale(): boolean {
    const { doc, activeId } = this.state
    return !!doc && structureIsStale(doc, activeId)
  }

  /** Bring the chapter list in line with headings typed into the open chapter. */
  refreshStructure() {
    this.flush()
    const { doc, activeId } = this.state
    if (!doc || !activeId) return
    if (doc.meta.structure !== 'chapters') return this.redetectStructure('auto')
    this.setDoc(resegment(doc, activeId))
  }

  /** Re-read the chapter structure from the current text. Clears structural undo. */
  redetectStructure(structure: 'auto' | 'single' = 'auto') {
    this.flush()
    const { doc, activeId } = this.state
    if (!doc) return
    const activeIndex = doc.segments.findIndex((s) => s.id === activeId)
    const next = reparseDocument(doc, structure)
    const active = next.segments[Math.min(Math.max(activeIndex, 0), next.segments.length - 1)]
    const target = active && (active.kind !== 'preamble' || active.raw.trim()) ? active : (listedSegments(next)[0] ?? next.segments[0])
    readingProgress.forgetAll()
    editorPositions.forgetAll()
    this.setDoc(next, { history: EMPTY_HISTORY, activeId: target?.id ?? null, docKey: this.state.docKey + 1 })
    const units = unitSegments(next).length
    toast(structure === 'single' ? uiText("showingTheManuscriptAsOneDocument") : uiText("found", units, next.meta.structure === 'chapters' ? uiText("chapter") : uiText("section"), units === 1 ? '' : 's'))
  }

  async convertEol(eol: Eol) {
    this.flush()
    const { doc } = this.state
    if (!doc) return
    const name = eol === '\n' ? 'LF (Unix/macOS)' : 'CRLF (Windows)'
    const answer = await choose(() => ({
      title: uiText("convertLineEndings"),
      body: uiText("everyLineEndingInTheManuscriptWillBecome", name),
      actions: [
        { id: 'cancel', label: uiText("cancel"), autoFocus: true },
        { id: 'convert', label: uiText("convertTo", eol === '\n' ? 'LF' : 'CRLF'), kind: 'primary' },
      ],
    }))
    if (answer !== 'convert' || !this.state.doc) return
    void this.snapshot('before-convert', () => uiText("beforeConvertingLineEndings"))
    this.setDoc(convertLineEndings(this.state.doc, eol))
  }

  // ─── Search & replace ───────────────────────────────────────────────────

  setSearch(query: string, options: SearchOptions = this.state.search.options) {
    this.flush()
    const { doc } = this.state
    const search = { query, options, results: EMPTY_RESULTS, active: -1 }
    this.set({ search: doc ? this.searchState(doc, search) : search })
  }

  /** Open the chapter containing a hit and bring the hit into view. */
  gotoHit(index: number) {
    const { search } = this.state
    const hit: SearchHit | undefined = search.results.hits[index]
    if (!hit) return
    if (hit.segmentId !== this.state.activeId) this.setActive(hit.segmentId, { keepDrawer: true })
    this.set({
      search: { ...this.state.search, active: index },
      reveal: { kind: 'range', segmentId: hit.segmentId, from: hit.from, to: hit.to, line: hit.line, nonce: ++this.revealNonce },
    })
  }

  stepHit(delta: -1 | 1) {
    const { search, activeId, doc } = this.state
    const total = search.results.total
    if (!total || !doc) return
    let next: number
    if (search.active === -1) {
      // Start from the chapter being read rather than from the top of the book.
      const order = new Map(doc.segments.map((s, i) => [s.id, i]))
      const here = order.get(activeId ?? '') ?? 0
      const first = search.results.hits.findIndex((h) => (order.get(h.segmentId) ?? 0) >= here)
      next = delta === 1 ? (first === -1 ? 0 : first) : ((first === -1 ? total : first) - 1 + total) % total
    } else {
      next = (search.active + delta + total) % total
    }
    this.gotoHit(next)
  }

  private returnToElements = false
  closeInspector() {
    const mobile = typeof matchMedia !== 'undefined' && matchMedia(MEDIUM_QUERY).matches
    const chaptersDrawer = typeof matchMedia !== 'undefined' && matchMedia(COMPACT_QUERY).matches
    const restore = this.returnToElements
    this.returnToElements = false
    flushSync(() => this.setUi(mobile ? { drawer: restore && chaptersDrawer ? 'chapters' : 'none' } : { inspectorOpen: false }))
    if (restore) document.getElementById('novel-elements-access')?.focus({preventScroll:true})
  }
  showNovelElements(keyboard: boolean) {
    this.returnToElements = keyboard
    const drawer = typeof matchMedia !== 'undefined' && matchMedia(MEDIUM_QUERY).matches
    flushSync(() => this.setUi({ inspectorTab: 'notes', inspectorOpen: true, focusMode: false, drawer: drawer ? 'inspector' : 'none' }))
    if (keyboard) document.getElementById('tab-notes')?.focus()
  }

  openSearch() {
    const { ui } = this.state
    const compact = typeof matchMedia !== 'undefined' && matchMedia(MEDIUM_QUERY).matches
    flushSync(() => this.setUi({
      inspectorTab: 'search',
      focusMode: false,
      ...(compact ? { drawer: 'inspector' as const } : { inspectorOpen: true }),
      ...(ui.dialog === 'palette' ? { dialog: null } : {}),
    }))
    {
      const input = document.getElementById('manuscript-search') as HTMLInputElement | null
      input?.focus()
      input?.select()
    }
  }

  /**
   * Prepare a manuscript-wide replacement for review: every match of the
   * current search, with the exact source text it would replace. Nothing is
   * changed until applyReplace is called with the matches the writer approved.
   */
  planReplace(replacement: string): boolean {
    this.flush()
    const { doc, search } = this.state
    const plan = doc ? buildReplacePlan(doc, search.query, search.options, replacement) : null
    if (!doc || !plan) return false
    this.replaceDoc = doc
    this.set({ replace: plan, ui: { ...this.state.ui, dialog: 'replace' } })
    return true
  }

  /** Apply the approved matches. `selected` holds "segmentId:from" keys. A snapshot is taken first. */
  async applyReplace(selected: ReadonlySet<string>): Promise<number> {
    this.flush()
    const plan = this.state.replace
    const before = this.state.doc
    if (!plan || !before) return 0
    const closeOwnDialog = (): UiState => ({ ...this.state.ui, dialog: this.state.ui.dialog === 'replace' ? null : this.state.ui.dialog })
    if (before !== this.replaceDoc) {
      this.set({ replace: null, ui: closeOwnDialog() })
      toast(() => ({ kind: 'error', message: uiText("theManuscriptChangedWhileThePreviewWasOpen"), detail: uiText("nothingWasReplacedOpenThePreviewAgain") }))
      return 0
    }
    const { doc, count } = applyReplacePlan(before, plan, selected)
    if (!count) return 0
    const guard = await this.snapshot('before-replace', () => uiText("beforeReplacingWith", plan.query, plan.replacement))
    if (!guard) {
      this.set({ replace: null, ui: closeOwnDialog() })
      this.notKept()
      return 0
    }
    // Storing the snapshot takes a moment: make sure nothing moved underneath meanwhile.
    this.flush()
    if (this.state.doc !== before) {
      this.set({ replace: null, ui: closeOwnDialog() })
      toast(() => ({ kind: 'error', message: uiText("theManuscriptChangedWhileTheReplacementWasStarting"), detail: uiText("nothingWasReplacedOpenThePreviewAgain") }))
      return 0
    }
    this.setDoc(doc, { replace: null, ui: closeOwnDialog() })
    const after = doc
    toast(() => ({
      kind: 'success',
      message: uiText("replacedOccurrence", formatNumber(count), count === 1 ? '' : 's'),
      detail: uiText("theVersionBeforeTheReplacementIsInRevision"),
      action: {
        label: uiText("undo"),
        run: () => {
          if (this.state.doc === after) this.setDoc(before)
          else if (guard) void this.restoreRevision(guard.id)
        },
      },
      duration: 12000,
    }))
    return count
  }

  // ─── UI ─────────────────────────────────────────────────────────────────

  toggleSidebar() {
    const compact = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 900px)').matches
    const { ui } = this.state
    if (compact) this.setUi({ drawer: ui.drawer === 'chapters' ? 'none' : 'chapters' })
    else this.setUi({ sidebarOpen: !ui.sidebarOpen, focusMode: false })
  }

  toggleInspector(tab?: InspectorTab) {
    const compact = typeof matchMedia !== 'undefined' && matchMedia(MEDIUM_QUERY).matches
    const { ui } = this.state
    const showing = compact ? ui.drawer === 'inspector' : ui.inspectorOpen
    const open = tab ? !(showing && ui.inspectorTab === tab) : !showing
    this.setUi({
      inspectorTab: tab ?? ui.inspectorTab,
      focusMode: false,
      ...(compact ? { drawer: open ? ('inspector' as const) : ('none' as const) } : { inspectorOpen: open }),
    })
  }

  setInspectorTab(tab: InspectorTab) {
    this.setUi({ inspectorTab: tab })
  }

  setDrawer(drawer: UiState['drawer']) {
    this.setUi({ drawer })
  }

  setFocusMode(on: boolean) {
    this.setUi({ focusMode: on, drawer: 'none' })
  }

  openDialog(dialog: DialogName | null, newChapterIndex: number | null = null) {
    if (dialog) this.flush()
    this.set({ ui: { ...this.state.ui, dialog, newChapterIndex }, ...(dialog === 'replace' ? {} : { replace: null }) })
  }

  startRename(id: string | null) {
    const compact = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 900px)').matches
    this.setUi({ renamingId: id, ...(id ? (compact ? { drawer: 'chapters' as const } : { sidebarOpen: true, focusMode: false }) : {}) })
  }

  setFindOpen(open: boolean) {
    this.setUi({ findOpen: open })
  }

  resize(patch: Partial<Pick<UiState, 'sidebarWidth' | 'inspectorWidth' | 'splitRatio'>>) {
    this.setUi({
      ...(patch.sidebarWidth !== undefined ? { sidebarWidth: clamp(patch.sidebarWidth, WIDTH_LIMITS.sidebarWidth) } : {}),
      ...(patch.inspectorWidth !== undefined ? { inspectorWidth: clamp(patch.inspectorWidth, WIDTH_LIMITS.inspectorWidth) } : {}),
      ...(patch.splitRatio !== undefined ? { splitRatio: clamp(patch.splitRatio, WIDTH_LIMITS.splitRatio) } : {}),
    })
  }

  updateSettings(patch: Partial<Settings>) {
    if (patch.theme) this.themeExplicit = true
    this.set({ settings: normalizeSettings({ ...this.state.settings, ...patch }) })
  }

  /** Font size steps apply to whatever surface is in front. */
  bumpFontSize(delta: number) {
    const { mode, settings } = this.state
    if (mode === 'edit') this.updateSettings({ editorSize: settings.editorSize + delta })
    else this.updateSettings({ readerSize: settings.readerSize + delta })
  }

  toggleTheme() {
    this.updateSettings({ theme: this.state.settings.theme === 'dark' ? 'light' : 'dark' })
  }

  /** Write preferences now (the page is going away). */
  securePrefs() {
    this.savePrefs()
  }
}

/** One store per page. */
export const workspace = new WorkspaceStore()
