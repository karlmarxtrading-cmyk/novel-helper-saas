import { EMPTY_HISTORY } from '../document'
import { DEFAULT_SEARCH_OPTIONS, EMPTY_RESULTS } from '../search/search'
import { localPrefs } from '../vault/localPrefs'
import { NO_EXTERNAL } from './status'
import { SETTING_LIMITS, type Mode, type Settings, type UiState, type WorkspaceState } from './types'

/**
 * Workspace preferences: defaults, limits, and how they are read back from
 * this device. They are kept in synchronous storage so the app opens looking
 * the way it was left, before the first paint.
 */
export const clamp = (n: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, n))

function systemTheme(): Settings['theme'] {
  const preset = typeof document !== 'undefined' ? document.documentElement.dataset.theme : undefined
  if (preset === 'dark' || preset === 'light') return preset
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const DEFAULT_SETTINGS: Omit<Settings, 'theme'> = {
  // SaaS: the light, fail-open shortcut guard is on by default (writer can switch it off).
  inspectDeterrent: true,
  readerFont: 'serif',
  readerSize: 19,
  readerLeading: 1.72,
  readerMeasure: 68,
  editorFont: 'mono',
  editorSize: 15,
  lineNumbers: false,
  lineWrap: true,
  syncScroll: true,
}

export const WIDTH_LIMITS = { sidebarWidth: [208, 420], inspectorWidth: [240, 460], splitRatio: [0.25, 0.75] } as const
export type PersistedUi = Pick<UiState, 'sidebarOpen' | 'inspectorOpen' | 'inspectorTab' | 'focusMode' | 'sidebarWidth' | 'inspectorWidth' | 'splitRatio'>
type StoredChoices = { settings: Partial<Settings>; ui: Partial<PersistedUi>; mode: Mode | null }

export function normalizeSettings(s: Settings): Settings {
  return {
    ...s,
    readerSize: clamp(Math.round(s.readerSize), SETTING_LIMITS.readerSize),
    readerLeading: clamp(Math.round(s.readerLeading * 100) / 100, SETTING_LIMITS.readerLeading),
    readerMeasure: clamp(Math.round(s.readerMeasure), SETTING_LIMITS.readerMeasure),
    editorSize: clamp(Math.round(s.editorSize), SETTING_LIMITS.editorSize),
  }
}

/** Preferences from storage are data from outside the program: every field is checked before use. */
export function readStoredPrefs(stored = localPrefs.load()): StoredChoices {
  const s = stored?.settings ?? {}
  const u = stored?.ui ?? {}
  const settings: Partial<Settings> = {}
  const ui: Partial<PersistedUi> = {}
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (s.theme === 'light' || s.theme === 'dark') settings.theme = s.theme
  if (s.readerFont === 'serif' || s.readerFont === 'sans') settings.readerFont = s.readerFont
  if (s.editorFont === 'mono' || s.editorFont === 'serif') settings.editorFont = s.editorFont
  if (num(s.readerSize)) settings.readerSize = s.readerSize
  if (num(s.readerLeading)) settings.readerLeading = s.readerLeading
  if (num(s.readerMeasure)) settings.readerMeasure = s.readerMeasure
  if (num(s.editorSize)) settings.editorSize = s.editorSize
  for (const key of ['lineNumbers', 'lineWrap', 'syncScroll', 'inspectDeterrent'] as const) if (typeof s[key] === 'boolean') settings[key] = s[key]
  for (const key of ['sidebarOpen', 'inspectorOpen', 'focusMode'] as const) if (typeof u[key] === 'boolean') ui[key] = u[key]
  if (u.inspectorTab === 'outline' || u.inspectorTab === 'info' || u.inspectorTab === 'search' || u.inspectorTab === 'notes') ui.inspectorTab = u.inspectorTab
  for (const key of ['sidebarWidth', 'inspectorWidth', 'splitRatio'] as const) if (num(u[key])) ui[key] = clamp(u[key], WIDTH_LIMITS[key])
  // The mode last used, for a manuscript that has no remembered mode of its own yet.
  const mode = u.mode === 'read' || u.mode === 'edit' || u.mode === 'split' ? u.mode : null
  return { settings, ui, mode }
}

/** The state of a freshly loaded page: nothing open, preferences as last left. */
export function initialState(): WorkspaceState {
  const stored = readStoredPrefs()
  return {
    doc: null,
    docKey: 0,
    opening: null,
    activeId: null,
    mode: stored.mode ?? 'read',
    history: EMPTY_HISTORY,
    boot: 'starting',
    vault: { kind: 'memory', durable: false, persistence: 'unsupported', reason: null },
    library: [],
    recovery: null,
    project: null,
    local: { pending: false, error: null, lastSavedAt: null },
    external: NO_EXTERNAL,
    revisions: null,
    notesStatus: 'idle',
    notes: [],
    replace: null,
    search: { query: '', options: DEFAULT_SEARCH_OPTIONS, results: EMPTY_RESULTS, active: -1 },
    reveal: null,
    ui: {
      sidebarOpen: true,
      inspectorOpen: typeof innerWidth === 'undefined' || innerWidth >= 1280,
      inspectorTab: 'outline',
      focusMode: false,
      drawer: 'none',
      dialog: null,
      newChapterIndex: null,
      renamingId: null,
      findOpen: false,
      sidebarWidth: 272,
      inspectorWidth: 304,
      splitRatio: 0.5,
      ...stored.ui,
    },
    settings: normalizeSettings({ theme: systemTheme(), ...DEFAULT_SETTINGS, ...stored.settings }),
  }
}
