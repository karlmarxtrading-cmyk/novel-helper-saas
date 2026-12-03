import { uiText } from '../i18n/messages/file-decode'
import { FileError } from './errors'

export type TextEncoding = 'utf-8' | 'windows-1252'

export interface DecodedText {
  text: string
  encoding: TextEncoding
  /** U+FFFD characters already present in the file (not introduced by decoding). */
  replacementChars: number
}

function countReplacementChars(text: string): number {
  let n = 0
  for (let i = text.indexOf('�'); i !== -1; i = text.indexOf('�', i + 1)) n++
  return n
}

/**
 * Decode file bytes strictly. Invalid UTF-8 is never papered over with
 * replacement characters: it raises a recoverable `encoding` error instead,
 * and the caller may retry with an explicit legacy encoding.
 *
 * A UTF-8 byte-order mark is kept as a leading U+FEFF so the parser can record
 * it and the serializer can write it back.
 */
export function decodeBytes(bytes: Uint8Array, encoding: TextEncoding = 'utf-8'): DecodedText {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)))
    throw new FileError(
      'encoding',
      uiText("thisFileIsUtf16NotUtf8"),
      uiText("novelHelperWorksWithUtf8MarkdownRe"),
    )

  // A NUL byte in the first stretch means this is not a text file at all.
  const probe = Math.min(bytes.length, 8192)
  for (let i = 0; i < probe; i++) {
    if (bytes[i] === 0)
      throw new FileError('binary', uiText("thisDoesNotLookLikeATextFile"), uiText("theFileContainsBinaryDataSoItWas"))
  }

  if (encoding === 'windows-1252') {
    const text = new TextDecoder('windows-1252').decode(bytes)
    return { text, encoding, replacementChars: countReplacementChars(text) }
  }

  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch (cause) {
    throw new FileError(
      'encoding',
      uiText("thisFileIsNotValidUtf8"),
      uiText("openingItAsIsWouldCorruptAccentedLetters"),
      { cause, canRetryLegacy: true },
    )
  }
  return { text, encoding, replacementChars: countReplacementChars(text) }
}
