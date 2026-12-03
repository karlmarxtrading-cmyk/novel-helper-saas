import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/components-Dialog'
import { useEffect, useLayoutEffect, useId, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

interface DialogProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  description?: ReactNode
  /** Hide the visible title bar (the title is still announced). */
  bare?: boolean
  className?: string
}

/**
 * Accessible modal built on the native <dialog> element: focus moves inside
 * and is trapped by the browser, Esc closes it, and focus returns to the
 * opener when it closes.
 */
export function Dialog({ open, title, onClose, children, footer, size = 'md', description, bare, className }: DialogProps) {
  useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const opener = useRef<Element | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) {
      opener.current = document.activeElement
      el.showModal()
      // Start on the control the dialog is about; otherwise on the panel itself
      // (so the close button does not light up) with Tab leading into it.
      const target = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('.dialog-panel')
      target?.focus({ preventScroll: true })
      if (target instanceof HTMLInputElement) target.select()
    } else if (!open && el.open) {
      el.close()
    }
  }, [open])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      onClose()
    }
    const onClosed = () => {
      // If something else has already taken focus on purpose (e.g. the editor
      // after "New chapter"), leave it there.
      const now = document.activeElement
      if (now && now !== document.body && !el.contains(now)) return
      const target = opener.current
      if (target instanceof HTMLElement && document.contains(target)) target.focus({ preventScroll: true })
    }
    el.addEventListener('cancel', onCancel)
    el.addEventListener('close', onClosed)
    return () => {
      el.removeEventListener('cancel', onCancel)
      el.removeEventListener('close', onClosed)
    }
  }, [onClose])

  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${size}${className ? ` ${className}` : ''}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onMouseDown={(e) => {
        // A press on the backdrop (outside the panel) closes.
        if (e.target === ref.current) onClose()
      }}
    >
      {open && (
        <div className="dialog-panel" tabIndex={-1}>
          {bare ? (
            <h2 id={titleId} className="sr-only">
              {title}
            </h2>
          ) : (
            <header className="dialog-header">
              <h2 id={titleId}>{title}</h2>
              <button type="button" className="icon-btn" onClick={onClose} aria-label={uiText("close")}>
                <Icon name="x" size={16} />
              </button>
            </header>
          )}
          {description && (
            <div id={descId} className="dialog-description">
              {description}
            </div>
          )}
          <div className="dialog-body">{children}</div>
          {footer && <footer className="dialog-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}
