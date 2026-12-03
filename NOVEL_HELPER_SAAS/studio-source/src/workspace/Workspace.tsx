import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-Workspace'
import { useEffect } from 'react'
import { Icon } from '../components/Icon'
import { findSegment, segmentLabel } from '../document'
import { clearEditorCache } from '../editor/MarkdownEditor'
import { COMPACT_QUERY, MEDIUM_QUERY, useMediaQuery } from '../hooks/useMediaQuery'
import { Inspector } from '../inspector/Inspector'
import { ChapterNavigator } from '../navigator/ChapterNavigator'
import { CenterPane } from './CenterPane'
import { Header } from './Header'
import { Resizer } from './Resizer'
import { SaveState } from './SaveState'
import { StatusBar } from './StatusBar'
import { workspace } from './store'
import { useWorkspace } from './useWorkspace'

/** Shown instead of the toolbar in focus mode: just enough to know where you are. */
function FocusBar() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const segment = doc ? findSegment(doc, activeId) : undefined
  return (
    <div className="focus-bar">
      <span className="focus-title">{doc && segment ? segmentLabel(segment, doc).full : ''}</span>
      <SaveState />
      <button type="button" className="btn btn-sm btn-quiet" onClick={() => workspace.setFocusMode(false)} data-tip={uiText("leaveFocusMode")} data-tip-kbd="Esc">
        <Icon name="x" size={14} /> {uiText("exitFocus")}</button>
    </div>
  )
}

/**
 * The open-manuscript layout: chapters · manuscript · outline, under a compact
 * toolbar. Side panels become drawers on narrower screens.
 */
export function Workspace() {
  useLocale()
  const docKey = useWorkspace((s) => s.docKey)
  const ui = useWorkspace((s) => s.ui)
  const compact = useMediaQuery(COMPACT_QUERY)
  const medium = useMediaQuery(MEDIUM_QUERY)

  // Editor undo stacks belong to one manuscript and start fresh with the next.
  // (Reading and cursor positions are managed by the store, which restores them from the vault.)
  useEffect(() => () => clearEditorCache(), [docKey])

  // Drawers only exist on small screens.
  useEffect(() => {
    if ((!compact && ui.drawer === 'chapters') || (!medium && ui.drawer === 'inspector')) workspace.setDrawer('none')
  }, [compact, medium, ui.drawer])

  const focus = ui.focusMode
  const sidebarAsDrawer = compact
  const inspectorAsDrawer = medium
  const showSidebar = !focus && (sidebarAsDrawer ? ui.drawer === 'chapters' : ui.sidebarOpen)
  const showInspector = !focus && (inspectorAsDrawer ? ui.drawer === 'inspector' : ui.inspectorOpen)

  return (
    <div
      className={`workspace${focus ? ' is-focus' : ''}${compact ? ' is-compact' : ''}`}
      style={
        {
          '--sidebar-w': showSidebar && !sidebarAsDrawer ? `${ui.sidebarWidth}px` : '0px',
          '--inspector-w': showInspector && !inspectorAsDrawer ? `${ui.inspectorWidth}px` : '0px',
        } as React.CSSProperties
      }
    >
      <a
        href="#manuscript"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('manuscript')?.querySelector<HTMLElement>('.reader-scroll, .cm-content')?.focus()
        }}
      >{uiText("skipToTheManuscript")}</a>
      {focus ? <FocusBar /> : <Header />}

      <div className="workspace-body">
        {(sidebarAsDrawer || inspectorAsDrawer) && ui.drawer !== 'none' && !focus && (
          <div className="scrim" onClick={() => workspace.setDrawer('none')} aria-hidden="true" />
        )}

        <div className={`side side-left${sidebarAsDrawer ? ' is-drawer' : ''}${showSidebar ? ' is-open' : ''}`} inert={!showSidebar}>
          <ChapterNavigator />
        </div>
        {showSidebar && !sidebarAsDrawer && (
          <Resizer side="left" width={ui.sidebarWidth} onResize={(w) => workspace.resize({ sidebarWidth: w })} label={uiText("resizeChapterSidebar")} />
        )}

        <main id="manuscript" className="workspace-main" key={docKey}>
          <CenterPane stacked={compact} />
        </main>

        {showInspector && !inspectorAsDrawer && (
          <Resizer side="right" width={ui.inspectorWidth} onResize={(w) => workspace.resize({ inspectorWidth: w })} label={uiText("resizeOutlinePanel")} />
        )}
        <div className={`side side-right${inspectorAsDrawer ? ' is-drawer' : ''}${showInspector ? ' is-open' : ''}`} inert={!showInspector}>
          <Inspector visible={showInspector} onClose={() => workspace.closeInspector()} />
        </div>
      </div>

      {!focus && <StatusBar />}
    </div>
  )
}
