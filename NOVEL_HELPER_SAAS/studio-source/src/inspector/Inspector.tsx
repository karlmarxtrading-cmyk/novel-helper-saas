import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/inspector-Inspector'
import { Icon } from '../components/Icon'
import { workspace } from '../workspace/store'
import type { InspectorTab } from '../workspace/types'
import { useWorkspace } from '../workspace/useWorkspace'
import { InfoPanel } from './InfoPanel'
import { ElementsBoundary } from './ElementsBoundary'
import { OutlinePanel } from './OutlinePanel'
import { SearchPanel } from './SearchPanel'

const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'outline', get label() { return uiText("outline") } },
  { id: 'info', get label() { return uiText("info") } },
  { id: 'search', get label() { return uiText("search") } },
  { id: 'notes', get label() { return uiText("notes") } },
]

/** Right sidebar: what the manuscript contains (outline, facts, search) and the writer's own notes about it. */
export function Inspector({ onClose, visible }: { onClose: () => void; visible: boolean }) {
  useLocale()
  const tab = useWorkspace((s) => s.ui.inspectorTab)
  const total = useWorkspace((s) => s.search.results.total)
  const hasQuery = useWorkspace((s) => s.search.query.trim() !== '')

  return (
    <aside className="inspector" aria-label={uiText("outlineInformationSearchAndNotes")}>
      <div className="inspector-head">
        <div className="tabs" role="tablist" aria-label={uiText("inspector")}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              className={`tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => workspace.setInspectorTab(t.id)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
                const i = TABS.findIndex((x) => x.id === tab)
                const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]!
                workspace.setInspectorTab(next.id)
                requestAnimationFrame(() => document.getElementById(`tab-${next.id}`)?.focus())
              }}
            >
              {t.label}
              {t.id === 'search' && hasQuery && <span className="tab-count">{total > 999 ? '999+' : total}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn sm" onClick={onClose} aria-label={uiText("closePanel")} data-tip={uiText("closePanel")}>
          <Icon name="x" size={15} />
        </button>
      </div>
      <div className="inspector-body" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'outline' && <OutlinePanel />}
        {tab === 'info' && <InfoPanel />}
        {tab === 'search' && <SearchPanel />}
        {visible && tab === 'notes' && <ElementsBoundary />}
      </div>
    </aside>
  )
}
