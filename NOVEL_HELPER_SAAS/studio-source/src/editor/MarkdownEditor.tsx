import { useLocale } from '../i18n'
import { openSearchPanel } from '@codemirror/search'
import { EditorSelection, EditorState, Transaction, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { countWords } from '../stats/textStats'
import {
  editorExtensions,
  gutterCompartment,
  editorLanguage, languageCompartment,
  gutterExtension,
  setHits,
  wrapCompartment,
  wrapExtension,
  type HitRange,
} from './extensions'
import { editorPositions } from './positions'
import { editorStatus } from './status'

export interface EditorHandle {
  focus(): void
  openSearch(): void
  /** Push not-yet-reported typing to onChange right now. */
  flush(): void
  /** Select a range and bring it to the middle of the view. */
  revealRange(from: number, to: number): void
  /** Put the cursor at the start of a 1-based line and bring it to the top. */
  revealLine(line: number): void
  view(): EditorView | null
}

interface Props {
  ref?: Ref<EditorHandle>
  /** Identity of the text being edited. Changing it swaps in that chapter's own state and undo history. */
  docId: string
  /** Current text ("\n" line breaks). */
  value: string
  onChange: (docId: string, text: string) => void
  /** Called at once when typing starts, before the (debounced) onChange. */
  onTyping?: () => void
  lineWrap: boolean
  lineNumbers: boolean
  hits?: readonly HitRange[]
  currentHit?: HitRange | null
  onScroll?: (view: EditorView) => void
  autoFocus?: boolean
}

/** How long typing may run ahead of the store. Typing itself never waits. */
const SYNC_DELAY = 220

interface Cached {
  state: EditorState
  scrollTop: number
}

/**
 * Per-chapter editor states for the current session, so undo history, cursor
 * and scroll position survive switching chapters. Memory only; dropped when
 * another manuscript is opened. (Cursor and scroll position alone are also
 * kept in the local vault — see positions.ts — and survive a restart.)
 */
const stateCache = new Map<string, Cached>()
export function clearEditorCache() {
  stateCache.clear()
}

/** A new editor state for a chapter, with the cursor where it was last left. */
function freshState(docId: string, value: string): { state: EditorState; scrollTop: number } {
  const saved = editorPositions.recall(docId)
  const at = (n: number) => Math.max(0, Math.min(value.length, Math.round(n)))
  return {
    state: EditorState.create({
      doc: value,
      extensions: sharedExtensions,
      selection: saved ? EditorSelection.single(at(saved.anchor), at(saved.head)) : undefined,
    }),
    scrollTop: saved?.top ?? 0,
  }
}

/**
 * The extension set is built once and shared by every chapter state, so a
 * cached state stays valid when the editor is unmounted (Read mode) and
 * mounted again. Its listeners forward to whichever editor is mounted.
 */
interface Sink {
  changed(): void
  status(view: EditorView): void
  blur(): void
}
let sink: Sink | null = null
const sharedExtensions: Extension = editorExtensions({ lineWrap: true, lineNumbers: false }, [
  EditorView.updateListener.of((update) => {
    if (update.docChanged && update.transactions.some((tr) => !tr.annotation(Transaction.remote))) sink?.changed()
    if (update.selectionSet || update.docChanged || update.focusChanged) sink?.status(update.view)
  }),
  EditorView.domEventHandlers({ blur: () => void sink?.blur() }),
])

/** Smallest single replacement that turns `a` into `b`. */
function diff(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null
  let start = 0
  const max = Math.min(a.length, b.length)
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--
    endB--
  }
  return { from: start, to: endA, insert: b.slice(start, endB) }
}

/**
 * The Markdown source editor (CodeMirror 6).
 *
 * It is "controlled" only loosely: the editor owns the text while the user
 * types and reports it a moment later; a `value` that differs from what the
 * editor last reported (a rename, an undo of a structural change) is applied
 * as a minimal change so cursor and history are preserved.
 */
export function MarkdownEditor({
  ref,
  docId,
  value,
  onChange,
  onTyping,
  lineWrap,
  lineNumbers,
  hits,
  currentHit,
  onScroll,
  autoFocus,
}: Props) {
  const uiLocale = useLocale()
  useLayoutEffect(() => {
    viewRef.current?.dispatch({ effects: languageCompartment.reconfigure(editorLanguage()) })
  }, [uiLocale])
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const live = useRef({ docId, onChange, onTyping, onScroll, reported: value, timer: 0 as number, pending: false })
  live.current.onChange = onChange
  live.current.onTyping = onTyping
  live.current.onScroll = onScroll

  const flush = () => {
    const l = live.current
    const view = viewRef.current
    window.clearTimeout(l.timer)
    if (!l.pending || !view) return
    l.pending = false
    l.reported = view.state.doc.toString()
    l.onChange(l.docId, l.reported)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  const publishStatus = (view: EditorView) => {
    const sel = view.state.selection.main
    const line = view.state.doc.lineAt(sel.head)
    let chars = 0
    let words = 0
    for (const r of view.state.selection.ranges) {
      if (r.empty) continue
      chars += r.to - r.from
      // Selection statistics are for passages, not whole books.
      if (r.to - r.from < 400_000) words += countWords(view.state.sliceDoc(r.from, r.to))
    }
    editorStatus.set({ line: line.number, column: sel.head - line.from + 1, selectedChars: chars, selectedWords: words, focused: view.hasFocus })
    editorPositions.remember(live.current.docId, { anchor: sel.anchor, head: sel.head, top: Math.round(view.scrollDOM.scrollTop) })
  }

  // Create the view once.
  useLayoutEffect(() => {
    sink = {
      changed: () => {
        const l = live.current
        if (!l.pending) l.onTyping?.()
        l.pending = true
        window.clearTimeout(l.timer)
        l.timer = window.setTimeout(() => flushRef.current(), SYNC_DELAY)
      },
      status: publishStatus,
      blur: () => flushRef.current(),
    }
    const cached = stateCache.get(docId)
    const initial = cached && cached.state.doc.toString() === value ? cached : freshState(docId, value)
    const view = new EditorView({ state: initial.state, parent: host.current! })
    view.scrollDOM.tabIndex = 0
    viewRef.current = view
    view.dispatch({
      effects: [languageCompartment.reconfigure(editorLanguage()), wrapCompartment.reconfigure(wrapExtension(lineWrap)), gutterCompartment.reconfigure(gutterExtension(lineNumbers))],
    })
    // After layout, so the editor knows its real height.
    if (initial.scrollTop) view.requestMeasure({ read: () => null, write: () => void (view.scrollDOM.scrollTop = initial.scrollTop) })
    view.scrollDOM.scrollTop = initial.scrollTop
    let scrollFrame = 0
    view.scrollDOM.addEventListener(
      'scroll',
      () => {
        live.current.onScroll?.(view)
        cancelAnimationFrame(scrollFrame)
        scrollFrame = requestAnimationFrame(() => {
          const sel = view.state.selection.main
          editorPositions.remember(live.current.docId, { anchor: sel.anchor, head: sel.head, top: Math.round(view.scrollDOM.scrollTop) })
        })
      },
      { passive: true },
    )
    publishStatus(view)
    if (autoFocus && !document.querySelector('dialog[open]')) view.focus()
    return () => {
      flushRef.current()
      stateCache.set(live.current.docId, { state: view.state, scrollTop: view.scrollDOM.scrollTop })
      view.destroy()
      viewRef.current = null
      sink = null
      editorStatus.set(null)
    }
    // The view is created once; later prop changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Switch chapter: park the old state, bring in the new one.
  useLayoutEffect(() => {
    const view = viewRef.current
    const l = live.current
    if (!view || l.docId === docId) return
    flushRef.current()
    stateCache.set(l.docId, { state: view.state, scrollTop: view.scrollDOM.scrollTop })
    const cached = stateCache.get(docId)
    const next = cached && cached.state.doc.toString() === value ? cached : freshState(docId, value)
    view.setState(next.state)
    view.dispatch({
      effects: [languageCompartment.reconfigure(editorLanguage()), wrapCompartment.reconfigure(wrapExtension(lineWrap)), gutterCompartment.reconfigure(gutterExtension(lineNumbers))],
    })
    l.docId = docId
    view.scrollDOM.scrollTop = next.scrollTop
    l.reported = value
    l.pending = false
    publishStatus(view)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  // External text change for the same chapter (rename, renumber, structural undo).
  useEffect(() => {
    const view = viewRef.current
    const l = live.current
    if (!view || l.docId !== docId || l.pending || value === l.reported) return
    const change = diff(view.state.doc.toString(), value)
    l.reported = value
    if (change) view.dispatch({ changes: change, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] })
  }, [docId, value])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: wrapCompartment.reconfigure(wrapExtension(lineWrap)) })
  }, [lineWrap])
  useEffect(() => {
    viewRef.current?.dispatch({ effects: gutterCompartment.reconfigure(gutterExtension(lineNumbers)) })
  }, [lineNumbers])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setHits.of({ hits: hits ?? [], current: currentHit ?? null }) })
  }, [hits, currentHit, docId])

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      openSearch: () => {
        const view = viewRef.current
        if (!view) return
        view.focus()
        openSearchPanel(view)
      },
      flush: () => flushRef.current(),
      revealRange: (from, to) => {
        const view = viewRef.current
        if (!view) return
        const max = view.state.doc.length
        const range = EditorSelection.range(Math.min(from, max), Math.min(to, max))
        view.dispatch({ selection: range, effects: EditorView.scrollIntoView(range, { y: 'center' }) })
      },
      revealLine: (line) => {
        const view = viewRef.current
        if (!view) return
        const target = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
        view.dispatch({
          selection: { anchor: target.from },
          effects: EditorView.scrollIntoView(target.from, { y: 'start', yMargin: 24 }),
        })
      },
      view: () => viewRef.current,
    }),
    [],
  )

  return <div ref={host} className="editor-host" />
}
