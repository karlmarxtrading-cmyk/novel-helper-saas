import { uiText } from '../i18n/messages/vault-zip'
/**
 * A minimal ZIP writer and reader, enough for Novel Helper backups.
 *
 * Why not a library: a backup is a handful of UTF-8 text files, the format is
 * small and stable, and this keeps the app free of another dependency. Files
 * are deflated with the browser's own CompressionStream when it exists and
 * stored as-is when it does not. No ZIP64, no encryption, no multi-disk.
 *
 * The reader is deliberately strict — it is the one place the app parses a
 * binary file from outside: every offset is bounds-checked, sizes are capped,
 * and each entry's CRC is verified.
 */
import { FileError } from '../file/errors'

export interface ZipEntry {
  name: string
  data: Uint8Array
}

export interface ZipLimits {
  maxEntries: number
  maxEntryBytes: number
  maxTotalBytes: number
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: 2000, maxEntryBytes: 96 * 1024 * 1024, maxTotalBytes: 768 * 1024 * 1024 }

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_END = 0x06054b50
const FLAG_UTF8 = 0x0800

let table: Uint32Array | null = null
export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const invalid = (detail: string) =>
  new FileError('invalid-backup', uiText("thisIsNotAValidNovelHelperBackup"), uiText("theFileCouldNotBeReadAsA", detail))

async function pump(bytes: Uint8Array, transform: GenericTransformStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(transform as ReadableWritablePair<Uint8Array, Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel().catch(() => undefined)
      throw invalid(uiText("anEntryIsLargerThanItClaims"))
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

const canDeflate = () => typeof CompressionStream !== 'undefined'
const canInflate = () => typeof DecompressionStream !== 'undefined'

function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

/** Build a ZIP archive in memory. */
export async function createZip(entries: readonly ZipEntry[], date = new Date()): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  const { time, day } = dosDateTime(date)
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    let method = 0
    let body = entry.data
    if (canDeflate() && entry.data.length > 128) {
      const deflated = await pump(entry.data, new CompressionStream('deflate-raw'))
      if (deflated.length < entry.data.length) {
        method = 8
        body = deflated
      }
    }
    if (entry.data.length > 0xfffffffe || offset > 0xfffffffe) throw new FileError('write-failed', uiText("theBackupIsTooLarge"), uiText("thisBackupWouldExceedThe4GbLimit"))

    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, SIG_LOCAL, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, FLAG_UTF8, true)
    lv.setUint16(8, method, true)
    lv.setUint16(10, time, true)
    lv.setUint16(12, day, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, body.length, true)
    lv.setUint32(22, entry.data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)

    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, SIG_CENTRAL, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, FLAG_UTF8, true)
    cv.setUint16(10, method, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, day, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, body.length, true)
    cv.setUint32(24, entry.data.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)

    locals.push(local, body)
    centrals.push(central)
    offset += local.length + body.length
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, SIG_END, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const out = new Uint8Array(offset + centralSize + 22)
  let at = 0
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** Read every file in a ZIP archive. Directory entries are skipped. */
export async function readZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 22) throw invalid(uiText("theFileIsTooShort"))

  // The end record sits at the very end, after an optional comment.
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === SIG_END) {
      end = i
      break
    }
  }
  if (end === -1) throw invalid(uiText("noZipDirectoryWasFound"))
  const count = view.getUint16(end + 10, true)
  const centralSize = view.getUint32(end + 12, true)
  const centralOffset = view.getUint32(end + 16, true)
  if (count === 0xffff || centralOffset === 0xffffffff) throw invalid(uiText("zip64ArchivesAreNotSupported"))
  if (count > limits.maxEntries) throw invalid(uiText("itContainsTooManyFiles"))
  if (centralOffset + centralSize > end) throw invalid(uiText("theZipDirectoryIsDamaged"))

  const decoder = new TextDecoder('utf-8', { fatal: true })
  const files = new Map<string, Uint8Array>()
  let total = 0
  let at = centralOffset
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || view.getUint32(at, true) !== SIG_CENTRAL) throw invalid(uiText("theZipDirectoryIsDamaged"))
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const localOffset = view.getUint32(at + 42, true)
    if (at + 46 + nameLength > end) throw invalid(uiText("theZipDirectoryIsDamaged"))
    let name: string
    try {
      name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    } catch {
      throw invalid(uiText("aFileNameIsNotValidUtf8"))
    }
    at += 46 + nameLength + extraLength + commentLength

    if (name.endsWith('/')) continue
    if (files.has(name)) throw invalid(uiText("theArchiveContainsDuplicateEntries"))
    if (flags & 0x1) throw invalid(uiText("encryptedArchivesAreNotSupported"))
    if (method !== 0 && method !== 8) throw invalid(uiText("anUnsupportedCompressionMethodIsUsed"))
    if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || name.includes('\0')) throw invalid(uiText("itContainsAnUnsafeFileName"))
    if (size > limits.maxEntryBytes) throw invalid(uiText("oneOfItsFilesIsTooLarge"))
    total += size
    if (total > limits.maxTotalBytes) throw invalid(uiText("itsContentsAreTooLarge"))

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== SIG_LOCAL) throw invalid(uiText("aFileHeaderIsDamaged"))
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)
    if (start + packed > bytes.length) throw invalid(uiText("aFileIsCutShort"))
    const body = bytes.subarray(start, start + packed)
    let data: Uint8Array
    if (method === 0) {
      if (packed !== size) throw invalid(uiText("aStoredFileHasTheWrongSize"))
      data = body.slice()
    } else {
      if (!canInflate()) throw new FileError('invalid-backup', uiText("thisBrowserCannotReadCompressedBackups"), uiText("openTheBackupInACurrentVersionOf"))
      try {
        data = await pump(body, new DecompressionStream('deflate-raw'), size)
      } catch (err) {
        throw err instanceof FileError ? err : invalid(uiText("aCompressedFileIsDamaged"))
      }
      if (data.length !== size) throw invalid(uiText("aCompressedFileHasTheWrongSize"))
    }
    if (crc32(data) !== crc) throw invalid(uiText("aFileFailedItsIntegrityCheck"))
    files.set(name, data)
  }
  return files
}
