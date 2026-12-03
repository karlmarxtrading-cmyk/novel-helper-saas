import { getLocale, setLocale } from '../src/i18n'
import { parseMarkdown, serializeDocument } from '../src/document'
import { describe, expect, it } from 'vitest'
import { FileError } from '../src/file/errors'
import { describeSegments, restoreManuscript, backupFileName, createBackup, isBackupFileName, readBackup, type BackupInput } from '../src/vault/backup'
import { checksum } from '../src/vault/hash'
import { EMPTY_WORKSPACE } from '../src/vault/types'
import { crc32, createZip, readZip } from '../src/vault/zip'

const utf8 = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)

const MANUSCRIPT = '\uFEFF# Judul\r\n\r\n## Chapter 1 — “Satu”\r\n\r\ndéjà vu — 😀\r\n'

function input(patch: Partial<BackupInput> = {}): BackupInput {
  return {
    app: 'Novel Helper test',
    title: 'BLACKOUT',
    fileName: 'BLACKOUT.md',
    createdAt: 1000,
    updatedAt: 2000,
    wordCount: 5,
    markdown: MANUSCRIPT,
    workspace: { ...EMPTY_WORKSPACE, mode: 'split', activeSegmentId: 'seg-3', reading: { 'seg-3': 0.5 } },
    preferences: { v: 1, settings: { theme: 'dark' } },
    revisions: [
      { id: 'r1', createdAt: 1500, reason: 'before-delete', label: 'Before deleting Chapter 8', checksum: checksum('lama'), wordCount: 1, unitCount: 1, size: 4, markdown: 'lama' },
      { id: 'r2', createdAt: 1800, reason: 'autosave', label: 'Autosave', checksum: checksum('x'.repeat(5000)), wordCount: 1, unitCount: 0, size: 5000, markdown: 'x'.repeat(5000) },
    ],
    notes: [
      { id: 'n1', category: 'characters', title: 'Lina', body: 'Guru TK.', done: false, chapter: null, createdAt: 1, updatedAt: 2 },
      { id: 'n2', category: 'chapter', title: '', body: 'Perbaiki.', done: false, chapter: { segmentId: 'seg-3', label: 'Chapter 1 — “Satu”' }, createdAt: 3, updatedAt: 4 },
      { id: 'n3', category: 'todo', title: 'Cek', body: '', done: true, chapter: null, createdAt: 5, updatedAt: 6 },
    ],
    ...patch,
  }
}

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('round-trips files of every size, with UTF-8 names', async () => {
    const entries = [
      { name: 'kosong.txt', data: new Uint8Array() },
      { name: 'kecil.md', data: utf8('hai') },
      { name: 'revisions/0001.md', data: utf8('Paragraf. '.repeat(20_000)) },
      { name: 'catatan — “ß”.json', data: utf8('{"a":1}') },
    ]
    const zip = await createZip(entries)
    expect(zip.length).toBeLessThan(40_000) // the long one was actually compressed
    const files = await readZip(zip)
    expect([...files.keys()]).toEqual(entries.map((e) => e.name))
    for (const e of entries) expect(text(files.get(e.name)!)).toBe(text(e.data))
  })

  it('is an ordinary zip: starts with "PK" and ends with an end-of-directory record', async () => {
    const zip = await createZip([{ name: 'a.txt', data: utf8('a') }])
    expect(text(zip.subarray(0, 2))).toBe('PK')
    expect(new DataView(zip.buffer).getUint32(zip.length - 22, true)).toBe(0x06054b50)
  })

  it('rejects damage and trickery instead of trusting the file', async () => {
    const zip = await createZip([{ name: 'manuscript.md', data: utf8('Naskah yang cukup panjang. '.repeat(50)) }])
    const flipped = zip.slice()
    const inData = 30 + 'manuscript.md'.length + 6 // past the local header and file name: inside the compressed data
    flipped[inData] = flipped[inData]! ^ 0xff
    await expect(readZip(flipped)).rejects.toBeInstanceOf(FileError)
    await expect(readZip(zip.subarray(0, zip.length - 30))).rejects.toMatchObject({ code: 'invalid-backup' })
    await expect(readZip(utf8('not a zip'))).rejects.toMatchObject({ code: 'invalid-backup' })

    for (const name of ['../escape.md', '/absolute.md', 'a\\b.md', 'ok/../../x']) {
      await expect(readZip(await createZip([{ name, data: utf8('x') }]))).rejects.toMatchObject({ code: 'invalid-backup' })
    }
    const many = await createZip(Array.from({ length: 5 }, (_, i) => ({ name: `${i}.txt`, data: utf8('x') })))
    await expect(readZip(many, { maxEntries: 4, maxEntryBytes: 10, maxTotalBytes: 100 })).rejects.toMatchObject({ code: 'invalid-backup' })
    await expect(readZip(zip, { maxEntries: 10, maxEntryBytes: 100, maxTotalBytes: 1e9 })).rejects.toMatchObject({ code: 'invalid-backup' })
  })

  it('refuses an entry that inflates to more than it declares (zip bomb)', async () => {
    const zip = await createZip([{ name: 'bomb.md', data: utf8('0'.repeat(200_000)) }])
    const view = new DataView(zip.buffer)
    // Lie about the uncompressed size in the central directory.
    let at = zip.length - 22
    const central = view.getUint32(at + 16, true)
    at = central
    view.setUint32(at + 24, 100, true)
    await expect(readZip(zip)).rejects.toMatchObject({ code: 'invalid-backup' })
  })
})

describe('Novel Helper backup', () => {
  it('names the file after the manuscript and the date', () => {
    expect(backupFileName('BLACKOUT', new Date(2026, 9, 5))).toBe('BLACKOUT 2026-10-05.novelproject')
    expect(backupFileName('a/b:c*?"<>|', new Date(2026, 0, 1))).toBe('a b c 2026-01-01.novelproject')
    expect(isBackupFileName('x.novelproject')).toBe(true)
    expect(isBackupFileName('X.NOVELPROJECT.zip')).toBe(true)
    expect(isBackupFileName('x.md')).toBe(false)
  })

  it('contains the manuscript as plain Markdown, byte for byte, reachable without the app', async () => {
    const blob = await createBackup(input(), 5000)
    const files = await readZip(new Uint8Array(await blob.arrayBuffer()))
    expect([...files.keys()]).toEqual(['manifest.json', 'manuscript.md', 'notes.json', 'workspace.json', 'revisions/index.json', 'revisions/0001.md', 'revisions/0002.md'])
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get('manuscript.md')!)).toBe(MANUSCRIPT)
    expect(JSON.parse(text(files.get('manifest.json')!))).toMatchObject({ format: 'novel-helper-backup', version: 2, exportedAt: 5000, project: { title: 'BLACKOUT' }, revisions: 2, notes: 3 })
  })

  it('round-trips manuscript, history, notes and workspace', async () => {
    const back = await readBackup(await createBackup(input()))
    expect(back.markdown).toBe(MANUSCRIPT)
    expect(back.manifest.project).toMatchObject({ title: 'BLACKOUT', fileName: 'BLACKOUT.md', createdAt: 1000, updatedAt: 2000 })
    expect(back.revisions.map((r) => [r.reason, r.label, r.markdown.length])).toEqual([
      ['before-delete', 'Before deleting Chapter 8', 4],
      ['autosave', 'Autosave', 5000],
    ])
    expect(back.revisions[0]!.checksum).toBe(checksum('lama'))
    expect(back.notes.map((n) => [n.category, n.title, n.body, n.done])).toEqual([
      ['characters', 'Lina', 'Guru TK.', false],
      ['chapter', '', 'Perbaiki.', false],
      ['todo', 'Cek', '', true],
    ])
    expect(back.notes[1]!.chapter).toEqual({ segmentId: 'seg-3', label: 'Chapter 1 — “Satu”' }) // ids are assigned afresh on import
    expect(back.workspace).toMatchObject({ mode: 'split', activeSegmentId: 'seg-3' })
    expect(back.preferences).toMatchObject({ settings: { theme: 'dark' } })
  })

  async function tampered(change: (files: Map<string, Uint8Array>) => void): Promise<Blob> {
    const files = await readZip(new Uint8Array(await (await createBackup(input())).arrayBuffer()))
    change(files)
    return new Blob([(await createZip([...files].map(([name, data]) => ({ name, data })))) as BlobPart])
  }

  it('detects a manuscript that does not match its checksum', async () => {
    const blob = await tampered((f) => f.set('manuscript.md', utf8('diubah diam-diam')))
    await expect(readBackup(blob)).rejects.toMatchObject({ code: 'invalid-backup', message: expect.stringContaining('checksum') })
  })

  it('refuses files that are not a Novel Helper backup, or come from a newer version', async () => {
    await expect(readBackup(new Blob(['plain text']))).rejects.toMatchObject({ code: 'invalid-backup' })
    await expect(readBackup(new Blob([(await createZip([{ name: 'readme.txt', data: utf8('hi') }])) as BlobPart]))).rejects.toMatchObject({ code: 'invalid-backup' })
    await expect(readBackup(await tampered((f) => f.delete('manuscript.md')))).rejects.toMatchObject({ message: expect.stringContaining('manuscript.md is missing') })
    const future = await tampered((f) => f.set('manifest.json', utf8(JSON.stringify({ ...JSON.parse(text(f.get('manifest.json')!)), version: 99 }))))
    await expect(readBackup(future)).rejects.toMatchObject({ title: 'This backup was made by a newer Novel Helper' })
    await expect(readBackup(await tampered((f) => f.set('notes.json', utf8('{broken'))))).rejects.toMatchObject({ message: expect.stringContaining('notes.json') })
    await expect(readBackup(await tampered((f) => f.set('manuscript.md', new Uint8Array([0xff, 0xfe, 0x00]))))).rejects.toMatchObject({ code: 'invalid-backup' })
  })

  it('treats everything inside as untrusted data: bad fields are dropped or defaulted, never executed or trusted', async () => {
    const blob = await tampered((f) => {
      f.set(
        'notes.json',
        utf8(
          JSON.stringify([
            { category: 'characters', title: 123, body: { evil: true }, done: 'yes', createdAt: 'never' },
            { category: '__proto__', title: 'x' },
            'not an object',
            { category: 'todo', title: 'ok', body: 'b', done: true, chapter: { segmentId: 'seg-9', label: 7 } },
          ]),
        ),
      )
      f.set(
        'revisions/index.json',
        utf8(
          JSON.stringify([
            { file: '../manifest.json', reason: 'autosave', label: 'escape' },
            { file: 'revisions/0001.md', reason: 'made-up', label: '', createdAt: -5, wordCount: 'many' },
            { file: 'revisions/9999.md', reason: 'autosave', label: 'missing body' },
          ]),
        ),
      )
      f.set('workspace.json', utf8(JSON.stringify({ workspace: { mode: 'hack', reading: 'x' }, preferences: 'nope' })))
    })
    await expect(readBackup(blob)).rejects.toMatchObject({code: 'invalid-backup'})
    expect(({} as Record<string, unknown>).title).toBeUndefined() // no prototype pollution
  })
})

describe('3.1 · lossless and versioned backups', () => {
  it('preserves emoji across the former field and item limits', async () => {
    const base = input().notes[0]!
    const title = 'x'.repeat(499) + '😀'
    const body = 'x'.repeat(1_999_999) + '😀'
    const notes = Array.from({ length:20_001 }, (_,i) => ({...base,id:'n'+i,title:i ? 'entry' : title,body:i ? '' : body}))
    const back = await readBackup(await createBackup(input({notes})))
    expect(back.notes).toHaveLength(notes.length)
    expect(back.notes[0]).toEqual(notes[0])
    expect(back.notes.at(-1)?.id).toBe('n20000')
  })
  it('rejects ill-formed Unicode rather than implicitly encoding replacement characters', async () => {
    await expect(createBackup(input({notes:[{...input().notes[0]!,body:String.fromCharCode(0xd800)}]}))).rejects.toMatchObject({code:'invalid-backup'})
  })
  it('keeps distinct IDs for duplicate chapter labels, all categories and explicit links', async () => {
    const md = '## Chapter 1 — Dua\n\nx\n\n## Chapter 1 — Dua\n\ny\n'
    const doc = parseMarkdown(md)
    const categories = (await import('../src/vault/types')).NOTE_CATEGORIES
    const notes = categories.map((c,i)=>({...input().notes[0]!,category:c.id,id:'n'+i,chapter:{segmentId:doc.segments.at(-1)!.id,label:'Dua'},links:['n0']}))
    const back = await readBackup(await createBackup(input({markdown:md,segments:describeSegments(doc),notes})))
    const restored = restoreManuscript(back)
    expect(serializeDocument(restored)).toBe(md)
    expect(restored.segments.map(s=>s.id)).toEqual(doc.segments.map(s=>s.id))
    expect(back.notes).toEqual(notes)
    expect(categories).toHaveLength(15)
  })
  it('imports an actual v1 archive generated by the original app', async () => {
    const {readFileSync} = await import('node:fs')
    const bytes = readFileSync(new URL('./fixtures/project-v1.novelproject', import.meta.url))
    const imported = await readBackup(new Blob([new Uint8Array(bytes)]))
    expect(imported.manifest.version).toBe(1)
    expect(imported.markdown).toContain('# Bab Uji')
    expect(imported.notes.length).toBeGreaterThan(0)
  })
})

describe('backup data schema is independent of display language', () => {
  for (const writer of ['id','en'] as const) for (const reader of ['id','en'] as const) {
    it(`exports in ${writer} and imports in ${reader} with the same note fields and segment kinds`, async () => {
      const before = getLocale()
      try {
        for (const markdown of ['## Chapter 1 — Kota\n\nA.', '# Pendahuluan\n\nB.']) {
          setLocale(writer)
          const original = input({ markdown })
          const bytes = await createBackup(original)
          setLocale(reader)
          const back = await readBackup(bytes)
          expect(back.notes).toEqual(original.notes)
          expect(serializeDocument(restoreManuscript(back))).toBe(markdown)
        }
      } finally { setLocale(before) }
    })
  }
})
