import { getLocale } from '../i18n'
import type { RevisionMeta, RevisionReason } from '../vault/types'

type Labels = readonly [english: string, indonesian: string]
const labels: Partial<Record<RevisionReason, readonly Labels[]>> = {
  opened: [['Opened from file', 'Dibuka dari berkas'], ['Loaded from file', 'Dimuat dari berkas']],
  manual: [['Manual snapshot', 'Versi manual']],
  autosave: [['Autosave', 'Simpan otomatis']],
  'file-saved': [['File saved', 'Berkas tersimpan']],
  'copy-downloaded': [['Copy downloaded', 'Salinan diunduh']],
  'session-end': [['Closed', 'Ditutup']],
  'before-delete': [['Before deleting {0}', 'Sebelum menghapus {0}']],
  'before-reorder': [['Before reordering chapters', 'Sebelum menyusun ulang bab']],
  'before-renumber': [['Before renumbering chapters', 'Sebelum menomori ulang bab']],
  'before-replace': [['Before replacing “{0}” with “{1}”', 'Sebelum mengganti “{0}” dengan “{1}”']],
  'before-restore': [['Before restoring {0}', 'Sebelum memulihkan versi {0}']],
  'before-external-load': [
    ['Before loading the external file', 'Sebelum memuat berkas eksternal'],
    ['Recovered version (before opening the original file)', 'Versi pemulihan (sebelum membuka berkas asli)'],
  ],
  'before-discard': [['Recovered version (discarded)', 'Versi pemulihan (dibuang)']],
  'before-convert': [['Before converting line endings', 'Sebelum mengubah akhir baris']],
  'before-import': [['Imported from backup', 'Diimpor dari cadangan']],
  'external-version': [['External file version', 'Versi berkas eksternal']],
}

/** Preserve custom and imported labels, as well as any author text inside an app-generated label. */
export function revisionLabel({ reason, label }: Pick<RevisionMeta, 'reason' | 'label'>): string {
  const id = getLocale() === 'id'
  for (const pair of labels[reason] ?? []) {
    const [from, to] = id ? pair : [pair[1], pair[0]]
    if (label === from && !from.includes('{0}')) return to
    const parts = from.split(/\{\d\}/)
    if (parts.length === 1 || !label.startsWith(parts[0]!) || !label.endsWith(parts.at(-1)!)) continue
    const inner = label.slice(parts[0]!.length, label.length - parts.at(-1)!.length)
    let values = [inner]
    if (parts.length === 3) {
      const separator = parts[1]!
      const at = inner.indexOf(separator)
      if (at < 0 || at !== inner.lastIndexOf(separator)) continue
      values = [inner.slice(0, at), inner.slice(at + separator.length)]
    }
    return to.replace(/\{(\d)\}/g, (_, i: string) => values[Number(i)]!)
  }
  return label
}
