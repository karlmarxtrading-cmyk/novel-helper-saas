/**
 * Small, synchronous, non-manuscript state kept in localStorage:
 *
 *  - workspace preferences (theme, fonts, panel widths…), read before first
 *    paint so the app opens looking the way it was left;
 *  - the session marker that tells a clean exit from a crash;
 *  - the "tail": the last unsaved keystrokes, written synchronously while the
 *    page is being torn down, in case the asynchronous database write does
 *    not get to finish.
 *
 * Every access is wrapped: storage can be disabled, full or throw on read.
 */
import type { ProjectWorkspace, VaultDelta } from './types'

const PREFS_KEY = 'novel-helper:prefs'
const SESSION_KEY = 'novel-helper:session'
const TAIL_PREFIX = 'novel-helper:tail:'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function read<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    const store = storage()
    if (!store) return false
    store.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function remove(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    /* nothing to remove */
  }
}

/** Preferences exactly as stored; the workspace store validates every field before using it. */
export interface StoredPrefs {
  v: 1
  settings?: Record<string, unknown>
  ui?: Record<string, unknown>
}

export const localPrefs = {
  load: () => {
    const prefs = read<StoredPrefs>(PREFS_KEY)
    return prefs && typeof prefs === 'object' && prefs.v === 1 ? prefs : null
  },
  save: (prefs: StoredPrefs) => write(PREFS_KEY, prefs),
  clear: () => remove(PREFS_KEY),
}

/** Which manuscript was open when the app was last alive, and whether it left cleanly. */
export interface SessionMarker {
  projectId: string
  /** True once the page has said goodbye (pagehide / hidden with everything stored). */
  clean: boolean
  at: number
  /** Where the writer was at that moment — newer than what the database may have received. */
  workspace?: ProjectWorkspace
}

export const sessionMarker = {
  /** False when this browser gives the page no synchronous storage at all (so the marker can never exist). */
  available: () => {
    try {
      const store = storage()
      if (!store) return false
      store.setItem('novel-helper:probe', '1')
      store.removeItem('novel-helper:probe')
      return true
    } catch {
      return false
    }
  },
  read: () => {
    const marker = read<SessionMarker>(SESSION_KEY)
    return marker && typeof marker.projectId === 'string' ? marker : null
  },
  write: (marker: SessionMarker) => write(SESSION_KEY, marker),
  clear: () => remove(SESSION_KEY),
}

/** An autosave that was still on its way to the database when the page closed. */
export interface Tail {
  /** The manuscript `seq` this delta applies on top of. */
  baseSeq: number
  delta: VaultDelta
}

/** Larger tails are not worth the synchronous write; the database flush is still attempted. */
const MAX_TAIL_CHARS = 1_500_000

export const tailJournal = {
  /** Every journalled tail, one per manuscript at most. */
  all(): Tail[] {
    const tails: Tail[] = []
    try {
      const store = storage()
      if (!store) return tails
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i)
        if (!key?.startsWith(TAIL_PREFIX)) continue
        const tail = read<Tail>(key)
        if (tail && typeof tail.baseSeq === 'number' && typeof tail.delta?.project?.id === 'string' && Array.isArray(tail.delta.putSegments)) tails.push(tail)
        else remove(key)
      }
    } catch {
      /* unreadable storage holds no tails */
    }
    return tails
  },
  write(tail: Tail): boolean {
    let size = 0
    for (const s of tail.delta.putSegments) size += s.raw.length + (typeof s.savedRaw === 'string' ? s.savedRaw.length : 0)
    if (size > MAX_TAIL_CHARS) return false
    return write(TAIL_PREFIX + tail.delta.project.id + (tail.delta.manuscript.writerId ? ':' + tail.delta.manuscript.writerId : ''), tail)
  },
  clear: (projectId: string, writerId?: string) => remove(TAIL_PREFIX + projectId + (writerId ? ':' + writerId : '')),
}

const MANUAL_LANGUAGE = 'novel-helper:locale'
const INITIAL_LANGUAGE = 'novel-helper:initial-locale'

function languageValue(key: string): string | null {
  try { return storage()?.getItem(key) ?? null } catch { return null }
}
function storeLanguage(key: string, value: string): void {
  try { storage()?.setItem(key, value) } catch { /* Retain the in-memory preference. */ }
}
export const languagePrefs = {
  manualKey: MANUAL_LANGUAGE,
  readManual: () => languageValue(MANUAL_LANGUAGE),
  readInitial: () => languageValue(INITIAL_LANGUAGE),
  hasLegacyProfile: () => Boolean(languageValue(PREFS_KEY) || languageValue(SESSION_KEY)),
  saveManual: (language: string) => storeLanguage(MANUAL_LANGUAGE, language),
  saveInitial: (language: string) => storeLanguage(INITIAL_LANGUAGE, language),
}
