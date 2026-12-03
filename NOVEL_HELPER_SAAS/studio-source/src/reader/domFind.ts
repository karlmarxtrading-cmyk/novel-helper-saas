import { fold } from '../search/fold'
import type { SearchOptions } from '../search/search'

/**
 * Find-in-rendered-text for Read mode. Works on the DOM the reader actually
 * shows (so it matches what the eye sees), and paints matches with the CSS
 * Custom Highlight API — the React tree is never touched.
 */
interface TextIndex {
  plain: string
  folded: string
  nodes: Text[]
  /** For plain index i: which text node, and the offset inside it. */
  nodeAt: Uint32Array
  offsetAt: Uint32Array
}

const BLOCK = 'p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,pre,hr,tr'

function buildIndex(root: HTMLElement): TextIndex {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  const chars: string[] = []
  const nodeIdx: number[] = []
  const offsets: number[] = []
  let pendingSpace = false
  let lastBlock: Element | null = null
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const block = n.parentElement?.closest(BLOCK) ?? null
    if (block !== lastBlock) {
      pendingSpace = chars.length > 0
      lastBlock = block
    }
    const data = n.data
    const ni = nodes.push(n) - 1
    for (let i = 0; i < data.length; i++) {
      const c = data.charCodeAt(i)
      if (c === 32 || c === 10 || c === 9 || c === 13 || c === 0xa0) {
        pendingSpace = chars.length > 0
        continue
      }
      if (pendingSpace) {
        chars.push(' ')
        nodeIdx.push(ni)
        offsets.push(i)
        pendingSpace = false
      }
      chars.push(data[i]!)
      nodeIdx.push(ni)
      offsets.push(i)
    }
  }
  const plain = chars.join('')
  return { plain, folded: fold(plain), nodes, nodeAt: Uint32Array.from(nodeIdx), offsetAt: Uint32Array.from(offsets) }
}

const WORD = /[\p{L}\p{N}_]/u

export function findInDom(root: HTMLElement, query: string, options: SearchOptions): Range[] {
  const needleSource = query.replace(/\s+/g, ' ').trim()
  if (!needleSource) return []
  const index = buildIndex(root)
  const haystack = options.matchCase ? index.plain : index.folded
  const needle = options.matchCase ? needleSource : fold(needleSource)
  const ranges: Range[] = []
  for (let at = haystack.indexOf(needle); at !== -1 && ranges.length < 5000; at = haystack.indexOf(needle, at + needle.length)) {
    if (options.wholeWord) {
      const prev = index.plain[at - 1]
      const next = index.plain[at + needle.length]
      if ((prev && WORD.test(prev)) || (next && WORD.test(next))) continue
    }
    const last = at + needle.length - 1
    const range = document.createRange()
    range.setStart(index.nodes[index.nodeAt[at]!]!, index.offsetAt[at]!)
    range.setEnd(index.nodes[index.nodeAt[last]!]!, index.offsetAt[last]! + 1)
    ranges.push(range)
  }
  return ranges
}

const ALL = 'nh-find'
const CURRENT = 'nh-find-current'

interface HighlightRegistry {
  set(name: string, highlight: unknown): void
  delete(name: string): void
}
function registry(): { highlights: HighlightRegistry; Highlight: new (...ranges: Range[]) => unknown } | null {
  const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS
  const Ctor = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
  return css?.highlights && Ctor ? { highlights: css.highlights, Highlight: Ctor } : null
}

/** Paint all matches softly and the current one strongly. No-op where unsupported. */
export function paintMatches(ranges: Range[], current: number): void {
  const r = registry()
  if (!r) return
  if (!ranges.length) return clearMatches()
  r.highlights.set(ALL, new r.Highlight(...ranges))
  const active = ranges[current]
  if (active) r.highlights.set(CURRENT, new r.Highlight(active))
  else r.highlights.delete(CURRENT)
}

export function clearMatches(): void {
  const r = registry()
  r?.highlights.delete(ALL)
  r?.highlights.delete(CURRENT)
}

/** Scroll a match to a comfortable reading position inside `scroller`. */
export function scrollRangeIntoView(range: Range, scroller: HTMLElement, smooth: boolean): void {
  const rect = range.getBoundingClientRect()
  const box = scroller.getBoundingClientRect()
  if (rect.top >= box.top + 72 && rect.bottom <= box.bottom - 96) return
  const top = rect.top - box.top + scroller.scrollTop - box.height * 0.36
  scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
}
