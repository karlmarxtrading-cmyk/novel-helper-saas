import { getLocale } from '../i18n'
import { uiText } from '../i18n/messages/stats-textStats'
/**
 * Word counting that works for Latin scripts (English, Indonesian, …) and
 * treats contractions and hyphenated words ("don't", "anak-anak") as one word.
 * Markdown punctuation (#, *, >, -) is not a letter or number, so it is not counted.
 */
const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu

export function countWords(text: string): number {
  if (!text) return 0
  let n = 0
  WORD_RE.lastIndex = 0
  while (WORD_RE.exec(text)) n++
  return n
}

/** Characters counted as Unicode code points (emoji and accents count as one). */
export function countCharacters(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    // Count every code unit except the low half of a surrogate pair and "\r".
    if ((c < 0xdc00 || c > 0xdfff) && c !== 13) n++
  }
  return n
}

/** Paragraph-like blocks: runs of non-blank lines that contain a letter or digit. */
export function countParagraphs(text: string): number {
  let n = 0
  for (const block of text.split(/\r?\n[ \t]*\r?\n/)) {
    const b = block.trim()
    if (!b || !/[\p{L}\p{N}]/u.test(b)) continue
    if (!b.includes('\n') && /^#{1,6}[ \t]/.test(b)) continue // a heading on its own
    n++
  }
  return n
}

export const WORDS_PER_MINUTE = 240

export function readingMinutes(words: number, wpm = WORDS_PER_MINUTE): number {
  return Math.round(words / wpm)
}

/** "6h 4m", "12 min", "under a minute". */
export function formatDuration(minutes: number): string {
  if (minutes < 1) return uiText("underAMinute")
  if (minutes < 60) return uiText("min", minutes)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? uiText("hM", h, m) : uiText("h", h)
}

const numberFormat = { en: new Intl.NumberFormat('en-US'), id: new Intl.NumberFormat('id-ID') }
export function formatNumber(n: number): string {
  return numberFormat[getLocale()].format(n)
}
