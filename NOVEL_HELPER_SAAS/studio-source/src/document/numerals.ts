import type { NumeralStyle } from './types'

const ROMAN = /^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i
const ROMAN_PAIRS: [number, string][] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
]
const ROMAN_VALUES: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }

export function parseRoman(text: string): number | null {
  if (!ROMAN.test(text)) return null
  const s = text.toLowerCase()
  let total = 0
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN_VALUES[s[i]!]!
    const next = ROMAN_VALUES[s[i + 1] ?? ''] ?? 0
    total += v < next ? -v : v
  }
  return total
}

export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n)
  let out = ''
  let rest = n
  for (const [value, sym] of ROMAN_PAIRS) {
    while (rest >= value) {
      out += sym
      rest -= value
    }
  }
  return out
}

const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ID_UNITS = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']

function enWords(n: number): string {
  if (n < 20) return EN_UNITS[n]!
  const t = EN_TENS[Math.floor(n / 10)]!
  return n % 10 ? `${t}-${EN_UNITS[n % 10]}` : t
}

function idWords(n: number): string {
  if (n < 12) return ID_UNITS[n]!
  if (n < 20) return `${ID_UNITS[n - 10]} belas`
  const t = `${ID_UNITS[Math.floor(n / 10)]} puluh`
  return n % 10 ? `${t} ${ID_UNITS[n % 10]}` : t
}

type WordLang = 'en' | 'id'
const WORD_TABLE = new Map<string, { n: number; lang: WordLang }>()
for (let n = 1; n <= 99; n++) {
  WORD_TABLE.set(enWords(n), { n, lang: 'en' })
  WORD_TABLE.set(enWords(n).replace('-', ' '), { n, lang: 'en' })
  WORD_TABLE.set(idWords(n), { n, lang: 'id' })
}

/** Longest spelled-out number ("twenty-one", "dua puluh satu") at the start of `text`. */
export function matchNumberWords(text: string): { length: number; value: number } | null {
  const m = /^[A-Za-z]+(?:[ -][A-Za-z]+){0,2}/.exec(text)
  if (!m) return null
  let candidate = m[0]
  while (candidate) {
    const hit = WORD_TABLE.get(candidate.toLowerCase())
    if (hit) return { length: candidate.length, value: hit.n }
    const cut = Math.max(candidate.lastIndexOf(' '), candidate.lastIndexOf('-'))
    if (cut <= 0) break
    candidate = candidate.slice(0, cut)
  }
  return null
}

function matchCase(sample: string, text: string): string {
  if (sample === sample.toUpperCase()) return text.toUpperCase()
  if (sample === sample.toLowerCase()) return text
  return text.replace(/(^|[ -])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
}

/**
 * Format `n` like an existing numeral so renumbering keeps the author's style
 * ("VIII" → "IX", "Eight" → "Nine", "8" → "9").
 */
export function formatNumeral(n: number, style: NumeralStyle | null, sample: string | null): string {
  switch (style) {
    case 'roman-upper':
      return toRoman(n)
    case 'roman-lower':
      return toRoman(n).toLowerCase()
    case 'word': {
      if (n < 1 || n > 99 || !sample) return String(n)
      const lang = WORD_TABLE.get(sample.toLowerCase())?.lang ?? 'en'
      return matchCase(sample, lang === 'id' ? idWords(n) : enWords(n))
    }
    default: {
      // Preserve zero padding ("01" → "02").
      const width = sample && /^0\d+$/.test(sample) ? sample.length : 0
      return String(n).padStart(width, '0')
    }
  }
}
