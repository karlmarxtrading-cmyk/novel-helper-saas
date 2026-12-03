import { createMessages } from '../index'

export const uiText = createMessages({
  "cancelled": ["Cancelled", "Dibatalkan"],
  "cancelled2": ["Cancelled.", "Dibatalkan."],
  "permissionToSaveWasNotGranted": ["Permission to save was not granted", "Izin menyimpan belum diberikan"],
  "permissionToReadWasNotGranted": ["Permission to read was not granted", "Izin membaca belum diberikan"],
  "theBrowserDidNotAllowWritingToThis": ["The browser did not allow writing to this file. Your manuscript is still open and unchanged — use Save As to choose another location, or download a copy.", "Browser tidak mengizinkan penulisan ke berkas ini. Naskah masih terbuka. Gunakan Simpan Sebagai untuk memilih lokasi lain atau unduh salinannya."],
  "theBrowserDidNotAllowReadingThisFile": ["The browser did not allow reading this file.", "Browser tidak mengizinkan pembacaan berkas ini."],
  "theFileIsNoLongerThere": ["The file is no longer there", "Berkas sudah tidak ditemukan"],
  "theOriginalFileWasMovedRenamedOrDeleted": ["The original file was moved, renamed or deleted. Your manuscript is still open — use Save As to write it to a new file.", "Berkas asli telah dipindahkan, diganti nama, atau dihapus. Naskah masih terbuka. Gunakan Simpan Sebagai untuk menulisnya ke berkas baru."],
  "theFileCouldNotBeFoundItMay": ["The file could not be found. It may have been moved or deleted.", "Berkas tidak ditemukan. Berkas mungkin telah dipindahkan atau dihapus."],
  "theFileCouldNotBeWritten": ["The file could not be written", "Berkas tidak dapat ditulis"],
  "theFileIsLockedOrReadOnlyOr": ["The file is locked or read-only, or it changed on disk. Your manuscript is still open — use Save As to write a copy.", "Berkas terkunci, hanya dapat dibaca, atau telah berubah di perangkat. Naskah masih terbuka. Gunakan Simpan Sebagai untuk menulis salinan."],
  "notEnoughDiskSpace": ["Not enough disk space", "Ruang penyimpanan tidak cukup"],
  "theDiskIsFullFreeSomeSpaceOr": ["The disk is full. Free some space or use Save As to choose another location.", "Penyimpanan penuh. Kosongkan ruang atau gunakan Simpan Sebagai untuk memilih lokasi lain."],
  "savingFailed": ["Saving failed", "Gagal menyimpan"],
  "theFileCouldNotBeWrittenYourManuscript": ["The file could not be written{0}. Your manuscript is still open — use Save As to write a copy.", "Berkas tidak dapat ditulis{0}. Naskah masih terbuka. Gunakan Simpan Sebagai untuk menulis salinan."],
  "theFileCouldNotBeRead": ["The file could not be read", "Berkas tidak dapat dibaca"],
  "theBrowserCouldNotReadThisFile": ["The browser could not read this file{0}.", "Browser tidak dapat membaca berkas ini{0}."],
})
