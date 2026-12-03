/**
 * Line diff for comparing two versions of a manuscript.
 *
 * Prose makes this easy: a paragraph is one long line and almost every line
 * is unique. So the diff anchors on lines that occur exactly once on both
 * sides (a "patience" diff), which is fast on a whole novel and produces
 * hunks a writer recognises — whole paragraphs, never interleaved fragments.
 * Regions without anchors fall back to a classic LCS when they are small, and
 * are reported as replaced wholesale when they are not.
 */
export interface DiffLine {
  kind: 'same' | 'add' | 'remove'
  text: string
  /** 1-based line numbers on each side (null on the side the line is absent from). */
  oldLine: number | null
  newLine: number | null
  /** For a changed paragraph: the [start, end) span that differs from its counterpart. */
  mark?: [number, number]
}

export interface DiffHunk {
  lines: DiffLine[]
}

export interface DiffResult {
  identical: boolean
  added: number
  removed: number
  hunks: DiffHunk[]
  /** True when a large unanchored region was not aligned line by line. */
  approximate: boolean
}

type Op = { kind: 'same' | 'add' | 'remove'; a: number; b: number }

const LCS_CELL_LIMIT = 4_000_000

function lcs(a: string[], b: string[], aLo: number, aHi: number, bLo: number, bHi: number, out: Op[]): boolean {
  const n = aHi - aLo
  const m = bHi - bLo
  if (n === 0 || m === 0 || n * m > LCS_CELL_LIMIT) {
    for (let i = aLo; i < aHi; i++) out.push({ kind: 'remove', a: i, b: -1 })
    for (let j = bLo; j < bHi; j++) out.push({ kind: 'add', a: -1, b: j })
    return n !== 0 && m !== 0
  }
  const width = m + 1
  const table = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = a[aLo + i] === b[bLo + j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[aLo + i] === b[bLo + j]) out.push({ kind: 'same', a: aLo + i++, b: bLo + j++ })
    else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) out.push({ kind: 'remove', a: aLo + i++, b: -1 })
    else out.push({ kind: 'add', a: -1, b: bLo + j++ })
  }
  while (i < n) out.push({ kind: 'remove', a: aLo + i++, b: -1 })
  while (j < m) out.push({ kind: 'add', a: -1, b: bLo + j++ })
  return false
}

/** Longest increasing run of `b` positions among the anchor pairs (already sorted by `a`). */
function longestIncreasing(pairs: [number, number][]): [number, number][] {
  const tails: number[] = []
  const prev = new Int32Array(pairs.length).fill(-1)
  for (let i = 0; i < pairs.length; i++) {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]!]![1] < pairs[i]![1]) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) prev[i] = tails[lo - 1]!
    tails[lo] = i
  }
  const out: [number, number][] = []
  for (let k = tails.length ? tails[tails.length - 1]! : -1; k !== -1; k = prev[k]!) out.push(pairs[k]!)
  return out.reverse()
}

function align(a: string[], b: string[], aLo: number, aHi: number, bLo: number, bHi: number, ops: Op[], state: { approximate: boolean }): void {
  while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) ops.push({ kind: 'same', a: aLo++, b: bLo++ })
  let tail = 0
  while (aLo < aHi && bLo < bHi && a[aHi - 1] === b[bHi - 1]) {
    aHi--
    bHi--
    tail++
  }
  if (aLo < aHi || bLo < bHi) {
    // Lines that appear exactly once on each side are trustworthy anchors.
    const seenA = new Map<string, number>()
    const seenB = new Map<string, number>()
    for (let i = aLo; i < aHi; i++) seenA.set(a[i]!, seenA.has(a[i]!) ? -1 : i)
    for (let j = bLo; j < bHi; j++) seenB.set(b[j]!, seenB.has(b[j]!) ? -1 : j)
    const pairs: [number, number][] = []
    for (let i = aLo; i < aHi; i++) {
      const j = seenB.get(a[i]!)
      if (seenA.get(a[i]!) === i && j !== undefined && j >= 0) pairs.push([i, j])
    }
    const anchors = longestIncreasing(pairs)
    if (!anchors.length) {
      if (lcs(a, b, aLo, aHi, bLo, bHi, ops)) state.approximate = true
    } else {
      // Each gap between two anchors is aligned on its own.
      let pa = aLo
      let pb = bLo
      for (const [i, j] of anchors) {
        align(a, b, pa, i, pb, j, ops, state)
        ops.push({ kind: 'same', a: i, b: j })
        pa = i + 1
        pb = j + 1
      }
      align(a, b, pa, aHi, pb, bHi, ops, state)
    }
  }
  for (let k = 0; k < tail; k++) ops.push({ kind: 'same', a: aHi + k, b: bHi + k })
}

/** The span where two versions of one paragraph differ, widened to whole words. */
function changedSpans(before: string, after: string): { before: [number, number]; after: [number, number] } | null {
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let endA = before.length
  let endB = after.length
  while (endA > start && endB > start && before.charCodeAt(endA - 1) === after.charCodeAt(endB - 1)) {
    endA--
    endB--
  }
  const shared = start + (before.length - endA)
  // Paragraphs with little in common are simply different paragraphs.
  if (shared < Math.max(before.length, after.length) * 0.35) return null
  while (start > 0 && /\S/.test(before[start - 1]!)) start--
  while (endA < before.length && /\S/.test(before[endA]!)) {
    endA++
    endB++
  }
  return { before: [start, endA], after: [start, endB] }
}

/**
 * Compare two texts line by line. `context` is how many unchanged lines are
 * kept around each change.
 */
export function diffLines(before: string, after: string, context = 1): DiffResult {
  if (before === after) return { identical: true, added: 0, removed: 0, hunks: [], approximate: false }
  const a = before.replace(/\r\n?/g, '\n').split('\n')
  const b = after.replace(/\r\n?/g, '\n').split('\n')
  const ops: Op[] = []
  const state = { approximate: false }
  align(a, b, 0, a.length, 0, b.length, ops, state)
  const approximate = state.approximate

  const lines: DiffLine[] = ops.map((op) => ({
    kind: op.kind,
    text: op.kind === 'add' ? b[op.b]! : a[op.a]!,
    oldLine: op.a === -1 ? null : op.a + 1,
    newLine: op.b === -1 ? null : op.b + 1,
  }))

  // Pair up removed/added lines inside each change block to show what changed within a paragraph.
  for (let i = 0; i < lines.length; ) {
    if (lines[i]!.kind === 'same') {
      i++
      continue
    }
    let end = i
    while (end < lines.length && lines[end]!.kind !== 'same') end++
    const removed = lines.slice(i, end).filter((l) => l.kind === 'remove')
    const added = lines.slice(i, end).filter((l) => l.kind === 'add')
    for (let k = 0; k < Math.min(removed.length, added.length); k++) {
      const spans = changedSpans(removed[k]!.text, added[k]!.text)
      if (!spans) continue
      removed[k]!.mark = spans.before
      added[k]!.mark = spans.after
    }
    i = end
  }

  let added = 0
  let removed = 0
  const keep = new Uint8Array(lines.length)
  lines.forEach((line, i) => {
    if (line.kind === 'same') return
    if (line.kind === 'add') added++
    else removed++
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = 1
  })
  const hunks: DiffHunk[] = []
  let current: DiffLine[] | null = null
  lines.forEach((line, i) => {
    if (!keep[i]) {
      current = null
      return
    }
    if (!current) {
      current = []
      hunks.push({ lines: current })
    }
    current.push(line)
  })
  // Texts that differ only in line endings have no line-level changes to show.
  return { identical: added === 0 && removed === 0, added, removed, hunks, approximate }
}
