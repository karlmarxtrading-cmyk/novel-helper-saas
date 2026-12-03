import { createMessages } from '../index'

export const uiText = createMessages({
  "thisFileMixesLineEndingsLfCrlfUntouched": ["This file mixes line endings ({0} LF, {1} CRLF). Untouched text keeps its original endings; text you edit uses {2}.", "Berkas ini menggunakan campuran akhir baris ({0} LF, {1} CRLF). Teks yang belum disunting mempertahankan akhir baris aslinya. Teks yang disunting menggunakan {2}."],
  "aCodeFenceOpenedOnLineIsNever": ["A code fence opened on line {0} is never closed, so everything after it is treated as code.", "Blok kode yang dimulai pada baris {0} belum ditutup. Seluruh teks setelahnya dibaca sebagai kode."],
})
