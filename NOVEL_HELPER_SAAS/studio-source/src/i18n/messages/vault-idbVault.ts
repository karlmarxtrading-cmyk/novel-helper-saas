import { createMessages } from '../index'

export const uiText = createMessages({
  "localStorageIsNotAvailable": ["Local storage is not available", "Penyimpanan lokal tidak tersedia"],
  "theBrowserSOnDeviceDatabaseCouldNot": ["The browser’s on-device database could not be opened.", "Basis data pada perangkat tidak dapat dibuka oleh browser."],
  "localStorageDidNotRespond": ["Local storage did not respond", "Penyimpanan lokal tidak merespons"],
  "theBrowserSOnDeviceDatabaseDidNot": ["The browser’s on-device database did not open in time.", "Browser tidak berhasil membuka basis data perangkat dalam waktu yang tersedia."],
  "localStorageIsBusy": ["Local storage is busy", "Penyimpanan lokal sedang digunakan"],
  "anotherNovelHelperTabIsHoldingTheOn": ["Another Novel Helper tab is holding the on-device database. Close the other tab and reload.", "Tab Novel Helper lain sedang menggunakan basis data perangkat. Tutup tab lainnya, lalu muat ulang."],
  "localStorageWasClosed": ["Local storage was closed", "Penyimpanan lokal ditutup"],
  "theOnDeviceDatabaseIsNoLongerOpen": ["The on-device database is no longer open in this tab. Reload to reconnect.", "Basis data perangkat sudah tertutup di tab ini. Muat ulang untuk menyambung kembali."],
})
