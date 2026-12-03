import { getLocale } from '../i18n'
import { uiText as commandMessages } from '../i18n/messages/app-commands'
import type { IconName } from '../components/Icon'
import { findSegment } from '../document'
import { editorBridge } from '../workspace/editorBridge'
import { workspace } from '../workspace/store'
import type { WorkspaceState } from '../workspace/types'

export interface Command {
  id: string
  title: string
  group: 'File' | 'Chapter' | 'View' | 'Go' | 'Edit' | 'Help'
  icon?: IconName
  /** Platform-neutral combo, e.g. "Mod+Shift+F". */
  shortcut?: string
  /** Extra words the palette should match. */
  keywords?: string
  /** Needs an open manuscript. */
  needsDoc?: boolean
  disabled?: boolean
  run: () => void
}

/** Find inside the current chapter: the editor's search panel, or the reader's find bar. */
export function findInChapter() {
  const { mode, doc } = workspace.getState()
  if (!doc) return
  if (mode === 'read') workspace.setFindOpen(true)
  else editorBridge.current?.openSearch()
}

/**
 * Every action in the app, in one list. The command palette, the header menu
 * and the keyboard shortcuts all run these, so they can never drift apart.
 */
export function buildCommands(state: WorkspaceState, language = getLocale()): Command[] {
  const uiText = commandMessages.in(language)
  const { doc, activeId, mode, ui, settings, history } = state
  const active = doc ? findSegment(doc, activeId) : undefined
  const isChapter = !!active && active.kind !== 'preamble'
  const noun = active?.kind === 'section' ? uiText("section") : uiText("chapter")

  const commands: Command[] = [
    { id: 'open', title: uiText("openMarkdown"), group: 'File', icon: 'folder', shortcut: 'Mod+O', keywords: 'file load import', run: () => void workspace.openWithPicker() },
    { id: 'new', title: uiText("startNewManuscript"), group: 'File', icon: 'plus', keywords: 'blank empty create', run: () => void workspace.newBlank() },
    { id: 'save', title: uiText("saveToFile"), group: 'File', icon: 'save', shortcut: 'Mod+S', needsDoc: true, keywords: 'write sync external markdown', run: () => void workspace.save() },
    { id: 'save-as', title: uiText("saveAsExportMarkdown"), group: 'File', icon: 'download', shortcut: 'Mod+Shift+S', needsDoc: true, keywords: 'export copy', run: () => void workspace.saveAs() },
    { id: 'download', title: uiText("downloadAMarkdownCopy"), group: 'File', icon: 'download', needsDoc: true, keywords: 'export', run: () => void workspace.saveAs({ download: true }) },
    { id: 'history', title: uiText("revisionHistory"), group: 'File', icon: 'history', shortcut: 'Mod+Shift+H', needsDoc: true, keywords: 'snapshots versions restore time machine undo', run: () => workspace.openDialog('history') },
    { id: 'snapshot', title: uiText("takeASnapshotNow"), group: 'File', icon: 'history', needsDoc: true, keywords: 'revision checkpoint version', run: () => void workspace.snapshotNow() },
    { id: 'backup', title: uiText("exportNovelHelperBackup"), group: 'File', icon: 'archive', needsDoc: true, keywords: 'novelproject zip archive notes history', run: () => void workspace.exportBackup() },
    { id: 'import-backup', title: uiText("importNovelHelperBackup"), group: 'File', icon: 'upload', keywords: 'novelproject zip restore', run: () => void workspace.importBackupWithPicker() },
    { id: 'rename-manuscript', title: uiText("renameManuscript"), group: 'File', icon: 'edit', needsDoc: true, keywords: 'title project', run: () => workspace.openDialog('rename') },
    { id: 'storage', title: uiText("storagePrivacy"), group: 'File', icon: 'device', keywords: 'local vault device persistence where saved', run: () => workspace.openDialog('storage') },
    { id: 'close', title: uiText("closeManuscript"), group: 'File', icon: 'x', needsDoc: true, keywords: 'library home', run: () => void workspace.closeDocument() },

    { id: 'search', title: uiText("searchManuscript"), group: 'Go', icon: 'search', shortcut: 'Mod+Shift+F', needsDoc: true, keywords: 'find all', run: () => workspace.openSearch() },
    { id: 'find', title: uiText("findInThisChapter"), group: 'Go', icon: 'search', shortcut: 'Mod+F', needsDoc: true, keywords: 'replace', run: findInChapter },
    { id: 'next', title: uiText("nextChapter"), group: 'Go', icon: 'arrowRight', shortcut: 'Mod+Alt+↓', needsDoc: true, run: () => void workspace.step(1) },
    { id: 'prev', title: uiText("previousChapter"), group: 'Go', icon: 'arrowLeft', shortcut: 'Mod+Alt+↑', needsDoc: true, run: () => void workspace.step(-1) },

    { id: 'new-chapter', title: uiText("new", doc?.meta.structure === 'chapters' || !doc ? uiText("chapter") : uiText("section")), group: 'Chapter', icon: 'plus', needsDoc: true, keywords: 'add insert create', run: () => workspace.openDialog('new-chapter') },
    { id: 'rename', title: uiText("rename", noun), group: 'Chapter', icon: 'edit', shortcut: 'F2', needsDoc: true, disabled: !isChapter || !active?.heading, keywords: 'title heading', run: () => active && workspace.startRename(active.id) },
    { id: 'duplicate', title: uiText("duplicate", noun), group: 'Chapter', icon: 'copy', needsDoc: true, disabled: !isChapter, keywords: 'copy clone', run: () => active && workspace.duplicate(active.id) },
    { id: 'delete', title: uiText("delete", noun), group: 'Chapter', icon: 'trash', needsDoc: true, disabled: !isChapter, keywords: 'remove', run: () => active && void workspace.confirmDelete(active.id) },
    { id: 'move-up', title: uiText("moveUp", noun), group: 'Chapter', icon: 'up', needsDoc: true, disabled: !isChapter, keywords: 'reorder', run: () => active && workspace.moveBy(active.id, -1) },
    { id: 'move-down', title: uiText("moveDown", noun), group: 'Chapter', icon: 'down', needsDoc: true, disabled: !isChapter, keywords: 'reorder', run: () => active && workspace.moveBy(active.id, 1) },
    { id: 'renumber', title: uiText("renumberChapters"), group: 'Chapter', icon: 'hash', needsDoc: true, keywords: 'numbering order', run: () => workspace.renumber() },
    { id: 'undo', title: history.undo.length ? uiText("undo", history.undo.at(-1)!.label) : uiText("undoChapterChange"), group: 'Edit', icon: 'undo', needsDoc: true, disabled: !history.undo.length, keywords: 'revert restore', run: () => workspace.undo() },
    { id: 'redo', title: history.redo.length ? uiText("redo", history.redo.at(-1)!.label) : uiText("redoChapterChange"), group: 'Edit', icon: 'redo', needsDoc: true, disabled: !history.redo.length, run: () => workspace.redo() },
    { id: 'redetect', title: uiText("reDetectChapters"), group: 'Chapter', icon: 'list', needsDoc: true, keywords: 'parse structure headings', run: () => workspace.redetectStructure('auto') },

    { id: 'mode-read', title: mode === 'read' ? uiText("readModeCurrent") : uiText("switchToReadMode"), group: 'View', icon: 'book', shortcut: 'Mod+1', needsDoc: true, keywords: 'toggle read preview', run: () => workspace.setMode('read') },
    { id: 'mode-edit', title: mode === 'edit' ? uiText("editModeCurrent") : uiText("switchToEditMode"), group: 'View', icon: 'code', shortcut: 'Mod+2', needsDoc: true, keywords: 'toggle edit source markdown write', run: () => workspace.setMode('edit') },
    { id: 'mode-split', title: mode === 'split' ? uiText("splitModeCurrent") : uiText("switchToSplitMode"), group: 'View', icon: 'split', shortcut: 'Mod+3', needsDoc: true, keywords: 'toggle split side by side preview', run: () => workspace.setMode('split') },
    { id: 'focus', title: ui.focusMode ? uiText("leaveFocusMode") : uiText("enterFocusMode"), group: 'View', icon: 'focus', shortcut: 'Mod+Shift+P', needsDoc: true, keywords: 'toggle distraction free zen', run: () => workspace.setFocusMode(!ui.focusMode) },
    { id: 'sidebar', title: uiText("toggleSidebar"), group: 'View', icon: 'sidebar', shortcut: 'Mod+\\', needsDoc: true, keywords: 'chapters navigator hide show', run: () => workspace.toggleSidebar() },
    { id: 'outline', title: uiText("toggleOutline"), group: 'View', icon: 'list', shortcut: 'Mod+Shift+O', needsDoc: true, keywords: 'headings sections panel inspector', run: () => workspace.toggleInspector('outline') },
    { id: 'info', title: uiText("toggleInfoPanel"), group: 'View', icon: 'info', needsDoc: true, keywords: 'inspector file', run: () => workspace.toggleInspector('info') },
    { id: 'notes', title: uiText("toggleNotes"), group: 'View', icon: 'note', needsDoc: true, keywords: 'characters locations timeline themes continuity todo research bible', run: () => workspace.toggleInspector('notes') },
    { id: 'font-up', title: uiText("increaseFontSize"), group: 'View', icon: 'type', shortcut: 'Mod+Alt+=', keywords: 'bigger larger zoom text', run: () => workspace.bumpFontSize(1) },
    { id: 'font-down', title: uiText("decreaseFontSize"), group: 'View', icon: 'type', shortcut: 'Mod+Alt+-', keywords: 'smaller zoom text', run: () => workspace.bumpFontSize(-1) },
    { id: 'theme', title: settings.theme === 'dark' ? uiText("switchToLightTheme") : uiText("switchToDarkTheme"), group: 'View', icon: settings.theme === 'dark' ? 'sun' : 'moon', keywords: 'toggle theme dark light night', run: () => workspace.toggleTheme() },
    { id: 'line-numbers', title: settings.lineNumbers ? uiText("hideLineNumbers") : uiText("showLineNumbers"), group: 'View', icon: 'hash', needsDoc: true, keywords: 'editor gutter toggle', run: () => workspace.updateSettings({ lineNumbers: !settings.lineNumbers }) },
    { id: 'wrap', title: settings.lineWrap ? uiText("turnLineWrappingOff") : uiText("turnLineWrappingOn"), group: 'View', needsDoc: true, keywords: 'editor wrap toggle', run: () => workspace.updateSettings({ lineWrap: !settings.lineWrap }) },
    { id: 'sync', title: settings.syncScroll ? uiText("turnScrollSyncOff") : uiText("turnScrollSyncOn"), group: 'View', needsDoc: true, keywords: 'split preview scrolling toggle', run: () => workspace.updateSettings({ syncScroll: !settings.syncScroll }) },

    { id: 'stats', title: uiText("documentStatistics"), group: 'Help', icon: 'chart', needsDoc: true, keywords: 'word count reading time', run: () => workspace.openDialog('stats') },
    { id: 'shortcuts', title: uiText("keyboardShortcuts"), group: 'Help', icon: 'keyboard', shortcut: 'Mod+/', keywords: 'keys help', run: () => workspace.openDialog('shortcuts') },
  ]
  return commands.filter((c) => doc || !c.needsDoc)
}
