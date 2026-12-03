import { formatNumeral, matchNumberWords, parseRoman } from './numerals'
import type { HeadingInfo, NumeralStyle } from './types'

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+|$)/
/** Words that introduce a chapter. Matched case-insensitively at the start of a heading. */
const KEYWORD = /^(chapter|bab|chap\.|kapitel|chapitre|cap[ií]tulo)(?![\p{L}\p{N}])/iu
const SEPARATOR = /^(?:[ \t ]*(?:[—–:.|·•]|-{1,3})[ \t ]*|[ \t ]+)/
const isMark = (c: string | undefined) => c === '*' || c === '_'
const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === ' '
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)

/** Cheap pre-check used by the scanner before running the full parser. */
export function looksLikeAtxHeading(line: string): boolean {
  let i = 0
  while (i < 3 && line.charCodeAt(i) === 32) i++
  return line.charCodeAt(i) === 35 && ATX.test(line)
}

/**
 * Parse one line as an ATX heading. Returns null when it is not a heading.
 * All spans are offsets into `line`, so edits can replace exactly the title or
 * the number and leave every other character of the heading as authored.
 */
export function parseHeadingLine(line: string): HeadingInfo | null {
  const atx = ATX.exec(line)
  if (!atx) return null
  const level = atx[1]!.length
  let cs = atx[0].length
  let ce = line.length

  while (ce > cs && isSpace(line[ce - 1])) ce--
  // Optional closing sequence: "## Title ##".
  let h = ce
  while (h > cs && line[h - 1] === '#') h--
  if (h < ce && (h === cs || isSpace(line[h - 1]))) {
    ce = h
    while (ce > cs && isSpace(line[ce - 1])) ce--
  }

  // "## **Chapter 1 — Title**": look through emphasis that wraps the whole heading.
  const wrap = /^(\*{1,3}|_{1,3})/.exec(line.slice(cs, ce))
  if (wrap) {
    const mark = wrap[1]!
    const inner = line.slice(cs + mark.length, ce - mark.length)
    if (ce - cs > mark.length * 2 && line.slice(ce - mark.length, ce) === mark && !inner.includes(mark[0]!)) {
      cs += mark.length
      ce -= mark.length
    }
  }

  const text = line.slice(cs, ce)
  const plain: HeadingInfo = {
    level,
    text,
    keyword: null,
    numberText: null,
    number: null,
    numeralStyle: null,
    separator: null,
    title: text,
    spans: { number: null, title: [cs, ce] },
  }

  // ── Chapter keyword ───────────────────────────────────────────────────
  let p = cs
  while (p < ce && isMark(line[p])) p++
  const kw = KEYWORD.exec(line.slice(p, ce))
  if (!kw) return plain
  const keyword = kw[1]!
  p += keyword.length
  const skipMarks = () => {
    while (p < ce && isMark(line[p])) p++
  }
  skipMarks()
  const afterKeyword = p
  while (p < ce && isSpace(line[p])) p++
  const hadSpace = p > afterKeyword
  skipMarks()

  // ── Number ────────────────────────────────────────────────────────────
  let numberText: string | null = null
  let number: number | null = null
  let numeralStyle: NumeralStyle | null = null
  let numberSpan: [number, number] | null = null
  const rest = line.slice(p, ce)
  const digits = /^\d+/.exec(rest)
  if (hadSpace && digits) {
    numberText = digits[0]
    number = Number.parseInt(numberText, 10)
    numeralStyle = 'arabic'
  } else if (hadSpace) {
    const roman = /^[ivxlcdm]+/i.exec(rest)
    const romanValue = roman && !isWordChar(rest[roman[0].length]) ? parseRoman(roman[0]) : null
    // A Roman numeral only counts when a separator or the end follows, so that
    // "Bab di mana…" or "Chapter mix" are not read as chapters 501 and 1009.
    const tail = roman ? rest.slice(roman[0].length).replace(/^[*_]+/, '') : ''
    if (roman && romanValue !== null && (tail === '' || /^[ \t ]*(?:[—–:.|·•]|-{1,3})/.test(tail))) {
      numberText = roman[0]
      number = romanValue
      numeralStyle = roman[0] === roman[0].toLowerCase() ? 'roman-lower' : 'roman-upper'
    } else {
      const word = matchNumberWords(rest)
      if (word && !isWordChar(rest[word.length])) {
        numberText = rest.slice(0, word.length)
        number = word.value
        numeralStyle = 'word'
      }
    }
  }
  if (numberText !== null) {
    numberSpan = [p, p + numberText.length]
    p += numberText.length
    skipMarks()
  }

  // ── Separator and title ───────────────────────────────────────────────
  let separator: string | null = null
  if (p < ce) {
    const sep = SEPARATOR.exec(line.slice(p, ce))
    if (!sep) return plain // "Chapter 8a", "Chapterhouse"… not a chapter heading
    // Without a number, plain whitespace is not enough: "Chapter recap" is prose.
    if (numberText === null && sep[0].trim() === '') return plain
    separator = sep[0]
    p += separator.length
    skipMarks()
  }
  let te = ce
  while (te > p && isMark(line[te - 1])) te--

  return {
    level,
    text,
    keyword,
    numberText,
    number,
    numeralStyle,
    separator,
    title: line.slice(p, te),
    spans: { number: numberSpan, title: [p, te] },
  }
}

/** Title for display: inline Markdown markers removed. */
export function plainTitle(title: string): string {
  return title
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, '$1')
    .replace(/(\*\*|__|\*|_|~~|`)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .trim()
}

/** How this manuscript writes its chapter headings; inferred from existing ones. */
export interface HeadingStyle {
  level: number
  keyword: string
  numeralStyle: NumeralStyle
  numberSample: string | null
  separator: string
  /** True when most existing titles are upper-case. */
  upperCaseTitles: boolean
}

export const DEFAULT_HEADING_STYLE: HeadingStyle = {
  level: 2,
  keyword: 'Chapter',
  numeralStyle: 'arabic',
  numberSample: null,
  separator: ' — ',
  upperCaseTitles: false,
}

function mostCommon<T>(values: T[]): T | undefined {
  const counts = new Map<T, number>()
  let best: T | undefined
  let bestCount = 0
  for (const v of values) {
    const c = (counts.get(v) ?? 0) + 1
    counts.set(v, c)
    if (c > bestCount) {
      best = v
      bestCount = c
    }
  }
  return best
}

export function inferHeadingStyle(headings: HeadingInfo[]): HeadingStyle {
  const chapters = headings.filter((h) => h.keyword)
  if (!chapters.length) {
    const level = mostCommon(headings.map((h) => h.level))
    return { ...DEFAULT_HEADING_STYLE, level: level ?? DEFAULT_HEADING_STYLE.level }
  }
  const numbered = chapters.filter((h) => h.numeralStyle)
  const titled = chapters.filter((h) => /\p{L}/u.test(h.title))
  const separators = chapters.map((h) => h.separator).filter((s): s is string => !!s && s.trim() !== '')
  return {
    level: mostCommon(chapters.map((h) => h.level))!,
    keyword: mostCommon(chapters.map((h) => h.keyword!))!,
    numeralStyle: mostCommon(numbered.map((h) => h.numeralStyle!)) ?? 'arabic',
    numberSample: numbered.at(-1)?.numberText ?? null,
    separator: mostCommon(separators) ?? DEFAULT_HEADING_STYLE.separator,
    upperCaseTitles: titled.length > 0 && titled.filter((h) => h.title === h.title.toUpperCase()).length * 2 > titled.length,
  }
}

/** Compose a brand-new chapter heading line in the manuscript's own style. */
export function buildHeadingLine(style: HeadingStyle, number: number | null, title: string): string {
  const hashes = '#'.repeat(style.level)
  const t = title.trim()
  if (number === null) return `${hashes} ${t || 'Untitled'}`
  const head = `${hashes} ${style.keyword} ${formatNumeral(number, style.numeralStyle, style.numberSample)}`
  return t ? `${head}${style.separator}${t}` : head
}

/** Replace only the title of a heading line. */
export function replaceTitle(line: string, info: HeadingInfo, title: string, fallbackSeparator: string): string {
  const [start, end] = info.spans.title
  const t = title.trim()
  // "## Chapter 8" gaining a title needs a separator; losing one drops it again.
  if (info.keyword && info.separator === null && t) return line.slice(0, start) + fallbackSeparator + t + line.slice(end)
  const sep = info.separator
  if (info.keyword && !t && sep && line.slice(start - sep.length, start) === sep)
    return line.slice(0, start - sep.length) + line.slice(end)
  return line.slice(0, start) + t + line.slice(end)
}

/** Replace only the number of a chapter heading line, keeping its numeral style. */
export function replaceNumber(line: string, info: HeadingInfo, n: number): string {
  if (!info.spans.number) return line
  const [start, end] = info.spans.number
  return line.slice(0, start) + formatNumeral(n, info.numeralStyle, info.numberText) + line.slice(end)
}
