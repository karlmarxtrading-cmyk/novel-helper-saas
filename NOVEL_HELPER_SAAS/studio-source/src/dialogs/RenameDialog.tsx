import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-RenameDialog'
import { useState } from 'react'
import { Dialog } from '../components/Dialog'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

/** Rename a manuscript in the library. The Markdown file on disk is not renamed. */
export function RenameForm({ projectId, title, linked, onClose }: { projectId: string; title: string; linked: boolean; onClose: () => void }) {
  useLocale()
  const [value, setValue] = useState(title)
  return (
    <form
      id="rename-form"
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        onClose()
        void workspace.renameProject(projectId, value)
      }}
    >
      <div className="field">
        <label htmlFor="rename-title">{uiText("name")}</label>
        <input id="rename-title" data-autofocus="" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" maxLength={200} />
        <span className="field-hint">
          {linked ? uiText("thisIsTheNameShownInNovelHelper") : uiText("alsoUsedAsTheFileNameWhenYou")}
        </span>
      </div>
    </form>
  )
}

export function RenameDialogFrame({ open, projectId, title, linked, onClose }: { open: boolean; projectId: string | null; title: string; linked: boolean; onClose: () => void }) {
  useLocale()
  return (
    <Dialog
      open={open && !!projectId}
      title={uiText("renameManuscript")}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{uiText("cancel")}</button>
          <button type="submit" form="rename-form" className="btn btn-primary">{uiText("rename")}</button>
        </>
      }
    >
      {open && projectId && <RenameForm projectId={projectId} title={title} linked={linked} onClose={onClose} />}
    </Dialog>
  )
}

/** Rename the open manuscript (command palette, header menu). */
export function RenameDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'rename')
  const project = useWorkspace((s) => s.project)
  const linked = useWorkspace((s) => s.external.kind !== 'none')
  return <RenameDialogFrame open={open} projectId={project?.id ?? null} title={project?.title ?? ''} linked={linked} onClose={() => workspace.openDialog(null)} />
}
