import { useSyncExternalStore } from 'react'
import { languagePrefs } from '../vault/localPrefs'

export type Locale = 'id' | 'en'
const listeners = new Set<() => void>()
const supported = (value: unknown): value is Locale => value === 'id' || value === 'en'

function initialLocale(): Locale {
  if (typeof document === 'undefined') return 'en'
  const manual = languagePrefs.readManual()
  if (supported(manual)) return manual
  const recommended = languagePrefs.readInitial()
  if (supported(recommended)) return recommended
  const languages = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]
  const match = languages.map(code => code?.split('-')[0]?.toLowerCase()).find(supported)
  const locale: Locale = languagePrefs.hasLegacyProfile() ? 'en' : match ?? 'id'
  languagePrefs.saveInitial(locale)
  return locale
}

let current = initialLocale()
if (typeof document !== 'undefined') document.documentElement.lang = current

let messageLocale: Locale | undefined
export const getLocale = () => messageLocale ?? current
export type Localized<T> = Record<Locale, T>
/** Capture display copy while its source values are still current. Manuscript fields pass through unchanged. */
export function captureLocales<T>(make: () => T): Localized<T> {
  const previous = messageLocale
  try {
    messageLocale = 'en'
    const en = make()
    messageLocale = 'id'
    return {en, id: make()}
  } finally { messageLocale = previous }
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useLocale = () => useSyncExternalStore(subscribe, getLocale, getLocale)

function applyLocale(newLocale: Locale) {
  if (newLocale === current) return
  current = newLocale
  if (typeof document !== 'undefined') document.documentElement.lang = newLocale
  for (const listener of listeners) listener()
}
export function setLocale(newLocale: Locale) {
  if (!supported(newLocale)) return
  languagePrefs.saveManual(newLocale)
  applyLocale(newLocale)
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', event => {
    if (event.key === languagePrefs.manualKey && supported(event.newValue)) applyLocale(event.newValue)
  })
}

type Pair = readonly [english: string, indonesian: string]
type Value = string | number | null | undefined
export function createMessages<K extends string>(messages: Record<K, Pair>) {
  const render = (locale: Locale, key: K, values: readonly Value[]) => {
    const pattern = messages[key][locale === 'id' ? 1 : 0]
    return values.length ? pattern.replace(/\{(\d+)\}/g, (token, index: string) => Number(index) < values.length ? String(values[Number(index)]) : token) : pattern
  }
  const translate = (key: K, ...values: Value[]) => render(getLocale(), key, values)
  translate.in = (locale: Locale) => (key: K, ...values: Value[]) => render(locale, key, values)
  return translate
}
