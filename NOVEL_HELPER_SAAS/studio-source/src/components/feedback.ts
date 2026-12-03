import { captureLocales, getLocale, type Localized } from '../i18n'
import { uiText } from '../i18n/messages/components-feedback'
import type { ReactNode } from 'react'

/**
 * Imperative notifications and questions. Non-React code (the workspace store,
 * file I/O) calls these; <FeedbackHost> renders them.
 */
export type ToastKind = 'info' | 'success' | 'error'

export interface ToastInput {
  message: string
  kind?: ToastKind
  detail?: string
  action?: { label: string; run: () => void }
  /** Milliseconds before it fades; errors stay until dismissed. */
  duration?: number
}

export interface Toast extends ToastInput {
  id: number
  translations?: Localized<ToastInput>
  kind: ToastKind
}

export interface ChoiceAction<T extends string = string> {
  id: T
  label: string
  /** `danger` is the dialog's main, destructive action; `danger-quiet` is a destructive alternative. */
  kind?: 'primary' | 'danger' | 'danger-quiet' | 'default'
  /** Focused when the dialog opens. */
  autoFocus?: boolean
}

export interface ChoiceRequest<T extends string = string> {
  title: string
  body: ReactNode
  actions: ChoiceAction<T>[]
  icon?: 'alert' | 'info'
}

export interface PendingChoice extends ChoiceRequest {
  translations?: Localized<ChoiceRequest>
  resolve: (id: string | null) => void
}

/** Two versions of a text shown side by side as a diff, with the decisions that follow from it. */
export interface ComparisonRequest<T extends string = string> {
  title: string
  /** What the red (removed) side is: "External file". */
  beforeLabel: string
  /** What the green (added) side is: "Local working copy". */
  afterLabel: string
  before: string
  after: string
  actions: ChoiceAction<T>[]
}

export interface PendingComparison extends ComparisonRequest {
  translations?: Localized<ComparisonRequest>
  resolve: (id: string | null) => void
}

type Listener = () => void

let nextId = 1
let toasts: Toast[] = []
let choice: PendingChoice | null = null
let comparison: PendingComparison | null = null
const listeners = new Set<Listener>()
const emit = () => listeners.forEach((l) => l())

export const feedbackState = {
  subscribe(listener: Listener) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  getToasts: () => toasts,
  getChoice: () => choice,
  getComparison: () => comparison,
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

/** Remove every toast (their actions may refer to a manuscript that is no longer open). */
export function dismissAllToasts(): void {
  if (!toasts.length) return
  toasts = []
  emit()
}

export function toast(value: ToastInput | string | (() => ToastInput | string)): number {
  const translations = typeof value === 'function' ? captureLocales(() => {
    const text = value()
    return typeof text === 'string' ? {message:text} : text
  }) : undefined
  const input = translations ? translations[getLocale()] : value as ToastInput | string
  const t: Toast = { kind: 'info', ...(typeof input === 'string' ? { message: input } : input), translations, id: nextId++ }
  toasts = [...toasts.slice(-2), t]
  emit()
  return t.id
}

export function reportError(title: string, err: unknown): void {
  const detail = err instanceof Error ? err.message : typeof err === 'string' ? err : uiText("somethingUnexpectedHappened")
  toast({ kind: 'error', message: title, detail })
}

/** Ask a question with explicit, named actions. Resolves to null when dismissed. */
export function choose<T extends string>(input: ChoiceRequest<T> | (() => ChoiceRequest<T>)): Promise<T | null> {
  const translations = typeof input === 'function' ? captureLocales(input) : undefined
  const request = translations ? translations[getLocale()] : input as ChoiceRequest<T>
  choice?.resolve(null)
  return new Promise((resolve) => {
    choice = { ...request, translations, resolve: resolve as (id: string | null) => void }
    emit()
  })
}

export function resolveChoice(id: string | null): void {
  const pending = choice
  choice = null
  emit()
  pending?.resolve(id)
}

/** Show a diff of two texts and ask what to do. Resolves to null when closed. */
export function compare<T extends string>(input: ComparisonRequest<T> | (() => ComparisonRequest<T>)): Promise<T | null> {
  const translations = typeof input === 'function' ? captureLocales(input) : undefined
  const request = translations ? translations[getLocale()] : input as ComparisonRequest<T>
  comparison?.resolve(null)
  return new Promise((resolve) => {
    comparison = { ...request, translations, resolve: resolve as (id: string | null) => void }
    emit()
  })
}

export function resolveComparison(id: string | null): void {
  const pending = comparison
  comparison = null
  emit()
  pending?.resolve(id)
}
