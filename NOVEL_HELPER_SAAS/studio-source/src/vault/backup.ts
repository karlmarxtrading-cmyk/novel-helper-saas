import { uiText } from '../i18n/messages/vault-backup'
/**
 * NOVEL HELPER BACKUP (.novelproject)
 * ───────────────────────────────────
 * One self-contained, portable file for one manuscript. It is an ordinary ZIP:
 *
 *   manifest.json          what this is, when it was made, integrity checksum
 *   manuscript.md          the manuscript, byte-for-byte as it would be saved
 *   notes.json             the writer's notes (characters, timeline, to-do…)
 *   workspace.json         where the writer was, and their preferences
 *   revisions/index.json   metadata of every snapshot
 *   revisions/0001.md …    the snapshots themselves
 *
 * The Markdown inside is the real thing — renaming the backup to .zip and
 * pulling out manuscript.md always works, with or without Novel Helper.
 */
import { glueBetween, makeSegment, parseMarkdown, reserveSegmentIds, type MarkdownDocument, type SegmentKind } from '../document'
import { FileError } from '../file/errors'
import { checksum } from './hash'
import { NOTE_CATEGORIES, type NoteRecord, type ProjectWorkspace, type RevisionReason, type RevisionRecord } from './types'
import { createZip, readZip, DEFAULT_ZIP_LIMITS } from './zip'

export const BACKUP_EXTENSION = '.novelproject'
export const BACKUP_FORMAT = 'novel-helper-backup'
export const BACKUP_VERSION = 2

export function isBackupFileName(name: string): boolean {
  return /\.novelproject(\.zip)?$/i.test(name)
}

export function backupFileName(title: string, date = new Date()): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim() || uiText("manuscript")
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return `${safe} ${stamp}${BACKUP_EXTENSION}`
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  version: number
  app: string
  exportedAt: number
  project: { title: string; fileName: string; createdAt: number; updatedAt: number; wordCount: number }
  manuscript: { file: 'manuscript.md'; checksum: string }
  segments?: SegmentSpan[]
  revisions: number
  notes: number
}

interface SegmentSpan { id: string; kind: SegmentKind; length: number }

export function describeSegments(doc: MarkdownDocument): SegmentSpan[] {
  return doc.segments.map((seg,i) => {
    const next = doc.segments[i+1]
    return { id: seg.id, kind: seg.kind, length: seg.raw.length + (next ? glueBetween(seg,next,doc.meta.eol).length : 0) }
  })
}

/** V2 carries stable chapter boundaries even if the writer has edited, moved or duplicated a heading. */
export function restoreManuscript(backup: BackupContents): MarkdownDocument {
  const doc = parseMarkdown(backup.markdown, { fileName: backup.manifest.project.fileName })
  const spans = backup.manifest.segments
  if (!spans) return doc
  let offset = doc.meta.bom ? 1 : 0
  const segments = spans.map((span,i) => {
    const raw = backup.markdown.slice(offset, offset + span.length)
    offset += span.length
    return makeSegment({ id: span.id, kind: span.kind, raw, originalNextId: spans[i+1]?.id ?? null })
  })
  const ids = spans.map(s => s.id)
  reserveSegmentIds(ids)
  return { ...doc, segments, savedOrder: ids }
}

export type BackupRevision = Omit<RevisionRecord, 'projectId'>
export type BackupNote = Omit<NoteRecord, 'projectId'>

export interface BackupContents {
  manifest: BackupManifest
  /** The manuscript text, a leading BOM (U+FEFF) included when the file had one. */
  markdown: string
  workspace: ProjectWorkspace | null
  preferences: Record<string, unknown> | null
  revisions: BackupRevision[]
  notes: BackupNote[]
}

export interface BackupInput {
  app: string
  title: string
  fileName: string
  createdAt: number
  updatedAt: number
  wordCount: number
  markdown: string
  segments?: SegmentSpan[]
  workspace: ProjectWorkspace
  preferences: Record<string, unknown> | null
  revisions: readonly BackupRevision[]
  notes: readonly BackupNote[]
}

const utf8 = (text: string) => new TextEncoder().encode(text)
const json = (value: unknown) => utf8(JSON.stringify(value, null, 2))

export async function createBackup(input: BackupInput, now = Date.now()): Promise<Blob> {
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: input.app,
    exportedAt: now,
    project: { title: input.title, fileName: input.fileName, createdAt: input.createdAt, updatedAt: input.updatedAt, wordCount: input.wordCount },
    manuscript: { file: 'manuscript.md', checksum: checksum(input.markdown) },
    segments: input.segments ?? describeSegments(parseMarkdown(input.markdown)),
    revisions: input.revisions.length,
    notes: input.notes.length,
  }
  const index = input.revisions.map(({ markdown: _markdown, ...meta }, i) => ({ ...meta, file: `revisions/${String(i + 1).padStart(4, '0')}.md` }))
  validateNotes(input.notes)
  const entries = [
      { name: 'manifest.json', data: json(manifest) },
      { name: 'manuscript.md', data: utf8(input.markdown) },
      { name: 'notes.json', data: json(input.notes) },
      { name: 'workspace.json', data: json({ workspace: input.workspace, preferences: input.preferences }) },
      { name: 'revisions/index.json', data: json(index) },
      ...input.revisions.map((r, i) => ({ name: index[i]!.file, data: utf8(r.markdown) })),
    ]
  const { maxEntries, maxEntryBytes, maxTotalBytes } = DEFAULT_ZIP_LIMITS
  if (entries.length > maxEntries || entries.some(e => e.data.length > maxEntryBytes) ||
      entries.reduce((sum,e) => sum + e.data.length, 0) > maxTotalBytes)
    throw new FileError('too-large', uiText("backupExceedsTheArchiveLimit"), uiText("theProjectIsStillOnThisDeviceExport"))
  const bytes = await createZip(entries, new Date(now))
  return new Blob([bytes as BlobPart], { type: 'application/zip' })
}

// ─── Reading: nothing from the file is trusted ──────────────────────────────

const invalid = (detail: string) =>
  new FileError('invalid-backup', uiText("thisIsNotAValidNovelHelperBackup"), uiText("theFileCouldNotBeReadAsA", detail))

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const time = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback)
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

function text(files: Map<string, Uint8Array>, name: string): string | null {
  const bytes = files.get(name)
  if (!bytes) return null
  try {
    // `ignoreBOM` keeps a leading U+FEFF, exactly as opening a Markdown file does.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw invalid(uiText("isNotValidUtf8", name))
  }
}

function parsed(files: Map<string, Uint8Array>, name: string): unknown {
  const raw = text(files, name)
  if (raw === null) return null
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw invalid(uiText("isNotValidJson", name))
  }
}

const REASONS: readonly RevisionReason[] = [
  'opened', 'autosave', 'manual', 'file-saved', 'copy-downloaded', 'session-end', 'before-delete', 'before-reorder', 'before-renumber',
  'before-replace', 'before-restore', 'before-external-load', 'before-discard', 'before-convert', 'before-import', 'external-version',
]
const CATEGORY_IDS: readonly string[] = NOTE_CATEGORIES.map((c) => c.id)

const safeText = (v: unknown): v is string => typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v)
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/.test(v) && !['prototype','constructor','__proto__'].includes(v)

function validateNotes(raw: unknown): BackupNote[] {
  if (!Array.isArray(raw)) throw invalid(uiText("notesJsonMustContainAList"))
  const ids = new Set<string>()
  for (const n of raw) {
    if (!isRecord(n) || !validId(n.id) || ids.has(n.id) || !CATEGORY_IDS.includes(String(n.category)) ||
        !safeText(n.title) || !safeText(n.body) || typeof n.done !== 'boolean' ||
        !Number.isFinite(n.createdAt) || !Number.isFinite(n.updatedAt) ||
        (n.chapter !== null && (!isRecord(n.chapter) || !safeText(n.chapter.label) || !(n.chapter.segmentId === '' || validId(n.chapter.segmentId)))) ||
        (n.links !== undefined && (!Array.isArray(n.links) || !n.links.every(validId))) ||
        Object.keys(n).some(k => !['id','category','title','body','done','chapter','createdAt','updatedAt','links'].includes(k))) {
      throw invalid(uiText("aNoteHasAnUnsupportedFieldCategoryIdentifier"))
    }
    ids.add(n.id)
  }
  return raw as BackupNote[]
}

function readWorkspace(value: unknown, v2: boolean): ProjectWorkspace | null {
  if (!isRecord(value)) return null
  const mode = value.mode === 'edit' || value.mode === 'split' ? value.mode : 'read'
  const workspace: ProjectWorkspace = { activeSegmentId: null, mode, reading: {}, editing: {} }
  if (!v2) return workspace
  workspace.activeSegmentId = validId(value.activeSegmentId) ? value.activeSegmentId : null
  for (const [id,progress] of Object.entries(isRecord(value.reading) ? value.reading : {})) {
    if (!validId(id) || typeof progress !== 'number' || !Number.isFinite(progress)) throw invalid(uiText("invalidReadingPosition"))
    workspace.reading[id] = progress
  }
  for (const [id,pos] of Object.entries(isRecord(value.editing) ? value.editing : {})) {
    if (!validId(id) || !isRecord(pos) || ![pos.anchor,pos.head,pos.top].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)) throw invalid(uiText("invalidEditorPosition"))
    workspace.editing[id] = { anchor: Number(pos.anchor), head: Number(pos.head), top: Number(pos.top) }
  }
  return workspace
}

/** Parse and validate a backup file. Throws a FileError that explains what is wrong. */
export async function readBackup(file: Blob): Promise<BackupContents> {
  if (file.size > DEFAULT_ZIP_LIMITS.maxTotalBytes + 8 * 1024 * 1024) throw invalid(uiText("archiveExceedsTheFileSizeLimit"))
  let files: Map<string, Uint8Array>
  try {
    files = await readZip(new Uint8Array(await file.arrayBuffer()))
  } catch (err) {
    throw err instanceof FileError ? err : invalid(uiText("itIsNotAZipArchive"))
  }

  const manifestRaw = parsed(files, 'manifest.json')
  if (!isRecord(manifestRaw) || manifestRaw.format !== BACKUP_FORMAT) throw invalid(uiText("itHasNoNovelHelperManifest"))
  if (typeof manifestRaw.version !== 'number' || manifestRaw.version > BACKUP_VERSION)
    throw new FileError('invalid-backup', uiText("thisBackupWasMadeByANewerNovel"), uiText("updateNovelHelperThenImportTheBackupAgain"))

  if (![1,2].includes(manifestRaw.version)) throw invalid(uiText("unsupportedBackupVersion"))
  const markdown = text(files, 'manuscript.md')
  if (markdown === null) throw invalid(uiText("manuscriptMdIsMissing"))
  const projectRaw = isRecord(manifestRaw.project) ? manifestRaw.project : {}
  const manuscriptRaw = isRecord(manifestRaw.manuscript) ? manifestRaw.manuscript : {}
  if (manuscriptRaw.checksum !== checksum(markdown)) throw invalid(uiText("theManuscriptDoesNotMatchItsChecksum"))

  const now = Date.now()
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: manifestRaw.version,
    app: str(manifestRaw.app),
    exportedAt: time(manifestRaw.exportedAt, now),
    project: {
      title: str(projectRaw.title).trim() || uiText("importedManuscript"),
      fileName: str(projectRaw.fileName).replace(/[\\/\u0000-\u001f]/g, ' ').trim() || 'Imported manuscript.md',
      createdAt: time(projectRaw.createdAt, now),
      updatedAt: time(projectRaw.updatedAt, now),
      wordCount: count(projectRaw.wordCount),
    },
    manuscript: { file: 'manuscript.md', checksum: checksum(markdown) },
    revisions: 0,
    notes: 0,
  }

  if (manifest.version === 2) {
    const spans = manifestRaw.segments
    const used = new Set<string>()
    if (!Array.isArray(spans) || !spans.length) throw invalid(uiText("chapterMapMissing"))
    let length = markdown.startsWith('\uFEFF') ? 1 : 0
    manifest.segments = spans.map((v,i) => {
      if (!isRecord(v) || !validId(v.id) || used.has(v.id) ||
          !['preamble','chapter','section'].includes(String(v.kind)) || (i === 0) !== (v.kind === 'preamble') ||
          typeof v.length !== 'number' || !Number.isSafeInteger(v.length) || v.length < 0) throw invalid(uiText("invalidChapterMap"))
      used.add(v.id)
      length += v.length
      return { id: v.id, kind: v.kind as SegmentKind, length: v.length }
    })
    if (length !== markdown.length) throw invalid(uiText("chapterMapDoesNotCoverManuscript"))
  }
  const revisions: BackupRevision[] = []
  const index = parsed(files, 'revisions/index.json')
  if (!Array.isArray(index)) throw invalid(uiText("invalidRevisionFileReference"))
  const revisionFiles = new Set<string>()
  if (Array.isArray(index)) {
    for (const entry of index) {
      if (!isRecord(entry) || typeof entry.file !== 'string' || !/^revisions\/[A-Za-z0-9._-]+\.md$/.test(entry.file)) throw invalid(uiText("invalidRevisionFileReference"))
      if (revisionFiles.has(entry.file) || !REASONS.includes(entry.reason as RevisionReason) ||
          !safeText(entry.label) || (entry.labels !== undefined && (!isRecord(entry.labels) || !safeText(entry.labels.id) || !safeText(entry.labels.en))))
        throw invalid(uiText("invalidRevisionFileReference"))
      revisionFiles.add(entry.file)
      const body = text(files, entry.file)
      if (body === null || entry.checksum !== checksum(body)) throw invalid(uiText("aRevisionIsMissingOrDamaged"))
      const reason = REASONS.includes(entry.reason as RevisionReason) ? (entry.reason as RevisionReason) : 'manual'
      revisions.push({
        id: str(entry.id),
        createdAt: time(entry.createdAt, now),
        reason,
        ...(isRecord(entry.labels) && safeText(entry.labels.en) && safeText(entry.labels.id) ? {labels: {id: entry.labels.id, en: entry.labels.en}} : {}),
        label: str(entry.label) || uiText("snapshot"),
        checksum: checksum(body),
        wordCount: count(entry.wordCount),
        unitCount: count(entry.unitCount),
        size: body.length,
        markdown: body,
      })
    }
  }

  const notes = validateNotes(parsed(files, 'notes.json'))
  if (manifestRaw.notes !== notes.length || manifestRaw.revisions !== revisions.length) throw invalid(uiText("recordCountsDoNotMatchTheManifest"))
  if (revisions.some(r => !validId(r.id)) || new Set(revisions.map(r => r.id)).size !== revisions.length) throw invalid(uiText("invalidRevisionIdentifiers"))
  const workspaceRaw = parsed(files, 'workspace.json')
  const workspace = isRecord(workspaceRaw) ? readWorkspace(workspaceRaw.workspace, manifest.version === 2) : null
  const preferences = isRecord(workspaceRaw) && isRecord(workspaceRaw.preferences) ? workspaceRaw.preferences : null

  manifest.revisions = revisions.length
  manifest.notes = notes.length
  return { manifest, markdown, workspace, preferences, revisions, notes }
}
