import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/workspace-TypographyPopover'
import { LanguagePicker, ProtectionSetting } from '../app/LanguagePicker'
import { Icon } from '../components/Icon'
import { Popover } from '../components/Popover'
import { workspace } from './store'
import { SETTING_LIMITS, type Settings } from './types'
import { useWorkspace } from './useWorkspace'

function Stepper({
  label,
  value,
  display,
  step,
  limits,
  onChange,
}: {
  label: string
  value: number
  display: string
  step: number
  limits: readonly [number, number]
  onChange: (v: number) => void
}) {
  useLocale()
  return (
    <div className="setting">
      <span className="setting-label">{label}</span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(value - step)} disabled={value <= limits[0]} aria-label={uiText("decrease", label.toLowerCase())}>
          −
        </button>
        <output aria-live="polite">{display}</output>
        <button type="button" onClick={() => onChange(value + step)} disabled={value >= limits[1]} aria-label={uiText("increase", label.toLowerCase())}>
          +
        </button>
      </div>
    </div>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  useLocale()
  return (
    <div className="setting">
      <span className="setting-label">{label}</span>
      <div className="segmented sm" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'is-active' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  useLocale()
  return (
    <label className="setting setting-toggle">
      <span className="setting-label">{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  )
}

/** Compact typography and editor controls. Remembered on this device. */
export function TypographyPopover({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  useLocale()
  const settings = useWorkspace((s) => s.settings)
  const set = (patch: Partial<Settings>) => workspace.updateSettings(patch)

  return (
    <Popover anchor={anchor} label={uiText("typographyAndEditorSettings")} onClose={onClose}>
      <div className="settings-pop">
        <LanguagePicker />
        <ProtectionSetting />
        <h3 className="panel-title">{uiText("reading")}</h3>
        <Choice
          label={uiText("typeface")}
          value={settings.readerFont}
          options={[
            { value: 'serif', label: uiText("serif") },
            { value: 'sans', label: uiText("sans") },
          ]}
          onChange={(v) => set({ readerFont: v })}
        />
        <Stepper label={uiText("textSize")} value={settings.readerSize} display={`${settings.readerSize} px`} step={1} limits={SETTING_LIMITS.readerSize} onChange={(v) => set({ readerSize: v })} />
        <Stepper label={uiText("lineHeight")} value={settings.readerLeading} display={settings.readerLeading.toFixed(2)} step={0.05} limits={SETTING_LIMITS.readerLeading} onChange={(v) => set({ readerLeading: v })} />
        <Stepper label={uiText("columnWidth")} value={settings.readerMeasure} display={`${settings.readerMeasure} ch`} step={4} limits={SETTING_LIMITS.readerMeasure} onChange={(v) => set({ readerMeasure: v })} />

        <h3 className="panel-title">{uiText("editor")}</h3>
        <Choice
          label={uiText("typeface")}
          value={settings.editorFont}
          options={[
            { value: 'mono', label: uiText("mono") },
            { value: 'serif', label: uiText("serif") },
          ]}
          onChange={(v) => set({ editorFont: v })}
        />
        <Stepper label={uiText("textSize")} value={settings.editorSize} display={`${settings.editorSize} px`} step={1} limits={SETTING_LIMITS.editorSize} onChange={(v) => set({ editorSize: v })} />
        <Toggle label={uiText("wrapLongLines")} checked={settings.lineWrap} onChange={(v) => set({ lineWrap: v })} />
        <Toggle label={uiText("lineNumbers")} checked={settings.lineNumbers} onChange={(v) => set({ lineNumbers: v })} />
        <Toggle label={uiText("syncScrollingInSplit")} checked={settings.syncScroll} onChange={(v) => set({ syncScroll: v })} />

        <p className="settings-note">
          <Icon name="info" size={13} /> {uiText("rememberedOnThisDevice")}</p>
      </div>
    </Popover>
  )
}
