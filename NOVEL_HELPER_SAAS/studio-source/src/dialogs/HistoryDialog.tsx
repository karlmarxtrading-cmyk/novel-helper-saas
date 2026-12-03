import { revisionLabel } from '../revisions/labels'
import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-HistoryDialog'
import { useEffect, useMemo, useState } from 'react'
import { clockTime, dayLabel, fullTimestamp, stamp } from '../app/time'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { DiffView } from '../revisions/DiffView'
import { totalWords } from '../stats/documentStats'
import { formatNumber } from '../stats/textStats'
import { retentionSummary } from '../vault/retention'
import type { RevisionMeta, RevisionRecord } from '../vault/types'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

function formatSize(chars: number): string {
  // UTF-8 size is unknown without encoding; characters are an honest stand-in.
  return chars < 1000 ? uiText("characters", chars) : uiText("kCharacters", formatNumber(Math.round(chars / 1000)))
}

const delta = (n: number) => (n === 0 ? uiText("sameAsNow") : uiText("vsNow", n > 0 ? '+' : '−', formatNumber(Math.abs(n))))

/**
 * Revision History — the manuscript's time machine. Snapshots are taken
 * automatically; this is where a writer looks at them and goes back.
 */
export function HistoryDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'history')
  const hasDoc = useWorkspace((s) => !!s.doc)
  return (
    <Dialog open={open && hasDoc} title={uiText("revisionHistory")} size="lg" className="history-dialog" onClose={() => workspace.openDialog(null)}>
      {open && hasDoc && <History />}
    </Dialog>
  )
}

function History() {
  const locale = useLocale()
  const revisions = useWorkspace((s) => s.revisions)
  const doc = useWorkspace((s) => s.doc)!
  const durable = useWorkspace((s) => s.vault.durable)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [body, setBody] = useState<RevisionRecord | null>(null)
  const [comparing, setComparing] = useState(false)
  const [current, setCurrent] = useState('')
  const wordsNow = totalWords(doc)

  const selected = revisions?.find((r) => r.id === selectedId) ?? revisions?.[0] ?? null
  const groups = useMemo(() => {
    const out: { day: string; items: RevisionMeta[] }[] = []
    for (const r of revisions ?? []) {
      const day = dayLabel(r.createdAt)
      if (out.at(-1)?.day === day) out.at(-1)!.items.push(r)
      else out.push({ day, items: [r] })
    }
    return out
  }, [revisions, locale])

  // The snapshot's text is loaded only when it is needed for a comparison.
  useEffect(() => {
    setComparing(false)
    setBody(null)
  }, [selected?.id])

  const compare = async () => {
    if (!selected) return
    if (comparing) return setComparing(false)
    const record = body ?? (await workspace.readRevision(selected.id))
    if (!record) return
    setBody(record)
    setCurrent(workspace.currentMarkdown())
    setComparing(true)
  }

  const download = async () => {
    const record = selected && (body ?? (await workspace.readRevision(selected.id)))
    if (record) workspace.downloadRevision(record)
  }

  if (revisions === null) return <p className="panel-empty">{uiText("readingHistory")}</p>
  if (!revisions.length)
    return (
      <div className="history-empty">
        <p className="panel-empty">{uiText("noSnapshotsYetNovelHelperTakesOneEvery")}</p>
        <button type="button" className="btn" onClick={() => void workspace.snapshotNow()}>
          <Icon name="history" size={15} /> {uiText("snapshotNow")}</button>
      </div>
    )

  return (
    <div className="history">
      <div className="history-list" role="listbox" aria-label={uiText("snapshotsNewestFirst")}>
        {groups.map((group) => (
          <section key={group.day}>
            <h3 className="panel-title">{group.day}</h3>
            {group.items.map((r) => (
              <button
                key={r.id}
                type="button"
                role="option"
                aria-selected={r.id === selected?.id}
                className={`history-item${r.id === selected?.id ? ' is-active' : ''}`}
                onClick={() => setSelectedId(r.id)}
              >
                <span className="history-time">{clockTime(r.createdAt)}</span>
                <span className="history-label">{r.labels?.[locale] ?? revisionLabel(r)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>

      {selected && (
        <div className="history-detail">
          <h3 className="history-title">
            {stamp(selected.createdAt)} — {selected.labels?.[locale] ?? revisionLabel(selected)}
          </h3>
          <dl className="info-list history-meta">
            <div className="info-row"><dt>{uiText("words")}</dt><dd>{formatNumber(selected.wordCount)} <span className="muted">({delta(selected.wordCount - wordsNow)})</span></dd></div>
            <div className="info-row"><dt>{uiText("chaptersSections")}</dt><dd>{formatNumber(selected.unitCount)}</dd></div>
            <div className="info-row"><dt>{uiText("size")}</dt><dd>{formatSize(selected.size)}</dd></div>
            <div className="info-row"><dt>{uiText("taken")}</dt><dd>{fullTimestamp(selected.createdAt)}</dd></div>
          </dl>
          <div className="history-actions">
            <button type="button" className="btn btn-primary" onClick={() => void workspace.restoreRevision(selected.id)}>{uiText("restoreThisVersion")}</button>
            <button type="button" className="btn" aria-pressed={comparing} onClick={() => void compare()}>
              {comparing ? uiText("hideComparison") : uiText("compareWithNow")}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => void download()}>
              <Icon name="download" size={15} /> {uiText("downloadCopy")}</button>
          </div>
          <p className="history-hint">{uiText("restoringFirstTakesASnapshotOfTheManuscript")}</p>
          {comparing && body && <DiffView before={body.markdown} after={current} beforeLabel={uiText("snapshot", stamp(selected.createdAt))} afterLabel={uiText("now")} />}
        </div>
      )}

      <footer className="history-foot">
        <p>
          {retentionSummary()}
          {!durable && uiText("thisBrowserIsNotStoringWorkOnThis")}
        </p>
        <button type="button" className="btn btn-sm" onClick={() => void workspace.snapshotNow()}>
          <Icon name="history" size={14} /> {uiText("snapshotNow")}</button>
      </footer>
    </div>
  )
}
