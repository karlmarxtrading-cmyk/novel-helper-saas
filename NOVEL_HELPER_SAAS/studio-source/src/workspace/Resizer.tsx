/** A thin drag handle between a side panel and the manuscript. */
export function Resizer({
  side,
  width,
  onResize,
  label,
}: {
  side: 'left' | 'right'
  width: number
  onResize: (width: number) => void
  label: string
}) {
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const handle = e.currentTarget
    const x0 = e.clientX
    handle.setPointerCapture(e.pointerId)
    document.body.classList.add('is-resizing')
    const move = (ev: PointerEvent) => onResize(width + (side === 'left' ? ev.clientX - x0 : x0 - ev.clientX))
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      document.body.classList.remove('is-resizing')
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop, { once: true })
    handle.addEventListener('pointercancel', stop, { once: true })
  }
  return (
    <div
      className={`resizer resizer-${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      onPointerDown={start}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const grow = (e.key === 'ArrowRight') === (side === 'left')
        onResize(width + (grow ? 16 : -16))
      }}
    />
  )
}
