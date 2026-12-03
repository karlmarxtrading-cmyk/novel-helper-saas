/**
 * Cursor and selection information, published by the editor and read by the
 * status bar. Kept outside the workspace store because it changes on every
 * cursor movement and only one small component cares.
 */
export interface EditorStatus {
  line: number
  column: number
  /** Characters and words in the current selection (0 when nothing is selected). */
  selectedChars: number
  selectedWords: number
  focused: boolean
}

let current: EditorStatus | null = null
const listeners = new Set<() => void>()

export const editorStatus = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  get: () => current,
  set(next: EditorStatus | null) {
    if (
      next &&
      current &&
      next.line === current.line &&
      next.column === current.column &&
      next.selectedChars === current.selectedChars &&
      next.selectedWords === current.selectedWords &&
      next.focused === current.focused
    )
      return
    current = next
    listeners.forEach((l) => l())
  },
}
