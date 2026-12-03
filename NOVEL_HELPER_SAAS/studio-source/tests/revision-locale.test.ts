import { describe, expect, it } from 'vitest'
import { setLocale } from '../src/i18n'
import { revisionLabel } from '../src/revisions/labels'
describe('display language of revision labels', () => {
  it('preserves user values, stored labels and literal placeholder characters in both directions', () => {
    setLocale('id')
    expect(revisionLabel({reason:'opened',label:'Opened from file'})).toBe('Dibuka dari berkas')
    expect(revisionLabel({reason:'before-delete',label:'Before deleting Chapter {1} RÉSUMÉ'})).toBe('Sebelum menghapus Chapter {1} RÉSUMÉ')
    expect(revisionLabel({reason:'before-replace',label:'Before replacing “catatan {1}” with “$&”'})).toBe('Sebelum mengganti “catatan {1}” dengan “$&”')
    expect(revisionLabel({reason:'manual',label:'Title — before deleting'})).toBe('Title — before deleting')
    expect(revisionLabel({reason:'before-replace',label:'Before replacing “X” with “Y” with “Z”'})).toBe('Before replacing “X” with “Y” with “Z”')
    setLocale('en')
    expect(revisionLabel({reason:'before-delete',label:'Sebelum menghapus bab 2 – Mimpi'})).toBe('Before deleting bab 2 – Mimpi')
  })
})
