/**
 * Maps between source lines and rendered blocks. Every chunk wrapper carries
 * `data-start` (its first source line) and every top-level block inside it
 * `data-l` (its line within the chunk).
 */
export interface BlockRef {
  el: HTMLElement
  line: number
}

export function collectBlocks(root: HTMLElement): BlockRef[] {
  const blocks: BlockRef[] = []
  for (const chunk of root.querySelectorAll<HTMLElement>('.md-chunk')) {
    const start = Number(chunk.dataset.start) || 1
    for (const el of chunk.querySelectorAll<HTMLElement>(':scope > [data-l]')) {
      blocks.push({ el, line: start + Number(el.dataset.l) - 1 })
    }
  }
  return blocks
}

/** Index of the last block that starts at or before `line` (0 when none do). */
export function blockIndexForLine(blocks: BlockRef[], line: number): number {
  let lo = 0
  let hi = blocks.length - 1
  let found = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (blocks[mid]!.line <= line) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

/** Offset of an element's top edge within a scroll container's content. */
export function topWithin(el: HTMLElement, scroller: HTMLElement): number {
  return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
}
