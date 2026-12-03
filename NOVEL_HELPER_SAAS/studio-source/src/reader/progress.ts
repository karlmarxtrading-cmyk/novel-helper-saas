/**
 * Reading position per chapter.
 *
 * Within a session the exact scroll offset is remembered, so returning to a
 * chapter resumes where you left off. Across sessions the local vault keeps
 * the position as a share of the chapter's height (0–1), which still lands in
 * the right place when the window or the font size has changed.
 */
const positions = new Map<string, number>()
const ratios = new Map<string, number>()
/** Positions brought back from the vault that have not been applied to the page yet. */
const restored = new Map<string, number>()
let progress = 0
const listeners = new Set<() => void>()
let onPositionChange: (() => void) | null = null

export const readingProgress = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  /** 0–100, how far through the current chapter the reader has scrolled. */
  get: () => progress,
  set(value: number) {
    const rounded = Math.max(0, Math.min(100, Math.round(value)))
    if (rounded === progress) return
    progress = rounded
    listeners.forEach((l) => l())
  },
  remember(segmentId: string, scrollTop: number, ratio: number) {
    restored.delete(segmentId)
    if (positions.get(segmentId) === scrollTop) return
    positions.set(segmentId, scrollTop)
    if (scrollTop > 0) ratios.set(segmentId, Math.max(0, Math.min(1, Math.round(ratio * 10000) / 10000)))
    else ratios.delete(segmentId)
    onPositionChange?.()
  },
  recall: (segmentId: string) => positions.get(segmentId) ?? 0,
  /** A position restored from the vault for this chapter, if it is still waiting to be applied. */
  restoredRatio: (segmentId: string) => restored.get(segmentId),
  /** Everything worth storing: chapter id → share of the chapter that has been read past. */
  snapshot(): Record<string, number> {
    return Object.fromEntries([...restored, ...ratios])
  },
  /** Replace all positions with ones loaded from the vault. */
  restore(saved: Record<string, number>) {
    positions.clear()
    ratios.clear()
    restored.clear()
    for (const [id, ratio] of Object.entries(saved)) if (typeof ratio === 'number' && ratio > 0 && ratio <= 1) restored.set(id, ratio)
  },
  forgetAll() {
    positions.clear()
    ratios.clear()
    restored.clear()
  },
  /** The workspace store listens here so positions reach the vault. */
  onChange(listener: (() => void) | null) {
    onPositionChange = listener
  },
}
