import { describe, expect, it } from 'vitest'
import { diffLines } from '../src/revisions/diff'
import { RETENTION, revisionsToPrune } from '../src/vault/retention'
import type { RevisionMeta, RevisionReason } from '../src/vault/types'
import { buildStandInManuscript } from './fixtures/standIn'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 9, 5, 12)

let n = 0
const rev = (ageMs: number, reason: RevisionReason = 'autosave', checksum = `c${n}`): RevisionMeta => ({
  id: `r${n++}`,
  projectId: 'p',
  createdAt: NOW - ageMs,
  reason,
  label: reason,
  checksum,
  wordCount: 0,
  unitCount: 0,
  size: 0,
})

describe('snapshot retention', () => {
  it('keeps everything from the last two hours', () => {
    const revisions = Array.from({ length: 24 }, (_, i) => rev(i * 5 * MINUTE))
    expect(revisionsToPrune(revisions, NOW)).toEqual([])
  })

  it('thins periodic snapshots to one per hour, then one per day, then lets them go', () => {
    const recent = Array.from({ length: 13 }, (_, i) => rev(i * 9 * MINUTE)) // inside 2h
    const yesterday = Array.from({ length: 12 }, (_, i) => rev(20 * HOUR + i * 10 * MINUTE)) // two clock hours, 2h apart from now
    const lastWeek = Array.from({ length: 6 }, (_, i) => rev(6 * DAY + i * HOUR)) // one calendar day (UTC)
    const ancient = [rev(45 * DAY), rev(200 * DAY)]
    const pruned = new Set(revisionsToPrune([...recent, ...yesterday, ...lastWeek, ...ancient], NOW))
    expect(recent.filter((r) => pruned.has(r.id))).toEqual([])
    const keptYesterday = yesterday.filter((r) => !pruned.has(r.id))
    expect(keptYesterday.length).toBeGreaterThanOrEqual(2)
    expect(keptYesterday.length).toBeLessThanOrEqual(3)
    expect(keptYesterday[0]).toBe(yesterday[0]) // the newest of each hour survives
    expect(lastWeek.filter((r) => !pruned.has(r.id)).length).toBeLessThanOrEqual(2)
    expect(ancient.every((r) => pruned.has(r.id))).toBe(true)
  })

  it('keeps named checkpoints for 90 days', () => {
    const filler = Array.from({ length: RETENTION.keepNewest }, (_, i) => rev(i * MINUTE))
    const kept = [rev(3 * DAY, 'before-delete'), rev(40 * DAY, 'file-saved'), rev(89 * DAY, 'before-replace')]
    const old = rev(91 * DAY, 'before-delete')
    expect(revisionsToPrune([...filler, ...kept, old], NOW)).toEqual([old.id])
  })

  it('always keeps the newest few, however old', () => {
    const revisions = Array.from({ length: 5 }, (_, i) => rev(400 * DAY + i * DAY))
    expect(revisionsToPrune(revisions, NOW)).toEqual([])
  })

  it('never lets go of the text last synced with the external file', () => {
    const filler = Array.from({ length: RETENTION.keepNewest }, (_, i) => rev(i * MINUTE))
    const baseline = rev(300 * DAY, 'opened', 'synced-text')
    const olderDuplicate = rev(310 * DAY, 'file-saved', 'synced-text')
    const pruned = revisionsToPrune([...filler, baseline, olderDuplicate], NOW, new Set(['synced-text']))
    expect(pruned).toEqual([olderDuplicate.id]) // one copy of it is enough
  })

  it('caps the total, dropping the oldest periodic snapshots before any checkpoint', () => {
    const autos = Array.from({ length: 140 }, (_, i) => rev(i * 40_000)) // all within 2h
    const checkpoints = Array.from({ length: 40 }, (_, i) => rev(3 * HOUR + i * HOUR, 'before-delete'))
    const all = [...autos, ...checkpoints]
    const pruned = new Set(revisionsToPrune(all, NOW))
    expect(all.length - pruned.size).toBe(RETENTION.maxCount)
    expect(checkpoints.filter((r) => pruned.has(r.id))).toEqual([])
    expect(pruned.has(autos.at(-1)!.id)).toBe(true)
    expect(pruned.has(autos[0]!.id)).toBe(false)
  })
})

describe('line diff', () => {
  const lines = (a: string, b: string) => diffLines(a, b).hunks.flatMap((h) => h.lines.filter((l) => l.kind !== 'same').map((l) => `${l.kind === 'add' ? '+' : '-'}${l.text}`))

  it('reports identical texts as identical, and texts that differ only in line endings as having no line changes', () => {
    expect(diffLines('a\nb', 'a\nb')).toMatchObject({ identical: true, hunks: [] })
    expect(diffLines('a\r\nb\r\n', 'a\nb\n')).toMatchObject({ identical: true, added: 0, removed: 0 })
  })

  it('finds added, removed and changed paragraphs', () => {
    expect(lines('satu\n\ndua\n\ntiga', 'satu\n\ndua\n\ndua setengah\n\ntiga')).toEqual(['+dua setengah', '+'])
    expect(lines('satu\ndua\ntiga', 'satu\ntiga')).toEqual(['-dua'])
    expect(lines('satu\ndua\ntiga', 'satu\nDUA\ntiga')).toEqual(['-dua', '+DUA'])
    expect(lines('', 'baru')).toEqual(['-', '+baru'])
  })

  it('shows a moved chapter as one removal and one addition, not as noise', () => {
    const a = ['# A', 'a1', 'a2', '# B', 'b1', 'b2', '# C', 'c1'].join('\n')
    const b = ['# B', 'b1', 'b2', '# A', 'a1', 'a2', '# C', 'c1'].join('\n')
    const d = diffLines(a, b)
    expect(d.added).toBe(3)
    expect(d.removed).toBe(3)
  })

  it('marks what changed inside an edited paragraph, on word boundaries', () => {
    const before = 'Ia menatap layar itu lama, seolah menunggu jawaban yang tidak pernah dijanjikan.'
    const after = 'Ia menatap layar itu sebentar, seolah menunggu jawaban yang tidak pernah dijanjikan.'
    const changed = diffLines(before, after).hunks[0]!.lines
    const removed = changed.find((l) => l.kind === 'remove')!
    const added = changed.find((l) => l.kind === 'add')!
    expect(removed.text.slice(...removed.mark!)).toBe('lama,')
    expect(added.text.slice(...added.mark!)).toBe('sebentar,')
    // Two unrelated paragraphs are not "an edit of each other".
    const unrelated = diffLines('Hujan turun di atas kota.', 'Mesin itu tidak pernah berbohong.').hunks[0]!.lines
    expect(unrelated.every((l) => l.mark === undefined)).toBe(true)
  })

  it('keeps context around changes and carries line numbers for both sides', () => {
    const a = Array.from({ length: 20 }, (_, i) => `baris ${i + 1}`)
    const b = [...a]
    b[9] = 'BARIS SEPULUH'
    const d = diffLines(a.join('\n'), b.join('\n'), 2)
    expect(d.hunks).toHaveLength(1)
    expect(d.hunks[0]!.lines.map((l) => l.kind)).toEqual(['same', 'same', 'remove', 'add', 'same', 'same'])
    expect(d.hunks[0]!.lines[2]).toMatchObject({ oldLine: 10, newLine: null })
    expect(d.hunks[0]!.lines[3]).toMatchObject({ oldLine: null, newLine: 10 })
  })

  it('handles repeated lines (blank lines, scene breaks) without misaligning', () => {
    const a = ['x', '', '---', '', 'y', '', '---', '', 'z'].join('\n')
    const b = ['x', '', '---', '', 'y', '', 'BARU', '', '---', '', 'z'].join('\n')
    expect(lines(a, b)).toEqual(['+BARU', '+'])
  })

  it('compares a whole novel quickly', () => {
    const before = buildStandInManuscript()
    const after = before.replace('ORIGIN CREATOR', 'PENCIPTA ASAL').replace(/## Chapter 5 [^\n]+\n/, '## Chapter 5 — JUDUL LAIN\n') + '\nParagraf penutup baru.\n'
    const started = performance.now()
    const d = diffLines(before, after)
    expect(performance.now() - started).toBeLessThan(1500)
    expect(d.identical).toBe(false)
    expect(d.hunks.length).toBeGreaterThanOrEqual(3)
    expect(d.hunks.length).toBeLessThanOrEqual(4)
    expect(d.approximate).toBe(false)
  })
})
