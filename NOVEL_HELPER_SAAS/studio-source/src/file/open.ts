import { uiText } from '../i18n/messages/file-open'
import { canPickWithHandle } from './capabilities'
import { decodeBytes, type TextEncoding } from './decode'
import { FileError, toFileError } from './errors'

export const ACCEPTED_EXTENSIONS = ['.md', '.markdown', '.txt'] as const
/** Far beyond any novel; protects the tab from an accidental multi-gigabyte drop. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024

const pickerTypes = (): FilePickerAcceptType[] => [
  { description: uiText("markdownManuscript"), accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } },
]

/** A file the user chose, plus a write-capable handle when the browser provides one. */
export interface PickedFile {
  file: File
  /** Present where the browser supports direct file access. Kept in the local vault so the link survives a restart. */
  handle: FileSystemFileHandle | null
}

export interface OpenedFile {
  name: string
  /** Decoded text, exactly as in the file (a leading BOM is kept as U+FEFF). */
  text: string
  byteSize: number
  lastModified: number
  encoding: TextEncoding
  replacementChars: number
  handle: FileSystemFileHandle | null
}

export function hasAcceptedExtension(name: string): boolean {
  const lower = name.toLowerCase()
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export interface ReadOptions {
  /** Skip the extension check (the user explicitly asked to open it anyway). */
  anyExtension?: boolean
  encoding?: TextEncoding
}

/**
 * Read a chosen file into memory. This uses only local browser file APIs —
 * the bytes never leave the device.
 */
export async function readPickedFile(picked: PickedFile, options: ReadOptions = {}): Promise<OpenedFile> {
  const { file, handle } = picked
  if (!options.anyExtension && !hasAcceptedExtension(file.name))
    throw new FileError(
      'unsupported-type',
      uiText("thisFileTypeIsNotSupported"),
      uiText("isNotAMarkdownFileNovelHelperOpens", file.name),
    )
  if (file.size > MAX_FILE_BYTES)
    throw new FileError(
      'too-large',
      uiText("thisFileIsTooLarge"),
      uiText("isMbNovelHelperOpensManuscriptsUpTo", file.name, (file.size / 1024 / 1024).toFixed(0), MAX_FILE_BYTES / 1024 / 1024),
    )
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch (err) {
    throw toFileError(err, 'read')
  }
  const decoded = decodeBytes(bytes, options.encoding)
  return {
    name: file.name,
    text: decoded.text,
    byteSize: bytes.length,
    lastModified: file.lastModified,
    encoding: decoded.encoding,
    replacementChars: decoded.replacementChars,
    handle,
  }
}

function pickWithInput(accept = [...ACCEPTED_EXTENSIONS, 'text/markdown', 'text/plain'].join(',')): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    const done = (value: PickedFile | null) => {
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      done(file ? { file, handle: null } : null)
    })
    input.addEventListener('cancel', () => done(null))
    document.body.appendChild(input)
    input.click()
  })
}

/**
 * Show the system file picker. On Chromium this yields a handle that Save can
 * later write back to (after the browser asks for permission); elsewhere it
 * falls back to a classic file input. Resolves to null when cancelled.
 */
export async function pickFile(): Promise<PickedFile | null> {
  if (canPickWithHandle()) {
    try {
      const [handle] = await window.showOpenFilePicker!({ multiple: false, types: pickerTypes(), id: 'manuscript' })
      if (!handle) return null
      return { file: await handle.getFile(), handle }
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return null
      // Pickers can be blocked (e.g. inside some embedded frames); fall through.
      if ((err as { name?: string }).name !== 'SecurityError') throw toFileError(err, 'read')
    }
  }
  return pickWithInput()
}

/** Choose a Novel Helper backup (.novelproject). Resolves to null when cancelled. */
export async function pickBackupFile(): Promise<File | null> {
  if (canPickWithHandle()) {
    try {
      const [handle] = await window.showOpenFilePicker!({
        multiple: false,
        id: 'backup',
        types: [{ description: uiText("novelHelperBackup"), accept: { 'application/zip': ['.novelproject', '.zip'] } }],
      })
      return handle ? await handle.getFile() : null
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return null
      if ((err as { name?: string }).name !== 'SecurityError') throw toFileError(err, 'read')
    }
  }
  return (await pickWithInput('.novelproject,.zip,application/zip'))?.file ?? null
}

export function dragHasFiles(dt: DataTransfer | null): boolean {
  return !!dt && Array.from(dt.types).includes('Files')
}

/**
 * Take the first file from a drop. Must be called synchronously inside the
 * drop handler: the handle request has to start before the event finishes.
 */
export function pickFromDrop(dt: DataTransfer): Promise<PickedFile | null> {
  const item = Array.from(dt.items).find((i) => i.kind === 'file')
  const file = item?.getAsFile() ?? dt.files[0] ?? null
  if (!file) return Promise.resolve(null)
  const pending = item?.getAsFileSystemHandle?.()
  if (!pending) return Promise.resolve({ file, handle: null })
  return pending.then(
    (handle) => ({ file, handle: handle && handle.kind === 'file' ? (handle as FileSystemFileHandle) : null }),
    () => ({ file, handle: null }),
  )
}

/** Files handed to an installed PWA by the operating system ("Open with…"). */
export function onLaunchFile(consumer: (picked: PickedFile) => void, onError: (error: unknown) => void): void {
  window.launchQueue?.setConsumer((params) => {
    const handle = params.files.find((f) => f.kind === 'file') as FileSystemFileHandle | undefined
    if (!handle) return
    void handle.getFile().then((file) => consumer({ file, handle }), onError)
  })
}
