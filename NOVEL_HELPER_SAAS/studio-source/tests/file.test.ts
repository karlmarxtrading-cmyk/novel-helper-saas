import { describe, expect, it, vi } from 'vitest'
import { decodeBytes } from '../src/file/decode'
import { FileError, isCancelled, toFileError } from '../src/file/errors'
import { hasAcceptedExtension, MAX_FILE_BYTES, readPickedFile } from '../src/file/open'
import { ensureMarkdownName, writeToHandle, type WritableFileHandle } from '../src/file/save'

const bytes = (s: string) => new TextEncoder().encode(s)
const file = (name: string, content: string | Uint8Array) => new File([content as BlobPart], name, { lastModified: 1 })

describe('decoding', () => {
  it('decodes UTF-8 exactly, including Indonesian/English punctuation and symbols', () => {
    const text = 'Sejarah — “benar-benar” ditulis… ‘ya’ · déjà vu → ∞ 😀\r\n'
    expect(decodeBytes(bytes(text)).text).toBe(text)
  })

  it('keeps the byte-order mark instead of silently dropping it', () => {
    const d = decodeBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('# T')]))
    expect(d.text).toBe('\uFEFF# T')
  })

  it('refuses invalid UTF-8 rather than corrupting it, and offers a legacy decode', () => {
    const latin1 = new Uint8Array([0x63, 0x61, 0x66, 0xe9]) // "café" in Windows-1252
    expect(() => decodeBytes(latin1)).toThrowError(FileError)
    try {
      decodeBytes(latin1)
    } catch (e) {
      expect((e as FileError).code).toBe('encoding')
    }
    expect(decodeBytes(latin1, 'windows-1252').text).toBe('café')
  })

  it('rejects binary files and UTF-16', () => {
    expect(() => decodeBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]))).toThrowError(/binary/)
    expect(() => decodeBytes(new Uint8Array([0xff, 0xfe, 0x23, 0x00]))).toThrowError(/UTF-8/)
  })

  it('counts replacement characters already present in a damaged file', () => {
    expect(decodeBytes(bytes('a�b�')).replacementChars).toBe(2)
  })
})

describe('opening', () => {
  it('accepts .md, .markdown and .txt in any case', () => {
    for (const n of ['a.md', 'A.MD', 'b.markdown', 'c.txt']) expect(hasAcceptedExtension(n)).toBe(true)
    for (const n of ['a.docx', 'a.md.bak', 'a']) expect(hasAcceptedExtension(n)).toBe(false)
  })

  it('reads a file into memory', async () => {
    const opened = await readPickedFile({ file: file('novel.md', '## Chapter 1 — A\n'), handle: null })
    expect(opened).toMatchObject({ name: 'novel.md', text: '## Chapter 1 — A\n', encoding: 'utf-8', handle: null })
    expect(opened.byteSize).toBe(bytes('## Chapter 1 — A\n').length)
  })

  it('opens an empty file', async () => {
    expect((await readPickedFile({ file: file('empty.md', ''), handle: null })).text).toBe('')
  })

  it('explains unsupported extensions, and can be told to open anyway', async () => {
    const picked = { file: file('novel.docx', 'text'), handle: null }
    await expect(readPickedFile(picked)).rejects.toMatchObject({ code: 'unsupported-type' })
    expect((await readPickedFile(picked, { anyExtension: true })).text).toBe('text')
  })

  it('rejects files that are too large without reading them', async () => {
    const huge = file('big.md', 'x')
    Object.defineProperty(huge, 'size', { value: MAX_FILE_BYTES + 1 })
    const spy = vi.spyOn(huge, 'arrayBuffer')
    await expect(readPickedFile({ file: huge, handle: null })).rejects.toMatchObject({ code: 'too-large' })
    expect(spy).not.toHaveBeenCalled()
  })

  it('turns a read failure into a readable error', async () => {
    const broken = file('x.md', 'x')
    vi.spyOn(broken, 'arrayBuffer').mockRejectedValue(new DOMException('gone', 'NotFoundError'))
    await expect(readPickedFile({ file: broken, handle: null })).rejects.toMatchObject({ code: 'file-gone' })
  })
})

function fakeHandle(overrides: Partial<WritableFileHandle> = {}) {
  const written: (string | Blob)[] = []
  let closed = false
  const handle: WritableFileHandle = {
    name: 'novel.md',
    getFile: async () => ({ lastModified: 42 }),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({
      write: async (data) => void written.push(data),
      close: async () => void (closed = true),
      abort: async () => undefined,
    }),
    ...overrides,
  }
  return { handle, written, isClosed: () => closed }
}

describe('saving to a file handle', () => {
  it('writes the whole text as UTF-8 and closes the stream', async () => {
    const { handle, written, isClosed } = fakeHandle()
    const text = '## Chapter 1 — “Satu”\r\n\r\ndéjà vu\r\n'
    expect(await writeToHandle(handle, text)).toBe(42)
    expect(written).toHaveLength(1)
    expect(new TextDecoder('utf-8', { fatal: true }).decode(await (written[0] as Blob).arrayBuffer())).toBe(text)
    expect(isClosed()).toBe(true)
  })

  it('asks for permission first and writes nothing when it is denied', async () => {
    const createWritable = vi.fn()
    const requestPermission = vi.fn(async () => 'denied' as PermissionState)
    const { handle } = fakeHandle({ queryPermission: async () => 'prompt', requestPermission, createWritable })
    await expect(writeToHandle(handle, 'x')).rejects.toMatchObject({ code: 'permission-denied' })
    expect(requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(createWritable).not.toHaveBeenCalled()
  })

  it('reports a revoked handle or a vanished file', async () => {
    const revoked = fakeHandle({ createWritable: async () => Promise.reject(new DOMException('no', 'NotAllowedError')) })
    await expect(writeToHandle(revoked.handle, 'x')).rejects.toMatchObject({ code: 'permission-denied' })
    const gone = fakeHandle({ createWritable: async () => Promise.reject(new DOMException('no', 'NotFoundError')) })
    await expect(writeToHandle(gone.handle, 'x')).rejects.toMatchObject({ code: 'file-gone' })
  })

  it('aborts the stream when the write fails midway', async () => {
    const abort = vi.fn(async () => undefined)
    const { handle } = fakeHandle({
      createWritable: async () => ({ write: async () => Promise.reject(new Error('disk')), close: async () => undefined, abort }),
    })
    await expect(writeToHandle(handle, 'x')).rejects.toMatchObject({ code: 'write-failed' })
    expect(abort).toHaveBeenCalled()
  })
})

describe('errors and names', () => {
  it('recognises cancellation', () => {
    expect(isCancelled(new DOMException('x', 'AbortError'))).toBe(true)
    expect(isCancelled(toFileError(new DOMException('x', 'AbortError'), 'write'))).toBe(true)
    expect(isCancelled(new Error('other'))).toBe(false)
  })

  it('keeps existing extensions and adds .md when missing', () => {
    expect(ensureMarkdownName('novel.md')).toBe('novel.md')
    expect(ensureMarkdownName('BLACKOUT_PRODUCTION_READY(3).md')).toBe('BLACKOUT_PRODUCTION_READY(3).md')
    expect(ensureMarkdownName('notes.txt')).toBe('notes.txt')
    expect(ensureMarkdownName('draft')).toBe('draft.md')
    expect(ensureMarkdownName('  ')).toBe('Untitled.md')
  })
})
