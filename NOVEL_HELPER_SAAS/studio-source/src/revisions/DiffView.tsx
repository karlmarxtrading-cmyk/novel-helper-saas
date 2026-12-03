import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/revisions-DiffView'
import { useMemo } from 'react'
import { formatNumber } from '../stats/textStats'
import { diffLines, type DiffLine } from './diff'

const MAX_HUNKS = 150
const CONTEXT_CHARS = 220

function Line({ line }: { line: DiffLine }) {
  useLocale()
  const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ''
  let content: React.ReactNode = line.text
  if (line.kind === 'same' && line.text.length > CONTEXT_CHARS) content = `${line.text.slice(0, CONTEXT_CHARS)}…`
  else if (line.mark) {
    const [from, to] = line.mark
    content = (
      <>
        {line.text.slice(0, from)}
        <mark>{line.text.slice(from, to)}</mark>
        {line.text.slice(to)}
      </>
    )
  }
  return (
    <div className={`diff-line is-${line.kind}`}>
      <span className="diff-sign" aria-hidden="true">{sign}</span>
      <span className="diff-text">
        {line.kind !== 'same' && <span className="sr-only">{line.kind === 'add' ? uiText("added") : uiText("removed")}</span>}
        {content || ' '}
      </span>
    </div>
  )
}

/**
 * What differs between two versions of the manuscript, paragraph by paragraph.
 * `before` is shown as removed (red), `after` as added (green).
 */
export function DiffView({ before, after, beforeLabel, afterLabel }: { before: string; after: string; beforeLabel: string; afterLabel: string }) {
  useLocale()
  const diff = useMemo(() => diffLines(before, after), [before, after])
  if (diff.identical)
    return (
      <p className="diff-empty" role="status">
        {before === after ? uiText("theseTwoVersionsAreIdentical") : uiText("theseTwoVersionsHaveTheSameTextOnly")}
      </p>
    )
  const shown = diff.hunks.slice(0, MAX_HUNKS)
  return (
    <div className="diff">
      <p className="diff-summary" role="status">
        <span className="diff-key is-remove">− {beforeLabel}</span>
        <span className="diff-key is-add">+ {afterLabel}</span>
        <span className="diff-count">
          {formatNumber(diff.removed)} {uiText("removed2")} {formatNumber(diff.added)} {uiText("added2")} {formatNumber(diff.hunks.length)} {diff.hunks.length === 1 ? uiText("place") : uiText("places")}
        </span>
      </p>
      <div className="diff-hunks">
        {shown.map((hunk, i) => {
          const first = hunk.lines[0]!
          return (
            <section key={i} className="diff-hunk" aria-label={uiText("changeOf", i + 1, diff.hunks.length)}>
              <div className="diff-where">{uiText("line")} {formatNumber(first.newLine ?? first.oldLine ?? 1)}</div>
              {hunk.lines.map((line, k) => (
                <Line key={k} line={line} />
              ))}
            </section>
          )
        })}
      </div>
      {diff.hunks.length > shown.length && <p className="diff-note">{formatNumber(diff.hunks.length - shown.length)} {uiText("moreChangesAreNotShown")}</p>}
      {diff.approximate && <p className="diff-note">{uiText("aLargeRewrittenPassageIsShownAsReplaced")}</p>}
    </div>
  )
}
