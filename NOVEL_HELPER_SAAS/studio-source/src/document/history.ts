import { applyPatch, type Change, type Patch } from './mutations'
import type { MarkdownDocument } from './types'

/**
 * Session-only undo/redo for structural edits (move, rename, duplicate,
 * insert, delete, renumber). Text edits inside a chapter are handled by the
 * editor's own history. Neither survives a reload — going back across
 * sessions is what Revision History (snapshots in the local vault) is for.
 */
export interface HistoryEntry {
  label: string
  patch: Patch
  /** Chapter to show after applying this entry. */
  focusId: string | null
}

export interface History {
  undo: readonly HistoryEntry[]
  redo: readonly HistoryEntry[]
}

export const EMPTY_HISTORY: History = { undo: [], redo: [] }
const LIMIT = 200

/** Record a change that was just applied. `activeId` is what was open before it. */
export function record(history: History, change: Change, activeId: string | null): History {
  const entry: HistoryEntry = { label: change.label, patch: change.undo, focusId: activeId }
  return { undo: [...history.undo.slice(-(LIMIT - 1)), entry], redo: [] }
}

export interface Step {
  doc: MarkdownDocument
  history: History
  label: string
  focusId: string | null
}

export function undo(doc: MarkdownDocument, history: History, activeId: string | null): Step | null {
  const entry = history.undo.at(-1)
  if (!entry) return null
  const { doc: next, inverse } = applyPatch(doc, entry.patch)
  return {
    doc: next,
    history: {
      undo: history.undo.slice(0, -1),
      redo: [...history.redo, { label: entry.label, patch: inverse, focusId: activeId }],
    },
    label: entry.label,
    focusId: entry.focusId,
  }
}

export function redo(doc: MarkdownDocument, history: History, activeId: string | null): Step | null {
  const entry = history.redo.at(-1)
  if (!entry) return null
  const { doc: next, inverse } = applyPatch(doc, entry.patch)
  return {
    doc: next,
    history: {
      undo: [...history.undo, { label: entry.label, patch: inverse, focusId: activeId }],
      redo: history.redo.slice(0, -1),
    },
    label: entry.label,
    focusId: entry.focusId,
  }
}
