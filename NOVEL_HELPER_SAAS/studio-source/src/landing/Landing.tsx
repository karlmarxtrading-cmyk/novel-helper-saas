import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/landing-Landing'
import { LanguagePicker } from '../app/LanguagePicker'
import { useState } from 'react'
import { relativeTime } from '../app/time'
import { Icon } from '../components/Icon'
import { Kbd } from '../components/Kbd'
import { PopupMenu, type MenuItem } from '../components/Menu'
import { RenameDialogFrame } from '../dialogs/RenameDialog'
import { formatNumber } from '../stats/textStats'
import type { ProjectSummary } from '../vault/types'
import { recoveredLabel, workspace } from '../workspace/store'
import type { RecoveryOffer } from '../workspace/types'
import { useWorkspace } from '../workspace/useWorkspace'

/** What the library can truthfully say about a manuscript's external file without opening it. */
export function libraryFileStatus({ project, binding }: ProjectSummary): { label: string; tone: 'ok' | 'attention' | 'neutral' } {
  if (!binding) return { label: uiText("noFileYet"), tone: 'neutral' }
  if (project.unsynced) return { label: binding.kind === 'handle' ? uiText("fileHasUnsyncedChanges") : uiText("changesNotInAFileYet"), tone: 'attention' }
  if (binding.kind === 'handle') return { label: uiText("fileSynced"), tone: 'ok' }
  return { label: binding.lastSyncAction === 'downloaded' ? uiText("copyDownloaded") : uiText("matchesOpenedFile"), tone: 'ok' }
}

function ProjectMeta({ entry, durable }: { entry: ProjectSummary; durable: boolean }) {
  useLocale()
  const { project, binding } = entry
  const file = libraryFileStatus(entry)
  return (
    <>
      <span className="project-meta">
        {formatNumber(project.wordCount)} {project.wordCount === 1 ? uiText("word") : uiText("words")}
        {project.unitCount > 0 && (
          <>
            {' · '}
            {formatNumber(project.unitCount)} {project.unitNoun === 'chapter' ? uiText("chapter") : uiText("section")}
            {project.unitCount === 1 || getLocale() === 'id' ? '' : 's'}
          </>
        )}
        {' · '}{uiText("edited")} {relativeTime(project.updatedAt)}
      </span>
      <span className="project-status">
        <span className={`status-chip is-${durable ? 'ok' : 'attention'}`}>
          <span className="save-dot" aria-hidden="true" />
          {durable ? uiText("safeLocally") : uiText("inThisTabOnly")}
        </span>
        <span className={`status-chip is-${file.tone}`}>
          <span className="save-dot" aria-hidden="true" />
          {file.label}
        </span>
        {binding && <span className="project-file" data-truncate="">{binding.fileName}</span>}
      </span>
    </>
  )
}

function RecoveryCard({ offer }: { offer: RecoveryOffer }) {
  useLocale()
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<void>) => () => {
    setBusy(true)
    void work().finally(() => setBusy(false))
  }
  return (
    <section className="recovery-card" aria-labelledby="recovery-title">
      <p className="landing-eyebrow">
        <Icon name="refresh" size={14} /> {uiText("recoveredWork")}</p>
      <h2 id="recovery-title" className="recovery-title">{offer.fileName}</h2>
      <p className="recovery-when">{recoveredLabel(offer.at)}</p>
      <p className="recovery-text">{uiText("novelHelperWasClosedUnexpectedlyWhileThisManuscript")}{formatNumber(offer.wordCount)}{' '}{uiText("wordsAndTheFileItselfHasNotBeen")}</p>
      <div className="recovery-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={run(() => workspace.resumeRecovery())}>{uiText("resumeRecoveredVersion")}</button>
        <button type="button" className="btn" disabled={busy} onClick={run(() => workspace.openOriginalForRecovery())}>{uiText("openOriginalFile")}</button>
        {offer.canDiscard && (
          <button type="button" className="btn btn-danger-quiet" disabled={busy} onClick={run(() => workspace.discardRecovery())}>{uiText("discardRecovery")}</button>
        )}
      </div>
      <p className="recovery-note">{uiText("whicheverYouChooseTheRecoveredVersionStaysIn")}</p>
    </section>
  )
}

/**
 * Home: continue where you stopped, or open, start or import a manuscript.
 * Deliberately not a dashboard.
 */
export function Landing({ dragging }: { dragging: boolean }) {
  useLocale()
  const opening = useWorkspace((s) => s.opening)
  const theme = useWorkspace((s) => s.settings.theme)
  const library = useWorkspace((s) => s.library)
  const recovery = useWorkspace((s) => s.recovery)
  const vault = useWorkspace((s) => s.vault)
  const [menu, setMenu] = useState<{ entry: ProjectSummary; anchor: DOMRect } | null>(null)
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null)

  const listed = library.filter((p) => p.project.id !== recovery?.projectId)
  const latest = listed[0]
  const others = listed.slice(1)
  const firstRun = library.length === 0
  const busy = !!opening

  const menuFor = (entry: ProjectSummary): MenuItem[] => [
    { label: uiText("open"), icon: 'book', onSelect: () => void workspace.openProject(entry.project.id) },
    { label: uiText("rename"), icon: 'edit', onSelect: () => setRenaming(entry) },
    { label: uiText("exportBackup"), icon: 'archive', onSelect: () => void workspace.exportBackup(entry.project.id) },
    'separator',
    { label: uiText("removeFromThisDevice"), icon: 'trash', danger: true, onSelect: () => void workspace.confirmRemoveProject(entry.project.id) },
  ]
  const more = (entry: ProjectSummary) => (
    <button
      type="button"
      className="icon-btn sm project-more"
      aria-label={uiText("actionsFor", entry.project.title)}
      aria-haspopup="menu"
      onClick={(e) => setMenu({ entry, anchor: e.currentTarget.getBoundingClientRect() })}
    >
      <Icon name="more" size={16} />
    </button>
  )

  return (
    <main className={`landing${dragging ? ' is-dragging' : ''}${firstRun && !recovery ? ' is-first-run' : ''}`}>
      <div className="landing-language"><LanguagePicker /></div>
      <button
        type="button"
        className="icon-btn landing-theme"
        onClick={() => workspace.toggleTheme()}
        aria-label={theme === 'dark' ? uiText("switchToLightTheme") : uiText("switchToDarkTheme")}
        data-tip={theme === 'dark' ? uiText("lightTheme") : uiText("darkTheme")}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>

      <div className="landing-column">
        <header className="landing-brand">
          <div className="landing-mark" aria-hidden="true">N</div>
          <div>
            <h1 className="landing-title">Novel Helper</h1>
            <p className="landing-tagline">{uiText("writeReadRevise")}</p>
          </div>
        </header>

        {!vault.durable && (
          <p className="landing-warning" role="alert">
            <Icon name="alert" size={16} />
            <span>
              <strong>{uiText("thisBrowserIsNotStoringWorkOnThis")}</strong> {uiText("manuscriptsYouOpenLiveInThisTabOnly")}{' '}
              <button type="button" className="link-btn" onClick={() => workspace.openDialog('storage')}>{uiText("why")}</button>
            </span>
          </p>
        )}

        {recovery && <RecoveryCard offer={recovery} />}

        {latest && (
          <section aria-labelledby="continue-heading">
            <h2 id="continue-heading" className="landing-heading">{uiText("continueWriting")}</h2>
            <div className="project-card">
              <button type="button" className="project-open" disabled={busy} onClick={() => void workspace.openProject(latest.project.id)}>
                <span className="project-title">{latest.project.title}</span>
                <ProjectMeta entry={latest} durable={vault.durable} />
              </button>
              <span className="project-go" aria-hidden="true">
                <Icon name="arrowRight" size={18} />
              </span>
              {more(latest)}
            </div>
          </section>
        )}

        <div className="landing-actions">
          <button type="button" className={`btn btn-lg${firstRun ? ' btn-primary' : ''}`} onClick={() => void workspace.openWithPicker()} disabled={busy}>
            <Icon name="folder" size={17} /> {opening ? uiText("opening") : uiText("openMarkdownFile")}
          </button>
          <button type="button" className="btn btn-lg" onClick={() => void workspace.newBlank()} disabled={busy}>
            <Icon name="plus" size={17} /> {uiText("startNewManuscript")}</button>
          <button type="button" className="btn btn-lg btn-quiet" onClick={() => void workspace.importBackupWithPicker()} disabled={busy}>
            <Icon name="upload" size={17} /> {uiText("importNovelHelperBackup")}</button>
        </div>
        <p className="landing-hint">
          {opening ? (
            <span className="landing-opening">{opening}</span>
          ) : (
            <>{uiText("orDropA")} <code>.md</code> {uiText("fileAnywhere")} <span className="landing-kbd"><Kbd combo="Mod+O" /></span>
            </>
          )}
        </p>

        {others.length > 0 && (
          <section aria-labelledby="recent-heading">
            <h2 id="recent-heading" className="landing-heading">{uiText("recentManuscripts")}</h2>
            <ul className="project-list">
              {others.map((entry) => (
                <li key={entry.project.id} className="project-row">
                  <button type="button" className="project-open" disabled={busy} onClick={() => void workspace.openProject(entry.project.id)}>
                    <span className="project-title">{entry.project.title}</span>
                    <ProjectMeta entry={entry} durable={vault.durable} />
                  </button>
                  {more(entry)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <p className="landing-privacy">
        <Icon name="lock" size={14} />
        <span>{uiText("yourManuscriptsStayOnThisDeviceUnlessYou")}{' '}
          <button type="button" className="link-btn" onClick={() => workspace.openDialog('storage')}>{uiText("howStorageWorks")}</button>
        </span>
      </p>

      {menu && <PopupMenu anchor={menu.anchor} items={menuFor(menu.entry)} label={uiText("actionsFor", menu.entry.project.title)} align="end" onClose={() => setMenu(null)} />}
      <RenameDialogFrame
        open={!!renaming}
        projectId={renaming?.project.id ?? null}
        title={renaming?.project.title ?? ''}
        linked={!!renaming?.binding}
        onClose={() => setRenaming(null)}
      />
    </main>
  )
}
