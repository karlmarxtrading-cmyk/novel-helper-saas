import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'
import { Kbd } from './Kbd'

export type MenuItem =
  | {
      label: string
      icon?: IconName
      shortcut?: string
      onSelect: () => void
      danger?: boolean
      disabled?: boolean
      checked?: boolean
    }
  | 'separator'

export type MenuAnchor = { x: number; y: number } | DOMRect

/**
 * A floating menu rendered at the top of the page, so it is never clipped by a
 * scrolling sidebar. Arrow keys move, Enter selects, Esc/Tab/outside-press
 * close. Used for both button menus and right-click context menus.
 */
export function PopupMenu({
  anchor,
  items,
  label,
  onClose,
  align = 'start',
}: {
  anchor: MenuAnchor
  items: MenuItem[]
  label: string
  onClose: () => void
  align?: 'start' | 'end'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const isRect = 'width' in anchor
    let left = isRect ? (align === 'end' ? anchor.right - width : anchor.left) : anchor.x
    let top = isRect ? anchor.bottom + 4 : anchor.y
    const margin = 8
    if (left + width > innerWidth - margin) left = innerWidth - margin - width
    if (top + height > innerHeight - margin) top = Math.max(margin, (isRect ? anchor.top - 4 : anchor.y) - height)
    setPos({ left: Math.max(margin, left), top: Math.max(margin, top) })
  }, [anchor, align])

  useEffect(() => {
    const previous = document.activeElement
    ref.current?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true })
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    const close = () => onClose()
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus({ preventScroll: true })
    }
  }, [onClose])

  const onMenuKey = (e: React.KeyboardEvent) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(e.key)) return
    e.preventDefault()
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])
    if (!els.length) return
    const i = els.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length
    els[next]?.focus()
  }

  return createPortal(
    <div
      ref={ref}
      className="menu-list"
      role="menu"
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={onMenuKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={i} className="menu-separator" role="separator" />
        ) : (
          <button
            key={item.label}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            className={`menu-item${item.danger ? ' is-danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
          >
            <span className="menu-icon">
              {item.checked ? <Icon name="check" size={15} /> : item.icon ? <Icon name={item.icon} size={15} /> : null}
            </span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <Kbd combo={item.shortcut} />}
          </button>
        ),
      )}
    </div>,
    document.body,
  )
}

/** A button that opens a PopupMenu beneath itself. */
export function MenuButton({
  label,
  items,
  children,
  className = 'icon-btn',
  align = 'end',
  tip,
}: {
  label: string
  items: MenuItem[]
  children?: ReactNode
  className?: string
  align?: 'start' | 'end'
  tip?: string
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  return (
    <>
      <button
        type="button"
        className={`${className}${anchor ? ' is-open' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        data-tip={tip ?? label}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
      >
        {children ?? <Icon name="more" />}
      </button>
      {anchor && <PopupMenu anchor={anchor} items={items} label={label} align={align} onClose={() => setAnchor(null)} />}
    </>
  )
}
