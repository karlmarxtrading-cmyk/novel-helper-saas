import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-StatsDialog'
import { useMemo } from 'react'
import { Dialog } from '../components/Dialog'
import { unitNoun } from '../document'
import { documentStats } from '../stats/documentStats'
import { formatDuration, formatNumber } from '../stats/textStats'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

/** Document statistics, computed from the working copy when the dialog opens. */
export function StatsDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'stats')
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const stats = useMemo(() => (open && doc ? documentStats(doc) : null), [open, doc])
  const max = stats ? Math.max(1, ...stats.units.map((u) => u.words)) : 1
  const noun = doc ? unitNoun(doc, 2) : uiText("chapters")
  const single = doc ? unitNoun(doc, 1) : uiText("chapter")
  const Noun = noun.replace(/^./, (c) => c.toUpperCase())

  return (
    <Dialog open={open && !!doc} title={uiText("documentStatistics")} size="lg" onClose={() => workspace.openDialog(null)}>
      {stats && doc && (
        <div className="stats">
          <dl className="stats-figures">
            <div><dt>{Noun}</dt><dd>{formatNumber(stats.unitCount)}</dd></div>
            <div><dt>{uiText("words")}</dt><dd>{formatNumber(stats.words)}</dd></div>
            <div><dt>{uiText("readingTime")}</dt><dd>{formatDuration(stats.minutes)}</dd></div>
            <div><dt>{uiText("characters")}</dt><dd>{formatNumber(stats.characters)}</dd></div>
            <div><dt>{uiText("paragraphs")}</dt><dd>{formatNumber(stats.paragraphs)}</dd></div>
            <div><dt>{uiText("sectionHeadings")}</dt><dd>{formatNumber(stats.sections)}</dd></div>
          </dl>

          {stats.unitCount > 1 && (
            <p className="stats-summary">{uiText("theAverage")} {single} {uiText("runs")} {formatNumber(stats.averageWords)} {uiText("wordsTheLongestIs")}{' '}
              <strong>{stats.longest!.label}</strong> ({formatNumber(stats.longest!.words)}{uiText("theShortestIs")}{' '}
              <strong>{stats.shortest!.label}</strong> ({formatNumber(stats.shortest!.words)}).
            </p>
          )}

          <table className="stats-table">
            <thead>
              <tr>
                <th scope="col">{single.replace(/^./, c => c.toUpperCase())}</th>
                <th scope="col" className="num">{uiText("words")}</th>
                <th scope="col" aria-hidden="true" />
                <th scope="col" className="num">{uiText("reading")}</th>
                <th scope="col" className="num">{uiText("sections")}</th>
              </tr>
            </thead>
            <tbody>
              {stats.units.map((u) => (
                <tr key={u.id} className={u.id === activeId ? 'is-current' : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="stats-link"
                      onClick={() => {
                        workspace.openDialog(null)
                        workspace.setActive(u.id)
                      }}
                    >
                      {u.eyebrow && u.eyebrow !== u.title && <span className="stats-eyebrow">{u.eyebrow}</span>}
                      {u.title}
                    </button>
                  </th>
                  <td className="num">{formatNumber(u.words)}</td>
                  <td className="stats-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(1.5, (u.words / max) * 100)}%` }} />
                  </td>
                  <td className="num">{formatDuration(u.minutes)}</td>
                  <td className="num">{formatNumber(u.sections)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="stats-note">{uiText("countedFromTheWorkingCopyAsItIs")}</p>
        </div>
      )}
    </Dialog>
  )
}
