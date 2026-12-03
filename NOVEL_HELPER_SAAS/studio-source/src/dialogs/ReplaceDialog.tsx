import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-ReplaceDialog'
import { useMemo, useState } from 'react'
import { Dialog } from '../components/Dialog'
import { formatNumber } from '../stats/textStats'
import { workspace } from '../workspace/store'
import type { ReplaceMatch, ReplacePlan } from '../workspace/types'
import { useWorkspace } from '../workspace/useWorkspace'

const keyOf = (m: ReplaceMatch) => `${m.segmentId}:${m.from}`

/**
 * Replace across the whole manuscript — after looking. Every match is listed
 * with what it would become; the writer unticks the ones to leave alone.
 */
export function ReplaceDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'replace')
  const plan = useWorkspace((s) => s.replace)
  return (
    <Dialog open={open && !!plan} title={uiText("replaceInManuscript")} size="lg" className="replace-dialog" onClose={() => workspace.openDialog(null)}>
      {open && plan && <Preview plan={plan} />}
    </Dialog>
  )
}

function Preview({ plan }: { plan: ReplacePlan }) {
  useLocale()
  const all = useMemo(() => plan.groups.flatMap((g) => g.matches), [plan])
  // Matches that reach across Markdown markup start unticked: replacing them would delete the markup.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(all.filter((m) => !m.risky).map(keyOf)))
  const [busy, setBusy] = useState(false)
  const risky = all.filter((m) => m.risky).length

  const toggle = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const k of keys) (on ? next.add(k) : next.delete(k))
      return next
    })

  const apply = async () => {
    setBusy(true)
    await workspace.applyReplace(selected)
    setBusy(false)
  }

  return (
    <div className="replace">
      <p className="replace-summary">{uiText("replace")} <mark>{plan.query}</mark> {uiText("with")} <ins>{plan.replacement || uiText("nothing")}</ins> — {formatNumber(plan.total)} {plan.total === 1 ? uiText("match") : uiText("matches")} {uiText("in")}{' '}
        {formatNumber(plan.groups.length)} {plan.groups.length === 1 ? uiText("part") : uiText("parts")}
        {plan.options.matchCase ? uiText("caseSensitive") : ''}
        {plan.options.wholeWord ? uiText("wholeWords") : ''}.
      </p>
      {risky > 0 && (
        <p className="replace-note">
          {getLocale() === 'id' ? `${formatNumber(risky)} kecocokan melintasi pemformatan Markdown atau batas baris. Periksa sebelum memilih.` : <> {formatNumber(risky)} {risky === 1 ? 'match crosses' : 'matches cross'} Markdown formatting or a line break and {risky === 1 ? 'is' : 'are'} left unticked. Check {risky === 1 ? 'it' : 'them'} before including {risky === 1 ? 'it' : 'them'}.</>}
        </p>
      )}
      <div className="replace-tools">
        <button type="button" className="link-btn" onClick={() => toggle(all.map(keyOf), true)}>{uiText("selectAll")}</button>
        <button type="button" className="link-btn" onClick={() => toggle(all.map(keyOf), false)}>{uiText("selectNone")}</button>
        <span className="replace-count" role="status" aria-live="polite">
          {formatNumber(selected.size)} {uiText("of")} {formatNumber(plan.total)} {uiText("selected")}</span>
      </div>

      <div className="replace-list">
        {plan.groups.map((group) => {
          const keys = group.matches.map(keyOf)
          const on = keys.filter((k) => selected.has(k)).length
          return (
            <section key={group.segmentId} className="replace-group">
              <label className="replace-group-head">
                <input
                  type="checkbox"
                  checked={on === keys.length}
                  ref={(el) => {
                    if (el) el.indeterminate = on > 0 && on < keys.length
                  }}
                  onChange={(e) => toggle(keys, e.target.checked)}
                />
                <span className="replace-group-name">{group.label}</span>
                <span className="replace-group-count">
                  {on} {uiText("of")} {keys.length}
                </span>
              </label>
              <ul>
                {group.matches.map((m) => (
                  <li key={keyOf(m)}>
                    <label className={`replace-match${m.risky ? ' is-risky' : ''}`}>
                      <input type="checkbox" checked={selected.has(keyOf(m))} onChange={(e) => toggle([keyOf(m)], e.target.checked)} />
                      <span className="replace-text">
                        {m.before}
                        <del>{m.source}</del>
                        <ins>{plan.replacement}</ins>
                        {m.after}
                        {m.risky && <span className="replace-flag">{uiText("containsFormatting")}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>

      <footer className="replace-foot">
        <p>{uiText("aSnapshotOfTheManuscriptIsTakenBefore")}</p>
        <button type="button" className="btn" onClick={() => workspace.openDialog(null)}>{uiText("cancel")}</button>
        <button type="button" className="btn btn-primary" disabled={!selected.size || busy} onClick={() => void apply()}>{uiText("replace")} {formatNumber(selected.size)} {uiText("selected")}</button>
      </footer>
    </div>
  )
}
