import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/inspector-SearchPanel'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { listedSegments, segmentLabel } from '../document'
import { fuzzyScore } from '../search/fold'
import type { SearchGroup } from '../search/search'
import { formatNumber } from '../stats/textStats'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

const PER_GROUP = 6

function Group({ group, offset, active }: { group: SearchGroup; offset: number; active: number }) {
  useLocale()
  const [expanded, setExpanded] = useState(false)
  const activeInGroup = active >= offset && active < offset + group.hits.length
  const visible = expanded || activeInGroup ? group.hits : group.hits.slice(0, PER_GROUP)
  return (
    <section className="hit-group">
      <h4 className="hit-group-head">
        <span className="hit-group-name">{group.label}</span>
        <span className="hit-group-count">
          {formatNumber(group.hits.length)} {group.hits.length === 1 ? uiText("match") : uiText("matches")}
        </span>
      </h4>
      <ol className="hit-list">
        {visible.map((hit) => {
          const index = offset + hit.ordinal
          return (
            <li key={hit.ordinal}>
              <button
                type="button"
                className={`hit${index === active ? ' is-active' : ''}`}
                data-hit={index}
                aria-current={index === active ? 'true' : undefined}
                onClick={() => workspace.gotoHit(index)}
              >
                {hit.before}
                <mark>{hit.match}</mark>
                {hit.after}
              </button>
            </li>
          )
        })}
      </ol>
      {visible.length < group.hits.length && (
        <button type="button" className="link-btn hit-more" onClick={() => setExpanded(true)}>{uiText("show")} {formatNumber(group.hits.length - visible.length)} {uiText("more")}</button>
      )}
    </section>
  )
}

/** Manuscript-wide search (Ctrl/Cmd+Shift+F). */
export function SearchPanel() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const search = useWorkspace((s) => s.search)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [replacing, setReplacing] = useState(false)
  const [replacement, setReplacement] = useState('')
  const { query, options, results, active } = search

  // Chapters whose name matches the query — typing "ch8" or "board" is a quick way to navigate.
  const chapterMatches = useMemo(() => {
    const q = query.trim()
    if (!doc || q.length < 2) return []
    return listedSegments(doc)
      .map((seg) => ({ seg, label: segmentLabel(seg, doc).full, score: fuzzyScore(q, segmentLabel(seg, doc).full) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
  }, [doc, query])

  const offsets = useMemo(() => {
    let n = 0
    return results.groups.map((g) => {
      const at = n
      n += g.hits.length
      return at
    })
  }, [results])

  const step = (delta: -1 | 1) => {
    workspace.stepHit(delta)
    requestAnimationFrame(() =>
      list.current?.querySelector('.hit.is-active')?.scrollIntoView({ block: 'nearest' }),
    )
  }

  if (!doc) return null
  const trimmed = query.trim()

  return (
    <div className="search-panel">
      <div className="search-field">
        <Icon name="search" size={15} />
        <input
          ref={input}
          id="manuscript-search"
          type="text"
          value={query}
          placeholder={uiText("searchTheManuscript")}
          aria-label={uiText("searchTheWholeManuscript")}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => workspace.setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1)
            } else if (e.key === 'Escape' && query) {
              e.preventDefault()
              e.stopPropagation()
              workspace.setSearch('')
            }
          }}
        />
        {query && (
          <button type="button" className="icon-btn xs" aria-label={uiText("clearSearch")} onClick={() => { workspace.setSearch(''); input.current?.focus() }}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      <div className="search-options">
        <button
          type="button"
          className={`toggle-chip${options.matchCase ? ' is-on' : ''}`}
          aria-pressed={options.matchCase}
          aria-label={uiText("matchCase")}
          data-tip={uiText("matchCase")}
          onClick={() => workspace.setSearch(query, { ...options, matchCase: !options.matchCase })}
        >
          Aa
        </button>
        <button
          type="button"
          className={`toggle-chip${options.wholeWord ? ' is-on' : ''}`}
          aria-pressed={options.wholeWord}
          aria-label={uiText("wholeWordsOnly")}
          data-tip={uiText("wholeWordsOnly")}
          onClick={() => workspace.setSearch(query, { ...options, wholeWord: !options.wholeWord })}
        >
          <span className="chip-word">ab</span>
        </button>
        <button
          type="button"
          className={`toggle-chip${replacing ? ' is-on' : ''}`}
          aria-pressed={replacing}
          aria-label={uiText("replace")}
          data-tip={uiText("replaceAcrossTheManuscript")}
          onClick={() => setReplacing(!replacing)}
        >
          <Icon name="replace" size={13} />
        </button>
        <span className="search-count" role="status" aria-live="polite">
          {search.pending ? uiText("searching") : trimmed
            ? results.total
              ? active >= 0
                ? uiText("of", formatNumber(active + 1), formatNumber(results.total), results.truncated ? '+' : '')
                : `${formatNumber(results.total)}${results.truncated ? '+' : ''} ${results.total === 1 ? uiText("match") : uiText("matches")} · ${results.groups.length} ${results.groups.length === 1 ? uiText("part") : uiText("parts")}`
              : uiText("noMatches")
            : ''}
        </span>
        <button type="button" className="icon-btn xs" onClick={() => step(-1)} disabled={!results.total} aria-label={uiText("previousMatch")} data-tip={uiText("previousMatch")} data-tip-kbd="Shift+Enter">
          <Icon name="up" size={15} />
        </button>
        <button type="button" className="icon-btn xs" onClick={() => step(1)} disabled={!results.total} aria-label={uiText("nextMatch")} data-tip={uiText("nextMatch")} data-tip-kbd="Enter">
          <Icon name="down" size={15} />
        </button>
      </div>

      {replacing && (
        <form
          className="search-replace"
          onSubmit={(e) => {
            e.preventDefault()
            workspace.planReplace(replacement)
          }}
        >
          <input
            type="text"
            value={replacement}
            placeholder={uiText("replaceWith")}
            aria-label={uiText("replaceWith")}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button type="submit" className="btn btn-sm" disabled={!results.total} data-tip={uiText("reviewEveryMatchBeforeAnythingChanges")}>{uiText("preview")}</button>
        </form>
      )}

      <div className="search-results" ref={list}>
        {!trimmed && (
          <p className="panel-empty">{uiText("findAWordOrPhraseAnywhereInThe")}</p>
        )}
        {chapterMatches.length > 0 && (
          <section className="hit-group">
            <h4 className="hit-group-head">
              <span className="hit-group-name">{uiText("goTo")}</span>
            </h4>
            <ol className="hit-list">
              {chapterMatches.map((m) => (
                <li key={m.seg.id}>
                  <button type="button" className="hit hit-chapter" onClick={() => workspace.setActive(m.seg.id)}>
                    <Icon name="book" size={14} /> {m.label}
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
        {results.groups.map((group, i) => (
          <Group key={group.segmentId} group={group} offset={offsets[i]!} active={active} />
        ))}
        {results.truncated && <p className="panel-empty">{uiText("showingTheFirst")} {formatNumber(results.total)} {uiText("matchesRefineTheSearchToSeeTheRest")}</p>}
      </div>
    </div>
  )
}
