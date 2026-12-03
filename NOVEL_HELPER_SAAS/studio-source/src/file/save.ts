import { uiText } from '../i18n/messages/file-save'
import { canPickSaveLocation } from './capabilities'
import { decodeBytes } from './decode'
import { FileError, toFileError } from './errors'

const saveTypes = (): FilePickerAcceptType[] => [
  { description: uiText("markdownManuscript"), accept: { 'text/markdown': ['.md', '.markdown'] } },
]

/** The slice of FileSystemFileHandle that saving needs (easy to fake in tests). */
export interface WritableFileHandle {
  readonly name: string
  getFile(): Promise<{ lastModified: number; arrayBuffer?: () => Promise<ArrayBuffer> }>
  createWritable(options?: FileSystemCreateWritableOptions & { mode?: 'exclusive' }): Promise<{ write(data: string | Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
}

/**
 * Make sure the browser has granted write access to this exact file. The
 * browser shows its own prompt the first time; nothing is written without it.
 */
async function ensureWritePermission(handle: WritableFileHandle): Promise<void> {
  const descriptor = { mode: 'readwrite' as const }
  if ((await handle.queryPermission?.(descriptor)) === 'granted') return
  const answer = handle.requestPermission ? await handle.requestPermission(descriptor) : 'granted'
  if (answer !== 'granted')
    throw new FileError(
      'permission-denied',
      uiText("permissionToSaveWasNotGranted"),
      uiText("theBrowserWasNotAllowedToWriteTo"),
    )
}

/**
 * Whether the browser currently lets this page use the file, without asking.
 * A handle restored from the local vault usually answers "prompt": permission
 * does not outlive the browser session unless the user chose to allow it always.
 */
export async function permissionState(handle: WritableFileHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<PermissionState> {
  try {
    return (await handle.queryPermission?.({ mode })) ?? 'granted'
  } catch {
    return 'prompt'
  }
}

/** Ask the browser for access. Must be called from a user gesture (a click or a key press). */
export async function requestPermission(handle: WritableFileHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  if ((await permissionState(handle, mode)) === 'granted') return true
  try {
    return (handle.requestPermission ? await handle.requestPermission({ mode }) : 'granted') === 'granted'
  } catch {
    return false
  }
}

export interface DiskFile {
  text: string
  lastModified: number
}

/** Read losslessly. Missing files, access failures and invalid encodings must stop any overwrite. */
export async function readHandle(handle: WritableFileHandle): Promise<DiskFile> {
  try {
    const file = await handle.getFile()
    if (!file.arrayBuffer) throw new FileError('unreadable', uiText("theFileCouldNotBeRead"), uiText("retryOrSaveACopyToAnotherFile"))
    const { text } = decodeBytes(new Uint8Array(await file.arrayBuffer()))
    return { text, lastModified: file.lastModified }
  } catch (error) {
    throw toFileError(error, 'read')
  }
}

/** Last-modified time of the file on disk, or null when it cannot be read. */
export async function diskModifiedAt(handle: WritableFileHandle): Promise<number | null> {
  try {
    return (await handle.getFile()).lastModified
  } catch {
    return null
  }
}

/**
 * Write the full manuscript text to the file behind `handle`.
 * Resolves with the file's new last-modified time.
 */
export async function writeToHandle(handle: WritableFileHandle, text: string, verify?: () => Promise<void>): Promise<number | null> {
  try {
    await ensureWritePermission(handle)
    const writable = await handle.createWritable({ mode: 'exclusive' })
    try {
      // A Blob is encoded as UTF-8 by the platform; the text is written whole,
      // so a failed write never leaves a half-written manuscript behind.
      await verify?.()
      await writable.write(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
      await verify?.()
      await writable.close()
    } catch (err) {
      await writable.abort?.().catch(() => undefined)
      throw err
    }
  } catch (err) {
    throw toFileError(err, 'write')
  }
  return diskModifiedAt(handle)
}

/** Ask where to save. Resolves to null when cancelled or unsupported. */
export async function pickSaveLocation(suggestedName: string): Promise<FileSystemFileHandle | null> {
  if (!canPickSaveLocation()) return null
  try {
    return await window.showSaveFilePicker!({ suggestedName, types: saveTypes(), id: 'manuscript' })
  } catch (err) {
    const name = (err as { name?: string }).name
    if (name === 'AbortError') throw new FileError('cancelled', uiText("cancelled"), uiText("cancelled2"))
    if (name === 'SecurityError') return null
    throw toFileError(err, 'write')
  }
}

/** Fallback for every browser: hand the manuscript to the user as a download. */
export function downloadMarkdown(fileName: string, text: string): void {
  downloadBlob(fileName, new Blob([text], { type: 'text/markdown;charset=utf-8' }))
}

/** Start a browser download of `blob`. This creates a copy; it does not link the app to any file. */
export function downloadBlob(fileName: string, blob: Blob): void {
  try {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.rel = 'noopener'
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
    // Revoke later: some browsers read the blob asynchronously after click().
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (err) {
    throw new FileError('write-failed', uiText("theDownloadCouldNotBeStarted"), uiText("theBrowserRefusedToCreateTheDownloadNothing"), { cause: err })
  }
}

/** "novel.md" → "novel.md"; "notes.txt" stays; names without an extension gain ".md". */
export function ensureMarkdownName(name: string): string {
  const trimmed = name.trim() || 'Untitled.md'
  return /\.[A-Za-z0-9]{1,10}$/.test(trimmed) ? trimmed : `${trimmed}.md`
}
