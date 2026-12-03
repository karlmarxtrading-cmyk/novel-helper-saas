import type { EditorPosition } from '../vault/types'

/**
 * Cursor and scroll position of the source editor, per chapter. The editor
 * keeps its full state (undo history included) in memory for the session;
 * this is the small part worth keeping across sessions, so reopening a
 * manuscript puts the cursor back where the writing stopped.
 */
const positions = new Map<string, EditorPosition>()
let onPositionChange: (() => void) | null = null

export const editorPositions = {
  remember(segmentId: string, position: EditorPosition) {
    const old = positions.get(segmentId)
    if (old && old.anchor === position.anchor && old.head === position.head && old.top === position.top) return
    positions.set(segmentId, position)
    onPositionChange?.()
  },
  recall: (segmentId: string) => positions.get(segmentId),
  snapshot: (): Record<string, EditorPosition> => Object.fromEntries(positions),
  restore(saved: Record<string, EditorPosition>) {
    positions.clear()
    for (const [id, p] of Object.entries(saved)) {
      if (p && Number.isFinite(p.anchor) && Number.isFinite(p.head) && Number.isFinite(p.top)) positions.set(id, { anchor: p.anchor, head: p.head, top: p.top })
    }
  },
  forgetAll() {
    positions.clear()
  },
  onChange(listener: (() => void) | null) {
    onPositionChange = listener
  },
}
