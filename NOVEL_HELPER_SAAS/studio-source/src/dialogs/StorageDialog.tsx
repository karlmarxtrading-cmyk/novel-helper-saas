import { OfflineIndicator } from '../app/OfflineStatus'
import { useLocale, getLocale } from '../i18n'
import { uiText } from '../i18n/messages/dialogs-StorageDialog'
import { useEffect, useState } from 'react'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { canPickSaveLocation } from '../file/capabilities'
import { formatNumber } from '../stats/textStats'
import { storageEstimate } from '../vault/openVault'
import { externalExplanation, externalLabel, LOCAL_LABEL, localExplanation } from '../workspace/SaveState'
import { externalStatusOf, localStatusOf, workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

function megabytes(bytes: number): string {
  const mb = bytes / 1024 / 1024
  return mb < 1 ? uiText("lessThan1Mb") : mb < 1024 ? `${formatNumber(Math.round(mb))} MB` : `${(mb / 1024).toFixed(1)} GB`
}

/**
 * Where the work lives, in plain words — including what local storage cannot
 * promise. A writer should never have to guess whether something is safe.
 */
export function StorageDialog() {
  useLocale()
  const open = useWorkspace((s) => s.ui.dialog === 'storage')
  return (
    <Dialog open={open} title={uiText("storagePrivacy")} size="md" className="storage-dialog" onClose={() => workspace.openDialog(null)}>
      {open && <Body />}
    </Dialog>
  )
}

function Body() {
  useLocale()
  const state = useWorkspace((s) => s)
  const { vault, doc, library, revisions } = state
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null)
  useEffect(() => {
    let live = true
    void storageEstimate().then((e) => live && setEstimate(e))
    return () => {
      live = false
    }
  }, [])
  const local = localStatusOf(state)
  const external = externalStatusOf(state)

  return (
    <div className="storage">
      <OfflineIndicator />
      <section>
        <h3 className="panel-title">
          <Icon name="device" size={14} /> {uiText("onThisDevice")}</h3>
        {vault.durable ? (
          <>
            <p>{uiText("novelHelperKeepsYourManuscriptsTheirRevisionHistory")}</p>
            <dl className="info-list">
              {doc && (
                <div className="info-row">
                  <dt>{uiText("thisManuscript")}</dt>
                  <dd>{LOCAL_LABEL[local]}</dd>
                </div>
              )}
              <div className="info-row">
                <dt>{uiText("library")}</dt>
                <dd>
                  {formatNumber(library.length)} {uiText("manuscript")}{library.length === 1 || getLocale() === 'id' ? '' : 's'}
                  {doc && revisions ? uiText("snapshotOfThisOne", formatNumber(revisions.length), revisions.length === 1 ? '' : 's') : ''}
                </dd>
              </div>
              {estimate && (
                <div className="info-row">
                  <dt>{uiText("spaceUsed")}</dt>
                  <dd>
                    {megabytes(estimate.usage)} {uiText("ofAbout")} {megabytes(estimate.quota)} {uiText("available")}</dd>
                </div>
              )}
              <div className="info-row">
                <dt>{uiText("protection")}</dt>
                <dd>{vault.persistence === 'granted' ? uiText("protectedFromAutomaticCleanUp") : vault.persistence === 'denied' ? uiText("notProtected") : vault.persistence === 'unsupported' ? uiText("notOfferedByThisBrowser") : uiText("notRequestedYet")}</dd>
              </div>
            </dl>
            {local === 'failed' && <p className="storage-warning">{localExplanation(local, state)}</p>}
            {vault.persistence !== 'granted' && (
              <p className="storage-note">
                {vault.persistence === 'unsupported'
                  ? uiText("thisBrowserCannotPromiseToKeepSiteStorage")
                  : uiText("theBrowserHasNotPromisedToKeepThis")}{' '}
                {vault.persistence !== 'unsupported' && (
                  <button type="button" className="link-btn" onClick={() => void workspace.requestStorageProtection()}>{uiText("askTheBrowserToProtectIt")}</button>
                )}
              </p>
            )}
          </>
        ) : (
          <p className="storage-warning">
            {localExplanation('volatile', state)} {uiText("novelHelperStillWorksButItCannotRecover")}</p>
        )}
      </section>

      {doc && (
        <section>
          <h3 className="panel-title">
            <Icon name="file" size={14} /> {uiText("yourMarkdownFile")}</h3>
          <p>
            <strong>{externalLabel(external, state)}.</strong> {externalExplanation(external, state)}
          </p>
          <div className="storage-actions">
            <button type="button" className="btn btn-sm" onClick={() => void workspace.save()}>
              <Icon name="save" size={14} /> {state.external.kind === 'handle' ? uiText("saveToFile") : canPickSaveLocation() ? uiText("saveToAFile") : uiText("downloadACopy")}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void workspace.exportBackup()}>
              <Icon name="archive" size={14} /> {uiText("exportBackup")}</button>
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => workspace.openDialog('history')}>
              <Icon name="history" size={14} /> {uiText("revisionHistory")}</button>
          </div>
        </section>
      )}

      <section>
        <h3 className="panel-title">
          <Icon name="alert" size={14} /> {uiText("whatLocalStorageCannotDo")}</h3>
        <p>{uiText("itBelongsToThisBrowserOnThisDevice")}</p>
        <p>{uiText("theCopyThatIsTrulyYoursIsA")} <strong>{uiText("markdownFile")}</strong> {uiText("youSaveOrA")} <strong>{uiText("novelHelperBackup")}</strong> {uiText("manuscriptHistoryAndNotesInOneFileKeep")}</p>
      </section>

      <section>
        <h3 className="panel-title">
          <Icon name="lock" size={14} /> {uiText("privacy")}</h3>
        <p>{uiText("yourManuscriptsStayOnThisDeviceUnlessYou")}</p>
        <p className="info-version">Novel Helper {__APP_VERSION__}</p>
      </section>
    </div>
  )
}
