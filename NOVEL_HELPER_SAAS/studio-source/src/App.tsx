import { useLocale } from './i18n'
import { uiText } from './i18n/messages/App'
import { OfflineStatus } from './app/OfflineStatus'
import { useInspectDeterrent } from './app/inspectDeterrent'
import { useEffect, useRef, useState } from 'react'
import { useShortcuts } from './app/useShortcuts'
import { toast } from './components/feedback'
import { toFileError } from './file/errors'
import { FeedbackHost } from './components/FeedbackHost'
import { Icon } from './components/Icon'
import { TooltipHost } from './components/Tooltip'
import { CommandPalette } from './dialogs/CommandPalette'
import { HistoryDialog } from './dialogs/HistoryDialog'
import { NewChapterDialog } from './dialogs/NewChapterDialog'
import { RenameDialog } from './dialogs/RenameDialog'
import { ReplaceDialog } from './dialogs/ReplaceDialog'
import { ShortcutsDialog } from './dialogs/ShortcutsDialog'
import { StatsDialog } from './dialogs/StatsDialog'
import { StorageDialog } from './dialogs/StorageDialog'
import { dragHasFiles, onLaunchFile, pickFromDrop } from './file/open'
import { Landing } from './landing/Landing'
import { workspace } from './workspace/store'
import { useWorkspace } from './workspace/useWorkspace'
import { Workspace } from './workspace/Workspace'

const THEME_COLOR = { light: '#f3f0e8', dark: '#181715' }

export function App() {
  useLocale()
  const hasDoc = useWorkspace((s) => !!s.doc)
  const booting = useWorkspace((s) => s.boot === 'starting')
  const opening = useWorkspace((s) => s.opening)
  const theme = useWorkspace((s) => s.settings.theme)
  const fileName = useWorkspace((s) => (s.doc ? (s.external.kind === 'none' ? s.project?.title : s.doc.meta.fileName) : undefined))
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  useShortcuts()
  useInspectDeterrent()

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.colorScheme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  }, [theme])

  useEffect(() => {
    document.title = fileName ? `${fileName} — Novel Helper` : 'Novel Helper'
  }, [fileName])

  // Lifecycle saving. Work is stored continuously while typing; these events
  // make sure the last moments are stored too, at the points where a page can
  // actually disappear. `beforeunload` is not one of them — it does not fire
  // reliably (never on mobile), so it is used only for its warning.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        workspace.securePrefs()
        workspace.secure('hidden')
      } else {
        workspace.resumed()
      }
    }
    const onPageHide = () => {
      workspace.securePrefs()
      workspace.secure('pagehide')
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) workspace.resumed()
    }
    const onFocus = () => void workspace.checkExternal()
    // The browser's own "Leave site?" question — asked only when leaving would
    // really lose something: local storage is unavailable or has failed.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!workspace.wouldLoseWorkOnExit()) return
      e.preventDefault()
      e.returnValue = ''
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('focus', onFocus)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [])

  // Files opened from the OS when installed as an app ("Open with Novel Helper").
  useEffect(() => onLaunchFile((picked) => void workspace.openPicked(picked), (cause) => {
    toast(() => {
      const error = toFileError(cause, 'read')
      return { kind: 'error', message: error.title, detail: error.message }
    })
  }), [])

  // Drop a Markdown file anywhere.
  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      dragDepth.current += 1
      setDragging(true)
    }
    const onOver = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
    }
    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      // A dropped file always means "open this" (a manuscript, or a backup) — it
      // must never be pasted into the chapter being edited, so the editor does not see it.
      e.stopPropagation()
      dragDepth.current = 0
      setDragging(false)
      // The handle request must start synchronously, inside the drop event.
      const pending = pickFromDrop(e.dataTransfer!)
      void pending.then((picked) => picked && workspace.openPicked(picked))
    }
    window.addEventListener('dragenter', onEnter, true)
    window.addEventListener('dragover', onOver, true)
    window.addEventListener('dragleave', onLeave, true)
    window.addEventListener('drop', onDrop, true)
    return () => {
      window.removeEventListener('dragenter', onEnter, true)
      window.removeEventListener('dragover', onOver, true)
      window.removeEventListener('dragleave', onLeave, true)
      window.removeEventListener('drop', onDrop, true)
    }
  }, [])

  return (
    <>
      {hasDoc ? <Workspace /> : booting ? <div className="boot" aria-busy="true" aria-label={uiText("openingNovelHelper")} /> : <Landing dragging={dragging} />}
      {hasDoc && (dragging || opening) && (
        <div className="drop-overlay" role="status">
          <div className="drop-card">
            <Icon name="file" size={22} />
            <span>{opening ? uiText("opening", opening) : uiText("dropToOpenThisFile")}</span>
          </div>
        </div>
      )}
      <CommandPalette />
      <NewChapterDialog />
      <StatsDialog />
      <ShortcutsDialog />
      <HistoryDialog />
      <ReplaceDialog />
      <RenameDialog />
      <StorageDialog />
      <OfflineStatus />
      <FeedbackHost />
      <TooltipHost />
    </>
  )
}
