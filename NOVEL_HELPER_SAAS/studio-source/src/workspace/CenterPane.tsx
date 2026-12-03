import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-CenterPane'
import type { EditorView } from '@codemirror/view'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react'
import { findSegment, segmentText } from '../document'
import { MarkdownEditor, type EditorHandle } from '../editor/MarkdownEditor'
import { Reader } from '../reader/Reader'
import { editorBridge } from './editorBridge'
import { ScrollSync } from './scrollSync'
import { workspace } from './store'
import { useWorkspace } from './useWorkspace'

const onEditorChange = (id: string, text: string) => workspace.editText(id, text)
const onEditorTyping = () => workspace.typing()

/**
 * The manuscript itself: Read, Edit, or both side by side. The editor stays
 * mounted between Edit and Split, and the reader between Read and Split, so
 * switching modes never loses cursor, scroll position or undo history.
 */
export function CenterPane({ stacked }: { stacked: boolean }) {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const mode = useWorkspace((s) => s.mode)
  const settings = useWorkspace((s) => s.settings)
  const reveal = useWorkspace((s) => s.reveal)
  const search = useWorkspace((s) => s.search)
  const findOpen = useWorkspace((s) => s.ui.findOpen)
  const splitRatio = useWorkspace((s) => s.ui.splitRatio)

  const editor = useRef<EditorHandle>(null)
  const preview = useRef<HTMLDivElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const sync = useMemo(() => new ScrollSync(), [])

  const segment = doc ? findSegment(doc, activeId) : undefined
  const text = useMemo(() => (segment ? segmentText(segment) : ''), [segment])
  // The preview may lag a beat behind fast typing; the editor never waits for it.
  const previewText = useDeferredValue(text)

  const hits = useMemo(
    () => search.results.groups.find((g) => g.segmentId === activeId)?.hits ?? [],
    [search.results, activeId],
  )
  const activeHit = search.results.hits[search.active] ?? null
  const currentHit = activeHit && activeHit.segmentId === activeId ? activeHit : null

  // Let commands and the store reach the editor.
  useEffect(() => {
    editorBridge.current = editor.current
    workspace.registerFlusher(() => editor.current?.flush())
    return () => {
      editorBridge.current = null
      workspace.registerFlusher(null)
    }
  })

  // Bring search hits and outline targets into view in the source editor.
  const lastReveal = useRef(0)
  useEffect(() => {
    if (!reveal || mode === 'read' || reveal.segmentId !== activeId || reveal.nonce === lastReveal.current) return
    lastReveal.current = reveal.nonce
    sync.driver = 'editor'
    if (reveal.kind === 'range') editor.current?.revealRange(reveal.from, reveal.to)
    else {
      editor.current?.revealLine(reveal.line)
      // After any dialog that led here has finished closing.
      if (reveal.focusEditor) setTimeout(() => editor.current?.focus(), 0)
    }
  }, [reveal, mode, activeId, sync])

  // Entering Edit puts the cursor in the text.
  useEffect(() => {
    if (mode === 'edit' && document.activeElement === document.body) editor.current?.focus()
  }, [mode, activeId])

  useEffect(() => sync.invalidate(), [previewText, splitRatio, settings, sync, mode, stacked])
  const onRendered = useCallback(() => sync.invalidate(), [sync])

  const syncOn = mode === 'split' && settings.syncScroll
  const onEditorScroll = useCallback(
    (view: EditorView) => {
      if (syncOn && preview.current) sync.fromEditor(view, preview.current)
    },
    [syncOn, sync],
  )
  const onPreviewScroll = useCallback(
    (el: HTMLDivElement) => {
      const view = editor.current?.view()
      if (syncOn && view) sync.fromPreview(el, view)
    },
    [syncOn, sync],
  )

  const startDivider = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = container.current?.getBoundingClientRect()
    if (!box) return
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    document.body.classList.add('is-resizing')
    const move = (ev: PointerEvent) =>
      workspace.resize({ splitRatio: stacked ? (ev.clientY - box.top) / box.height : (ev.clientX - box.left) / box.width })
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      document.body.classList.remove('is-resizing')
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop, { once: true })
    handle.addEventListener('pointercancel', stop, { once: true })
  }

  if (!doc || !segment) {
    return (
      <div className="center-empty">
        <p>{uiText("thisManuscriptHasNoChaptersYet")}</p>
        <button type="button" className="btn btn-primary" onClick={() => workspace.openDialog('new-chapter')}>{uiText("newChapter")}</button>
      </div>
    )
  }

  const showEditor = mode !== 'read'
  const showReader = mode !== 'edit'
  return (
    <div
      ref={container}
      className={`center mode-${mode}${stacked ? ' is-stacked' : ''}`}
      style={mode === 'split' ? ({ '--split': `${(splitRatio * 100).toFixed(2)}%` } as React.CSSProperties) : undefined}
    >
      {showEditor && (
        <div
          className={`pane pane-editor editor-font-${settings.editorFont}`}
          style={{ '--editor-size': `${settings.editorSize}px` } as React.CSSProperties}
          onPointerEnter={() => (sync.driver = 'editor')}
          onWheel={() => (sync.driver = 'editor')}
          onTouchStart={() => (sync.driver = 'editor')}
          onKeyDown={() => (sync.driver = 'editor')}
        >
          <MarkdownEditor
            ref={editor}
            docId={segment.id}
            value={text}
            onChange={onEditorChange}
            onTyping={onEditorTyping}
            lineWrap={settings.lineWrap}
            lineNumbers={settings.lineNumbers}
            hits={hits}
            currentHit={currentHit}
            onScroll={onEditorScroll}
          />
        </div>
      )}
      {mode === 'split' && (
        <div
          className="split-divider"
          role="separator"
          aria-orientation={stacked ? 'horizontal' : 'vertical'}
          aria-label={uiText("resizeSourceAndPreview")}
          aria-valuenow={Math.round(splitRatio * 100)}
          aria-valuemin={25}
          aria-valuemax={75}
          tabIndex={0}
          onPointerDown={startDivider}
          onDoubleClick={() => workspace.resize({ splitRatio: 0.5 })}
          onKeyDown={(e) => {
            const back = stacked ? 'ArrowUp' : 'ArrowLeft'
            const forward = stacked ? 'ArrowDown' : 'ArrowRight'
            if (e.key === back || e.key === forward) {
              e.preventDefault()
              workspace.resize({ splitRatio: splitRatio + (e.key === forward ? 0.03 : -0.03) })
            }
          }}
        />
      )}
      {showReader && (
        <div
          className={`pane pane-reader reader-font-${settings.readerFont}`}
          style={
            {
              '--reader-size': `${settings.readerSize}px`,
              '--reader-leading': settings.readerLeading,
              '--reader-measure': `${settings.readerMeasure}ch`,
            } as React.CSSProperties
          }
          onPointerEnter={() => (sync.driver = 'preview')}
          onWheel={() => (sync.driver = 'preview')}
          onTouchStart={() => (sync.driver = 'preview')}
          onKeyDown={() => (sync.driver = 'preview')}
        >
          <Reader
            doc={doc}
            segment={segment}
            variant={mode === 'read' ? 'read' : 'preview'}
            text={mode === 'read' ? text : previewText}
            scrollerRef={preview}
            onScroll={onPreviewScroll}
            reveal={reveal}
            searchQuery={search.query}
            searchOptions={search.options}
            searchHits={hits}
            activeHit={currentHit}
            findOpen={findOpen}
            onRendered={onRendered}
          />
        </div>
      )}
    </div>
  )
}
