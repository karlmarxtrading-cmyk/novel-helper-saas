import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Kbd } from './Kbd'

interface Tip {
  text: string
  kbd: string | null
  rect: DOMRect
}

const SHOW_DELAY = 420

/**
 * One tooltip for the whole app. Any element with `data-tip="Label"` (and
 * optionally `data-tip-kbd="Mod+S"`) gets a calm, delayed tooltip on hover or
 * keyboard focus. With `data-tip-truncated` it appears only when the text is
 * actually cut off. Mount once.
 */
export function TooltipHost() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer: number | undefined
    let current: Element | null = null
    let warm = false
    let coolTimer: number | undefined

    const hide = () => {
      window.clearTimeout(timer)
      if (current) {
        // Once a tooltip has been seen, neighbours show theirs without delay.
        window.clearTimeout(coolTimer)
        coolTimer = window.setTimeout(() => (warm = false), 600)
      }
      current = null
      setTip(null)
      setPos(null)
    }
    const showFor = (el: Element, immediate: boolean) => {
      if (el === current) return
      window.clearTimeout(timer)
      current = el
      const open = () => {
        if (!document.contains(el)) return
        const text = el.getAttribute('data-tip')
        if (!text) return
        // `data-tip-truncated`: only explain what an ellipsis is hiding.
        if (el.hasAttribute('data-tip-truncated')) {
          const probe = el.querySelector<HTMLElement>('[data-truncate]') ?? (el as HTMLElement)
          if (probe.scrollWidth <= probe.clientWidth) return
        }
        warm = true
        setPos(null)
        setTip({ text, kbd: el.getAttribute('data-tip-kbd'), rect: el.getBoundingClientRect() })
      }
      if (immediate || warm) open()
      else timer = window.setTimeout(open, SHOW_DELAY)
    }
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const el = (e.target as Element | null)?.closest?.('[data-tip]')
      if (el) showFor(el, false)
      else if (current) hide()
    }
    const onFocus = (e: FocusEvent) => {
      const el = e.target as Element | null
      if (el?.matches?.('[data-tip]:focus-visible')) showFor(el, true)
    }
    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', hide)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(coolTimer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!tip || !el) return
    const { width, height } = el.getBoundingClientRect()
    const below = tip.rect.bottom + 8 + height < innerHeight - 4
    const left = Math.min(innerWidth - width - 6, Math.max(6, tip.rect.left + tip.rect.width / 2 - width / 2))
    setPos({ left, top: below ? tip.rect.bottom + 7 : tip.rect.top - height - 7, below })
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div
      ref={ref}
      className={`tooltip${pos ? ' is-visible' : ''}`}
      role="tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0 }}
    >
      {tip.text}
      {tip.kbd && <Kbd combo={tip.kbd} />}
    </div>,
    document.body,
  )
}
