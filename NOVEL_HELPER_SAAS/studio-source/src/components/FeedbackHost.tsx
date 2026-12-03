import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/components-FeedbackHost'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Dialog } from './Dialog'
import { Icon } from './Icon'
import { DiffView } from '../revisions/DiffView'
import { dismissToast, feedbackState, resolveChoice, resolveComparison, type ChoiceAction, type Toast } from './feedback'

const buttonClass = (a: ChoiceAction) =>
  `btn${a.kind === 'primary' ? ' btn-primary' : a.kind === 'danger' ? ' btn-danger' : a.kind === 'danger-quiet' ? ' btn-danger-quiet' : ''}`

function ToastItem({ toast: stored }: { toast: Toast }) {
  const locale = useLocale()
  const toast = {...stored, ...stored.translations?.[locale]}
  const timer = useRef<number | undefined>(undefined)
  const duration = toast.duration ?? (toast.kind === 'error' ? 0 : toast.action ? 9000 : 4200)

  const start = () => {
    if (duration) timer.current = window.setTimeout(() => dismissToast(toast.id), duration)
  }
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => {
    start()
    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      className={`toast toast-${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={stop}
      onMouseLeave={start}
      onFocus={stop}
      onBlur={start}
    >
      {toast.kind !== 'info' && <Icon name={toast.kind === 'error' ? 'alert' : 'check'} size={16} />}
      <div className="toast-text">
        <span>{toast.message}</span>
        {toast.detail && <span className="toast-detail">{toast.detail}</span>}
      </div>
      {toast.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.action!.run()
            dismissToast(toast.id)
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="toast-close" onClick={() => dismissToast(toast.id)} aria-label={uiText("dismiss")}>
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}

/** Renders toasts, the single "choose an action" dialog and the comparison dialog. Mount once. */
export function FeedbackHost() {
  const locale = useLocale()
  const toasts = useSyncExternalStore(feedbackState.subscribe, feedbackState.getToasts)
  const rawChoice = useSyncExternalStore(feedbackState.subscribe, feedbackState.getChoice)
  const rawComparison = useSyncExternalStore(feedbackState.subscribe, feedbackState.getComparison)
  const choice = rawChoice?.translations?.[locale] ?? rawChoice
  const comparison = rawComparison?.translations?.[locale] ?? rawComparison

  return (
    <>
      <div className="toasts" role="region" aria-label={uiText("notifications")}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </div>
      <Dialog
        open={!!choice}
        title={choice?.title ?? ''}
        size="sm"
        className={`dialog-choice${(choice?.actions.length ?? 0) > 2 ? ' is-wide' : ''}`}
        onClose={() => resolveChoice(null)}
        footer={
          <>
            {choice?.actions.map((a) => (
              <button
                key={a.id}
                type="button"
                className={buttonClass(a)}
                data-autofocus={a.autoFocus ? '' : undefined}
                onClick={() => resolveChoice(a.id)}
              >
                {a.label}
              </button>
            ))}
          </>
        }
      >
        <div className="choice-body">{choice?.body}</div>
      </Dialog>
      <Dialog
        open={!!comparison}
        title={comparison?.title ?? ''}
        size="lg"
        className="dialog-choice dialog-compare"
        onClose={() => resolveComparison(null)}
        footer={
          <>
            {comparison?.actions.map((a) => (
              <button key={a.id} type="button" className={buttonClass(a)} data-autofocus={a.autoFocus ? '' : undefined} onClick={() => resolveComparison(a.id)}>
                {a.label}
              </button>
            ))}
          </>
        }
      >
        {comparison && <DiffView before={comparison.before} after={comparison.after} beforeLabel={comparison.beforeLabel} afterLabel={comparison.afterLabel} />}
      </Dialog>
    </>
  )
}
