import { createMessages } from '../index'

export const uiText = createMessages({
  "of": ["{0} {1} of {2}", "{0} {1} dari {2}"],
  "chapter": ["Chapter", "Bab"],
  "section": ["Section", "Bagian"],
  "frontMatter": ["Front matter", "Bagian awal"],
  "previousChapter": ["Previous chapter", "Bab sebelumnya"],
  "nextChapter": ["Next chapter", "Bab berikutnya"],
  "ofThisChapterRead": ["{0}% of this chapter read", "{0}% dari bab ini telah dibaca"],
  "charactersSelected": ["{0} {1}, {2} characters selected", "Terpilih {0} kata, {2} karakter"],
  "word": ["word", "kata"],
  "words": ["words", "kata"],
  "lnCol": ["Ln {0}, Col {1}", "Baris {0}, kolom {1}"],
  "inThisChapter": ["In this chapter", "Dalam bab ini"],
  "inTheWholeManuscript": ["In the whole manuscript", "Dalam seluruh naskah"],
  "total": ["total", "total"],
  "lineEndingsThisFileMixesLfAndCrlf": ["Line endings (this file mixes LF and CRLF)", "Akhir baris (berkas ini menggunakan campuran LF dan CRLF)"],
  "lineEndings": ["Line endings", "Akhir baris"],
})
