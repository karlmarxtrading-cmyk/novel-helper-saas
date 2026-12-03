import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-StatusBar'
import { useSyncExternalStore } from 'react'
import { Icon } from '../components/Icon'
import { eolLabel, findSegment, listedSegments, unitSegments } from '../document'
import { editorStatus } from '../editor/status'
import { readingProgress } from '../reader/progress'
import { totalWords } from '../stats/documentStats'
import { formatDuration, formatNumber, readingMinutes } from '../stats/textStats'
import { workspace } from './store'
import { useWorkspace } from './useWorkspace'

/** Slim bar under the workspace: where you are, how much there is, and the cursor. */
export function StatusBar() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const mode = useWorkspace((s) => s.mode)
  const progress = useSyncExternalStore(readingProgress.subscribe, readingProgress.get)
  const cursor = useSyncExternalStore(editorStatus.subscribe, editorStatus.get)
  if (!doc) return null

  const segment = findSegment(doc, activeId)
  const list = listedSegments(doc)
  const index = list.findIndex((s) => s.id === activeId)
  const units = unitSegments(doc)
  const unitIndex = units.findIndex((s) => s.id === activeId)
  const isChapters = doc.meta.structure === 'chapters'
  const position =
    unitIndex !== -1
      ? uiText("of", isChapters ? uiText("chapter") : uiText("section"), unitIndex + 1, units.length)
      : segment?.kind === 'preamble'
        ? uiText("frontMatter")
        : (segment && uiText("section")) || ''

  return (
    <footer className="statusbar">
      <div className="status-nav">
        <button type="button" className="icon-btn xs" onClick={() => workspace.step(-1)} disabled={index <= 0} aria-label={uiText("previousChapter")} data-tip={uiText("previousChapter")} data-tip-kbd="Mod+Alt+↑">
          <Icon name="left" size={15} />
        </button>
        <span className="status-position">{position}</span>
        <button type="button" className="icon-btn xs" onClick={() => workspace.step(1)} disabled={index === -1 || index >= list.length - 1} aria-label={uiText("nextChapter")} data-tip={uiText("nextChapter")} data-tip-kbd="Mod+Alt+↓">
          <Icon name="right" size={15} />
        </button>
        {mode === 'read' && (
          <span className="status-progress" aria-label={uiText("ofThisChapterRead", progress)}>
            <span className="status-meter" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
            {progress}%
          </span>
        )}
      </div>

      <div className="status-info">
        {mode !== 'read' && cursor && (
          <span className="status-item hide-sm">
            {cursor.selectedChars > 0
              ? uiText("charactersSelected", formatNumber(cursor.selectedWords), cursor.selectedWords === 1 ? uiText("word") : uiText("words"), formatNumber(cursor.selectedChars))
              : uiText("lnCol", formatNumber(cursor.line), cursor.column)}
          </span>
        )}
        {segment && (
          <span className="status-item" data-tip={uiText("inThisChapter")}>
            {formatNumber(segment.words)} {uiText("words")}<span className="hide-sm"> · {formatDuration(readingMinutes(segment.words))}</span>
          </span>
        )}
        <span className="status-item hide-md" data-tip={uiText("inTheWholeManuscript")}>
          {formatNumber(totalWords(doc))} {uiText("total")}</span>
        <span className="status-item hide-md" data-tip={doc.meta.mixedEol ? uiText("lineEndingsThisFileMixesLfAndCrlf") : uiText("lineEndings")}>
          {eolLabel(doc.meta.eol)}
          {doc.meta.mixedEol ? '*' : ''}
        </span>
        <span className="status-item hide-md">UTF-8</span>
      </div>
    </footer>
  )
}
