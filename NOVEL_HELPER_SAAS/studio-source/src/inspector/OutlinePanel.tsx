import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/inspector-OutlinePanel'
import { useMemo } from 'react'
import { extractOutline, findSegment, segmentLabel, segmentText } from '../document'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

/** Headings inside the current chapter; click one to jump to it. */
export function OutlinePanel() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const segment = doc ? findSegment(doc, activeId) : undefined
  const items = useMemo(
    () => (segment ? extractOutline(segmentText(segment), segment.kind !== 'preamble' && !!segment.heading) : []),
    [segment],
  )
  if (!doc || !segment) return <p className="panel-empty">{uiText("openAChapterToSeeItsOutline")}</p>
  const label = segmentLabel(segment, doc)
  const base = items.reduce((min, i) => Math.min(min, i.level), 6)

  return (
    <div className="outline">
      <button type="button" className="outline-chapter" onClick={() => workspace.revealLine(1)}>
        {label.eyebrow && label.eyebrow !== label.title && <span className="outline-eyebrow">{label.eyebrow}</span>}
        <span className="outline-chapter-title">{label.title}</span>
      </button>
      {items.length === 0 ? (
        <p className="panel-empty">
          {getLocale() === 'id' ? <>Belum ada judul bagian di {segment.kind === 'chapter' ? 'bab' : 'bagian'} ini. Baris yang diawali</> : <>This {segment.kind === 'chapter' ? 'chapter' : 'part'} has no section headings. Lines that start with</>} <code>###</code> {uiText("appearHere")}</p>
      ) : (
        <ol className="outline-list">
          {items.map((item) => (
            <li key={`${item.line}:${item.text}`}>
              <button
                type="button"
                className="outline-item"
                style={{ paddingInlineStart: 12 + Math.min(3, item.level - base) * 14 }}
                data-level={item.level - base}
                onClick={() => workspace.revealLine(item.line)}
              >
                {item.text}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
