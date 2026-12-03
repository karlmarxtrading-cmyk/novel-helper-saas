import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-ShortcutsDialog'
import { Dialog } from '../components/Dialog'
import { Kbd } from '../components/Kbd'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

const groups = (): { title: string; items: [combo: string, label: string][] }[] => [
  {
    title: uiText("file"),
    items: [
      ['Mod+O', uiText("openMarkdown")],
      ['Mod+S', uiText("saveToTheMarkdownFile")],
      ['Mod+Shift+S', uiText("saveAsExport")],
      ['Mod+Shift+H', uiText("revisionHistory")],
    ],
  },
  {
    title: uiText("findYourWay"),
    items: [
      ['Mod+K', uiText("commandPalette")],
      ['Mod+Shift+F', uiText("searchTheWholeManuscript")],
      ['Mod+F', uiText("findInThisChapter")],
      ['Mod+Alt+↓', uiText("nextChapter")],
      ['Mod+Alt+↑', uiText("previousChapter")],
      ['N', uiText("nextChapterWhileReading")],
      ['P', uiText("previousChapterWhileReading")],
    ],
  },
  {
    title: uiText("view"),
    items: [
      ['Mod+1', uiText("read")],
      ['Mod+2', uiText("edit")],
      ['Mod+3', uiText("split")],
      ['Mod+Shift+P', uiText("focusMode")],
      ['Mod+\\', uiText("chapterSidebar")],
      ['Mod+Shift+O', uiText("outline")],
      ['Mod+Alt+=', uiText("largerText")],
      ['Mod+Alt+-', uiText("smallerText")],
      ['Esc', uiText("closeAPanelOrLeaveFocusMode")],
    ],
  },
  {
    title: uiText("chaptersSidebar"),
    items: [
      ['↑', uiText("previousRow")],
      ['↓', uiText("nextRow")],
      ['F2', uiText("rename")],
      ['Alt+↑', uiText("moveChapterUp")],
      ['Alt+↓', uiText("moveChapterDown")],
      ['Delete', uiText("deleteChapter")],
      ['Mod+Z', uiText("undoAChapterChange")],
      ['Mod+Shift+Z', uiText("redoAChapterChange")],
    ],
  },
  {
    title: uiText("writingEditor"),
    items: [
      ['Mod+B', uiText("bold")],
      ['Mod+I', uiText("italic")],
      ['Mod+E', uiText("inlineCode")],
      ["Mod+'", uiText("blockquote")],
      ['Mod+Alt+3', uiText("sectionHeading")],
      ['Mod+Shift+Enter', uiText("sceneBreak")],
      ['Mod+Z', uiText("undoTyping")],
      ['Mod+G', uiText("nextMatch")],
    ],
  },
]

export function ShortcutsDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'shortcuts')
  return (
    <Dialog open={open} title={uiText("keyboardShortcuts")} size="lg" onClose={() => workspace.openDialog(null)}>
      <div className="shortcuts">
        {groups().map((group) => (
          <section key={group.title}>
            <h3 className="panel-title">{group.title}</h3>
            <dl>
              {group.items.map(([combo, label]) => (
                <div key={combo + label}>
                  <dt>{label}</dt>
                  <dd><Kbd combo={combo} /></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="stats-note">{uiText("someBrowsersKeep")} <Kbd combo="Mod+1" />–<Kbd combo="Mod+3" /> {uiText("forSwitchingTabs")} <Kbd combo="Alt+1" />–<Kbd combo="Alt+3" /> {uiText("and")}{' '}
        <Kbd combo="Mod+." /> {uiText("focusModeAlwaysWork")}</p>
    </Dialog>
  )
}
