import type { Eol } from './types'

export interface EolReport {
  eol: Eol
  mixed: boolean
  lf: number
  crlf: number
}

/** Detect the dominant line ending. A file with no line breaks is treated as LF. */
export function detectEol(source: string): EolReport {
  let lf = 0
  let crlf = 0
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) {
    if (i > 0 && source.charCodeAt(i - 1) === 13) crlf++
    else lf++
  }
  return { eol: crlf > lf ? '\r\n' : '\n', mixed: lf > 0 && crlf > 0, lf, crlf }
}

/**
 * Text as the editor sees it: every line break is a single "\n".
 * Returns the same string instance when there is nothing to change.
 */
export function toLF(text: string): string {
  return text.indexOf('\r') === -1 ? text : text.replace(/\r\n?/g, '\n')
}

/** Editor text ("\n" only) back to the document's line-ending convention. */
export function fromLF(text: string, eol: Eol): string {
  return eol === '\n' ? text : text.replace(/\n/g, '\r\n')
}

export function eolLabel(eol: Eol): 'LF' | 'CRLF' {
  return eol === '\n' ? 'LF' : 'CRLF'
}
