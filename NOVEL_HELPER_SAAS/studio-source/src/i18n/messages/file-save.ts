import { createMessages } from '../index'

export const uiText = createMessages({
  "markdownManuscript": ["Markdown manuscript", "Naskah Markdown"],
  "permissionToSaveWasNotGranted": ["Permission to save was not granted", "Izin menyimpan belum diberikan"],
  "theBrowserWasNotAllowedToWriteTo": ["The browser was not allowed to write to this file, so nothing was changed on disk. Your manuscript is still open — try Save again, or use Save As.", "Browser tidak mengizinkan penulisan ke berkas ini. Isi berkas belum berubah. Naskah masih terbuka. Coba Simpan lagi atau gunakan Simpan Sebagai."],
  "theFileCouldNotBeRead": ["The file could not be read", "Berkas tidak dapat dibaca"],
  "retryOrSaveACopyToAnotherFile": ["Retry or save a copy to another file.", "Coba kembali atau simpan salinan ke berkas lain."],
  "cancelled": ["Cancelled", "Dibatalkan"],
  "cancelled2": ["Cancelled.", "Dibatalkan."],
  "theDownloadCouldNotBeStarted": ["The download could not be started", "Unduhan tidak dapat dimulai"],
  "theBrowserRefusedToCreateTheDownloadNothing": ["The browser refused to create the download. Nothing was lost — the manuscript is still open.", "Browser menolak membuat unduhan. Naskah masih terbuka."],
})
