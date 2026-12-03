import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-NewChapterDialog'
import { useMemo, useState } from 'react'
import { Dialog } from '../components/Dialog'
import {
  analyzeNumbering,
  buildHeadingLine,
  headingStyleOf,
  segmentLabel,
  suggestChapterNumber,
  type MarkdownDocument,
} from '../document'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

/** New Chapter: title, where it goes, and how it is numbered. */
export function NewChapterDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'new-chapter')
  const doc = useWorkspace((s) => s.doc)
  const requested = useWorkspace((s) => s.ui.newChapterIndex)
  return (
    <Dialog
      open={open && !!doc}
      title={doc?.meta.structure === 'chapters' ? uiText("newChapter") : uiText("newSection")}
      size="sm"
      onClose={() => workspace.openDialog(null)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => workspace.openDialog(null)}>{uiText("cancel")}</button>
          <button type="submit" form="new-chapter-form" className="btn btn-primary">{uiText("add")} {doc?.meta.structure === 'chapters' ? uiText("chapter") : uiText("section")}
          </button>
        </>
      }
    >
      {open && doc && <Form doc={doc} requestedIndex={requested} />}
    </Dialog>
  )
}

function Form({ doc, requestedIndex }: { doc: MarkdownDocument; requestedIndex: number | null }) {
  useLocale()
  const explicit = doc.meta.structure === 'chapters'
  const style = useMemo(() => headingStyleOf(doc), [doc])
  const end = doc.segments.length
  const [title, setTitle] = useState('')
  const [index, setIndex] = useState(requestedIndex ?? end)
  const [numbering, setNumbering] = useState<'auto' | 'none'>(explicit ? 'auto' : 'none')
  const [renumber, setRenumber] = useState(true)

  const suggested = suggestChapterNumber(doc, index)
  const number = numbering === 'auto' ? suggested : null
  // Inserting before existing numbered chapters makes the sequence collide unless they shift.
  const collides =
    number !== null &&
    doc.segments.slice(index).some((s) => s.kind === 'chapter' && s.heading?.number != null) &&
    analyzeNumbering(doc).consistent
  const preview = buildHeadingLine(style, explicit ? number : null, title || (style.upperCaseTitles ? 'UNTITLED' : 'Untitled'))

  const positions = useMemo(() => {
    const first = doc.segments[0]?.kind === 'preamble' ? 1 : 0
    const out: { index: number; label: string }[] = []
    if (doc.segments.length > first) out.push({ index: first, label: uiText("atTheBeginning") })
    for (let i = first; i < doc.segments.length; i++) {
      out.push({ index: i + 1, label: i === doc.segments.length - 1 ? uiText("atTheEndAfter", segmentLabel(doc.segments[i]!, doc).full) : uiText("after", segmentLabel(doc.segments[i]!, doc).full) })
    }
    if (!out.length) out.push({ index: end, label: uiText("atTheEnd") })
    return out
  }, [doc, end, getLocale()])

  return (
    <form
      id="new-chapter-form"
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        workspace.openDialog(null)
        workspace.insert({ title, index, number, renumber: collides && renumber })
      }}
    >
      <div className="field">
        <label htmlFor="nc-title">{uiText("title")}</label>
        <input
          id="nc-title"
          data-autofocus=""
          value={title}
          placeholder={style.upperCaseTitles ? uiText("untitled") : uiText("untitled2")}
          onChange={(e) => setTitle(e.target.value)}
          autoComplete="off"
        />
        {style.upperCaseTitles && title && title !== title.toUpperCase() && (
          <button type="button" className="link-btn field-hint" onClick={() => setTitle(title.toUpperCase())}>{uiText("otherTitlesAreInCapitalsUse")}{title.toUpperCase()}”
          </button>
        )}
      </div>

      <div className="field">
        <label htmlFor="nc-position">{uiText("position")}</label>
        <select id="nc-position" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {positions.map((p) => (
            <option key={p.index} value={p.index}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      {explicit && (
        <fieldset className="field">
          <legend>{uiText("number")}</legend>
          <label className="check">
            <input type="radio" name="nc-number" checked={numbering === 'auto'} onChange={() => setNumbering('auto')} />
            <span>
              {style.keyword} {suggested ?? 1} <span className="muted">{uiText("continuesTheSequence")}</span>
            </span>
          </label>
          <label className="check">
            <input type="radio" name="nc-number" checked={numbering === 'none'} onChange={() => setNumbering('none')} />
            <span>{uiText("noNumber")}</span>
          </label>
          {collides && (
            <label className="check check-indent">
              <input type="checkbox" checked={renumber} onChange={(e) => setRenumber(e.target.checked)} />
              <span>{uiText("renumberTheChaptersThatFollow")}</span>
            </label>
          )}
        </fieldset>
      )}

      <div className="field">
        <span className="field-label">{uiText("headingThatWillBeWritten")}</span>
        <code className="heading-preview">{preview}</code>
      </div>
    </form>
  )
}
