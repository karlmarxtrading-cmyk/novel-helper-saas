import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-CommandPalette'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildCommands, type Command } from '../app/commands'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { Kbd } from '../components/Kbd'
import { listedSegments, segmentLabel } from '../document'
import { fuzzyScore } from '../search/fold'
import { formatNumber } from '../stats/textStats'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

interface Entry {
  key: string
  title: string
  hint?: string
  group: string
  icon?: Command['icon']
  shortcut?: string
  disabled?: boolean
  run: () => void
}

/** Ctrl/Cmd+K — every command and every chapter, keyboard-first. */
export function CommandPalette() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'palette')
  return (
    <Dialog open={open} title={uiText("commandPalette")} size="md" bare className="palette-dialog" onClose={() => workspace.openDialog(null)}>
      {open && <PaletteBody />}
    </Dialog>
  )
}

function PaletteBody() {
  useLocale()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  // Snapshot at open: the list should not shift while the palette is showing.
  const state = useMemo(() => workspace.getState(), [])

  const entries = useMemo<Entry[]>(() => {
    const { doc, activeId } = state
    const aliases = new Map(buildCommands(state, getLocale() === 'id' ? 'en' : 'id').map(c => [c.id, c.title]))
    const commands: Entry[] = buildCommands(state).map((c) => ({
      key: `cmd:${c.id}`,
      title: c.title,
      hint: [c.keywords, aliases.get(c.id)].filter(Boolean).join(' | '),
      group: 'Commands',
      icon: c.icon,
      shortcut: c.shortcut,
      disabled: c.disabled,
      run: c.run,
    }))
    const chapters: Entry[] = doc
      ? listedSegments(doc).map((seg) => ({
          key: `seg:${seg.id}`,
          title: segmentLabel(seg, doc).full,
          hint: uiText("words", formatNumber(seg.words), seg.id === activeId ? uiText("open") : ''),
          group: 'Go to chapter',
          icon: 'book' as const,
          run: () => workspace.setActive(seg.id),
        }))
      : []
    const q = query.trim()
    if (!q) return [...commands.filter((c) => !c.disabled), ...chapters]
    const scored = [...chapters, ...commands]
      .map((e) => ({ e, score: Math.max(fuzzyScore(q, e.title), e.group === 'Commands' && e.hint ? Math.max(...(e.hint ?? '').split(' | ').map(h => fuzzyScore(q, h))) - 10 : -1) }))
      .filter((x) => x.score > 0 && !x.e.disabled)
      .sort((a, b) => b.score - a.score)
    // Keep groups together, best group first.
    const order = [...new Set(scored.map((x) => x.e.group))]
    return order.flatMap((g) => scored.filter((x) => x.e.group === g).map((x) => x.e))
  }, [state, query, getLocale()])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const choose = (entry: Entry | undefined) => {
    if (!entry || entry.disabled) return
    workspace.openDialog(null)
    // Run after the dialog has closed and focus has returned to the page.
    requestAnimationFrame(() => entry.run())
  }

  let lastGroup = ''
  return (
    <div className="palette">
      <div className="palette-input">
        <Icon name="search" size={17} />
        <input
          data-autofocus=""
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={entries[index] ? `palette-${index}` : undefined}
          aria-label={uiText("typeACommandOrChapterName")}
          placeholder={uiText("typeACommandOrChapterName2")}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((i) => (entries.length ? (i + 1) % entries.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0))
            } else if (e.key === 'Home' && entries.length) {
              e.preventDefault()
              setIndex(0)
            } else if (e.key === 'End' && entries.length) {
              e.preventDefault()
              setIndex(entries.length - 1)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              choose(entries[index])
            }
          }}
        />
        <kbd>esc</kbd>
      </div>
      <ul id="palette-list" className="palette-list" role="listbox" aria-label={uiText("results")} ref={list}>
        {entries.map((entry, i) => {
          const header = entry.group !== lastGroup ? entry.group : null
          lastGroup = entry.group
          return (
            <li key={entry.key} role="presentation">
              {header && <div className="palette-group" role="presentation">{header === 'Commands' ? uiText("commands") : uiText("goToChapter")}</div>}
              <div
                id={`palette-${i}`}
                role="option"
                aria-selected={i === index}
                className={`palette-item${i === index ? ' is-active' : ''}`}
                onMouseMove={() => i !== index && setIndex(i)}
                onClick={() => choose(entry)}
              >
                <span className="palette-icon">{entry.icon && <Icon name={entry.icon} size={16} />}</span>
                <span className="palette-title">{entry.title}</span>
                {entry.group !== 'Commands' && entry.hint && <span className="palette-hint">{entry.hint}</span>}
                {entry.shortcut && <Kbd combo={entry.shortcut} />}
              </div>
            </li>
          )
        })}
        {!entries.length && <li className="palette-empty">{uiText("nothingMatches")}{query}”.</li>}
      </ul>
      <div className="palette-foot" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> {uiText("toMove")}</span>
        <span><kbd>↵</kbd> {uiText("toRun")}</span>
        <span><kbd>esc</kbd> {uiText("toClose")}</span>
      </div>
    </div>
  )
}
