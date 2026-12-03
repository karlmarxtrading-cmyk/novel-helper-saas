import { uiText } from '../i18n/messages/vault-types'
/**
 * THE LOCAL VAULT — data model
 * ────────────────────────────
 * Three things hold a manuscript, each with one job:
 *
 *   MARKDOWN FILE   the portable master copy, on disk, owned by the writer
 *   LOCAL VAULT     this device's safety net and workspace memory
 *   SNAPSHOTS       version history inside the vault
 *
 * Everything in this folder is local persistence. Nothing here knows how to
 * reach a network, and nothing outside this folder touches browser storage.
 */
import type { DocumentMeta, SegmentKind, SourceRange } from '../document'

export const VAULT_NAME = 'novel-helper'
export const VAULT_VERSION = 1

/** Where the writer was, so reopening feels like continuing. Per project. */
export interface ProjectWorkspace {
  activeSegmentId: string | null
  mode: 'read' | 'edit' | 'split'
  /** Reading position per segment, as a 0–1 share of the scrollable height. */
  reading: Record<string, number>
  /** Editor cursor and scroll position per segment. */
  editing: Record<string, EditorPosition>
}

export interface EditorPosition {
  anchor: number
  head: number
  /** Scroll offset of the editor in px. */
  top: number
}

export const EMPTY_WORKSPACE: ProjectWorkspace = { activeSegmentId: null, mode: 'read', reading: {}, editing: {} }

/** One manuscript in the local library. Small; rewritten often. */
export interface ProjectRecord {
  importedPreferences?: Record<string, unknown>
  id: string
  /** Display name ("BLACKOUT"). Follows the file name until renamed. */
  title: string
  createdAt: number
  /** Last time the manuscript text changed. */
  updatedAt: number
  lastOpenedAt: number
  /** Summary figures for the library, so listing never loads a manuscript. */
  wordCount: number
  unitCount: number
  unitNoun: 'chapter' | 'section'
  /** The working copy holds changes that are not in the external file. */
  unsynced: boolean
  workspace: ProjectWorkspace
}

/**
 * The manuscript's manifest. The text itself lives in SegmentRecords so an
 * autosave rewrites only the chapters that changed.
 */
export interface ManuscriptRecord {
  projectId: string
  /** Increases by one with every committed change to the manuscript. */
  seq: number
  writerId?: string
  meta: DocumentMeta
  /** Segment ids in manuscript order. */
  order: string[]
  /** Segment order as of the last sync with the external file. */
  savedOrder: string[]
  wordCount: number
  updatedAt: number
}

/** One verbatim slice of the manuscript (a chapter, a section, the front matter). */
export interface SegmentRecord {
  projectId: string
  id: string
  kind: SegmentKind
  raw: string
  /** Text as of the last sync. `undefined` = same as `raw`; `null` = not in the external file. */
  savedRaw?: string | null
  origin: SourceRange | null
  originalNextId: string | null
}

/** The link between a project and a Markdown file outside the vault. */
export interface BindingRecord {
  projectId: string
  /** `handle`: the browser can write the file in place. `download`: only copies were downloaded. */
  kind: 'handle' | 'download'
  fileName: string
  /** Kept when the browser can store one (Chromium). Permission is re-checked every session. */
  handle: FileSystemFileHandle | null
  lastKnownModified: number | null
  /** Checksum of the file's text at the last sync; tells "changed outside" from "touched". */
  lastKnownHash: string | null
  lastSyncedAt: number | null
  /** What the last sync was: the file was opened, written in place, or a copy was downloaded. */
  lastSyncAction: 'opened' | 'written' | 'downloaded'
}

export interface RecoveryRecord {
  projectId: string
  /** The vault holds changes that exist nowhere else. */
  dirty: boolean
  lastAutosaveAt: number | null
  /** When an interrupted session was last recovered. */
  recoveredAt: number | null
  /**
   * The manuscript is open in a tab (or was, when that tab disappeared). Set
   * durably on open and cleared on a deliberate close — so after a browser
   * crash or power loss, when lighter storage may be gone, the vault still
   * knows which manuscript to bring back.
   */
  sessionOpen?: boolean
}

export type RevisionReason =
  | 'opened'
  | 'autosave'
  | 'manual'
  | 'file-saved'
  | 'copy-downloaded'
  | 'session-end'
  | 'before-delete'
  | 'before-reorder'
  | 'before-renumber'
  | 'before-replace'
  | 'before-restore'
  | 'before-external-load'
  | 'before-discard'
  | 'before-convert'
  | 'before-import'
  | 'external-version'

/** Periodic snapshots are thinned with age; everything else is a named checkpoint. */
export const isAutomaticReason = (reason: RevisionReason) => reason === 'autosave' || reason === 'session-end'

export interface RevisionMeta {
  id: string
  projectId: string
  createdAt: number
  reason: RevisionReason
  /** "Before deleting Chapter 8" */
  label: string
  labels?: { en: string; id: string }
  checksum: string
  wordCount: number
  unitCount: number
  /** Length of the snapshot in UTF-16 code units (a fair proxy for storage used). */
  size: number
}

export interface RevisionRecord extends RevisionMeta {
  markdown: string
}

export const NOTE_CATEGORIES = [
  { id: 'characters', get label() { return uiText("characterBible") }, get singular() { return uiText("character") } },
  { id: 'locations', get label() { return uiText("locations") }, get singular() { return uiText("location") } },
  { id: 'timeline', get label() { return uiText("timeline") }, get singular() { return uiText("event") } },
  { id: 'themes', get label() { return uiText("themesPhilosophy") }, get singular() { return uiText("theme") } },
  { id: 'chapter', get label() { return uiText("chapterNotes") }, get singular() { return uiText("chapterNote") } },
  { id: 'continuity', get label() { return uiText("continuityNotes") }, get singular() { return uiText("continuityNote") } },
  { id: 'todo', get label() { return uiText("toDo") }, get singular() { return uiText("task") } },
  { id: 'research', get label() { return uiText("researchNotes") }, get singular() { return uiText("researchNote") } },
  { id: 'premise', get label() { return uiText("storyConcept") }, get singular() { return uiText("entryPremise") } },
  { id: 'relationships', get label() { return uiText("relationships") }, get singular() { return uiText("entryRelationships") } },
  { id: 'world', get label() { return uiText("worldRules") }, get singular() { return uiText("entryWorld") } },
  { id: 'plot', get label() { return uiText("plotConflict") }, get singular() { return uiText("entryPlot") } },
  { id: 'voice', get label() { return uiText("viewpointVoice") }, get singular() { return uiText("entryVoice") } },
  { id: 'motifs', get label() { return uiText("motifsForeshadowing") }, get singular() { return uiText("entryMotifs") } },
  { id: 'glossary', get label() { return uiText("glossary") }, get singular() { return uiText("entryGlossary") } },
] as const

export type NoteCategory = (typeof NOTE_CATEGORIES)[number]['id']

/** A writer's own note. Lives beside the manuscript, never inside the Markdown. */
export interface NoteRecord {
  id: string
  projectId: string
  category: NoteCategory
  title: string
  body: string
  /** To-do items only. */
  done: boolean
  /** Chapter notes: the chapter this belongs to (id for this session, label as a fallback). */
  links?: string[]
  chapter: { segmentId: string; label: string } | null
  createdAt: number
  updatedAt: number
}

/** Everything the library shows about a project, without loading its text. */
export interface ProjectSummary {
  project: ProjectRecord
  binding: BindingRecord | null
  recovery: RecoveryRecord | null
}

export interface StoredProject extends ProjectSummary {
  manuscript: ManuscriptRecord
  segments: SegmentRecord[]
}

/** One atomic autosave: the changed chapters plus the small records that describe them. */
export interface VaultDelta {
  expectedSeq?: number
  notes?: { id: string; record: NoteRecord | null }[]
  project: ProjectRecord
  manuscript: ManuscriptRecord
  recovery: RecoveryRecord
  putSegments: SegmentRecord[]
  deleteSegmentIds: string[]
}

/** A whole project, for import and replacement. */
export interface ProjectBundle {
  project: ProjectRecord
  manuscript: ManuscriptRecord
  segments: SegmentRecord[]
  recovery: RecoveryRecord
  revisions: RevisionRecord[]
  notes: NoteRecord[]
}

export type VaultErrorCode = 'unavailable' | 'quota' | 'corrupt' | 'blocked' | 'conflict' | 'failed'

/** A storage failure with words a writer can act on. */
export class VaultError extends Error {
  readonly code: VaultErrorCode
  readonly title: string

  constructor(code: VaultErrorCode, title: string, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'VaultError'
    this.code = code
    this.title = title
  }
}

/** Compare inside the same transaction that writes the document and its changed notes. */
export function checkRevision(record: ManuscriptRecord | undefined, expected: number): void {
  if ((record?.seq ?? 0) !== expected) throw new VaultError('conflict', uiText("anotherEditorSavedThisProject"),
    uiText("yourDraftIsStillOpenHereExportA"))
}

export function toVaultError(err: unknown): VaultError {
  if (err instanceof VaultError) return err
  const name = (err as { name?: string } | null)?.name
  const detail = err instanceof Error && err.message ? ` (${err.message})` : ''
  if (name === 'QuotaExceededError')
    return new VaultError(
      'quota',
      uiText("thisDeviceIsOutOfStorageSpace"),
      uiText("theBrowserRefusedToStoreMoreDataFor"),
      { cause: err },
    )
  if (name === 'InvalidStateError' || name === 'SecurityError' || name === 'UnknownError')
    return new VaultError(
      'unavailable',
      uiText("localStorageIsNotAvailable"),
      uiText("theBrowserSOnDeviceStorageCouldNot", detail),
      { cause: err },
    )
  return new VaultError(
    'failed',
    uiText("localSaveFailed"),
    uiText("theManuscriptCouldNotBeStoredOnThis", detail),
    { cause: err },
  )
}

/**
 * The storage contract. Two implementations: IndexedDB (durable) and memory
 * (the honest fallback when the browser offers nothing better).
 */
export interface Vault {
  readonly kind: 'indexeddb' | 'memory'
  /** False when data does not survive closing the tab. */
  readonly durable: boolean

  listProjects(): Promise<ProjectSummary[]>
  loadProject(id: string): Promise<StoredProject | null>
  /** Write one autosave atomically. Rejects with a VaultError; never half-applies. */
  commit(delta: VaultDelta): Promise<void>
  /** Update the small project record alone (workspace position, last opened…). */
  putProject(project: ProjectRecord, expectedSeq?: number): Promise<void>
  putBinding(projectId: string, binding: BindingRecord | null): Promise<void>
  putRecovery(recovery: RecoveryRecord): Promise<void>
  /** Create or completely replace a project (new manuscript, import, restore). */
  writeProject(bundle: ProjectBundle, options?: { replaceRevisions?: boolean; replaceNotes?: boolean }): Promise<void>
  deleteProject(id: string, expectedSeq?: number): Promise<void>

  addRevision(revision: RevisionRecord): Promise<void>
  listRevisions(projectId: string): Promise<RevisionMeta[]>
  readRevision(id: string): Promise<RevisionRecord | null>
  deleteRevisions(ids: string[]): Promise<void>

  countNotes(projectId: string): Promise<number>
  listNotes(projectId: string): Promise<NoteRecord[]>
  putNote(note: NoteRecord): Promise<void>
  deleteNote(id: string): Promise<void>

  close(): void
}

export function newId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`
  return `${prefix}-${uuid}`
}
