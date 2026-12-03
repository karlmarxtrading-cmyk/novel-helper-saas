import { uiText } from '../i18n/messages/vault-openVault'
import { IdbVault } from './idbVault'
import { MemoryVault } from './memoryVault'
import type { Vault } from './types'

/** Whether the browser promised not to evict this site's data under storage pressure. */
export type PersistenceGrant = 'granted' | 'denied' | 'unsupported' | 'unknown'

export interface VaultStatus {
  kind: Vault['kind']
  durable: boolean
  persistence: PersistenceGrant
  /** Why the durable vault could not be used, when it could not. */
  reason: string | null
}

export interface OpenedVault {
  vault: Vault
  status: VaultStatus
}

async function currentGrant(): Promise<PersistenceGrant> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return 'unsupported'
    return (await navigator.storage.persisted()) ? 'granted' : 'unknown'
  } catch {
    return 'unsupported'
  }
}

/**
 * Open the on-device vault. If the browser has no usable database (blocked,
 * disabled, private mode in some browsers) the app still works, in memory,
 * and the returned status says so.
 */
export async function openVault(): Promise<OpenedVault> {
  if (typeof indexedDB === 'undefined' || indexedDB === null) {
    return { vault: new MemoryVault(), status: { kind: 'memory', durable: false, persistence: 'unsupported', reason: 'This browser has no on-device database.' } }
  }
  try {
    const vault = await IdbVault.open()
    return { vault, status: { kind: 'indexeddb', durable: true, persistence: await currentGrant(), reason: null } }
  } catch (err) {
    const reason = err instanceof Error ? err.message : uiText("theOnDeviceDatabaseCouldNotBeOpened")
    return { vault: new MemoryVault(), status: { kind: 'memory', durable: false, persistence: 'unsupported', reason } }
  }
}

/**
 * Ask the browser to keep this site's storage even when the device runs low
 * on space. Asked once there is something worth protecting. A refusal changes
 * nothing about how the app works; it is only reported.
 */
export async function requestPersistence(): Promise<PersistenceGrant> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return 'unsupported'
    if (await navigator.storage.persisted()) return 'granted'
    return (await navigator.storage.persist()) ? 'granted' : 'denied'
  } catch {
    return 'unsupported'
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
    const { usage, quota } = await navigator.storage.estimate()
    return typeof usage === 'number' && typeof quota === 'number' ? { usage, quota } : null
  } catch {
    return null
  }
}
