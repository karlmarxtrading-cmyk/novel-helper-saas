import { getLocale } from '../i18n'
import { uiText } from '../i18n/messages/app-time'
/** Human times for save states, the library and revision history. */
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const startOfDay = (ts: number) => {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** "10:17" */
export function clockTime(ts: number): string {
  return formatter('clock').format(ts)
}

/** "Today", "Yesterday", "Monday", "3 Oct 2026" */
export function dayLabel(ts: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY)
  if (days <= 0) return uiText("today")
  if (days === 1) return uiText("yesterday")
  if (days < 7) return formatter('weekday').format(ts)
  return formatter('date').format(ts)
}

/** "10:17" today, otherwise "Yesterday 22:41" / "3 Oct 2026 22:41". */
export function stamp(ts: number, now = Date.now()): string {
  const day = dayLabel(ts, now)
  return startOfDay(ts) >= startOfDay(now) ? clockTime(ts) : `${day} ${clockTime(ts)}`
}

/** "just now", "14 minutes ago", "3 hours ago", "yesterday", "5 days ago", "3 Oct 2026" */
export function relativeTime(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts)
  if (diff < MINUTE) return uiText("justNow")
  if (diff < HOUR) {
    const m = Math.floor(diff / MINUTE)
    return uiText("minuteAgo", m, m === 1 ? '' : 's')
  }
  if (diff < DAY && startOfDay(ts) === startOfDay(now)) {
    const h = Math.floor(diff / HOUR)
    return uiText("hourAgo", h, h === 1 ? '' : 's')
  }
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY)
  if (days <= 1) return uiText("yesterday2")
  if (days < 30) return uiText("daysAgo", days)
  return formatter('date').format(ts)
}

export function fullTimestamp(ts: number): string { return formatter('timestamp').format(ts) }

const formats = { timestamp: { dateStyle: 'medium', timeStyle: 'short' }, clock: { hour: '2-digit', minute: '2-digit' }, weekday: { weekday: 'long' }, date: { day: 'numeric', month: 'short', year: 'numeric' } } as const
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(type: keyof typeof formats) {
  const locale = getLocale()
  const key = locale + type
  let format = formatters.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, formats[type])
    formatters.set(key, format)
  }
  return format
}
