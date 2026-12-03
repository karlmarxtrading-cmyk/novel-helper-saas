import { setLocale, useLocale } from '../i18n'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

export function LanguagePicker() {
  const locale = useLocale()
  return <label className="setting language-picker"><span>{locale === 'id' ? 'Bahasa' : 'Language'}</span>
    <select aria-label={locale === 'id' ? 'Bahasa' : 'Language'} value={locale} onChange={event => setLocale(event.target.value === 'id' ? 'id' : 'en')}>
      <option lang="id" value="id">Bahasa Indonesia</option><option lang="en" value="en">English</option>
    </select>
  </label>
}
export function ProtectionSetting() {
  const active = useWorkspace(s => s.settings.inspectDeterrent)
  const id = useLocale() === 'id'
  return <label className="setting setting-toggle"><span>{id ? 'Batasi pintasan inspeksi' : 'Deter inspection shortcuts'}</span>
    <input type="checkbox" role="switch" checked={active} onChange={e => workspace.updateSettings({inspectDeterrent:e.target.checked})}/>
    <span className="switch" aria-hidden="true"/></label>
}
