import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/reader-FindBar'
import { useEffect, useRef } from 'react'
import { Icon } from '../components/Icon'

/** Find within the chapter being read (Ctrl/Cmd+F in Read mode). */
export function FindBar({
  query,
  count,
  current,
  onQuery,
  onStep,
  onClose,
}: {
  query: string
  count: number
  current: number
  onQuery: (q: string) => void
  onStep: (delta: number) => void
  onClose: () => void
}) {
  useLocale()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  return (
    <div className="findbar" role="search">
      <Icon name="search" size={15} />
      <input
        ref={input}
        id="chapter-find"
        type="text"
        value={query}
        placeholder={uiText("findInThisChapter")}
        aria-label={uiText("findInThisChapter")}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onStep(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
      />
      <span className="findbar-count" aria-live="polite">
        {query.trim() ? (count ? uiText("of", current + 1, count) : uiText("noMatches")) : ''}
      </span>
      <button type="button" className="icon-btn sm" onClick={() => onStep(-1)} disabled={!count} aria-label={uiText("previousMatch")} data-tip={uiText("previousMatch")} data-tip-kbd="Shift+Enter">
        <Icon name="up" size={15} />
      </button>
      <button type="button" className="icon-btn sm" onClick={() => onStep(1)} disabled={!count} aria-label={uiText("nextMatch")} data-tip={uiText("nextMatch")} data-tip-kbd="Enter">
        <Icon name="down" size={15} />
      </button>
      <button type="button" className="icon-btn sm" onClick={onClose} aria-label={uiText("closeFind")} data-tip={uiText("close")} data-tip-kbd="Esc">
        <Icon name="x" size={15} />
      </button>
    </div>
  )
}
