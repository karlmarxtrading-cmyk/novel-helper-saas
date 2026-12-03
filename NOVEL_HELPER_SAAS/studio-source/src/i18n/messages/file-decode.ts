import { createMessages } from '../index'

export const uiText = createMessages({
  "thisFileIsUtf16NotUtf8": ["This file is UTF-16, not UTF-8", "Berkas ini menggunakan UTF-16"],
  "novelHelperWorksWithUtf8MarkdownRe": ["Novel Helper works with UTF-8 Markdown. Re-save the file as UTF-8 in your text editor, then open it again.", "Novel Helper membaca Markdown UTF-8. Simpan ulang berkas sebagai UTF-8 di editor teks Anda, lalu buka kembali."],
  "thisDoesNotLookLikeATextFile": ["This does not look like a text file", "Berkas ini tampaknya bukan berkas teks"],
  "theFileContainsBinaryDataSoItWas": ["The file contains binary data, so it was not opened. Choose a Markdown (.md) or plain-text file.", "Berkas berisi data biner sehingga tidak dibuka. Pilih berkas Markdown (.md) atau teks biasa."],
  "thisFileIsNotValidUtf8": ["This file is not valid UTF-8", "Berkas ini bukan UTF-8 yang valid"],
  "openingItAsIsWouldCorruptAccentedLetters": ["Opening it as-is would corrupt accented letters and punctuation, so nothing was changed. You can open it as Windows-1252 (a common legacy encoding) — saving will then write UTF-8.", "Membukanya begitu saja dapat merusak aksen dan tanda baca. Berkas belum diubah. Anda dapat membukanya sebagai Windows-1252. Saat disimpan nanti, berkas akan menggunakan UTF-8."],
})
