import { EditorSelection, type ChangeSpec } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'

/** Wrap each selection in `marker` — or unwrap it when it is already wrapped. */
function toggleWrap(marker: string): Command {
  return (view: EditorView) => {
    const { state } = view
    const tr = state.changeByRange((range) => {
      const len = marker.length
      const before = state.sliceDoc(range.from - len, range.from)
      const after = state.sliceDoc(range.to, range.to + len)
      if (before === marker && after === marker) {
        return {
          changes: [
            { from: range.from - len, to: range.from },
            { from: range.to, to: range.to + len },
          ],
          range: EditorSelection.range(range.from - len, range.to - len),
        }
      }
      const inner = state.sliceDoc(range.from, range.to)
      if (inner.length >= len * 2 && inner.startsWith(marker) && inner.endsWith(marker)) {
        return {
          changes: [
            { from: range.from, to: range.from + len },
            { from: range.to - len, to: range.to },
          ],
          range: EditorSelection.range(range.from, range.to - len * 2),
        }
      }
      return {
        changes: [
          { from: range.from, insert: marker },
          { from: range.to, insert: marker },
        ],
        range: EditorSelection.range(range.from + len, range.to + len),
      }
    })
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }))
    return true
  }
}

/** Add or remove a line prefix ("> ", "### ") on every selected line. */
function toggleLinePrefix(prefix: string, pattern: RegExp): Command {
  return (view: EditorView) => {
    const { state } = view
    const changes: ChangeSpec[] = []
    const seen = new Set<number>()
    const lines = []
    for (const range of state.selection.ranges) {
      for (let pos = range.from; pos <= range.to; ) {
        const line = state.doc.lineAt(pos)
        if (!seen.has(line.number)) {
          seen.add(line.number)
          lines.push(line)
        }
        pos = line.to + 1
      }
    }
    const allPrefixed = lines.every((l) => pattern.test(l.text))
    for (const line of lines) {
      const existing = pattern.exec(line.text)
      if (allPrefixed && existing) changes.push({ from: line.from, to: line.from + existing[0].length })
      else if (!allPrefixed) {
        const other = /^(?:#{1,6}[ \t]+|>[ \t]?)/.exec(line.text)
        changes.push({ from: line.from, to: line.from + (other && !existing ? other[0].length : 0), insert: existing ? '' : prefix })
      }
    }
    if (!changes.length) return false
    view.dispatch({ changes, scrollIntoView: true, userEvent: 'input.format' })
    return true
  }
}

export const toggleBold = toggleWrap('**')
export const toggleItalic = toggleWrap('*')
export const toggleCode = toggleWrap('`')
export const toggleQuote = toggleLinePrefix('> ', /^>[ \t]?/)
export const toggleSectionHeading = toggleLinePrefix('### ', /^###[ \t]+/)

/** Insert a scene break on its own line. */
export const insertSceneBreak: Command = (view) => {
  const { state } = view
  const line = state.doc.lineAt(state.selection.main.head)
  const insert = (line.text.trim() ? '\n\n' : '') + '---\n\n'
  const at = line.text.trim() ? line.to : line.from
  view.dispatch({
    changes: { from: at, to: line.text.trim() ? at : line.to, insert },
    selection: { anchor: at + insert.length },
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}
