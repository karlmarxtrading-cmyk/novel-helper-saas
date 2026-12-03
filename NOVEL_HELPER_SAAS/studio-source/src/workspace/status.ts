import { uiText } from '../i18n/messages/workspace-status'
import { clockTime, stamp } from '../app/time'
import { isModified } from '../document'
import type { BindingRecord } from '../vault/types'
import type { ExternalInfo, ExternalStatus, LocalStatus, WorkspaceState } from './types'

/**
 * The two honest answers about where the work is:
 *
 *   LOCAL    is the working copy stored on this device?
 *   EXTERNAL how does it relate to the Markdown file outside the vault?
 *
 * Both are derived from state — never stored — so they cannot go stale.
 */
export const NO_EXTERNAL: ExternalInfo = {
  kind: 'none',
  saving: false,
  error: null,
  lastSyncedAt: null,
  lastSyncAction: null,
  linked: false,
  needsPermission: false,
  changedOutside: false,
}

export const titleFromFileName = (name: string) => name.replace(/\.(md|markdown|txt)$/i, '').trim() || name

/** What is known about the file link when a project is opened. `live`: the browser lets us use the handle right now. */
export function externalFromBinding(binding: BindingRecord | null, live: boolean): ExternalInfo {
  if (!binding) return NO_EXTERNAL
  return {
    ...NO_EXTERNAL,
    kind: binding.kind,
    lastSyncedAt: binding.lastSyncedAt,
    lastSyncAction: binding.lastSyncAction,
    linked: live && !!binding.handle,
    // A file is linked, but it cannot be used until the browser (or the writer) lets us at it again.
    needsPermission: binding.kind === 'handle' && !(live && !!binding.handle),
  }
}

/** Is the working copy stored on this device? */
export function localStatusOf(state: WorkspaceState): LocalStatus {
  if (!state.vault.durable) return 'volatile'
  if (state.local.error) return 'failed'
  return state.local.pending ? 'saving' : 'safe'
}

/** How does the working copy relate to the Markdown file outside the vault? */
export function externalStatusOf(state: WorkspaceState): ExternalStatus {
  const { doc, external } = state
  if (!doc || external.kind === 'none') return external.saving ? 'saving' : external.error ? 'failed' : 'local-only'
  if (external.saving) return 'saving'
  if (external.error) return 'failed'
  if (external.kind === 'download') return isModified(doc) ? 'download-stale' : 'downloaded'
  if (external.changedOutside) return 'changed-outside'
  if (external.needsPermission) return 'permission'
  return isModified(doc) ? 'unsynced' : 'synced'
}

/** "Recovered from 10:17" */
export function recoveredLabel(at: number | null): string {
  return at ? uiText("recoveredFrom", at > Date.now() - 20 * 60 * 60 * 1000 ? clockTime(at) : stamp(at)) : uiText("recovered")
}
