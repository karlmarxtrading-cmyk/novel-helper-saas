import type { History, MarkdownDocument } from '../document'
import type { SearchOptions, SearchResults } from '../search/search'
import type { VaultStatus } from '../vault/openVault'
import type { NoteRecord, ProjectSummary, RevisionMeta } from '../vault/types'

export type Mode = 'read' | 'edit' | 'split'
export type InspectorTab = 'outline' | 'info' | 'search' | 'notes'
export type Theme = 'light' | 'dark'
export type DialogName = 'palette' | 'new-chapter' | 'stats' | 'shortcuts' | 'history' | 'replace' | 'rename' | 'storage'

/**
 * LOCAL — is the working copy stored on this device?
 *  - `saving`   changes are on their way into the vault
 *  - `safe`     everything typed so far is in the vault
 *  - `failed`   the last write to the vault did not succeed
 *  - `volatile` this browser offers no on-device storage; work lives in this tab only
 */
export type LocalStatus = 'saving' | 'safe' | 'failed' | 'volatile'

/**
 * EXTERNAL — how does the working copy relate to the Markdown file outside the vault?
 *  - `local-only`       there is no external file yet
 *  - `synced`           the linked file holds exactly this text
 *  - `unsynced`         the linked file is behind the working copy
 *  - `downloaded`       a copy was downloaded and nothing changed since
 *  - `download-stale`   there are changes since the last downloaded copy
 *  - `permission`       the browser must be asked again before the file can be used
 *  - `changed-outside`  the file was changed by another program
 *  - `saving` / `failed`
 */
export type ExternalStatus =
  | 'local-only'
  | 'synced'
  | 'unsynced'
  | 'downloaded'
  | 'download-stale'
  | 'permission'
  | 'changed-outside'
  | 'saving'
  | 'failed'

/** Workspace preferences. Kept on this device so the app reopens the way it was left. */
export interface Settings {
  inspectDeterrent: boolean
  theme: Theme
  readerFont: 'serif' | 'sans'
  /** Reading text size in px. */
  readerSize: number
  readerLeading: number
  /** Reading column width in characters. */
  readerMeasure: number
  editorFont: 'mono' | 'serif'
  editorSize: number
  lineNumbers: boolean
  lineWrap: boolean
  syncScroll: boolean
}

export const SETTING_LIMITS = {
  readerSize: [14, 30],
  readerLeading: [1.3, 2.2],
  readerMeasure: [48, 100],
  editorSize: [12, 24],
} as const

export interface UiState {
  sidebarOpen: boolean
  inspectorOpen: boolean
  inspectorTab: InspectorTab
  focusMode: boolean
  /** Which drawer is showing on small screens. */
  drawer: 'none' | 'chapters' | 'inspector'
  dialog: DialogName | null
  /** Where the New Chapter dialog should propose to insert. */
  newChapterIndex: number | null
  /** Segment being renamed inline in the navigator. */
  renamingId: string | null
  /** In-chapter find bar (Read mode). */
  findOpen: boolean
  sidebarWidth: number
  inspectorWidth: number
  /** Share of the split view given to the source editor. */
  splitRatio: number
}

/** A request to bring something into view in the active chapter. */
export type Reveal =
  | { kind: 'range'; segmentId: string; from: number; to: number; line: number; nonce: number }
  | { kind: 'line'; segmentId: string; line: number; nonce: number; focusEditor?: boolean }

export interface SearchState {
  pending?: boolean
  query: string
  options: SearchOptions
  results: SearchResults
  /** Index into results.hits of the hit last jumped to, or -1. */
  active: number
}

export interface Problem {
  title: string
  message: string
}

/** State of the local vault copy of the open manuscript. */
export interface LocalInfo {
  /** Changes exist that have not reached the vault yet. */
  pending: boolean
  error: Problem | null
  lastSavedAt: number | null
}

/** State of the link to a Markdown file outside the vault. */
export interface ExternalInfo {
  kind: 'none' | 'handle' | 'download'
  saving: boolean
  error: Problem | null
  /** Last time the working copy and the file were known to be identical (or a copy was downloaded). */
  lastSyncedAt: number | null
  lastSyncAction: 'opened' | 'written' | 'downloaded' | null
  /** True when Save can write straight to the file in this session. */
  linked: boolean
  /** A file is linked, but the browser wants to be asked again before it is touched. */
  needsPermission: boolean
  /** The file's contents changed since the last sync, by something other than this app. */
  changedOutside: boolean
}

/** The open manuscript's identity in the local library. */
export interface ProjectInfo {
  id: string
  title: string
  createdAt: number
}

/** An interrupted session with work that is not in the external file. */
export interface RecoveryOffer {
  projectId: string
  title: string
  fileName: string
  /** When the recovered text was last stored. */
  at: number | null
  wordCount: number
  /** The original file can be reached (a stored handle) or picked. */
  hasFile: boolean
  /** A snapshot of the last synced text exists to go back to. */
  canDiscard: boolean
}

/** A list of matches waiting for the writer to approve a manuscript-wide replacement. */
export interface ReplaceMatch {
  segmentId: string
  /** Offsets into the segment's text with "\n" line breaks. */
  from: number
  to: number
  line: number
  before: string
  /** The exact source text that would be replaced. */
  source: string
  after: string
  /** The source spans Markdown markup or a line break, so replacing it needs a look first. */
  risky: boolean
}

export interface ReplacePlan {
  query: string
  replacement: string
  options: SearchOptions
  groups: { segmentId: string; label: string; matches: ReplaceMatch[] }[]
  total: number
}

export interface WorkspaceState {
  doc: MarkdownDocument | null
  /** Changes every time a different file is opened; used to reset per-file UI state. */
  docKey: number
  /** Name of a file that is being read right now. */
  opening: string | null
  activeId: string | null
  mode: Mode
  history: History
  /** `starting` until the local vault has been opened and the library read. */
  boot: 'starting' | 'ready'
  vault: VaultStatus
  /** Every manuscript in the local vault, most recently opened first. */
  library: ProjectSummary[]
  recovery: RecoveryOffer | null
  project: ProjectInfo | null
  local: LocalInfo
  external: ExternalInfo
  /** Snapshots of the open manuscript, newest first. Null until first needed. */
  revisions: RevisionMeta[] | null
  notesStatus: 'idle' | 'loading' | 'ready' | 'error'
  notes: NoteRecord[]
  replace: ReplacePlan | null
  search: SearchState
  reveal: Reveal | null
  ui: UiState
  settings: Settings
}
