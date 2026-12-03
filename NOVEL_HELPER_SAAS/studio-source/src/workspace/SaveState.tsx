import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-SaveState'
import { clockTime } from '../app/time'
import { canPickSaveLocation } from '../file/capabilities'
import { externalStatusOf, localStatusOf, workspace } from './store'
import type { ExternalStatus, LocalStatus, WorkspaceState } from './types'
import { useWorkspace } from './useWorkspace'

export const LOCAL_LABEL: Record<LocalStatus, string> = {
  get saving() { return uiText("savingLocally") },
  get safe() { return uiText("safeLocally") },
  get failed() { return uiText("localSaveFailed") },
  get volatile() { return uiText("notStoredOnThisDevice") },
}

/** The short label for the file pill. "Copy downloaded" is never called a save or a sync. */
export function externalLabel(status: ExternalStatus, state: Pick<WorkspaceState, 'external'>): string {
  switch (status) {
    case 'local-only':
      return uiText("noFileYet")
    case 'synced':
      return uiText("fileSynced")
    case 'unsynced':
      return uiText("unsyncedChanges")
    case 'downloaded':
      return state.external.lastSyncAction === 'downloaded' ? uiText("copyDownloaded") : uiText("matchesOpenedFile")
    case 'download-stale':
      return uiText("unsyncedChanges")
    case 'permission':
      return uiText("permissionRequired")
    case 'changed-outside':
      return uiText("fileChangedOutside")
    case 'saving':
      return uiText("writingFile")
    case 'failed':
      return uiText("fileSaveFailed")
  }
}

/** The whole truth, in a sentence. Shown as a tooltip, read by screen readers, and repeated in Info. */
export function externalExplanation(status: ExternalStatus, state: Pick<WorkspaceState, 'external' | 'doc'>): string {
  const name = state.doc?.meta.fileName ?? uiText("theFile")
  const at = state.external.lastSyncedAt ? uiText("at", clockTime(state.external.lastSyncedAt)) : ''
  switch (status) {
    case 'local-only':
      return uiText("thisManuscriptExistsOnlyInNovelHelperOn", canPickSaveLocation() ? uiText("saveWritesItToAMarkdownFileOf") : uiText("saveDownloadsItAsAMarkdownFileOf"))
    case 'synced':
      return uiText("fileSyncedOnDiskHoldsExactlyThisText", at, name)
    case 'unsynced':
      return uiText("externalFileHasUnsyncedChangesOnDiskIs", name)
    case 'downloaded':
      return state.external.lastSyncAction === 'downloaded'
        ? uiText("copyDownloadedNothingHasChangedSinceNovelHelper", at)
        : uiText("matchesAsItWasOpenedNovelHelperCannot", name, at)
    case 'download-stale':
      return uiText("thereAreChangesThatAreNotInAny", name)
    case 'permission':
      return uiText("permissionRequiredTheBrowserNeedsToBeAsked", name)
    case 'changed-outside':
      return uiText("fileChangedOutsideNovelHelperWasModifiedBy", name)
    case 'saving':
      return uiText("writing", name)
    case 'failed':
      return state.external.error?.message ?? uiText("theLastAttemptToWriteTheFileDid")
  }
}

export function localExplanation(status: LocalStatus, state: Pick<WorkspaceState, 'local' | 'vault'>): string {
  switch (status) {
    case 'saving':
      return uiText("yourLatestChangesAreBeingStoredOnThis")
    case 'safe':
      return uiText("everythingYouHaveWrittenIsStoredOnThis", state.local.lastSavedAt ? uiText("lastChangeStoredAt", clockTime(state.local.lastSavedAt)) : '')
    case 'failed':
      return state.local.error?.message ?? uiText("theLastAttemptToStoreYourChangesOn")
    case 'volatile':
      return uiText("thisBrowserIsNotStoringWorkOnThis", state.vault.reason ? ` (${state.vault.reason})` : '')
  }
}

function fileAction(status: ExternalStatus) {
  if (status === 'permission') void workspace.requestFileAccess()
  else if (status === 'changed-outside') void workspace.resolveExternalChange()
  else if (status === 'synced' || status === 'downloaded' || status === 'saving') workspace.openDialog('storage')
  else void workspace.save()
}

/**
 * Two honest answers instead of one vague "Saved":
 *
 *   LOCAL  — is the working copy stored on this device?
 *   FILE   — is the external Markdown file up to date with it?
 */
export function SaveState() {
  useLocale()
  const local = useWorkspace(localStatusOf)
  const external = useWorkspace(externalStatusOf)
  const state = useWorkspace((s) => s)
  const localHint = localExplanation(local, state)
  const fileHint = externalExplanation(external, state)
  const fileLabel = externalLabel(external, state)
  const needsSave = external === 'unsynced' || external === 'download-stale' || external === 'local-only' || external === 'failed'
  return (
    <span className="save-states">
      <button
        type="button"
        className={`save-state is-local is-${local}`}
        onClick={() => workspace.openDialog('storage')}
        data-tip={localHint}
        aria-label={`${LOCAL_LABEL[local]}. ${localHint}`}
      >
        <span className="save-dot" aria-hidden="true" />
        <span role="status" aria-live="polite">{LOCAL_LABEL[local]}</span>
      </button>
      <button
        type="button"
        className={`save-state is-file is-${external}`}
        onClick={() => fileAction(external)}
        data-tip={fileHint}
        data-tip-kbd={needsSave ? 'Mod+S' : undefined}
        aria-label={`${fileLabel}. ${fileHint}`}
      >
        <span className="save-dot" aria-hidden="true" />
        <span role="status" aria-live="polite">{fileLabel}</span>
      </button>
    </span>
  )
}
