import { EditorSelection } from '@codemirror/state'
import { flushSync } from 'react-dom'
import { editorBridge } from './editorBridge'
import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-Header'
import { useMemo, useRef, useState } from 'react'
import { buildCommands } from '../app/commands'
import { Icon } from '../components/Icon'
import { MenuButton, type MenuItem } from '../components/Menu'
import { canPickSaveLocation } from '../file/capabilities'
import { COMPACT_QUERY, MEDIUM_QUERY, useMediaQuery } from '../hooks/useMediaQuery'
import { SaveState } from './SaveState'
import { workspace } from './store'
import type { Mode } from './types'
import { TypographyPopover } from './TypographyPopover'
import { useWorkspace } from './useWorkspace'

const MODES: { id: Mode; label: string; icon: 'book' | 'code' | 'split'; kbd: string }[] = [
  { id: 'read', get label() { return uiText("read") }, icon: 'book', kbd: 'Mod+1' },
  { id: 'edit', get label() { return uiText("edit") }, icon: 'code', kbd: 'Mod+2' },
  { id: 'split', get label() { return uiText("split") }, icon: 'split', kbd: 'Mod+3' },
]

function ModeSwitch() {
  useLocale()
  const mode = useWorkspace((s) => s.mode)
  return (
    <div className="segmented mode-switch" role="radiogroup" aria-label={uiText("workspaceMode")}>
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mode === m.id}
          aria-label={uiText("mode", m.label)}
          className={mode === m.id ? 'is-active' : ''}
          onClick={() => workspace.setMode(m.id)}
          data-tip={uiText("mode", m.label)}
          data-tip-kbd={m.kbd}
        >
          <Icon name={m.icon} size={15} />
          <span className="mode-label">{m.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Compact document toolbar: file, state, mode, and a handful of tools. */
export function Header() {
  useLocale()
  const state = useWorkspace((s) => s)
  const [typeAnchor, setTypeAnchor] = useState<DOMRect | null>(null)
  const returnToEditor = useRef<(() => void) | null>(null)
  const rememberEditor = () => {
    returnToEditor.current = null
    const view = editorBridge.current?.view()
    if (!view?.hasFocus) return
    const doc = view.state.doc
    let selection = view.state.selection
    const dom = window.getSelection()
    if (selection.ranges.length === 1 && dom?.anchorNode && dom.focusNode &&
        view.contentDOM.contains(dom.anchorNode) && view.contentDOM.contains(dom.focusNode)) {
      selection = EditorSelection.single(view.posAtDOM(dom.anchorNode, dom.anchorOffset), view.posAtDOM(dom.focusNode, dom.focusOffset))
    }
    const top = view.scrollDOM.scrollTop
    returnToEditor.current = () => {
      if (editorBridge.current?.view() !== view || view.state.doc !== doc) return
      view.focus()
      view.dispatch({selection})
      view.scrollDOM.scrollTop = top
    }
  }
  const closeTypography = () => {
    flushSync(() => setTypeAnchor(null))
    returnToEditor.current?.()
    returnToEditor.current = null
  }

  const { doc, ui, settings } = state
  const compactInspector = useMediaQuery(MEDIUM_QUERY)
  const compactSidebar = useMediaQuery(COMPACT_QUERY)
  const inspectorShowing = compactInspector ? ui.drawer === 'inspector' : ui.inspectorOpen
  const sidebarShowing = compactSidebar ? ui.drawer === 'chapters' : ui.sidebarOpen

  const menu = useMemo<MenuItem[]>(() => {
    const byId = new Map(buildCommands(state).map((c) => [c.id, c]))
    const item = (id: string, label?: string): MenuItem => {
      const c = byId.get(id)!
      return { label: label ?? c.title, icon: c.icon, shortcut: c.shortcut, disabled: c.disabled, onSelect: c.run }
    }
    return [
      item('open'),
      item('save-as'),
      item('download'),
      'separator',
      item('history'),
      item('backup'),
      item('storage'),
      'separator',
      item('new-chapter'),
      item('undo'),
      item('redo'),
      'separator',
      item('stats'),
      item('theme'),
      item('focus'),
      { label: uiText("commandPalette"), icon: 'command', shortcut: 'Mod+K', onSelect: () => workspace.openDialog('palette') },
      item('shortcuts'),
      'separator',
      item('close'),
    ]
  }, [state, getLocale()])

  if (!doc) return null
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className={`icon-btn${sidebarShowing ? ' is-on' : ''}`}
          onClick={() => workspace.toggleSidebar()}
          aria-label={sidebarShowing ? uiText("hideChapters") : uiText("showChapters")}
          aria-pressed={sidebarShowing}
          data-tip={uiText("chapters")}
          data-tip-kbd="Mod+\"
        >
          <Icon name="sidebar" />
        </button>
        <div className="doc-id">
          <span className="doc-name" data-tip={doc.meta.fileName} data-tip-truncated="">
            {state.external.kind === 'none' ? (state.project?.title ?? doc.meta.fileName) : doc.meta.fileName}
          </span>
          <SaveState />
        </div>
      </div>

      <ModeSwitch />

      <div className="topbar-right">
        <button type="button" className="icon-btn hide-sm" onClick={() => workspace.openDialog('palette')} aria-label={uiText("commandPalette")} data-tip={uiText("commandPalette")} data-tip-kbd="Mod+K">
          <Icon name="command" />
        </button>
        <button type="button" className="icon-btn" onClick={() => workspace.openSearch()} aria-label={uiText("searchManuscript")} data-tip={uiText("searchManuscript")} data-tip-kbd="Mod+Shift+F">
          <Icon name="search" />
        </button>
        <button type="button" className="icon-btn hide-md" onClick={() => workspace.openDialog('history')} aria-label={uiText("revisionHistory")} data-tip={uiText("revisionHistory")} data-tip-kbd="Mod+Shift+H">
          <Icon name="history" />
        </button>
        <button type="button" className="icon-btn hide-md" onClick={() => workspace.openDialog('stats')} aria-label={uiText("documentStatistics")} data-tip={uiText("statistics")}>
          <Icon name="chart" />
        </button>
        <button
          type="button"
          className={`icon-btn hide-sm${typeAnchor ? ' is-open' : ''}`}
          onPointerDown={rememberEditor}
          onClick={(e) => typeAnchor ? closeTypography() : setTypeAnchor(e.currentTarget.getBoundingClientRect())}
          aria-label={uiText("typography")}
          aria-haspopup="dialog"
          aria-expanded={!!typeAnchor}
          data-tip={uiText("typography")}
        >
          <Icon name="type" />
        </button>
        <button
          type="button"
          className="icon-btn hide-md"
          onClick={() => workspace.toggleTheme()}
          aria-label={settings.theme === 'dark' ? uiText("switchToLightTheme") : uiText("switchToDarkTheme")}
          data-tip={settings.theme === 'dark' ? uiText("lightTheme") : uiText("darkTheme")}
        >
          <Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <button type="button" className="icon-btn hide-md" onClick={() => workspace.setFocusMode(true)} aria-label={uiText("focusMode")} data-tip={uiText("focusMode")} data-tip-kbd="Mod+Shift+P">
          <Icon name="focus" />
        </button>
        <span className="topbar-divider hide-sm" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-sm btn-save"
          aria-label={uiText("save")}
          onClick={() => void workspace.save()}
          disabled={state.external.saving}
          data-tip={state.external.kind === 'handle' ? uiText("writeChangesTo", doc.meta.fileName) : canPickSaveLocation() ? uiText("saveToAMarkdownFile") : uiText("downloadAMarkdownCopy")}
          data-tip-kbd="Mod+S"
        >
          <Icon name="save" size={15} />
          <span>{uiText("save")}</span>
        </button>
        <MenuButton label={uiText("moreActions")} items={menu} tip={uiText("more")} />
        <button
          type="button"
          className={`icon-btn${inspectorShowing ? ' is-on' : ''}`}
          onClick={() => workspace.toggleInspector()}
          aria-label={inspectorShowing ? uiText("hideOutlineAndInfo") : uiText("showOutlineAndInfo")}
          aria-pressed={inspectorShowing}
          data-tip={uiText("outlineInfo")}
          data-tip-kbd="Mod+Shift+O"
        >
          <Icon name="panel" />
        </button>
      </div>
      {typeAnchor && <TypographyPopover anchor={typeAnchor} onClose={closeTypography} />}
    </header>
  )
}
